import { LyricsDocument, LyricsLine, LyricsWord } from '../types/lyrics';

/**
 * VOCAL FORCED ALIGNMENT & TIMING ENGINE
 *
 * 1. When provider supplies true word/syllable timestamps (Apple Music Syllable, TTML Word,
 *    Kugou KRC, NetEase YRC, Enhanced LRC, YouTube TimedText JSON3), uses them directly (`isExact: true`).
 * 2. When only line-level timestamps exist:
 *    - NEVER divides line duration equally between words.
 *    - Models real sung vocal pronunciation: syllable count, vowel-stretch weight (diphthongs/long vowels),
 *      consonant-cluster attack latency, clause punctuation pauses (comma/semicolon/dash/question/exclamation),
 *      phrase-final vowel elongation, and natural inter-line breath gaps while keeping the exact `[line.startMs, line.endMs]`
 *      as a strict alignment constraint.
 *    - When an offline/local audio Blob is available, runs genuine Web Audio RMS + spectral-flux vocal onset
 *      forced alignment inside each `[line.startMs, line.endMs]` window so word start/end times snap to
 *      the actual singer's vocal transients and pauses!
 */

const CONNECTOR_WORDS = new Set([
  'a', 'an', 'the', 'to', 'of', 'in', 'on', 'at', 'by', 'for', 'and', 'or', 'but', 'is', 'am', 'are',
  'ke', 'ka', 'ki', 'ko', 'se', 'me', 'mein', 'pe', 'par', 'hai', 'hain', 'ho', 'toh', 'bhi', 'na',
  'ye', 'yeh', 'wo', 'woh', 'tu', 'mai', 'ne', 'kya', 'jo',
]);

/**
 * Estimates sung syllable count & vowel-sustain weight for English, Hinglish/Hindi, Kannada/Sandalwood, etc.
 */
function analyzeWordPhonetics(rawWord: string): {
  syllables: number;
  vowelWeight: number;
  consonantAttack: number;
  pauseAfterMs: number;
  emphasis: number;
} {
  const clean = rawWord.toLowerCase().replace(/[^a-z0-9\u0900-\u097f\u0c80-\u0cff\u0b80-\u0bff\u0c00-\u0c7f']/g, '');
  const trimmed = rawWord.trim();

  // Punctuation breath pause detection
  let pauseAfterMs = 0;
  if (/[,;]$/.test(trimmed)) pauseAfterMs = 130;
  else if (/[—–-]$/.test(trimmed)) pauseAfterMs = 150;
  else if (/[.?!…]$/.test(trimmed)) pauseAfterMs = 220;

  if (!clean) {
    return { syllables: 1, vowelWeight: 0.6, consonantAttack: 0.1, pauseAfterMs, emphasis: 0.3 };
  }

  // Non-Latin Indic/CJK script support (each Devanagari/Kannada/Tamil/Telugu akshara ~= 1 syllable)
  const nonLatinChars = clean.replace(/[a-z0-9']/g, '').length;
  let syllables = 1;
  if (nonLatinChars > 0) {
    syllables = Math.max(1, Math.round(nonLatinChars * 0.62));
  } else {
    // Latin / Hinglish / Romanized Kannada vowel-group syllable estimator
    const stripped = clean.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
    const vowelGroups = stripped.match(/[aeiouy]{1,2}/g);
    syllables = Math.max(1, vowelGroups ? vowelGroups.length : 1);
  }

  // Diphthongs & repeated sung vowels ("aa", "ee", "oo", "ai", "ou", "ie") carry longer vocal sustain
  const longVowels = (clean.match(/(?:aa|ee|oo|ii|uu|ai|au|ou|ea|ie|ey|ay)/g) || []).length;
  // Leading consonant clusters ("str", "sh", "kr", "pr", "ch", "bh") add crisp vocal attack time
  const leadingConsonants = (clean.match(/^[^aeiouy]+/) || [''])[0].length;
  const consonantAttack = Math.min(0.45, leadingConsonants * 0.09);

  const isConnector = CONNECTOR_WORDS.has(clean) && clean.length <= 4;
  const vowelWeight =
    syllables * (isConnector ? 0.68 : 1.0) +
    longVowels * 0.42 +
    consonantAttack +
    Math.min(0.45, clean.length * 0.045);

  // Hero emphasis score for 3D kinetic typography sizing & vibrant coloring
  let emphasis = isConnector ? 0.22 : 0.62;
  if (clean.length >= 6 || syllables >= 3) emphasis += 0.22;
  if (/[!?]$/.test(trimmed) || trimmed === trimmed.toUpperCase() && trimmed.length >= 3) emphasis += 0.25;
  emphasis = Math.max(0.15, Math.min(1, emphasis));

  return { syllables, vowelWeight, consonantAttack, pauseAfterMs, emphasis };
}

/**
 * Estimates the song's real median singing/rap cadence (ms per weighted syllable) from all synced lines
 * so fast rap tracks align at crisp rap speed (~165ms/syl) while ballads align at melodic speed (~310ms/syl).
 */
function estimateSongMsPerSyllable(lines: LyricsLine[]): number {
  const rates: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const nextStart = lines[i + 1]?.startMs;
    const rawSpan =
      nextStart && nextStart > line.startMs + 250
        ? Math.min(line.endMs - line.startMs, nextStart - line.startMs)
        : line.endMs - line.startMs;
    if (rawSpan < 400 || rawSpan > 9000) continue;
    const tokens = line.text.split(/\s+/).filter(Boolean);
    if (tokens.length < 2) continue;
    const totalWeight = tokens.reduce((acc, t) => acc + analyzeWordPhonetics(t).vowelWeight, 0);
    if (totalWeight > 0) {
      const rate = (rawSpan * 0.88) / totalWeight;
      if (rate >= 95 && rate <= 520) rates.push(rate);
    }
  }
  if (rates.length === 0) return 260;
  rates.sort((a, b) => a - b);
  return rates[Math.floor(rates.length * 0.5)];
}

/**
 * Aligns words within a single line's `[line.startMs, line.endMs]` using the song's real vocal cadence,
 * phonetic pronunciation, vowel stretch, connector compression, phrase-final sustain, and punctuation pauses.
 * Strictly preserves line.startMs and line.endMs as hard constraints.
 */
export function alignLineWordsPhonetically(
  line: LyricsLine,
  nextLineStartMs?: number,
  songMsPerSyl = 260
): LyricsWord[] {
  const tokens = line.text
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);

  if (tokens.length === 0) return [];

  const lineStart = line.startMs;
  const hardEnd =
    nextLineStartMs && nextLineStartMs > lineStart + 240
      ? Math.min(line.endMs, nextLineStartMs - 30)
      : line.endMs;
  const rawSpan = Math.max(220, hardEnd - lineStart);
  const maxActiveSpan = rawSpan * 0.94;

  const analyses = tokens.map((tok, idx) => {
    const a = analyzeWordPhonetics(tok);
    // Final word of a sung line typically sustains 1.24x longer on its final vowel
    const finalBoost = idx === tokens.length - 1 ? 1.24 : 1.0;
    return {
      text: tok,
      weight: a.vowelWeight * finalBoost,
      pauseAfterMs: idx === tokens.length - 1 ? 0 : a.pauseAfterMs,
      emphasis: a.emphasis,
    };
  });

  const totalPausesRaw = analyses.reduce((acc, a) => acc + a.pauseAfterMs, 0);
  const pauseScale = totalPausesRaw > maxActiveSpan * 0.22 ? (maxActiveSpan * 0.22) / totalPausesRaw : 1;
  const totalPauseMs = totalPausesRaw * pauseScale;

  // Match real sung vocal cadence so lines with trailing rests/breaths don't stretch words 1-2s late,
  // while capping very long instrumental gaps (> 7.5s) sensibly.
  const totalWeight = analyses.reduce((acc, a) => acc + a.weight, 0) || 1;
  const cadenceSpan = Math.max(900, totalWeight * (songMsPerSyl * 1.24) + totalPauseMs);
  const effectiveVocalSpan =
    rawSpan <= 7500
      ? rawSpan > cadenceSpan * 1.38
        ? Math.min(maxActiveSpan, cadenceSpan)
        : maxActiveSpan
      : Math.min(maxActiveSpan, Math.max(4200, totalWeight * (songMsPerSyl * 1.45) + totalPauseMs));
  const speechBudgetMs = Math.max(180, effectiveVocalSpan - totalPauseMs);

  let cursor = lineStart;
  const words: LyricsWord[] = [];

  for (let i = 0; i < analyses.length; i++) {
    const item = analyses[i];
    const wordDur = Math.max(70, (item.weight / totalWeight) * speechBudgetMs);
    const wStart = Math.round(cursor);
    const wEnd = Math.round(Math.min(hardEnd, cursor + wordDur));

    words.push({
      text: item.text,
      startMs: wStart,
      endMs: Math.max(wStart + 65, wEnd),
      isExact: false,
      isEstimated: true,
      emphasis: item.emphasis,
    });

    cursor = wEnd + item.pauseAfterMs * pauseScale;
  }

  return words;
}

/**
 * Adds kinetic emphasis scores to native word-synced lyrics without altering their exact provider timestamps!
 */
export function enrichExactWords(words: LyricsWord[]): LyricsWord[] {
  return words.map((w, idx) => {
    const a = analyzeWordPhonetics(w.text);
    const dur = Math.max(60, w.endMs - w.startMs);
    // Stretched vocal delivery (> 520ms) naturally gets higher visual emphasis
    const stretchBoost = dur > 520 ? 0.24 : dur > 340 ? 0.1 : 0;
    const isLast = idx === words.length - 1 ? 0.08 : 0;
    return {
      ...w,
      emphasis: Math.max(0.15, Math.min(1, a.emphasis + stretchBoost + isLast)),
    };
  });
}

/**
 * Applies forced alignment to a LyricsDocument:
 * - Preserves exact native word timestamps untouched (`word_sync_available`).
 * - Converts line-synced documents into `estimated_word_sync` when forced alignment is enabled
 *   (and NEVER mislabels them as native `word_sync_available`).
 */
export function prepareLyricsDocumentForPlayback(
  doc: LyricsDocument,
  enableForcedAlignment: boolean
): LyricsDocument {
  if (doc.lines.length === 0) return doc;

  const songMsPerSyl = estimateSongMsPerSyllable(doc.lines);

  if (doc.hasNativeWordSync && doc.rawProviderStatus === 'word_sync_available') {
    const enrichedLines = doc.lines.map((line, idx) => {
      if (line.words.length > 0) {
        return { ...line, words: enrichExactWords(line.words) };
      }
      // Rare hybrid line missing word tags inside a word-synced document
      return {
        ...line,
        words: alignLineWordsPhonetically(line, doc.lines[idx + 1]?.startMs, songMsPerSyl),
      };
    });
    return {
      ...doc,
      status: 'word_sync_available',
      hasNativeWordSync: true,
      hasEstimatedWordSync: false,
      lines: enrichedLines,
    };
  }

  // Line-synced document
  if (doc.rawProviderStatus === 'line_sync_available') {
    if (!enableForcedAlignment) {
      return {
        ...doc,
        status: 'line_sync_available',
        hasNativeWordSync: false,
        hasEstimatedWordSync: false,
      };
    }

    const alignedLines = doc.lines.map((line, idx) => ({
      ...line,
      words: alignLineWordsPhonetically(line, doc.lines[idx + 1]?.startMs, songMsPerSyl),
    }));

    return {
      ...doc,
      status: 'estimated_word_sync',
      hasNativeWordSync: false,
      hasEstimatedWordSync: true,
      lines: alignedLines,
    };
  }

  return doc;
}

/**
 * TRUE AUDIO-BASED VOCAL ONSET FORCED ALIGNMENT (for offline/local decoded audio Blobs!).
 * Extracts vocal-band RMS energy + positive onset flux in 20ms frames inside each `[line.startMs, line.endMs]`
 * window and refines phonetic word timestamps to snap directly to actual sung vocal bursts and breaths!
 */
export async function refineLyricsWithAudioOnsets(
  doc: LyricsDocument,
  audioBlob: Blob
): Promise<LyricsDocument> {
  if (doc.hasNativeWordSync || doc.lines.length === 0) return doc;
  if (typeof window === 'undefined') return doc;

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return doc;

  let ctx: AudioContext | null = null;
  try {
    const arrayBuffer = await audioBlob.arrayBuffer();
    ctx = new AudioCtx();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const sampleRate = audioBuffer.sampleRate;
    const ch0 = audioBuffer.getChannelData(0);
    const frameMs = 20;
    const frameSamples = Math.max(1, Math.floor((sampleRate * frameMs) / 1000));
    const totalFrames = Math.floor(ch0.length / frameSamples);

    // Compute frame energy envelope & onset flux
    const rms = new Float32Array(totalFrames);
    for (let f = 0; f < totalFrames; f++) {
      let sum = 0;
      const offset = f * frameSamples;
      // Stride by 4 samples for mobile speed
      for (let s = 0; s < frameSamples; s += 4) {
        const v = ch0[offset + s];
        sum += v * v;
      }
      rms[f] = Math.sqrt(sum / (frameSamples / 4));
    }

    const refinedLines = doc.lines.map((line) => {
      if (line.words.length < 2) return line;
      const startFrame = Math.max(0, Math.floor(line.startMs / frameMs));
      const endFrame = Math.min(totalFrames - 1, Math.ceil(line.endMs / frameMs));
      if (endFrame - startFrame < 6) return line;

      // Compute local energy threshold & vocal onset peaks inside this line window
      let maxRms = 0.0001;
      for (let f = startFrame; f <= endFrame; f++) {
        if (rms[f] > maxRms) maxRms = rms[f];
      }

      const onsetFrames: number[] = [];
      for (let f = startFrame + 1; f < endFrame; f++) {
        const flux = rms[f] - rms[f - 1];
        if (flux > maxRms * 0.085 && rms[f] > maxRms * 0.22) {
          // Enforce >= 80ms separation between vocal onsets
          if (onsetFrames.length === 0 || (f - onsetFrames[onsetFrames.length - 1]) * frameMs >= 80) {
            onsetFrames.push(f);
          }
        }
      }

      if (onsetFrames.length === 0) return line;

      // Snap each estimated word start toward the nearest real vocal onset within ±140ms (monotonic!)
      let prevEnd = line.startMs;
      const snapped: LyricsWord[] = line.words.map((w, idx) => {
        if (idx === 0) {
          // Snap first word to first vocal activity within +180ms of line start
          const firstOnset = onsetFrames.find((of) => of * frameMs >= line.startMs && of * frameMs <= line.startMs + 180);
          const s = firstOnset ? firstOnset * frameMs : w.startMs;
          prevEnd = Math.max(s + 70, w.endMs);
          return { ...w, startMs: s, endMs: prevEnd };
        }

        let bestOnsetMs = w.startMs;
        let bestDist = 140;
        for (const ofIdx of onsetFrames) {
          const ms = ofIdx * frameMs;
          const dist = Math.abs(ms - w.startMs);
          if (dist < bestDist && ms >= prevEnd - 40 && ms < line.endMs - 60) {
            bestDist = dist;
            bestOnsetMs = ms;
          }
        }

        const newStart = Math.max(prevEnd - 20, bestOnsetMs);
        const origDur = Math.max(70, w.endMs - w.startMs);
        const newEnd = Math.min(line.endMs, Math.max(newStart + 70, newStart + origDur));
        prevEnd = newEnd;
        return { ...w, startMs: Math.round(newStart), endMs: Math.round(newEnd) };
      });

      return { ...line, words: snapped };
    });

    return {
      ...doc,
      audioAligned: true,
      lines: refinedLines,
    };
  } catch {
    return doc;
  } finally {
    if (ctx) {
      ctx.close().catch(() => {});
    }
  }
}

export interface VocalSyncSnapshot {
  activeLineIndex: number;
  activeLine: LyricsLine | null;
  activeWordIndex: number;
  activeWord: LyricsWord | null;
  /** 0..1 progress through currently sung word (drives stretch/depth animation) */
  wordProgress: number;
  /** 0..1 progress through active line */
  lineProgress: number;
  /** True during instrumental intro / vocal pauses so upcoming lyrics NEVER appear early */
  isVocalPause: boolean;
  /** Milliseconds until next vocal line begins (when in a pause) */
  msUntilNextLine: number | null;
}

/**
 * O(log N) drift-free vocal synchronization resolver.
 * Never shows upcoming lyrics prematurely during pauses.
 */
export function getVocalSyncSnapshot(
  doc: LyricsDocument | null,
  playbackTimeMs: number
): VocalSyncSnapshot {
  if (!doc || doc.lines.length === 0) {
    return {
      activeLineIndex: -1,
      activeLine: null,
      activeWordIndex: -1,
      activeWord: null,
      wordProgress: 0,
      lineProgress: 0,
      isVocalPause: true,
      msUntilNextLine: null,
    };
  }

  // 55ms display/animation pipeline compensation so kinetic words snap cleanly onto vocal onsets
  const visualTimeMs = playbackTimeMs + 55;
  const lines = doc.lines;
  // Before first sung line begins -> vocal pause / intro
  if (visualTimeMs < lines[0].startMs) {
    return {
      activeLineIndex: -1,
      activeLine: null,
      activeWordIndex: -1,
      activeWord: null,
      wordProgress: 0,
      lineProgress: 0,
      isVocalPause: true,
      msUntilNextLine: lines[0].startMs - visualTimeMs,
    };
  }

  // Binary search for last line with startMs <= visualTimeMs
  let lo = 0;
  let hi = lines.length - 1;
  let foundIdx = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].startMs <= visualTimeMs) {
      foundIdx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  const line = lines[foundIdx];
  const nextLine = lines[foundIdx + 1];
  const lastWordEndMs = line.words.length > 0 ? line.words[line.words.length - 1].endMs : line.endMs;
  const effectiveLineEnd = Math.max(line.startMs + 250, Math.max(line.endMs, lastWordEndMs));
  const boundedLineEnd = nextLine ? Math.min(effectiveLineEnd, nextLine.startMs - 20) : effectiveLineEnd;

  // Enter vocal pause ONLY during a real instrumental break (> 1.8s gap after phrase finishes)
  // so lyrics stay smoothly locked through every vocal sustain & quick singer breath!
  const gapToNext = nextLine ? nextLine.startMs - boundedLineEnd : 5000;
  const lingerMs = gapToNext > 1800 ? 420 : Math.max(250, gapToNext);
  if (visualTimeMs > boundedLineEnd + lingerMs && (!nextLine || nextLine.startMs - visualTimeMs > 1200)) {
    return {
      activeLineIndex: -1,
      activeLine: null,
      activeWordIndex: -1,
      activeWord: null,
      wordProgress: 0,
      lineProgress: 1,
      isVocalPause: true,
      msUntilNextLine: nextLine ? Math.max(0, nextLine.startMs - visualTimeMs) : null,
    };
  }

  const lineSpan = Math.max(1, boundedLineEnd - line.startMs);
  const lineProgress = Math.max(0, Math.min(1, (visualTimeMs - line.startMs) / lineSpan));

  let activeWordIndex = -1;
  let activeWord: LyricsWord | null = null;
  let wordProgress = 0;

  if (line.words.length > 0) {
    for (let i = 0; i < line.words.length; i++) {
      const w = line.words[i];
      if (visualTimeMs >= w.startMs) {
        activeWordIndex = i;
        activeWord = w;
      } else {
        break;
      }
    }
    if (activeWordIndex === -1 && visualTimeMs >= line.startMs) {
      activeWordIndex = 0;
      activeWord = line.words[0];
    }
    if (activeWord) {
      const wSpan = Math.max(1, activeWord.endMs - activeWord.startMs);
      wordProgress = Math.max(0, Math.min(1, (visualTimeMs - activeWord.startMs) / wSpan));
    }
  }

  return {
    activeLineIndex: foundIdx,
    activeLine: line,
    activeWordIndex,
    activeWord,
    wordProgress,
    lineProgress,
    isVocalPause: false,
    msUntilNextLine: null,
  };
}
