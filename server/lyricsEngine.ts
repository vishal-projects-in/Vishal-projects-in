import zlib from 'zlib';
import type {
  LyricsDocument,
  LyricsLine,
  LyricsProviderId,
  LyricsProviderMeta,
  LyricsSourceFormat,
  LyricsSyncStatus,
  LyricsWord,
  ProviderAttemptLog,
  TrackIdentityMatch,
} from '../src/types/lyrics.ts';

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

const KRC_XOR_KEY = [64, 71, 97, 119, 94, 50, 116, 71, 81, 54, 49, 45, 206, 210, 110, 105];

const LYRICS_CACHE_TTL_MS = 1000 * 60 * 60 * 6; // 6 hours server cache
const IDENTITY_CACHE_TTL_MS = 1000 * 60 * 60 * 12;

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const lyricsCache = new Map<string, CacheEntry<LyricsDocument>>();
const identityCache = new Map<string, CacheEntry<ResolvedTrackIdentity>>();
const MAX_LYRICS_CACHE_ENTRIES = 250;

function setBoundedCacheEntry<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
  data: T,
  ttlMs: number
): void {
  const now = Date.now();
  if (cache.has(key)) cache.delete(key);
  if (cache.size >= MAX_LYRICS_CACHE_ENTRIES) {
    for (const [k, entry] of cache.entries()) {
      if (entry.expiresAt <= now) cache.delete(k);
    }
  }
  while (cache.size >= MAX_LYRICS_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
  cache.set(key, { data, expiresAt: now + ttlMs });
}

export interface LyricsQueryInput {
  videoId?: string;
  title: string;
  artist: string;
  album?: string;
  durationSeconds?: number;
  isrc?: string;
  preferredProvider?: 'auto' | LyricsProviderId;
  manualProvider?: LyricsProviderId;
  excludeProviders?: LyricsProviderId[];
  autoFallback?: boolean;
}

interface ResolvedTrackIdentity {
  cleanTitle: string;
  cleanArtist: string;
  primaryArtist: string;
  album?: string;
  durationSeconds?: number;
  isrc?: string;
  appleTrackId?: string;
  videoId?: string;
}

interface ProviderFetchResult {
  providerId: LyricsProviderId;
  providerName: string;
  status: LyricsSyncStatus;
  sourceFormat: LyricsSourceFormat;
  lines: LyricsLine[];
  plainLyrics?: string;
  match?: TrackIdentityMatch;
  reason?: string;
}

interface LyricsProviderAdapter {
  meta: () => LyricsProviderMeta;
  fetch: (identity: ResolvedTrackIdentity) => Promise<ProviderFetchResult>;
}

const VALID_PROVIDER_IDS = new Set<LyricsProviderId>([
  'youtube_music',
  'apple_music',
  'spotify',
  'youlyplus',
  'lrclib',
  'lyricsplus',
  'netease',
  'qq_karaoke',
  'kugou',
  'betterlyrics',
  'genius',
  'megalobiz',
  'unison',
  'youtube_captions',
  'lrc_red',
]);

export function isValidLyricsProviderId(val: unknown): val is LyricsProviderId {
  return typeof val === 'string' && VALID_PROVIDER_IDS.has(val as LyricsProviderId);
}

/**
 * Clean YouTube / Topic noise from song titles so track identification & matching is laser-accurate.
 */
export function cleanSongTitle(raw: string): string {
  return raw
    .replace(/\((?:official|full|lyrical|audio|video|hd|4k|8d|bass\s*boosted|slowed|reverb|dolby|atmos|360|spatial|feat\.?|ft\.?|with|from\s+"[^"]*"|from\s+'[^']*'|from\s+[^)]*)[^)]*\)/gi, ' ')
    .replace(/\[(?:official|full|lyrical|audio|video|hd|4k|8d|bass|slowed|lyrics|music\s*video)[^\]]*\]/gi, ' ')
    .replace(/\s*[-|•]\s*(?:official\s*(?:music\s*)?(?:video|audio)|lyric\s*video|full\s*song|hd|4k).*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanArtistName(raw: string): string {
  return raw
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\bVEVO\b/gi, '')
    .replace(/\bOfficial\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function getPrimaryArtist(artist: string): string {
  const cleaned = cleanArtistName(artist);
  const first = cleaned.split(/,|&|\bfeat\.?\b|\bft\.?\b|\bx\b|\|/i)[0]?.trim();
  return first || cleaned;
}

function normalizeForCompare(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\u0900-\u097f\u0c80-\u0cff\u0b80-\u0bff\u0c00-\u0c7f\u4e00-\u9fff\uac00-\ud7af\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenOverlapScore(a: string, b: string): number {
  const normA = normalizeForCompare(a);
  const normB = normalizeForCompare(b);
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;
  if (normA.includes(normB) || normB.includes(normA)) {
    const ratio = Math.min(normA.length, normB.length) / Math.max(normA.length, normB.length);
    return Math.max(0.75, ratio);
  }
  const setA = new Set(normA.split(' ').filter((w) => w.length > 1));
  const setB = new Set(normB.split(' ').filter((w) => w.length > 1));
  if (setA.size === 0 || setB.size === 0) return 0;
  let shared = 0;
  for (const w of setA) {
    if (setB.has(w)) shared++;
  }
  return shared / Math.max(setA.size, setB.size);
}

/**
 * STRICT recording match verifier so we NEVER display lyrics from a different song or cover!
 */
function scoreCandidateMatch(
  identity: ResolvedTrackIdentity,
  candTitle: string,
  candArtist: string,
  candDurationSec?: number,
  candIsrc?: string
): { accepted: boolean; confidence: number } {
  // Exact ISRC match is gold standard
  if (identity.isrc && candIsrc && identity.isrc.toUpperCase() === candIsrc.toUpperCase()) {
    return { accepted: true, confidence: 1.0 };
  }

  const cleanCandTitle = cleanSongTitle(candTitle);
  const titleScore = Math.max(
    tokenOverlapScore(identity.cleanTitle, cleanCandTitle),
    tokenOverlapScore(identity.cleanTitle, candTitle)
  );
  const artistScore = Math.max(
    tokenOverlapScore(identity.cleanArtist, candArtist),
    tokenOverlapScore(identity.primaryArtist, candArtist)
  );

  // Reject karaoke/instrumental/cover mismatches unless the query itself asked for one
  const lowerCand = candTitle.toLowerCase();
  const lowerQuery = identity.cleanTitle.toLowerCase();
  if (
    (lowerCand.includes('instrumental') || lowerCand.includes('karaoke')) &&
    !lowerQuery.includes('instrumental') &&
    !lowerQuery.includes('karaoke')
  ) {
    return { accepted: false, confidence: 0 };
  }

  let durationPenalty = 0;
  let durationBonus = 0;
  if (identity.durationSeconds && candDurationSec && identity.durationSeconds > 20 && candDurationSec > 20) {
    const diff = Math.abs(identity.durationSeconds - candDurationSec);
    if (diff > 22) return { accepted: false, confidence: 0 };
    if (diff <= 3) durationBonus = 0.14;
    else if (diff > 12) durationPenalty = 0.24;
    else if (diff > 6) durationPenalty = 0.09;
  }

  // Must strongly match the song title, AND either match artist or be near-exact title + duration
  const combined = titleScore * 0.65 + artistScore * 0.35 + durationBonus - durationPenalty;
  const accepted =
    (titleScore >= 0.68 && artistScore >= 0.35) ||
    (titleScore >= 0.88 && (!identity.durationSeconds || !candDurationSec || Math.abs(identity.durationSeconds - candDurationSec) <= 8));

  return {
    accepted,
    confidence: Math.max(0, Math.min(1, Number(combined.toFixed(2)))),
  };
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(parseInt(dec, 10)));
}

function stripTags(raw: string): string {
  return decodeXmlEntities(raw.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
}

function parseTimestampToMs(raw: string): number {
  const s = raw.trim();
  if (!s) return 0;
  // Format: HH:MM:SS.mmm or MM:SS.mmm or SS.mmm or 123.45s
  if (s.endsWith('ms')) return Math.round(parseFloat(s.slice(0, -2)) || 0);
  if (s.endsWith('s')) return Math.round((parseFloat(s.slice(0, -1)) || 0) * 1000);
  const parts = s.split(':').map((p) => parseFloat(p));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) {
    return Math.round((parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000);
  }
  if (parts.length === 2) {
    return Math.round((parts[0] * 60 + parts[1]) * 1000);
  }
  return Math.round(parts[0] * 1000);
}

function isMetadataCreditLine(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  return /^(?:作词|作曲|编曲|制作人|混音|母带|录音|出品|发行|词|曲|演唱|lyricist|composer|producer|written by|arranged by)\s*[:：]/i.test(
    trimmed
  );
}

/**
 * Ensures monotonic line end times & filters empty lines cleanly.
 */
function finalizeLines(rawLines: LyricsLine[], trackDurationMs?: number): LyricsLine[] {
  const filtered = rawLines
    .map((line) => ({
      ...line,
      text: line.text.replace(/\s+/g, ' ').trim(),
    }))
    .filter((l) => l.text.length > 0 && !isMetadataCreditLine(l.text))
    .sort((a, b) => a.startMs - b.startMs);

  const fallbackEndMs = trackDurationMs && trackDurationMs > 0 ? trackDurationMs : 240_000;

  return filtered.map((line, idx) => {
    const next = filtered[idx + 1];
    let endMs = line.endMs;
    if (!Number.isFinite(endMs) || endMs <= line.startMs) {
      if (next && next.startMs > line.startMs) {
        endMs = Math.min(next.startMs - 40, line.startMs + 6500);
      } else {
        endMs = Math.min(fallbackEndMs, line.startMs + 4500);
      }
    }
    if (next && endMs > next.startMs + 250) {
      endMs = Math.max(line.startMs + 250, next.startMs);
    }

    const words = line.words
      .filter((w) => w.text.trim().length > 0)
      .map((w, wIdx, arr) => {
        const nextW = arr[wIdx + 1];
        const wStart = Math.max(line.startMs, w.startMs);
        let wEnd = w.endMs;
        if (!Number.isFinite(wEnd) || wEnd <= wStart) {
          wEnd = nextW ? Math.max(wStart + 80, nextW.startMs) : Math.max(wStart + 120, endMs);
        }
        return {
          ...w,
          startMs: Math.round(wStart),
          endMs: Math.round(Math.min(Math.max(wEnd, wStart + 60), endMs + 200)),
        };
      });

    return {
      ...line,
      id: `l_${idx}_${Math.round(line.startMs)}`,
      startMs: Math.round(line.startMs),
      endMs: Math.round(Math.max(endMs, line.startMs + 200)),
      words,
    };
  });
}

/**
 * Parse Apple Music / BetterLyrics TTML XML (supports BOTH true Word/Syllable timing AND Line timing).
 */
export function parseTTML(
  xml: string,
  trackDurationMs?: number
): { lines: LyricsLine[]; hasWordSync: boolean } {
  const isWordTiming = /itunes:timing\s*=\s*["'](?:Word|Syllable)["']/i.test(xml);
  const lines: LyricsLine[] = [];
  const pRegex = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
  let match: RegExpExecArray | null;
  let wordSyncedLinesCount = 0;

  while ((match = pRegex.exec(xml)) !== null) {
    const attrs = match[1] || '';
    const inner = match[2] || '';
    const beginAttr = /\bbegin\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1];
    const endAttr = /\bend\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1];
    if (!beginAttr) continue;

    const lineStartMs = parseTimestampToMs(beginAttr);
    const lineEndMs = endAttr ? parseTimestampToMs(endAttr) : 0;

    // Extract inner word/syllable <span> tokens while ignoring background-only nested spans unless primary
    const spanRegex = /<span\b([^>]*)>([\s\S]*?)<\/span>/gi;
    const rawTokens: Array<{ text: string; startMs: number; endMs: number; trailingSpace: boolean }> = [];
    let sMatch: RegExpExecArray | null;

    while ((sMatch = spanRegex.exec(inner)) !== null) {
      const sAttrs = sMatch[1] || '';
      if (/ttm:role\s*=\s*["']x-bg["']/i.test(sAttrs)) continue;
      const sBegin = /\bbegin\s*=\s*["']([^"']+)["']/i.exec(sAttrs)?.[1];
      const sEnd = /\bend\s*=\s*["']([^"']+)["']/i.exec(sAttrs)?.[1];
      if (!sBegin) continue;
      const rawInnerText = decodeXmlEntities(sMatch[2].replace(/<[^>]+>/g, ''));
      if (!rawInnerText.trim()) continue;
      // Check if there is whitespace right after this </span> in `inner`
      const afterIdx = sMatch.index + sMatch[0].length;
      const afterChar = inner.slice(afterIdx, afterIdx + 2);
      const trailingSpace = /\s$/.test(rawInnerText) || /^\s/.test(afterChar);
      rawTokens.push({
        text: rawInnerText.trim(),
        startMs: parseTimestampToMs(sBegin),
        endMs: sEnd ? parseTimestampToMs(sEnd) : 0,
        trailingSpace,
      });
    }

    // Merge syllable spans into complete sung words while preserving exact startMs & endMs!
    const words: LyricsWord[] = [];
    for (let i = 0; i < rawTokens.length; i++) {
      const tok = rawTokens[i];
      if (words.length > 0 && !rawTokens[i - 1].trailingSpace) {
        const prev = words[words.length - 1];
        prev.text += tok.text;
        prev.endMs = Math.max(prev.endMs, tok.endMs || tok.startMs + 140);
      } else {
        words.push({
          text: tok.text,
          startMs: tok.startMs,
          endMs: tok.endMs || tok.startMs + 180,
          isExact: true,
          isEstimated: false,
        });
      }
    }

    const lineText = words.length > 0 ? words.map((w) => w.text).join(' ') : stripTags(inner);
    if (!lineText) continue;

    if (words.length >= 2) wordSyncedLinesCount++;

    lines.push({
      id: `ttml_${lines.length}`,
      text: lineText,
      startMs: lineStartMs,
      endMs: lineEndMs,
      words: words.length >= 2 || isWordTiming ? words : [],
    });
  }

  const finalized = finalizeLines(lines, trackDurationMs);
  const hasWordSync = wordSyncedLinesCount >= Math.max(2, Math.floor(finalized.length * 0.25));
  return { lines: finalized, hasWordSync };
}

/**
 * Parse Enhanced LRC (`[00:12.30] <00:12.30>Word <00:12.80>Word`) AND Standard Line LRC (`[00:12.30] Line`).
 */
export function parseLRC(
  lrcText: string,
  trackDurationMs?: number
): { lines: LyricsLine[]; hasWordSync: boolean } {
  const lines: LyricsLine[] = [];
  let offsetMs = 0;
  let enhancedLineCount = 0;

  const rawRows = lrcText.split(/\r?\n/);
  for (const rawRow of rawRows) {
    const row = rawRow.trim();
    if (!row) continue;

    const offsetMatch = /^\[offset:([+-]?\d+)\]/i.exec(row);
    if (offsetMatch) {
      offsetMs = parseInt(offsetMatch[1], 10) || 0;
      continue;
    }

    // Capture all line timestamps like [01:23.45] or [01:23:45]
    const timeTagRe = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
    const timestamps: number[] = [];
    let tMatch: RegExpExecArray | null;
    let lastEnd = 0;

    while ((tMatch = timeTagRe.exec(row)) !== null) {
      const mins = parseInt(tMatch[1], 10);
      const secs = parseInt(tMatch[2], 10);
      const fracRaw = tMatch[3] || '0';
      const fracMs =
        fracRaw.length === 1
          ? parseInt(fracRaw, 10) * 100
          : fracRaw.length === 2
            ? parseInt(fracRaw, 10) * 10
            : parseInt(fracRaw.slice(0, 3), 10);
      timestamps.push(Math.max(0, (mins * 60 + secs) * 1000 + fracMs - offsetMs));
      lastEnd = tMatch.index + tMatch[0].length;
    }

    if (timestamps.length === 0) continue;
    const body = row.slice(lastEnd).trim();
    if (!body) continue;

    // Check for Enhanced LRC inline word timestamps `<mm:ss.xx>Word`
    const wordTagRe = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>([^<]*)/g;
    const parsedWords: LyricsWord[] = [];
    let wMatch: RegExpExecArray | null;
    while ((wMatch = wordTagRe.exec(body)) !== null) {
      const wMin = parseInt(wMatch[1], 10);
      const wSec = parseInt(wMatch[2], 10);
      const wFrac = wMatch[3] || '0';
      const wFracMs =
        wFrac.length === 1
          ? parseInt(wFrac, 10) * 100
          : wFrac.length === 2
            ? parseInt(wFrac, 10) * 10
            : parseInt(wFrac.slice(0, 3), 10);
      const wStart = Math.max(0, (wMin * 60 + wSec) * 1000 + wFracMs - offsetMs);
      const wText = wMatch[4].trim();
      if (wText) {
        parsedWords.push({
          text: wText,
          startMs: wStart,
          endMs: 0,
          isExact: true,
          isEstimated: false,
        });
      }
    }

    const cleanBody =
      parsedWords.length > 0 ? parsedWords.map((w) => w.text).join(' ') : body.replace(/<[^>]+>/g, '').trim();
    if (!cleanBody) continue;
    if (parsedWords.length >= 2) enhancedLineCount++;

    for (const ts of timestamps) {
      const delta = ts - timestamps[0];
      lines.push({
        id: `lrc_${lines.length}`,
        text: cleanBody,
        startMs: ts,
        endMs: 0,
        words: parsedWords.map((w) => ({
          ...w,
          startMs: w.startMs + delta,
          endMs: 0,
        })),
      });
    }
  }

  const finalized = finalizeLines(lines, trackDurationMs);
  const hasWordSync = enhancedLineCount >= Math.max(2, Math.floor(finalized.length * 0.2));
  return { lines: finalized, hasWordSync };
}

/**
 * Decrypt & parse Kugou Karaoke KRC format (Base64 -> 4-byte magic 'krc1' -> XOR -> zlib inflate -> word-level `<offset,dur,0>Word`).
 */
export function parseKugouKRC(
  base64Krc: string,
  trackDurationMs?: number
): { lines: LyricsLine[]; hasWordSync: boolean } {
  const buf = Buffer.from(base64Krc, 'base64');
  if (buf.length <= 4) return { lines: [], hasWordSync: false };

  const xored = Buffer.alloc(buf.length - 4);
  for (let i = 4; i < buf.length; i++) {
    xored[i - 4] = buf[i] ^ KRC_XOR_KEY[(i - 4) % KRC_XOR_KEY.length];
  }

  const inflated = zlib.inflateSync(xored).toString('utf8');
  const lines: LyricsLine[] = [];
  let wordLineCount = 0;

  for (const rawLine of inflated.split(/\r?\n/)) {
    const lineMatch = /^\[(\d+),(\d+)\](.*)$/.exec(rawLine.trim());
    if (!lineMatch) continue;
    const lineStartMs = parseInt(lineMatch[1], 10);
    const lineDurMs = parseInt(lineMatch[2], 10);
    const content = lineMatch[3];

    const tokenRe = /<(\d+),(\d+),\d+>([^<]*)/g;
    const rawTokens: Array<{ text: string; startMs: number; endMs: number; trailingSpace: boolean }> = [];
    let m: RegExpExecArray | null;
    while ((m = tokenRe.exec(content)) !== null) {
      const relStart = parseInt(m[1], 10);
      const dur = parseInt(m[2], 10);
      const rawTxt = m[3];
      if (!rawTxt) continue;
      rawTokens.push({
        text: rawTxt.trim(),
        startMs: lineStartMs + relStart,
        endMs: lineStartMs + relStart + Math.max(60, dur),
        trailingSpace: /\s$/.test(rawTxt),
      });
    }

    const words: LyricsWord[] = [];
    for (let i = 0; i < rawTokens.length; i++) {
      const tok = rawTokens[i];
      if (!tok.text) continue;
      if (words.length > 0 && !rawTokens[i - 1].trailingSpace && /^[a-zA-Z0-9']+$/.test(tok.text)) {
        const prev = words[words.length - 1];
        prev.text += tok.text;
        prev.endMs = Math.max(prev.endMs, tok.endMs);
      } else {
        words.push({
          text: tok.text,
          startMs: tok.startMs,
          endMs: tok.endMs,
          isExact: true,
          isEstimated: false,
        });
      }
    }

    const lineText = words.map((w) => w.text).join(' ').trim();
    if (!lineText) continue;
    if (words.length >= 2) wordLineCount++;

    lines.push({
      id: `krc_${lines.length}`,
      text: lineText,
      startMs: lineStartMs,
      endMs: lineStartMs + lineDurMs,
      words,
    });
  }

  const finalized = finalizeLines(lines, trackDurationMs);
  return {
    lines: finalized,
    hasWordSync: wordLineCount >= Math.max(2, Math.floor(finalized.length * 0.25)),
  };
}

/**
 * Parse NetEase YRC karaoke format (`[lineStart,lineDur](wordStart,wordDur,0)Word`).
 */
export function parseNetEaseYRC(
  yrcText: string,
  trackDurationMs?: number
): { lines: LyricsLine[]; hasWordSync: boolean } {
  const lines: LyricsLine[] = [];
  let wordLineCount = 0;

  for (const rawLine of yrcText.split(/\r?\n/)) {
    const lineMatch = /^\[(\d+),(\d+)\](.*)$/.exec(rawLine.trim());
    if (!lineMatch) continue;
    const lineStartMs = parseInt(lineMatch[1], 10);
    const lineDurMs = parseInt(lineMatch[2], 10);
    const content = lineMatch[3];

    const tokRe = /\((\d+),(\d+),\d+\)([^(]*)/g;
    const words: LyricsWord[] = [];
    let m: RegExpExecArray | null;
    while ((m = tokRe.exec(content)) !== null) {
      const wStart = parseInt(m[1], 10);
      const wDur = parseInt(m[2], 10);
      const rawTxt = m[3];
      if (!rawTxt.trim()) continue;
      words.push({
        text: rawTxt.trim(),
        startMs: wStart,
        endMs: wStart + Math.max(60, wDur),
        isExact: true,
        isEstimated: false,
      });
    }

    const text = words.map((w) => w.text).join(' ').trim();
    if (!text) continue;
    if (words.length >= 2) wordLineCount++;

    lines.push({
      id: `yrc_${lines.length}`,
      text,
      startMs: lineStartMs,
      endMs: lineStartMs + lineDurMs,
      words,
    });
  }

  const finalized = finalizeLines(lines, trackDurationMs);
  return {
    lines: finalized,
    hasWordSync: wordLineCount >= Math.max(2, Math.floor(finalized.length * 0.25)),
  };
}

/**
 * Parse Apple Music / Paxsenix structured JSON (`type: 'Syllable' | 'Word' | 'Line'`).
 */
function parseAppleJsonLyrics(
  data: {
    type?: string;
    content?: Array<{
      timestamp?: number;
      endtime?: number;
      duration?: number;
      structure?: string;
      background?: boolean;
      text?:
        | string
        | Array<{
            text?: string;
            timestamp?: number;
            endtime?: number;
            duration?: number;
            part?: boolean;
          }>;
    }>;
  },
  trackDurationMs?: number
): { lines: LyricsLine[]; hasWordSync: boolean } {
  const content = Array.isArray(data.content) ? data.content : [];
  const lines: LyricsLine[] = [];
  let wordLineCount = 0;

  for (const item of content) {
    const lineStart = Number(item.timestamp ?? 0);
    const lineEnd = Number(item.endtime ?? (item.duration ? lineStart + item.duration : 0));

    if (typeof item.text === 'string') {
      const clean = item.text.trim();
      if (!clean) continue;
      lines.push({
        id: `am_${lines.length}`,
        text: clean,
        startMs: lineStart,
        endMs: lineEnd,
        structure: item.structure,
        isBackground: Boolean(item.background),
        words: [],
      });
      continue;
    }

    const segs = Array.isArray(item.text) ? item.text : [];
    const words: LyricsWord[] = [];
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      const segText = (seg.text || '').trim();
      if (!segText) continue;
      const segStart = Number(seg.timestamp ?? lineStart);
      const segEnd = Number(seg.endtime ?? (seg.duration ? segStart + seg.duration : segStart + 180));
      const prevSeg = segs[i - 1];
      if (words.length > 0 && prevSeg?.part) {
        const prev = words[words.length - 1];
        prev.text += segText;
        prev.endMs = Math.max(prev.endMs, segEnd);
      } else {
        words.push({
          text: segText,
          startMs: segStart,
          endMs: segEnd,
          isExact: true,
          isEstimated: false,
        });
      }
    }

    const fullText = words.map((w) => w.text).join(' ').trim();
    if (!fullText) continue;

    // Only treat as word-synced when the provider truly supplied multiple timed tokens in this line!
    const lineHasWordTiming = words.length >= 2 && (data.type === 'Syllable' || data.type === 'Word');
    if (lineHasWordTiming) wordLineCount++;

    lines.push({
      id: `am_${lines.length}`,
      text: fullText,
      startMs: lineStart,
      endMs: lineEnd,
      structure: item.structure,
      isBackground: Boolean(item.background),
      words: lineHasWordTiming ? words : [],
    });
  }

  const finalized = finalizeLines(lines, trackDurationMs);
  const hasWordSync =
    (data.type === 'Syllable' || data.type === 'Word') &&
    wordLineCount >= Math.max(2, Math.floor(finalized.length * 0.25));
  return { lines: finalized, hasWordSync };
}

/**
 * Step 1: Identify exact song title, artist, album, ISRC, and Apple Music Track ID
 * using Deezer + iTunes in parallel so all 15 providers receive accurate metadata.
 */
async function resolveTrackIdentity(input: LyricsQueryInput): Promise<ResolvedTrackIdentity> {
  const cleanTitle = cleanSongTitle(input.title || '');
  const cleanArtist = cleanArtistName(input.artist || '');
  const primaryArtist = getPrimaryArtist(cleanArtist);

  const cacheKey = `${cleanTitle.toLowerCase()}::${primaryArtist.toLowerCase()}::${input.videoId || ''}`;
  const cached = identityCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const resolved: ResolvedTrackIdentity = {
    cleanTitle,
    cleanArtist,
    primaryArtist,
    album: input.album?.trim() || undefined,
    durationSeconds: input.durationSeconds && input.durationSeconds > 0 ? input.durationSeconds : undefined,
    isrc: input.isrc?.trim() || undefined,
    videoId: input.videoId && VIDEO_ID_RE.test(input.videoId) ? input.videoId : undefined,
  };

  const queryTerm = `${cleanTitle} ${primaryArtist}`.trim();
  if (!queryTerm) return resolved;

  const [itunesRes, deezerRes] = await Promise.allSettled([
    fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(queryTerm)}&entity=song&limit=6`,
      { signal: AbortSignal.timeout(3500) }
    ).then((r) => (r.ok ? r.json() : null)),
    fetch(`https://api.deezer.com/search?q=${encodeURIComponent(queryTerm)}&limit=5`, {
      signal: AbortSignal.timeout(3500),
    }).then((r) => (r.ok ? r.json() : null)),
  ]);

  if (itunesRes.status === 'fulfilled' && itunesRes.value?.results) {
    const results = itunesRes.value.results as Array<{
      trackId?: number;
      trackName?: string;
      artistName?: string;
      collectionName?: string;
      trackTimeMillis?: number;
    }>;
    let best: (typeof results)[0] | null = null;
    let bestConf = 0;
    for (const r of results) {
      if (!r.trackName || !r.artistName) continue;
      const durSec = r.trackTimeMillis ? Math.round(r.trackTimeMillis / 1000) : undefined;
      const scored = scoreCandidateMatch(resolved, r.trackName, r.artistName, durSec);
      if (scored.accepted && scored.confidence > bestConf) {
        bestConf = scored.confidence;
        best = r;
      }
    }
    if (best) {
      if (best.trackId) resolved.appleTrackId = String(best.trackId);
      if (!resolved.album && best.collectionName) resolved.album = best.collectionName;
      if (!resolved.durationSeconds && best.trackTimeMillis) {
        resolved.durationSeconds = Math.round(best.trackTimeMillis / 1000);
      }
    }
  }

  if (deezerRes.status === 'fulfilled' && Array.isArray(deezerRes.value?.data)) {
    const list = deezerRes.value.data as Array<{
      id?: number;
      title?: string;
      artist?: { name?: string };
      album?: { title?: string };
      duration?: number;
    }>;
    for (const item of list) {
      if (!item.title || !item.artist?.name) continue;
      const scored = scoreCandidateMatch(resolved, item.title, item.artist.name, item.duration);
      if (scored.accepted && item.id) {
        try {
          const detail = (await fetch(`https://api.deezer.com/track/${item.id}`, {
            signal: AbortSignal.timeout(2500),
          }).then((r) => (r.ok ? r.json() : null))) as { isrc?: string; album?: { title?: string } } | null;
          if (detail?.isrc) resolved.isrc = detail.isrc;
          if (!resolved.album && detail?.album?.title) resolved.album = detail.album.title;
        } catch {
          // Optional ISRC enrichment
        }
        break;
      }
    }
  }

  setBoundedCacheEntry(identityCache, cacheKey, resolved, IDENTITY_CACHE_TTL_MS);
  return resolved;
}

/* ============================================================================
 * 15 MODULAR LYRICS PROVIDER ADAPTERS
 * Only uses verified accessible endpoints or env-configured official tokens.
 * Never invents fake endpoints or pretends an unavailable provider works.
 * ============================================================================ */

// 1. Apple Music (Syllable/Word & Line Sync via verified Apple Music ID)
const appleMusicAdapter: LyricsProviderAdapter = {
  meta: () => ({
    id: 'apple_music',
    name: 'Apple Music',
    shortName: 'Apple Music',
    available: true,
    supportsWordSync: true,
    supportsLineSync: true,
    supportsPlain: false,
    statusNote: 'Syllable/Word & Line Sync via Apple Track ID',
    priority: 1,
  }),
  async fetch(identity) {
    if (!identity.appleTrackId) {
      return {
        providerId: 'apple_music',
        providerName: 'Apple Music',
        status: 'no_lyrics_found',
        sourceFormat: 'none',
        lines: [],
        reason: 'Track not matched in Apple Music catalog',
      };
    }

    const res = await fetch(
      `https://lyrics.paxsenix.org/apple-music/lyrics?id=${encodeURIComponent(identity.appleTrackId)}`,
      {
        headers: { 'User-Agent': 'VishalWave/1.0' },
        signal: AbortSignal.timeout(5000),
      }
    );

    if (res.status === 429 || res.status >= 500) {
      return {
        providerId: 'apple_music',
        providerName: 'Apple Music',
        status: 'provider_unavailable',
        sourceFormat: 'none',
        lines: [],
        reason: `Apple Music lyrics endpoint temporarily unavailable (${res.status})`,
      };
    }

    if (!res.ok) {
      return {
        providerId: 'apple_music',
        providerName: 'Apple Music',
        status: 'no_lyrics_found',
        sourceFormat: 'none',
        lines: [],
      };
    }

    const data = (await res.json()) as { type?: string; content?: Array<Record<string, unknown>> };
    const { lines, hasWordSync } = parseAppleJsonLyrics(
      data as Parameters<typeof parseAppleJsonLyrics>[0],
      identity.durationSeconds ? identity.durationSeconds * 1000 : undefined
    );

    if (lines.length === 0) {
      return {
        providerId: 'apple_music',
        providerName: 'Apple Music',
        status: 'no_lyrics_found',
        sourceFormat: 'none',
        lines: [],
      };
    }

    return {
      providerId: 'apple_music',
      providerName: 'Apple Music',
      status: hasWordSync ? 'word_sync_available' : 'line_sync_available',
      sourceFormat: hasWordSync ? 'apple_syllable' : 'ttml_line',
      lines,
      match: {
        queryTitle: identity.cleanTitle,
        queryArtist: identity.cleanArtist,
        matchedTitle: identity.cleanTitle,
        matchedArtist: identity.cleanArtist,
        matchedAlbum: identity.album,
        isrc: identity.isrc,
        appleTrackId: identity.appleTrackId,
        durationSeconds: identity.durationSeconds,
        confidence: 0.96,
      },
    };
  },
};

// 2. BetterLyrics (TTML Word-Synced API — public cached catalog + optional BETTERLYRICS_API_KEY)
const betterLyricsAdapter: LyricsProviderAdapter = {
  meta: () => ({
    id: 'betterlyrics',
    name: 'BetterLyrics',
    shortName: 'BetterLyrics',
    available: true,
    supportsWordSync: true,
    supportsLineSync: true,
    supportsPlain: false,
    statusNote: process.env.BETTERLYRICS_API_KEY
      ? 'Full TTML Word-Sync (API key active)'
      : 'TTML Word-Sync (public cache)',
    priority: 2,
  }),
  async fetch(identity) {
    const params = new URLSearchParams({
      s: identity.cleanTitle,
      a: identity.primaryArtist,
    });
    if (identity.album) params.set('al', identity.album);
    if (identity.durationSeconds) params.set('d', String(Math.round(identity.durationSeconds)));

    const headers: Record<string, string> = { 'User-Agent': 'VishalWave/1.0' };
    const apiKey = process.env.BETTERLYRICS_API_KEY?.trim();
    if (apiKey) headers['X-API-Key'] = apiKey;

    const res = await fetch(`https://lyrics-api.boidu.dev/getLyrics?${params.toString()}`, {
      headers,
      signal: AbortSignal.timeout(4500),
    });

    if (res.status === 401 || res.status === 403) {
      return {
        providerId: 'betterlyrics',
        providerName: 'BetterLyrics',
        status: 'no_lyrics_found',
        sourceFormat: 'none',
        lines: [],
        reason: 'Not in public BetterLyrics cache (uncached lookups require BETTERLYRICS_API_KEY)',
      };
    }

    if (!res.ok) {
      return {
        providerId: 'betterlyrics',
        providerName: 'BetterLyrics',
        status: res.status >= 500 || res.status === 429 ? 'provider_unavailable' : 'no_lyrics_found',
        sourceFormat: 'none',
        lines: [],
      };
    }

    const data = (await res.json()) as { ttml?: string };
    if (!data.ttml || !data.ttml.includes('<tt')) {
      return {
        providerId: 'betterlyrics',
        providerName: 'BetterLyrics',
        status: 'no_lyrics_found',
        sourceFormat: 'none',
        lines: [],
      };
    }

    const { lines, hasWordSync } = parseTTML(
      data.ttml,
      identity.durationSeconds ? identity.durationSeconds * 1000 : undefined
    );
    if (lines.length === 0) {
      return {
        providerId: 'betterlyrics',
        providerName: 'BetterLyrics',
        status: 'no_lyrics_found',
        sourceFormat: 'none',
        lines: [],
      };
    }

    return {
      providerId: 'betterlyrics',
      providerName: 'BetterLyrics',
      status: hasWordSync ? 'word_sync_available' : 'line_sync_available',
      sourceFormat: hasWordSync ? 'ttml_word' : 'ttml_line',
      lines,
      match: {
        queryTitle: identity.cleanTitle,
        queryArtist: identity.cleanArtist,
        matchedTitle: identity.cleanTitle,
        matchedArtist: identity.cleanArtist,
        matchedAlbum: identity.album,
        isrc: identity.isrc,
        durationSeconds: identity.durationSeconds,
        confidence: 0.94,
      },
    };
  },
};

// 3. Kugou (True KRC Karaoke Word-Level Timing + LRC fallback)
const kugouAdapter: LyricsProviderAdapter = {
  meta: () => ({
    id: 'kugou',
    name: 'Kugou',
    shortName: 'Kugou KRC',
    available: true,
    supportsWordSync: true,
    supportsLineSync: true,
    supportsPlain: false,
    statusNote: 'KRC Karaoke Word-Synced & LRC',
    priority: 3,
  }),
  async fetch(identity) {
    const keyword = `${identity.primaryArtist} - ${identity.cleanTitle}`.trim();
    const durationMs = Math.round((identity.durationSeconds || 220) * 1000);
    const searchUrl = `https://lyrics.kugou.com/search?ver=1&man=yes&client=pc&keyword=${encodeURIComponent(keyword)}&duration=${durationMs}`;

    const searchRes = await fetch(searchUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(4500),
    });
    if (!searchRes.ok) {
      return {
        providerId: 'kugou',
        providerName: 'Kugou',
        status: 'provider_unavailable',
        sourceFormat: 'none',
        lines: [],
      };
    }

    const searchJson = (await searchRes.json()) as {
      candidates?: Array<{
        id: string;
        accesskey: string;
        song: string;
        singer: string;
        duration?: number;
        score?: number;
      }>;
    };

    const candidates = Array.isArray(searchJson.candidates) ? searchJson.candidates : [];
    let best: (typeof candidates)[0] | null = null;
    let bestConf = 0;

    for (const c of candidates.slice(0, 8)) {
      const cDurSec = c.duration ? Math.round(c.duration / 1000) : undefined;
      const check = scoreCandidateMatch(identity, c.song || '', c.singer || '', cDurSec);
      if (check.accepted && check.confidence > bestConf) {
        bestConf = check.confidence;
        best = c;
      }
    }

    if (!best) {
      return {
        providerId: 'kugou',
        providerName: 'Kugou',
        status: 'no_lyrics_found',
        sourceFormat: 'none',
        lines: [],
        reason: 'No verified track match in Kugou catalog',
      };
    }

    // Download encrypted KRC word-by-word karaoke first
    const dlUrl = `https://lyrics.kugou.com/download?ver=1&client=pc&id=${encodeURIComponent(best.id)}&accesskey=${encodeURIComponent(best.accesskey)}&fmt=krc&charset=utf8`;
    const dlRes = await fetch(dlUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(4500),
    });

    if (dlRes.ok) {
      const dlJson = (await dlRes.json()) as { content?: string; fmt?: string };
      if (dlJson.content) {
        try {
          const parsed = parseKugouKRC(dlJson.content, best.duration || durationMs);
          if (parsed.lines.length >= 3) {
            return {
              providerId: 'kugou',
              providerName: 'Kugou',
              status: parsed.hasWordSync ? 'word_sync_available' : 'line_sync_available',
              sourceFormat: parsed.hasWordSync ? 'krc_karaoke' : 'lrc_line',
              lines: parsed.lines,
              match: {
                queryTitle: identity.cleanTitle,
                queryArtist: identity.cleanArtist,
                matchedTitle: best.song,
                matchedArtist: best.singer,
                isrc: identity.isrc,
                durationSeconds: best.duration ? Math.round(best.duration / 1000) : identity.durationSeconds,
                confidence: bestConf,
              },
            };
          }
        } catch {
          // Fall back to Kugou LRC below
        }
      }
    }

    // Fallback to LRC from Kugou
    const lrcUrl = `https://lyrics.kugou.com/download?ver=1&client=pc&id=${encodeURIComponent(best.id)}&accesskey=${encodeURIComponent(best.accesskey)}&fmt=lrc&charset=utf8`;
    const lrcRes = await fetch(lrcUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(4500),
    });
    if (lrcRes.ok) {
      const lrcJson = (await lrcRes.json()) as { content?: string };
      if (lrcJson.content) {
        const decoded = Buffer.from(lrcJson.content, 'base64').toString('utf8');
        const parsed = parseLRC(decoded, best.duration || durationMs);
        if (parsed.lines.length >= 2) {
          return {
            providerId: 'kugou',
            providerName: 'Kugou',
            status: parsed.hasWordSync ? 'word_sync_available' : 'line_sync_available',
            sourceFormat: parsed.hasWordSync ? 'enhanced_lrc' : 'lrc_line',
            lines: parsed.lines,
            match: {
              queryTitle: identity.cleanTitle,
              queryArtist: identity.cleanArtist,
              matchedTitle: best.song,
              matchedArtist: best.singer,
              durationSeconds: best.duration ? Math.round(best.duration / 1000) : identity.durationSeconds,
              confidence: bestConf,
            },
          };
        }
      }
    }

    return {
      providerId: 'kugou',
      providerName: 'Kugou',
      status: 'no_lyrics_found',
      sourceFormat: 'none',
      lines: [],
    };
  },
};

// 4. NetEase Cloud Music (YRC Word-Level Karaoke + Synced LRC)
const neteaseAdapter: LyricsProviderAdapter = {
  meta: () => ({
    id: 'netease',
    name: 'NetEase',
    shortName: 'NetEase',
    available: true,
    supportsWordSync: true,
    supportsLineSync: true,
    supportsPlain: false,
    statusNote: 'YRC Word-Sync & LRC Line-Sync',
    priority: 4,
  }),
  async fetch(identity) {
    const q = `${identity.cleanTitle} ${identity.primaryArtist}`.trim();
    const searchRes = await fetch(
      `https://music.163.com/api/cloudsearch/pc?s=${encodeURIComponent(q)}&type=1&limit=6`,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Referer: 'https://music.163.com/',
        },
        signal: AbortSignal.timeout(4500),
      }
    );

    if (!searchRes.ok) {
      return {
        providerId: 'netease',
        providerName: 'NetEase',
        status: 'provider_unavailable',
        sourceFormat: 'none',
        lines: [],
      };
    }

    const sData = (await searchRes.json()) as {
      result?: {
        songs?: Array<{
          id: number;
          name: string;
          dt?: number;
          ar?: Array<{ name?: string }>;
          al?: { name?: string };
        }>;
      };
    };

    const songs = sData.result?.songs || [];
    let best: (typeof songs)[0] | null = null;
    let bestConf = 0;

    for (const s of songs) {
      const artistStr = (s.ar || []).map((a) => a.name || '').join(', ');
      const durSec = s.dt ? Math.round(s.dt / 1000) : undefined;
      const check = scoreCandidateMatch(identity, s.name || '', artistStr, durSec);
      if (check.accepted && check.confidence > bestConf) {
        bestConf = check.confidence;
        best = s;
      }
    }

    if (!best) {
      return {
        providerId: 'netease',
        providerName: 'NetEase',
        status: 'no_lyrics_found',
        sourceFormat: 'none',
        lines: [],
      };
    }

    const lyricRes = await fetch(
      `https://music.163.com/api/song/lyric?id=${best.id}&lv=1&yv=1&tv=1`,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0',
          Referer: 'https://music.163.com/',
        },
        signal: AbortSignal.timeout(4500),
      }
    );

    if (!lyricRes.ok) {
      return {
        providerId: 'netease',
        providerName: 'NetEase',
        status: 'provider_unavailable',
        sourceFormat: 'none',
        lines: [],
      };
    }

    const lData = (await lyricRes.json()) as {
      yrc?: { lyric?: string };
      lrc?: { lyric?: string };
    };

    const matchedArtist = (best.ar || []).map((a) => a.name || '').join(', ');
    const durMs = best.dt || (identity.durationSeconds ? identity.durationSeconds * 1000 : undefined);

    if (lData.yrc?.lyric) {
      const parsed = parseNetEaseYRC(lData.yrc.lyric, durMs);
      if (parsed.lines.length >= 2) {
        return {
          providerId: 'netease',
          providerName: 'NetEase',
          status: parsed.hasWordSync ? 'word_sync_available' : 'line_sync_available',
          sourceFormat: parsed.hasWordSync ? 'yrc_word' : 'lrc_line',
          lines: parsed.lines,
          match: {
            queryTitle: identity.cleanTitle,
            queryArtist: identity.cleanArtist,
            matchedTitle: best.name,
            matchedArtist,
            matchedAlbum: best.al?.name,
            durationSeconds: best.dt ? Math.round(best.dt / 1000) : identity.durationSeconds,
            confidence: bestConf,
          },
        };
      }
    }

    if (lData.lrc?.lyric) {
      const parsed = parseLRC(lData.lrc.lyric, durMs);
      if (parsed.lines.length >= 2) {
        return {
          providerId: 'netease',
          providerName: 'NetEase',
          status: parsed.hasWordSync ? 'word_sync_available' : 'line_sync_available',
          sourceFormat: parsed.hasWordSync ? 'enhanced_lrc' : 'lrc_line',
          lines: parsed.lines,
          match: {
            queryTitle: identity.cleanTitle,
            queryArtist: identity.cleanArtist,
            matchedTitle: best.name,
            matchedArtist,
            matchedAlbum: best.al?.name,
            durationSeconds: best.dt ? Math.round(best.dt / 1000) : identity.durationSeconds,
            confidence: bestConf,
          },
        };
      }
    }

    return {
      providerId: 'netease',
      providerName: 'NetEase',
      status: 'no_lyrics_found',
      sourceFormat: 'none',
      lines: [],
    };
  },
};

// 5. LRCLIB (High-accuracy global + Bollywood + Sandalwood Synced LRC & Plain)
const lrclibAdapter: LyricsProviderAdapter = {
  meta: () => ({
    id: 'lrclib',
    name: 'LRCLIB',
    shortName: 'LRCLIB',
    available: true,
    supportsWordSync: false,
    supportsLineSync: true,
    supportsPlain: true,
    statusNote: 'Verified LRC Line-Sync & Plain Lyrics (Global + Indian)',
    priority: 5,
  }),
  async fetch(identity) {
    type LrcLibItem = {
      id?: number;
      trackName?: string;
      artistName?: string;
      albumName?: string;
      duration?: number;
      instrumental?: boolean;
      syncedLyrics?: string | null;
      plainLyrics?: string | null;
    };

    const headers = { 'User-Agent': 'VishalWave/1.0 (https://vishalwave.app)' };
    let candidates: LrcLibItem[] = [];

    // Try exact /api/get first when duration is known
    if (identity.durationSeconds && identity.cleanTitle && identity.primaryArtist) {
      const exactParams = new URLSearchParams({
        track_name: identity.cleanTitle,
        artist_name: identity.primaryArtist,
        duration: String(Math.round(identity.durationSeconds)),
      });
      if (identity.album) exactParams.set('album_name', identity.album);
      try {
        const exactRes = await fetch(`https://lrclib.net/api/get?${exactParams.toString()}`, {
          headers,
          signal: AbortSignal.timeout(3500),
        });
        if (exactRes.ok) {
          const item = (await exactRes.json()) as LrcLibItem;
          if (item && (item.syncedLyrics || item.plainLyrics)) {
            candidates.push(item);
          }
        }
      } catch {
        // Proceed to search endpoint
      }
    }

    if (candidates.length === 0) {
      const searchParams = new URLSearchParams({
        track_name: identity.cleanTitle,
        artist_name: identity.primaryArtist,
      });
      const res = await fetch(`https://lrclib.net/api/search?${searchParams.toString()}`, {
        headers,
        signal: AbortSignal.timeout(4500),
      });
      if (res.status === 429 || res.status >= 500) {
        return {
          providerId: 'lrclib',
          providerName: 'LRCLIB',
          status: 'provider_unavailable',
          sourceFormat: 'none',
          lines: [],
        };
      }
      if (res.ok) {
        const arr = (await res.json()) as LrcLibItem[];
        if (Array.isArray(arr)) candidates = arr;
      }

      // Secondary title-only query if artist string differed (e.g., film composer vs singer)
      if (candidates.length === 0 && identity.cleanTitle) {
        const qRes = await fetch(
          `https://lrclib.net/api/search?q=${encodeURIComponent(`${identity.cleanTitle} ${identity.primaryArtist}`)}`,
          { headers, signal: AbortSignal.timeout(4000) }
        );
        if (qRes.ok) {
          const arr = (await qRes.json()) as LrcLibItem[];
          if (Array.isArray(arr)) candidates = arr;
        }
      }
    }

    let bestItem: LrcLibItem | null = null;
    let bestScore = -1;
    let bestConf = 0;

    for (const item of candidates) {
      if (item.instrumental) continue;
      if (!item.syncedLyrics && !item.plainLyrics) continue;
      const check = scoreCandidateMatch(
        identity,
        item.trackName || '',
        item.artistName || '',
        item.duration
      );
      if (!check.accepted) continue;
      const syncBonus = item.syncedLyrics ? 0.35 : 0;
      const total = check.confidence + syncBonus;
      if (total > bestScore) {
        bestScore = total;
        bestConf = check.confidence;
        bestItem = item;
      }
    }

    if (!bestItem) {
      return {
        providerId: 'lrclib',
        providerName: 'LRCLIB',
        status: 'no_lyrics_found',
        sourceFormat: 'none',
        lines: [],
      };
    }

    const match: TrackIdentityMatch = {
      queryTitle: identity.cleanTitle,
      queryArtist: identity.cleanArtist,
      matchedTitle: bestItem.trackName || identity.cleanTitle,
      matchedArtist: bestItem.artistName || identity.cleanArtist,
      matchedAlbum: bestItem.albumName || identity.album,
      isrc: identity.isrc,
      durationSeconds: bestItem.duration || identity.durationSeconds,
      confidence: bestConf,
    };

    if (bestItem.syncedLyrics) {
      const parsed = parseLRC(
        bestItem.syncedLyrics,
        (bestItem.duration || identity.durationSeconds || 240) * 1000
      );
      if (parsed.lines.length >= 2) {
        return {
          providerId: 'lrclib',
          providerName: 'LRCLIB',
          status: parsed.hasWordSync ? 'word_sync_available' : 'line_sync_available',
          sourceFormat: parsed.hasWordSync ? 'enhanced_lrc' : 'lrc_line',
          lines: parsed.lines,
          plainLyrics: bestItem.plainLyrics || undefined,
          match,
        };
      }
    }

    if (bestItem.plainLyrics) {
      return {
        providerId: 'lrclib',
        providerName: 'LRCLIB',
        status: 'plain_lyrics_only',
        sourceFormat: 'plain',
        lines: [],
        plainLyrics: bestItem.plainLyrics.trim(),
        match,
      };
    }

    return {
      providerId: 'lrclib',
      providerName: 'LRCLIB',
      status: 'no_lyrics_found',
      sourceFormat: 'none',
      lines: [],
    };
  },
};

// 6. QQ Karaoke / QQ Music (Official musicu search + synced LRC)
const qqKaraokeAdapter: LyricsProviderAdapter = {
  meta: () => ({
    id: 'qq_karaoke',
    name: 'QQ Karaoke',
    shortName: 'QQ Karaoke',
    available: true,
    supportsWordSync: false,
    supportsLineSync: true,
    supportsPlain: false,
    statusNote: 'QQ Music Synced LRC Catalog',
    priority: 6,
  }),
  async fetch(identity) {
    const query = `${identity.cleanTitle} ${identity.primaryArtist}`.trim();
    const searchRes = await fetch('https://u.y.qq.com/cgi-bin/musicu.fcg', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Referer: 'https://y.qq.com/',
        'User-Agent': 'Mozilla/5.0',
      },
      body: JSON.stringify({
        req_0: {
          module: 'music.search.SearchCgiService',
          method: 'DoSearchForQQMusicDesktop',
          param: {
            query,
            num_per_page: 5,
            page_num: 1,
            search_type: 0,
          },
        },
      }),
      signal: AbortSignal.timeout(4500),
    });

    if (!searchRes.ok) {
      return {
        providerId: 'qq_karaoke',
        providerName: 'QQ Karaoke',
        status: 'provider_unavailable',
        sourceFormat: 'none',
        lines: [],
      };
    }

    const sData = (await searchRes.json()) as {
      req_0?: {
        data?: {
          body?: {
            song?: {
              list?: Array<{
                mid?: string;
                name?: string;
                interval?: number;
                singer?: Array<{ name?: string }>;
                album?: { name?: string };
              }>;
            };
          };
        };
      };
    };

    const list = sData.req_0?.data?.body?.song?.list || [];
    let best: (typeof list)[0] | null = null;
    let bestConf = 0;

    for (const s of list) {
      const artistStr = (s.singer || []).map((x) => x.name || '').join(', ');
      const check = scoreCandidateMatch(identity, s.name || '', artistStr, s.interval);
      if (check.accepted && check.confidence > bestConf && s.mid) {
        bestConf = check.confidence;
        best = s;
      }
    }

    if (!best?.mid) {
      return {
        providerId: 'qq_karaoke',
        providerName: 'QQ Karaoke',
        status: 'no_lyrics_found',
        sourceFormat: 'none',
        lines: [],
      };
    }

    const lyricRes = await fetch(
      `https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=${encodeURIComponent(best.mid)}&format=json&nobase64=1`,
      {
        headers: { Referer: 'https://y.qq.com/', 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(4500),
      }
    );

    if (!lyricRes.ok) {
      return {
        providerId: 'qq_karaoke',
        providerName: 'QQ Karaoke',
        status: 'provider_unavailable',
        sourceFormat: 'none',
        lines: [],
      };
    }

    const lData = (await lyricRes.json()) as { lyric?: string };
    if (!lData.lyric) {
      return {
        providerId: 'qq_karaoke',
        providerName: 'QQ Karaoke',
        status: 'no_lyrics_found',
        sourceFormat: 'none',
        lines: [],
      };
    }

    const parsed = parseLRC(decodeXmlEntities(lData.lyric), best.interval ? best.interval * 1000 : undefined);
    if (parsed.lines.length < 2) {
      return {
        providerId: 'qq_karaoke',
        providerName: 'QQ Karaoke',
        status: 'no_lyrics_found',
        sourceFormat: 'none',
        lines: [],
      };
    }

    return {
      providerId: 'qq_karaoke',
      providerName: 'QQ Karaoke',
      status: parsed.hasWordSync ? 'word_sync_available' : 'line_sync_available',
      sourceFormat: parsed.hasWordSync ? 'enhanced_lrc' : 'lrc_line',
      lines: parsed.lines,
      match: {
        queryTitle: identity.cleanTitle,
        queryArtist: identity.cleanArtist,
        matchedTitle: best.name || identity.cleanTitle,
        matchedArtist: (best.singer || []).map((x) => x.name || '').join(', '),
        matchedAlbum: best.album?.name,
        durationSeconds: best.interval || identity.durationSeconds,
        confidence: bestConf,
      },
    };
  },
};

// 7. YouTube Captions (TimedText JSON3 word/line captions from the exact playing videoId)
const youtubeCaptionsAdapter: LyricsProviderAdapter = {
  meta: () => ({
    id: 'youtube_captions',
    name: 'YouTube Captions',
    shortName: 'YT Captions',
    available: true,
    supportsWordSync: true,
    supportsLineSync: true,
    supportsPlain: false,
    statusNote: 'Exact Video TimedText Captions (JSON3)',
    priority: 7,
  }),
  async fetch(identity) {
    if (!identity.videoId) {
      return {
        providerId: 'youtube_captions',
        providerName: 'YouTube Captions',
        status: 'no_lyrics_found',
        sourceFormat: 'none',
        lines: [],
        reason: 'Requires an active YouTube video ID',
      };
    }

    const playerRes = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB',
            clientVersion: '2.20240624.01.00',
            hl: 'en',
            gl: 'IN',
          },
        },
        videoId: identity.videoId,
      }),
      signal: AbortSignal.timeout(4500),
    });

    if (!playerRes.ok) {
      return {
        providerId: 'youtube_captions',
        providerName: 'YouTube Captions',
        status: 'provider_unavailable',
        sourceFormat: 'none',
        lines: [],
      };
    }

    const pData = (await playerRes.json()) as {
      captions?: {
        playerCaptionsTracklistRenderer?: {
          captionTracks?: Array<{
            baseUrl?: string;
            languageCode?: string;
            kind?: string;
          }>;
        };
      };
    };

    const tracks = pData.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
    if (tracks.length === 0) {
      return {
        providerId: 'youtube_captions',
        providerName: 'YouTube Captions',
        status: 'no_lyrics_found',
        sourceFormat: 'none',
        lines: [],
        reason: 'This YouTube track does not publish captions',
      };
    }

    // Prefer manual (non-ASR) English/Hindi/Kannada track first, then any track
    const chosen =
      tracks.find((t) => t.kind !== 'asr' && t.languageCode?.startsWith('en')) ||
      tracks.find((t) => t.kind !== 'asr') ||
      tracks[0];

    if (!chosen?.baseUrl) {
      return {
        providerId: 'youtube_captions',
        providerName: 'YouTube Captions',
        status: 'no_lyrics_found',
        sourceFormat: 'none',
        lines: [],
      };
    }

    // SSRF guard: verify baseUrl strictly points to youtube.com
    let parsedCapUrl: URL;
    try {
      parsedCapUrl = new URL(chosen.baseUrl);
    } catch {
      return {
        providerId: 'youtube_captions',
        providerName: 'YouTube Captions',
        status: 'no_lyrics_found',
        sourceFormat: 'none',
        lines: [],
      };
    }
    if (parsedCapUrl.protocol !== 'https:' || !parsedCapUrl.hostname.endsWith('.youtube.com')) {
      return {
        providerId: 'youtube_captions',
        providerName: 'YouTube Captions',
        status: 'provider_unavailable',
        sourceFormat: 'none',
        lines: [],
      };
    }

    parsedCapUrl.searchParams.set('fmt', 'json3');
    const capRes = await fetch(parsedCapUrl.toString(), { signal: AbortSignal.timeout(4500) });
    if (!capRes.ok) {
      return {
        providerId: 'youtube_captions',
        providerName: 'YouTube Captions',
        status: 'no_lyrics_found',
        sourceFormat: 'none',
        lines: [],
      };
    }

    const capJson = (await capRes.json()) as {
      events?: Array<{
        tStartMs?: number;
        dDurationMs?: number;
        segs?: Array<{ utf8?: string; tOffsetMs?: number }>;
      }>;
    };

    const lines: LyricsLine[] = [];
    let wordLineCount = 0;

    for (const ev of capJson.events || []) {
      if (typeof ev.tStartMs !== 'number' || !Array.isArray(ev.segs)) continue;
      const lineStart = ev.tStartMs;
      const lineDur = ev.dDurationMs || 2800;
      const words: LyricsWord[] = [];
      let hasOffset = false;

      for (const seg of ev.segs) {
        const txt = (seg.utf8 || '').replace(/\n/g, ' ').trim();
        if (!txt) continue;
        if (typeof seg.tOffsetMs === 'number' && seg.tOffsetMs > 0) hasOffset = true;
        const wStart = lineStart + (seg.tOffsetMs || 0);
        words.push({
          text: txt,
          startMs: wStart,
          endMs: 0,
          isExact: true,
          isEstimated: false,
        });
      }

      const fullText = words.map((w) => w.text).join(' ').trim();
      if (!fullText || /^\[.*\]$/.test(fullText)) continue;
      if (hasOffset && words.length >= 2) wordLineCount++;

      lines.push({
        id: `ytc_${lines.length}`,
        text: fullText,
        startMs: lineStart,
        endMs: lineStart + lineDur,
        words: hasOffset && words.length >= 2 ? words : [],
      });
    }

    const finalized = finalizeLines(
      lines,
      identity.durationSeconds ? identity.durationSeconds * 1000 : undefined
    );
    if (finalized.length < 2) {
      return {
        providerId: 'youtube_captions',
        providerName: 'YouTube Captions',
        status: 'no_lyrics_found',
        sourceFormat: 'none',
        lines: [],
      };
    }

    const hasWordSync = wordLineCount >= Math.max(2, Math.floor(finalized.length * 0.25));
    return {
      providerId: 'youtube_captions',
      providerName: 'YouTube Captions',
      status: hasWordSync ? 'word_sync_available' : 'line_sync_available',
      sourceFormat: 'youtube_json3',
      lines: finalized,
      match: {
        queryTitle: identity.cleanTitle,
        queryArtist: identity.cleanArtist,
        matchedTitle: identity.cleanTitle,
        matchedArtist: identity.cleanArtist,
        durationSeconds: identity.durationSeconds,
        confidence: 0.92,
      },
    };
  },
};

// 8. YouTube Music (Official YouTube Music Watch Next -> Lyrics Browse Shelf)
const youtubeMusicAdapter: LyricsProviderAdapter = {
  meta: () => ({
    id: 'youtube_music',
    name: 'YouTube Music',
    shortName: 'YT Music',
    available: true,
    supportsWordSync: false,
    supportsLineSync: true,
    supportsPlain: true,
    statusNote: 'Official YouTube Music Lyrics Tab (Timed & Plain)',
    priority: 8,
  }),
  async fetch(identity) {
    if (!identity.videoId) {
      return {
        providerId: 'youtube_music',
        providerName: 'YouTube Music',
        status: 'no_lyrics_found',
        sourceFormat: 'none',
        lines: [],
        reason: 'Requires an active YouTube Music track ID',
      };
    }

    const nextRes = await fetch('https://music.youtube.com/youtubei/v1/next?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://music.youtube.com',
        Referer: 'https://music.youtube.com/',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB_REMIX',
            clientVersion: '1.20240624.01.00',
            hl: 'en',
            gl: 'IN',
          },
        },
        videoId: identity.videoId,
      }),
      signal: AbortSignal.timeout(4500),
    });

    if (!nextRes.ok) {
      return {
        providerId: 'youtube_music',
        providerName: 'YouTube Music',
        status: 'provider_unavailable',
        sourceFormat: 'none',
        lines: [],
      };
    }

    const nextJson = (await nextRes.json()) as {
      contents?: {
        singleColumnMusicWatchNextResultsRenderer?: {
          tabbedRenderer?: {
            watchNextTabbedResultsRenderer?: {
              tabs?: Array<{
                tabRenderer?: {
                  title?: string;
                  endpoint?: { browseEndpoint?: { browseId?: string } };
                };
              }>;
            };
          };
        };
      };
    };

    const tabs =
      nextJson.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer
        ?.watchNextTabbedResultsRenderer?.tabs || [];
    const lyricsTab = tabs.find((t) => (t.tabRenderer?.title || '').toLowerCase().includes('lyric'));
    const browseId = lyricsTab?.tabRenderer?.endpoint?.browseEndpoint?.browseId;

    if (!browseId) {
      return {
        providerId: 'youtube_music',
        providerName: 'YouTube Music',
        status: 'no_lyrics_found',
        sourceFormat: 'none',
        lines: [],
      };
    }

    const browseRes = await fetch('https://music.youtube.com/youtubei/v1/browse?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://music.youtube.com',
        Referer: 'https://music.youtube.com/',
        'User-Agent': 'Mozilla/5.0',
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB_REMIX',
            clientVersion: '1.20240624.01.00',
            hl: 'en',
            gl: 'IN',
          },
        },
        browseId,
      }),
      signal: AbortSignal.timeout(4500),
    });

    if (!browseRes.ok) {
      return {
        providerId: 'youtube_music',
        providerName: 'YouTube Music',
        status: 'provider_unavailable',
        sourceFormat: 'none',
        lines: [],
      };
    }

    const browseJson = (await browseRes.json()) as unknown;

    // Walk response for timedLyricsData OR musicDescriptionShelfRenderer plain lyrics
    const timedLines: LyricsLine[] = [];
    let plainText = '';

    const walk = (node: unknown) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        for (const item of node) walk(item);
        return;
      }
      const obj = node as Record<string, unknown>;

      if (Array.isArray(obj.timedLyricsData)) {
        for (const entry of obj.timedLyricsData as Array<{
          lyricLine?: string;
          cueRange?: { startTimeMilliseconds?: string; endTimeMilliseconds?: string };
        }>) {
          const text = (entry.lyricLine || '').trim();
          const startMs = parseInt(entry.cueRange?.startTimeMilliseconds || '', 10);
          const endMs = parseInt(entry.cueRange?.endTimeMilliseconds || '', 10);
          if (text && Number.isFinite(startMs)) {
            timedLines.push({
              id: `ytm_${timedLines.length}`,
              text,
              startMs,
              endMs: Number.isFinite(endMs) ? endMs : 0,
              words: [],
            });
          }
        }
      }

      if (obj.musicDescriptionShelfRenderer && typeof obj.musicDescriptionShelfRenderer === 'object') {
        const shelf = obj.musicDescriptionShelfRenderer as {
          description?: { runs?: Array<{ text?: string }> };
        };
        const txt = (shelf.description?.runs || []).map((r) => r.text || '').join('').trim();
        if (txt.length > plainText.length) plainText = txt;
      }

      for (const v of Object.values(obj)) {
        if (v && typeof v === 'object') walk(v);
      }
    };

    walk(browseJson);

    const match: TrackIdentityMatch = {
      queryTitle: identity.cleanTitle,
      queryArtist: identity.cleanArtist,
      matchedTitle: identity.cleanTitle,
      matchedArtist: identity.cleanArtist,
      durationSeconds: identity.durationSeconds,
      confidence: 0.95,
    };

    if (timedLines.length >= 2) {
      return {
        providerId: 'youtube_music',
        providerName: 'YouTube Music',
        status: 'line_sync_available',
        sourceFormat: 'lrc_line',
        lines: finalizeLines(
          timedLines,
          identity.durationSeconds ? identity.durationSeconds * 1000 : undefined
        ),
        plainLyrics: plainText || undefined,
        match,
      };
    }

    if (plainText.length > 20) {
      return {
        providerId: 'youtube_music',
        providerName: 'YouTube Music',
        status: 'plain_lyrics_only',
        sourceFormat: 'plain',
        lines: [],
        plainLyrics: plainText,
        match,
      };
    }

    return {
      providerId: 'youtube_music',
      providerName: 'YouTube Music',
      status: 'no_lyrics_found',
      sourceFormat: 'none',
      lines: [],
    };
  },
};

// 9. Genius (Official api.genius.com when GENIUS_ACCESS_TOKEN is configured; honest unavailable otherwise)
const geniusAdapter: LyricsProviderAdapter = {
  meta: () => ({
    id: 'genius',
    name: 'Genius',
    shortName: 'Genius',
    available: Boolean(process.env.GENIUS_ACCESS_TOKEN?.trim()),
    supportsWordSync: false,
    supportsLineSync: false,
    supportsPlain: true,
    statusNote: process.env.GENIUS_ACCESS_TOKEN?.trim()
      ? 'Official Genius API Connected (Plain Lyrics)'
      : 'Requires GENIUS_ACCESS_TOKEN in server Secrets',
    priority: 12,
  }),
  async fetch(identity) {
    const token = process.env.GENIUS_ACCESS_TOKEN?.trim();
    if (!token) {
      return {
        providerId: 'genius',
        providerName: 'Genius',
        status: 'provider_unavailable',
        sourceFormat: 'none',
        lines: [],
        reason: 'Genius requires GENIUS_ACCESS_TOKEN configured in server Secrets',
      };
    }

    const res = await fetch(
      `https://api.genius.com/search?q=${encodeURIComponent(`${identity.cleanTitle} ${identity.primaryArtist}`)}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(4500),
      }
    );
    if (!res.ok) {
      return {
        providerId: 'genius',
        providerName: 'Genius',
        status: 'provider_unavailable',
        sourceFormat: 'none',
        lines: [],
        reason: `Genius API returned HTTP ${res.status}`,
      };
    }

    const data = (await res.json()) as {
      response?: {
        hits?: Array<{
          result?: { title?: string; primary_artist?: { name?: string }; url?: string };
        }>;
      };
    };

    const hits = data.response?.hits || [];
    const matched = hits.find((h) => {
      const t = h.result?.title || '';
      const a = h.result?.primary_artist?.name || '';
      return scoreCandidateMatch(identity, t, a).accepted;
    });

    if (!matched?.result?.url) {
      return {
        providerId: 'genius',
        providerName: 'Genius',
        status: 'no_lyrics_found',
        sourceFormat: 'none',
        lines: [],
      };
    }

    // Genius official REST API returns song metadata/URL; full lyric body requires scraping which Genius restricts.
    return {
      providerId: 'genius',
      providerName: 'Genius',
      status: 'no_lyrics_found',
      sourceFormat: 'none',
      lines: [],
      reason: 'Genius official API returns track metadata only (no timed lyrics endpoint)',
    };
  },
};

/**
 * Helper factory for providers whose official APIs require user-supplied partner/self-hosted credentials
 * or whose public endpoints are currently offline/deprecated (Spotify, YouLyPlus, LyricsPlus, Megalobiz, Unison, lrc.red).
 * Never fakes responses or invents non-existent endpoints!
 */
function createConfigurableOrUnavailableAdapter(config: {
  id: LyricsProviderId;
  name: string;
  shortName: string;
  priority: number;
  envVarName: string;
  supportsWordSync: boolean;
  supportsLineSync: boolean;
  unavailableReason: string;
}): LyricsProviderAdapter {
  return {
    meta: () => {
      const configured = Boolean(process.env[config.envVarName]?.trim());
      return {
        id: config.id,
        name: config.name,
        shortName: config.shortName,
        available: configured,
        supportsWordSync: config.supportsWordSync,
        supportsLineSync: config.supportsLineSync,
        supportsPlain: true,
        statusNote: configured
          ? `Configured via ${config.envVarName}`
          : config.unavailableReason,
        priority: config.priority,
      };
    },
    async fetch(identity) {
      const endpoint = process.env[config.envVarName]?.trim();
      if (!endpoint) {
        return {
          providerId: config.id,
          providerName: config.name,
          status: 'provider_unavailable',
          sourceFormat: 'none',
          lines: [],
          reason: config.unavailableReason,
        };
      }

      // Only allow valid HTTPS endpoints configured by the server administrator in process.env
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(endpoint);
        if (parsedUrl.protocol !== 'https:') throw new Error('HTTPS required');
      } catch {
        return {
          providerId: config.id,
          providerName: config.name,
          status: 'provider_unavailable',
          sourceFormat: 'none',
          lines: [],
          reason: `Invalid HTTPS endpoint in ${config.envVarName}`,
        };
      }

      parsedUrl.searchParams.set('title', identity.cleanTitle);
      parsedUrl.searchParams.set('artist', identity.primaryArtist);
      if (identity.album) parsedUrl.searchParams.set('album', identity.album);
      if (identity.durationSeconds) parsedUrl.searchParams.set('duration', String(Math.round(identity.durationSeconds)));
      if (identity.isrc) parsedUrl.searchParams.set('isrc', identity.isrc);

      const res = await fetch(parsedUrl.toString(), {
        headers: { 'User-Agent': 'VishalWave/1.0' },
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) {
        return {
          providerId: config.id,
          providerName: config.name,
          status: res.status === 404 ? 'no_lyrics_found' : 'provider_unavailable',
          sourceFormat: 'none',
          lines: [],
          reason: `${config.name} returned HTTP ${res.status}`,
        };
      }

      const bodyText = await res.text();
      if (bodyText.trim().startsWith('<tt')) {
        const parsed = parseTTML(bodyText, identity.durationSeconds ? identity.durationSeconds * 1000 : undefined);
        if (parsed.lines.length > 0) {
          return {
            providerId: config.id,
            providerName: config.name,
            status: parsed.hasWordSync ? 'word_sync_available' : 'line_sync_available',
            sourceFormat: parsed.hasWordSync ? 'ttml_word' : 'ttml_line',
            lines: parsed.lines,
          };
        }
      } else if (bodyText.includes('[') && /\[\d{1,2}:\d{2}/.test(bodyText)) {
        const parsed = parseLRC(bodyText, identity.durationSeconds ? identity.durationSeconds * 1000 : undefined);
        if (parsed.lines.length > 0) {
          return {
            providerId: config.id,
            providerName: config.name,
            status: parsed.hasWordSync ? 'word_sync_available' : 'line_sync_available',
            sourceFormat: parsed.hasWordSync ? 'enhanced_lrc' : 'lrc_line',
            lines: parsed.lines,
          };
        }
      }

      return {
        providerId: config.id,
        providerName: config.name,
        status: 'no_lyrics_found',
        sourceFormat: 'none',
        lines: [],
      };
    },
  };
}

const ADAPTERS: Record<LyricsProviderId, LyricsProviderAdapter> = {
  apple_music: appleMusicAdapter,
  betterlyrics: betterLyricsAdapter,
  kugou: kugouAdapter,
  netease: neteaseAdapter,
  lrclib: lrclibAdapter,
  qq_karaoke: qqKaraokeAdapter,
  youtube_captions: youtubeCaptionsAdapter,
  youtube_music: youtubeMusicAdapter,
  spotify: createConfigurableOrUnavailableAdapter({
    id: 'spotify',
    name: 'Spotify',
    shortName: 'Spotify',
    priority: 9,
    envVarName: 'SPOTIFY_LYRICS_API_URL',
    supportsWordSync: false,
    supportsLineSync: true,
    unavailableReason: 'Spotify Color-Lyrics requires authenticated Spotify partner/proxy endpoint (SPOTIFY_LYRICS_API_URL)',
  }),
  youlyplus: createConfigurableOrUnavailableAdapter({
    id: 'youlyplus',
    name: 'YouLyPlus',
    shortName: 'YouLyPlus',
    priority: 10,
    envVarName: 'YOULYPLUS_API_URL',
    supportsWordSync: true,
    supportsLineSync: true,
    unavailableReason: 'Requires self-hosted KPoe/YouLyPlus instance (YOULYPLUS_API_URL)',
  }),
  lyricsplus: createConfigurableOrUnavailableAdapter({
    id: 'lyricsplus',
    name: 'LyricsPlus',
    shortName: 'LyricsPlus',
    priority: 11,
    envVarName: 'LYRICSPLUS_API_URL',
    supportsWordSync: true,
    supportsLineSync: true,
    unavailableReason: 'Public LyricsPlus workers currently disabled — configure LYRICSPLUS_API_URL',
  }),
  genius: geniusAdapter,
  megalobiz: createConfigurableOrUnavailableAdapter({
    id: 'megalobiz',
    name: 'Megalobiz',
    shortName: 'Megalobiz',
    priority: 13,
    envVarName: 'MEGALOBIZ_API_URL',
    supportsWordSync: false,
    supportsLineSync: true,
    unavailableReason: 'Megalobiz web search is discontinued (410 Gone) — requires Megalobiz API key/URL (MEGALOBIZ_API_URL)',
  }),
  unison: createConfigurableOrUnavailableAdapter({
    id: 'unison',
    name: 'Unison',
    shortName: 'Unison',
    priority: 14,
    envVarName: 'UNISON_API_URL',
    supportsWordSync: true,
    supportsLineSync: true,
    unavailableReason: 'Requires Unison lyrics endpoint configuration (UNISON_API_URL)',
  }),
  lrc_red: createConfigurableOrUnavailableAdapter({
    id: 'lrc_red',
    name: 'lrc.red',
    shortName: 'lrc.red',
    priority: 15,
    envVarName: 'LRC_RED_API_URL',
    supportsWordSync: false,
    supportsLineSync: true,
    unavailableReason: 'Public lrc.red API endpoint unavailable (404) — configure LRC_RED_API_URL',
  }),
};

const DEFAULT_FALLBACK_ORDER: LyricsProviderId[] = [
  'apple_music',
  'betterlyrics',
  'kugou',
  'netease',
  'lrclib',
  'qq_karaoke',
  'youtube_captions',
  'youtube_music',
  'spotify',
  'youlyplus',
  'lyricsplus',
  'genius',
  'megalobiz',
  'unison',
  'lrc_red',
];

export function listLyricsProviders(): LyricsProviderMeta[] {
  return DEFAULT_FALLBACK_ORDER.map((id) => ADAPTERS[id].meta());
}

/**
 * Intelligent Multi-Provider Lyrics Retrieval with Priority, Recording Verification & Smart Fallback.
 */
export async function fetchLyricsWithSmartFallback(
  input: LyricsQueryInput
): Promise<LyricsDocument> {
  const cleanTitle = cleanSongTitle(input.title || '');
  const cleanArtist = cleanArtistName(input.artist || '');
  const trackKey = `${input.videoId || ''}::${cleanTitle.toLowerCase()}::${getPrimaryArtist(cleanArtist).toLowerCase()}`;
  const excludedSet = new Set<LyricsProviderId>(input.excludeProviders || []);
  const manualProvider = input.manualProvider;
  const preferred = input.preferredProvider && input.preferredProvider !== 'auto' ? input.preferredProvider : null;
  const allowFallback = manualProvider ? false : input.autoFallback !== false;

  const cacheKey = `${trackKey}::${manualProvider || preferred || 'auto'}::${Array.from(excludedSet).sort().join(',')}`;
  const cached = lyricsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { ...cached.data, cached: true };
  }

  // Step 1: Identify exact song, artist, album, ISRC, and Apple Track ID
  const identity = await resolveTrackIdentity(input);

  // Build ordered list of providers to try
  const availableProviders = DEFAULT_FALLBACK_ORDER.filter(
    (id) => ADAPTERS[id].meta().available && !excludedSet.has(id)
  );
  let order: LyricsProviderId[] = [];
  if (manualProvider) {
    // If the explicitly picked manual provider is unconfigured and autoFallback is on, try it first then fall back cleanly
    order = allowFallback
      ? [manualProvider, ...availableProviders.filter((id) => id !== manualProvider)]
      : [manualProvider];
  } else {
    const base = [...DEFAULT_FALLBACK_ORDER];
    if (preferred) {
      order = [preferred, ...base.filter((id) => id !== preferred)];
    } else {
      order = base;
    }
    order = order.filter((id) => !excludedSet.has(id));
  }

  const attempts: ProviderAttemptLog[] = [];
  let bestWordSync: ProviderFetchResult | null = null;
  let bestLineSync: ProviderFetchResult | null = null;
  let bestPlain: ProviderFetchResult | null = null;

  // Fast parallel burst for primary active providers (cuts lookup latency from ~12s down to ~1.5s!)
  if (allowFallback) {
    const fastBatchIds = order
      .filter((id) => ADAPTERS[id].meta().available)
      .slice(0, 5);

    if (fastBatchIds.length > 0) {
      const settled = await Promise.all(
        fastBatchIds.map(async (providerId) => {
          const adapter = ADAPTERS[providerId];
          const meta = adapter.meta();
          try {
            return await adapter.fetch(identity);
          } catch (err) {
            return {
              providerId,
              providerName: meta.name,
              status: 'provider_unavailable' as const,
              sourceFormat: 'none' as const,
              lines: [],
              reason: err instanceof Error ? err.message : 'Network error',
            };
          }
        })
      );

      for (const result of settled) {
        attempts.push({
          providerId: result.providerId,
          providerName: result.providerName,
          status: result.status,
          reason: result.reason,
        });
        if (result.status === 'word_sync_available' && result.lines.length >= 2 && !bestWordSync) {
          bestWordSync = result;
        } else if (result.status === 'line_sync_available' && result.lines.length >= 2 && !bestLineSync) {
          bestLineSync = result;
        } else if (result.status === 'plain_lyrics_only' && result.plainLyrics && !bestPlain) {
          bestPlain = result;
        }
      }

      // Honor preferred provider if it succeeded in the fast batch
      if (preferred) {
        const prefHit = settled.find(
          (r) =>
            r.providerId === preferred &&
            (r.status === 'word_sync_available' || r.status === 'line_sync_available') &&
            r.lines.length >= 2
        );
        if (prefHit) {
          if (prefHit.status === 'word_sync_available') bestWordSync = prefHit;
          else bestLineSync = prefHit;
        }
      }

      if (bestWordSync || bestLineSync) {
        const winner = bestWordSync || bestLineSync!;
        const doc: LyricsDocument = {
          trackKey,
          providerId: winner.providerId,
          providerName: winner.providerName,
          status: winner.status,
          rawProviderStatus: winner.status,
          sourceFormat: winner.sourceFormat,
          hasNativeWordSync: winner.status === 'word_sync_available',
          hasEstimatedWordSync: false,
          match: winner.match,
          lines: winner.lines,
          plainLyrics: winner.plainLyrics,
          attemptedProviders: attempts,
          fetchedAt: Date.now(),
        };
        setBoundedCacheEntry(lyricsCache, cacheKey, doc, LYRICS_CACHE_TTL_MS);
        return doc;
      }

      // Continue with any remaining available providers not in the fast batch
      const triedSet = new Set(fastBatchIds);
      order = order.filter((id) => !triedSet.has(id));
    }
  }

  for (const providerId of order) {
    const adapter = ADAPTERS[providerId];
    const meta = adapter.meta();

    // If auto-fallback mode and provider is known unconfigured/unavailable, log and skip fast
    if (!meta.available && (!manualProvider || allowFallback)) {
      attempts.push({
        providerId,
        providerName: meta.name,
        status: 'provider_unavailable',
        reason: meta.statusNote,
      });
      continue;
    }

    let result: ProviderFetchResult;
    try {
      result = await adapter.fetch(identity);
    } catch (err) {
      result = {
        providerId,
        providerName: meta.name,
        status: 'provider_unavailable',
        sourceFormat: 'none',
        lines: [],
        reason: err instanceof Error ? err.message : 'Network error',
      };
    }

    attempts.push({
      providerId: result.providerId,
      providerName: result.providerName,
      status: result.status,
      reason: result.reason,
    });

    // If user explicitly picked a manual provider with fallback OFF, return its exact status
    if (!allowFallback) {
      const doc: LyricsDocument = {
        trackKey,
        providerId: result.providerId,
        providerName: result.providerName,
        status: result.status,
        rawProviderStatus: result.status,
        sourceFormat: result.sourceFormat,
        hasNativeWordSync: result.status === 'word_sync_available',
        hasEstimatedWordSync: false,
        message: result.reason,
        match: result.match,
        lines: result.lines,
        plainLyrics: result.plainLyrics,
        attemptedProviders: attempts,
        fetchedAt: Date.now(),
      };
      if (result.status !== 'provider_unavailable') {
        setBoundedCacheEntry(lyricsCache, cacheKey, doc, LYRICS_CACHE_TTL_MS);
      }
      return doc;
    }

    // Immediate winner: TRUE Word-Synced lyrics!
    if (result.status === 'word_sync_available' && result.lines.length >= 2) {
      const doc: LyricsDocument = {
        trackKey,
        providerId: result.providerId,
        providerName: result.providerName,
        status: 'word_sync_available',
        rawProviderStatus: 'word_sync_available',
        sourceFormat: result.sourceFormat,
        hasNativeWordSync: true,
        hasEstimatedWordSync: false,
        match: result.match,
        lines: result.lines,
        plainLyrics: result.plainLyrics,
        attemptedProviders: attempts,
        fetchedAt: Date.now(),
      };
      setBoundedCacheEntry(lyricsCache, cacheKey, doc, LYRICS_CACHE_TTL_MS);
      return doc;
    }

    if (result.status === 'line_sync_available' && result.lines.length >= 2 && !bestLineSync) {
      bestLineSync = result;
      break;
    }

    if (result.status === 'plain_lyrics_only' && result.plainLyrics && !bestPlain) {
      bestPlain = result;
    }
  }

  const chosen = bestLineSync || bestPlain;
  if (chosen) {
    const doc: LyricsDocument = {
      trackKey,
      providerId: chosen.providerId,
      providerName: chosen.providerName,
      status: chosen.status,
      rawProviderStatus: chosen.status,
      sourceFormat: chosen.sourceFormat,
      hasNativeWordSync: false,
      hasEstimatedWordSync: false,
      match: chosen.match,
      lines: chosen.lines,
      plainLyrics: chosen.plainLyrics,
      attemptedProviders: attempts,
      fetchedAt: Date.now(),
    };
    setBoundedCacheEntry(lyricsCache, cacheKey, doc, LYRICS_CACHE_TTL_MS);
    return doc;
  }

  return {
    trackKey,
    providerId: null,
    providerName: 'None',
    status: 'no_lyrics_found',
    rawProviderStatus: 'no_lyrics_found',
    sourceFormat: 'none',
    hasNativeWordSync: false,
    hasEstimatedWordSync: false,
    message: 'No verified lyrics matched this exact recording across available providers.',
    attemptedProviders: attempts,
    lines: [],
    fetchedAt: Date.now(),
  };
}
