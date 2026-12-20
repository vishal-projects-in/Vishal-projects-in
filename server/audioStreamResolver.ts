import crypto from 'node:crypto';

export interface ResolvedAudioStream {
  token: string;
  upstreamUrl: string;
  contentType: string;
  durationSeconds: number;
  qualityLabel: string;
  bitrateKbps: number;
  provider: string;
  matchedTitle: string;
  matchedArtist: string;
  expiresAt: number;
}

const STREAM_CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_STREAM_CACHE_ENTRIES = 400;

const streamByTrackKey = new Map<string, ResolvedAudioStream>();
const streamByToken = new Map<string, ResolvedAudioStream>();

const ALLOWED_STREAM_HOSTS = [
  'saavncdn.com',
  'jiosaavncdn.com',
  'saavn.com',
];

export function isAllowedStreamUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.endsWith('.local') ||
      /^\d+\.\d+\.\d+\.\d+$/.test(host)
    ) {
      return false;
    }
    return ALLOWED_STREAM_HOSTS.some((d) => host === d || host.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

// ============================================================================
// Pure-JS DES-ECB Decryptor for JioSaavn encrypted_media_url (OpenSSL 3 safe)
// ============================================================================

const DES_IP = [
  58, 50, 42, 34, 26, 18, 10, 2, 60, 52, 44, 36, 28, 20, 12, 4,
  62, 54, 46, 38, 30, 22, 14, 6, 64, 56, 48, 40, 32, 24, 16, 8,
  57, 49, 41, 33, 25, 17, 9, 1, 59, 51, 43, 35, 27, 19, 11, 3,
  61, 53, 45, 37, 29, 21, 13, 5, 63, 55, 47, 39, 31, 23, 15, 7,
];

const DES_FP = [
  40, 8, 48, 16, 56, 24, 64, 32, 39, 7, 47, 15, 55, 23, 63, 31,
  38, 6, 46, 14, 54, 22, 62, 30, 37, 5, 45, 13, 53, 21, 61, 29,
  36, 4, 44, 12, 52, 20, 60, 28, 35, 3, 43, 11, 51, 19, 59, 27,
  34, 2, 42, 10, 50, 18, 58, 26, 33, 1, 41, 9, 49, 17, 57, 25,
];

const DES_E = [
  32, 1, 2, 3, 4, 5, 4, 5, 6, 7, 8, 9,
  8, 9, 10, 11, 12, 13, 12, 13, 14, 15, 16, 17,
  16, 17, 18, 19, 20, 21, 20, 21, 22, 23, 24, 25,
  24, 25, 26, 27, 28, 29, 28, 29, 30, 31, 32, 1,
];

const DES_P = [
  16, 7, 20, 21, 29, 12, 28, 17, 1, 15, 23, 26, 5, 18, 31, 10,
  2, 8, 24, 14, 32, 27, 3, 9, 19, 13, 30, 6, 22, 11, 4, 25,
];

const DES_PC1 = [
  57, 49, 41, 33, 25, 17, 9, 1, 58, 50, 42, 34, 26, 18,
  10, 2, 59, 51, 43, 35, 27, 19, 11, 3, 60, 52, 44, 36,
  63, 55, 47, 39, 31, 23, 15, 7, 62, 54, 46, 38, 30, 22,
  14, 6, 61, 53, 45, 37, 29, 21, 13, 5, 28, 20, 12, 4,
];

const DES_PC2 = [
  14, 17, 11, 24, 1, 5, 3, 28, 15, 6, 21, 10,
  23, 19, 12, 4, 26, 8, 16, 7, 27, 20, 13, 2,
  41, 52, 31, 37, 47, 55, 30, 40, 51, 45, 33, 48,
  44, 49, 39, 56, 34, 53, 46, 42, 50, 36, 29, 32,
];

const DES_SHIFTS = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1];

const DES_SBOX: number[][][] = [
  [
    [14, 4, 13, 1, 2, 15, 11, 8, 3, 10, 6, 12, 5, 9, 0, 7],
    [0, 15, 7, 4, 14, 2, 13, 1, 10, 6, 12, 11, 9, 5, 3, 8],
    [4, 1, 14, 8, 13, 6, 2, 11, 15, 12, 9, 7, 3, 10, 5, 0],
    [15, 12, 8, 2, 4, 9, 1, 7, 5, 11, 3, 14, 10, 0, 6, 13],
  ],
  [
    [15, 1, 8, 14, 6, 11, 3, 4, 9, 7, 2, 13, 12, 0, 5, 10],
    [3, 13, 4, 7, 15, 2, 8, 14, 12, 0, 1, 10, 6, 9, 11, 5],
    [0, 14, 7, 11, 10, 4, 13, 1, 5, 8, 12, 6, 9, 3, 2, 15],
    [13, 8, 10, 1, 3, 15, 4, 2, 11, 6, 7, 12, 0, 5, 14, 9],
  ],
  [
    [10, 0, 9, 14, 6, 3, 15, 5, 1, 13, 12, 7, 11, 4, 2, 8],
    [13, 7, 0, 9, 3, 4, 6, 10, 2, 8, 5, 14, 12, 11, 15, 1],
    [13, 6, 4, 9, 8, 15, 3, 0, 11, 1, 2, 12, 5, 10, 14, 7],
    [1, 10, 13, 0, 6, 9, 8, 7, 4, 15, 14, 3, 11, 5, 2, 12],
  ],
  [
    [7, 13, 14, 3, 0, 6, 9, 10, 1, 2, 8, 5, 11, 12, 4, 15],
    [13, 8, 11, 5, 6, 15, 0, 3, 4, 7, 2, 12, 1, 10, 14, 9],
    [10, 6, 9, 0, 12, 11, 7, 13, 15, 1, 3, 14, 5, 2, 8, 4],
    [3, 15, 0, 6, 10, 1, 13, 8, 9, 4, 5, 11, 12, 7, 2, 14],
  ],
  [
    [2, 12, 4, 1, 7, 10, 11, 6, 8, 5, 3, 15, 13, 0, 14, 9],
    [14, 11, 2, 12, 4, 7, 13, 1, 5, 0, 15, 10, 3, 9, 8, 6],
    [4, 2, 1, 11, 10, 13, 7, 8, 15, 9, 12, 5, 6, 3, 0, 14],
    [11, 8, 12, 7, 1, 14, 2, 13, 6, 15, 0, 9, 10, 4, 5, 3],
  ],
  [
    [12, 1, 10, 15, 9, 2, 6, 8, 0, 13, 3, 4, 14, 7, 5, 11],
    [10, 15, 4, 2, 7, 12, 9, 5, 6, 1, 13, 14, 0, 11, 3, 8],
    [9, 14, 15, 5, 2, 8, 12, 3, 7, 0, 4, 10, 1, 13, 11, 6],
    [4, 3, 2, 12, 9, 5, 15, 10, 11, 14, 1, 7, 6, 0, 8, 13],
  ],
  [
    [4, 11, 2, 14, 15, 0, 8, 13, 3, 12, 9, 7, 5, 10, 6, 1],
    [13, 0, 11, 7, 4, 9, 1, 10, 14, 3, 5, 12, 2, 15, 8, 6],
    [1, 4, 11, 13, 12, 3, 7, 14, 10, 15, 6, 8, 0, 5, 9, 2],
    [6, 11, 13, 8, 1, 4, 10, 7, 9, 5, 0, 15, 14, 2, 3, 12],
  ],
  [
    [13, 2, 8, 4, 6, 15, 11, 1, 10, 9, 3, 14, 5, 0, 12, 7],
    [1, 15, 13, 8, 10, 3, 7, 4, 12, 5, 6, 11, 0, 14, 9, 2],
    [7, 11, 4, 1, 9, 12, 14, 2, 0, 6, 10, 13, 15, 3, 5, 8],
    [2, 1, 14, 7, 4, 10, 8, 13, 15, 12, 9, 0, 3, 5, 6, 11],
  ],
];

function permuteBits(inputBits: number[], table: number[]): number[] {
  const out = new Array<number>(table.length);
  for (let i = 0; i < table.length; i++) {
    out[i] = inputBits[table[i] - 1];
  }
  return out;
}

function bytesToBits(bytes: Uint8Array, offset: number): number[] {
  const bits = new Array<number>(64);
  for (let i = 0; i < 8; i++) {
    const b = bytes[offset + i];
    for (let j = 0; j < 8; j++) {
      bits[i * 8 + j] = (b >> (7 - j)) & 1;
    }
  }
  return bits;
}

function bitsToBytes(bits: number[]): Uint8Array {
  const out = new Uint8Array(bits.length / 8);
  for (let i = 0; i < out.length; i++) {
    let val = 0;
    for (let j = 0; j < 8; j++) {
      val = (val << 1) | bits[i * 8 + j];
    }
    out[i] = val;
  }
  return out;
}

function generateDesSubkeys(keyBytes: Uint8Array): number[][] {
  const keyBits = bytesToBits(keyBytes, 0);
  const pc1 = permuteBits(keyBits, DES_PC1);
  let c = pc1.slice(0, 28);
  let d = pc1.slice(28, 56);
  const subkeys: number[][] = [];

  for (let r = 0; r < 16; r++) {
    const shift = DES_SHIFTS[r];
    c = c.slice(shift).concat(c.slice(0, shift));
    d = d.slice(shift).concat(d.slice(0, shift));
    subkeys.push(permuteBits(c.concat(d), DES_PC2));
  }
  return subkeys;
}

const SAAVN_DES_SUBKEYS = generateDesSubkeys(Buffer.from('38346591', 'utf8'));

function desFeistel(right32: number[], subkey48: number[]): number[] {
  const expanded = permuteBits(right32, DES_E);
  const sboxOut = new Array<number>(32);
  for (let i = 0; i < 8; i++) {
    const b0 = expanded[i * 6] ^ subkey48[i * 6];
    const b1 = expanded[i * 6 + 1] ^ subkey48[i * 6 + 1];
    const b2 = expanded[i * 6 + 2] ^ subkey48[i * 6 + 2];
    const b3 = expanded[i * 6 + 3] ^ subkey48[i * 6 + 3];
    const b4 = expanded[i * 6 + 4] ^ subkey48[i * 6 + 4];
    const b5 = expanded[i * 6 + 5] ^ subkey48[i * 6 + 5];
    const row = (b0 << 1) | b5;
    const col = (b1 << 3) | (b2 << 2) | (b3 << 1) | b4;
    const val = DES_SBOX[i][row][col];
    sboxOut[i * 4] = (val >> 3) & 1;
    sboxOut[i * 4 + 1] = (val >> 2) & 1;
    sboxOut[i * 4 + 2] = (val >> 1) & 1;
    sboxOut[i * 4 + 3] = val & 1;
  }
  return permuteBits(sboxOut, DES_P);
}

export function decryptJioSaavnMediaUrl(encryptedBase64: string): string | null {
  try {
    const raw = Buffer.from(encryptedBase64.trim(), 'base64');
    if (raw.length === 0 || raw.length % 8 !== 0) return null;

    const decrypted = Buffer.alloc(raw.length);
    for (let offset = 0; offset < raw.length; offset += 8) {
      const ip = permuteBits(bytesToBits(raw, offset), DES_IP);
      let left = ip.slice(0, 32);
      let right = ip.slice(32, 64);

      for (let round = 15; round >= 0; round--) {
        const f = desFeistel(right, SAAVN_DES_SUBKEYS[round]);
        const nextRight = new Array<number>(32);
        for (let i = 0; i < 32; i++) {
          nextRight[i] = left[i] ^ f[i];
        }
        left = right;
        right = nextRight;
      }

      const finalBits = permuteBits(right.concat(left), DES_FP);
      const block = bitsToBytes(finalBits);
      decrypted.set(block, offset);
    }

    const padLen = decrypted[decrypted.length - 1];
    if (padLen < 1 || padLen > 8) return null;
    for (let i = decrypted.length - padLen; i < decrypted.length; i++) {
      if (decrypted[i] !== padLen) return null;
    }

    const url = decrypted.subarray(0, decrypted.length - padLen).toString('utf8').trim();
    if (!url.startsWith('https://')) return null;
    return url;
  } catch {
    return null;
  }
}

function cleanQueryTitle(raw: string): string {
  return (raw || '')
    .replace(/[\(\[\{].*?[\)\]\}]/g, ' ')
    .replace(/\|.*$/g, '')
    .replace(
      /\b(?:official|video|audio|song|full|lyrical|lyrics|hd|4k|8k|hq|8d|16d|3d|dolby|atmos|bass\s*boosted|slowed|reverb|topic|feat\.?|ft\.?|from)\b/gi,
      ' '
    )
    .replace(/[^\p{L}\p{N}\s'&-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function collapseDottedAcronyms(input: string): string {
  // Turns "G.O.A.T." -> "GOAT", "A.R. Rahman" -> "AR Rahman", "S.P." -> "SP"
  return input.replace(/\b(?:[a-zA-Z]\.){2,}[a-zA-Z]?/g, (m) => m.replace(/\./g, ''));
}

function normalizeMatchTokens(str: string): string[] {
  const collapsed = collapseDottedAcronyms(cleanQueryTitle(str));
  const raw = collapsed
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  if (raw.length > 0) return raw;
  return collapsed
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 1);
}

function decodeHtmlEntitiesQuick(input: string): string {
  return input
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

const VARIANT_RE =
  /\b(remix|lofi|lo-fi|slowed|reverb|8d|16d|karaoke|instrumental|cover|sped up|speed up|nightcore|unplugged|reprise|hyperpop|ambient|techno|phonk|drill|hardstyle|bootleg|flip|mashup|edit|version|tribute|parody|piano|guitar|violin|flute|saxophone|cello|harp|music box|8-bit|chiptune|noteblock|tutorial|backing|acapella|a cappella|ringtone|bgm|live|concert|acoustic|orchestral|symphonic|cinematic|dj mix|club mix|extended mix|originally performed|originally perfomed|ultra gaming)\b/i;

const ARTIST_VARIANT_RE =
  /\b(karaoke|noteblock|speedicore|nightcore|lofi|lo-fi|8d|ambient|tribute|instrumental|cover|piano|guitar|violin|flute|relaxing|study)\b/i;

const GENERIC_ARTIST_TOKENS = new Set([
  'topic', 'official', 'vevo', 'music', 'video', 'audio', 'records', 'record',
  'india', 'the', 'and', 'ft', 'feat', 'featuring', 'presents', 'entertainment',
  'studio', 'studios', 'channel', 'productions', 'production', 'films', 'film',
  'pictures', 'sound', 'sounds', 'media', 'digital', 'label', 'original',
]);

const COMMON_SURNAME_TOKENS = new Set([
  'singh', 'kumar', 'sharma', 'verma', 'khan', 'kapoor', 'reddy', 'rao', 'nair',
  'iyer', 'patel', 'das', 'roy', 'dev', 'sen', 'raj', 'bose', 'jain', 'gupta',
  'mehta', 'malik', 'gill', 'sandhu', 'sidhu', 'kaur', 'bhat', 'prasad', 'mishra',
  'yadav', 'joshi', 'pandey', 'shukla', 'tiwari', 'ali', 'ahmed', 'mirza', 'shah',
  'sheikh', 'shetty', 'hegde', 'menon', 'pillai', 'varma', 'arora', 'malhotra',
  'bhatia', 'khanna', 'chopra', 'sinha', 'sahu', 'dutta', 'ghosh', 'chatterjee',
  'banerjee', 'mukherjee', 'desai', 'kulkarni', 'patil', 'chavan', 'more', 'naik',
  'kiran', 'arjun', 'rohit', 'rahul', 'amit', 'vijay', 'ajay', 'sanjay', 'ravi',
  'kajal', 'neha', 'pooja', 'priya', 'ananya', 'shruti', 'sai', 'shree', 'sri',
  'dj', 'mc', 'lil', 'big', 'mr', 'ms', 'dr',
]);

function hasStrictArtistMatch(reqArtist: string, candArtist: string): boolean {
  const reqRaw = collapseDottedAcronyms(reqArtist || '')
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\b(?:VEVO|Official)\b/gi, '')
    .trim();
  if (!reqRaw) return true;

  const candNorm = collapseDottedAcronyms(candArtist || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!candNorm) return false;
  const candTokenSet = new Set(candNorm.split(' ').filter(Boolean));
  const candPadded = ` ${candNorm} `;

  // Split multi-artist YouTube credits (e.g. "Jasleen Royal & Arijit Singh") into individual artists
  const reqArtists = reqRaw
    .split(/[,&|;/]+|\s+(?:and|feat\.?|ft\.?|with|x)\s+/i)
    .map((s) =>
      s
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter((s) => s.length >= 2);

  for (const single of reqArtists) {
    const tokens = single
      .split(' ')
      .filter((t) => t.length >= 2 && !GENERIC_ARTIST_TOKENS.has(t));
    if (tokens.length === 0) continue;

    // 1. Full phrase match (e.g., "arijit singh", "imagine dragons", "ed sheeran", "vijay prakash")
    if (candPadded.includes(` ${tokens.join(' ')} `)) {
      return true;
    }

    // 2. For multi-word names, require at least 2 tokens matching (prevents "Arijit Singh" matching "Lipci Singh")
    if (tokens.length >= 2) {
      const matched = tokens.filter((t) => candTokenSet.has(t));
      if (matched.length >= 2) return true;
      continue;
    }

    // 3. Single-word artist (e.g., "Marshmello", "Pritam", "Mithoon", "Anirudh")
    const onlyTok = tokens[0];
    if (
      onlyTok.length >= 4 &&
      !COMMON_SURNAME_TOKENS.has(onlyTok) &&
      candTokenSet.has(onlyTok)
    ) {
      return true;
    }
  }

  return false;
}

function scoreStreamCandidate(params: {
  reqTitle: string;
  reqArtist: string;
  reqDurationSec: number;
  candTitle: string;
  candArtist: string;
  candDurationSec: number;
  candLanguage?: string;
  candMeta?: string;
}): number {
  const {
    reqTitle,
    reqArtist,
    reqDurationSec,
    candTitle,
    candArtist,
    candDurationSec,
    candLanguage = '',
    candMeta = '',
  } = params;
  if (!candTitle || candDurationSec < 60) return -1000;

  const reqHay = `${reqTitle} ${reqArtist}`;
  // Reject covers, edits, ambient/hyperpop/nightcore/karaoke/instrumental/live versions unless explicitly requested
  if (VARIANT_RE.test(candTitle) && !VARIANT_RE.test(reqTitle)) {
    return -500;
  }
  if (candMeta && VARIANT_RE.test(candMeta) && !VARIANT_RE.test(reqTitle)) {
    return -500;
  }
  if (ARTIST_VARIANT_RE.test(candArtist) && !VARIANT_RE.test(reqHay)) {
    return -500;
  }
  if (
    candLanguage.toLowerCase() === 'instrumental' &&
    !/\b(instrumental|bgm|theme|karaoke|piano|guitar|violin|flute|lofi|lo-fi|ambient|soundtrack|score|ost)\b/i.test(reqHay)
  ) {
    return -500;
  }

  const reqTokens = normalizeMatchTokens(reqTitle);
  const candTokenArr = normalizeMatchTokens(candTitle);
  const candTokens = new Set(candTokenArr);
  const normReqExact = collapseDottedAcronyms(cleanQueryTitle(reqTitle)).toLowerCase().replace(/\s+/g, ' ').trim();
  const normCandExact = collapseDottedAcronyms(cleanQueryTitle(candTitle)).toLowerCase().replace(/\s+/g, ' ').trim();

  if (reqTokens.length === 0 || candTokenArr.length === 0) return -200;

  // Forward title recall: all core requested words must appear in candidate title
  let titleHits = 0;
  for (const tok of reqTokens) {
    if (candTokens.has(tok)) {
      titleHits += 1;
    }
  }
  const hitRatio = titleHits / reqTokens.length;
  if (reqTokens.length <= 3 && titleHits < reqTokens.length) return -300;
  if (hitRatio < 0.85) return -300;

  // Backward title precision: prevent "Tum Hi Ho" matching "Tum Hi Ho Bandhu" or "Alone" matching "Alone Again"
  const reqTokenSet = new Set(reqTokens);
  let extraCandTokens = 0;
  for (const cTok of candTokenArr) {
    if (!reqTokenSet.has(cTok)) extraCandTokens += 1;
  }
  const candPrecision = (candTokenArr.length - extraCandTokens) / candTokenArr.length;
  if (reqTokens.length === 1 && extraCandTokens > 0) return -350;
  if (reqTokens.length <= 3 && extraCandTokens > 1) return -350;
  if (candPrecision < 0.7) return -350;

  // Strict artist verification: NEVER substitute a different singer or cover!
  const artistTokens = normalizeMatchTokens(reqArtist).filter(
    (t) => !GENERIC_ARTIST_TOKENS.has(t)
  );
  if (artistTokens.length > 0 && !hasStrictArtistMatch(reqArtist, candArtist)) {
    return -500;
  }

  let score = hitRatio * 100;
  if (normCandExact === normReqExact) {
    score += 55;
  } else {
    score += candPrecision * 30;
  }
  score -= extraCandTokens * 18;

  if (artistTokens.length > 0) {
    score += 55;
  }

  if (reqDurationSec > 60) {
    const diff = Math.abs(candDurationSec - reqDurationSec);
    // Studio audio vs YouTube Topic normally differs by 0-8s; allow up to 22s for MV intros/outros
    if (diff > 22) return -400;
    if (diff <= 5) score += 45;
    else if (diff <= 12) score += 25;
    else score -= diff;
  }

  return score;
}

function makeTrackCacheKey(title: string, artist: string, videoId?: string): string {
  const cleanVid = (videoId || '').trim();
  if (cleanVid) return `vid:${cleanVid}`;
  return `meta:${cleanQueryTitle(title).toLowerCase()}::${cleanQueryTitle(artist).toLowerCase()}`;
}

function storeResolvedStream(trackKey: string, entry: ResolvedAudioStream): void {
  const now = Date.now();
  if (streamByTrackKey.size >= MAX_STREAM_CACHE_ENTRIES) {
    for (const [k, v] of streamByTrackKey.entries()) {
      if (v.expiresAt <= now) {
        streamByTrackKey.delete(k);
        streamByToken.delete(v.token);
      }
    }
    while (streamByTrackKey.size >= MAX_STREAM_CACHE_ENTRIES) {
      const oldestKey = streamByTrackKey.keys().next().value;
      if (!oldestKey) break;
      const old = streamByTrackKey.get(oldestKey);
      streamByTrackKey.delete(oldestKey);
      if (old) streamByToken.delete(old.token);
    }
  }
  streamByTrackKey.set(trackKey, entry);
  streamByToken.set(entry.token, entry);
}

export function getResolvedStreamByToken(token: string): ResolvedAudioStream | null {
  const item = streamByToken.get(token);
  if (!item) return null;
  if (item.expiresAt <= Date.now()) {
    streamByToken.delete(token);
    return null;
  }
  return item;
}

interface SaavnRawSong {
  title?: string;
  song?: string;
  subtitle?: string;
  language?: string;
  more_info?: {
    encrypted_media_url?: string;
    duration?: string | number;
    album?: string;
    '320kbps'?: string | boolean;
    artistMap?: {
      primary_artists?: Array<{ name?: string }>;
      singers?: Array<{ name?: string }>;
      featured_artists?: Array<{ name?: string }>;
    };
  };
  primary_artists?: string;
  singers?: string;
}

async function resolveFromOfficialJioSaavn(
  terms: string[],
  reqTitle: string,
  reqArtist: string,
  reqDurationSec: number,
  preferredBitrate: 160 | 320
): Promise<{
  upstreamUrl: string;
  durationSeconds: number;
  bitrateKbps: number;
  matchedTitle: string;
  matchedArtist: string;
} | null> {
  for (const term of terms) {
    try {
      const params = new URLSearchParams({
        __call: 'search.getResults',
        _format: 'json',
        _marker: '0',
        api_version: '4',
        ctx: 'web6dot0',
        q: term,
        n: '10',
      });
      const res = await fetch(`https://www.jiosaavn.com/api.php?${params.toString()}`, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(4800),
      });
      if (!res.ok) continue;

      const json = (await res.json()) as { results?: SaavnRawSong[] };
      let best: {
        score: number;
        upstreamUrl: string;
        durationSeconds: number;
        bitrateKbps: number;
        matchedTitle: string;
        matchedArtist: string;
      } | null = null;

      for (const item of json.results || []) {
        const enc = item.more_info?.encrypted_media_url;
        if (!enc) continue;
        const baseUrl = decryptJioSaavnMediaUrl(enc);
        if (!baseUrl) continue;

        const dur = Number(item.more_info?.duration || 0);
        const candTitle = decodeHtmlEntitiesQuick(String(item.title || item.song || '').trim());
        const artistList = [
          ...(item.more_info?.artistMap?.primary_artists || []).map((a) => a.name || ''),
          ...(item.more_info?.artistMap?.singers || []).map((a) => a.name || ''),
          ...(item.more_info?.artistMap?.featured_artists || []).map((a) => a.name || ''),
        ].filter(Boolean);
        const candArtist = decodeHtmlEntitiesQuick(
          Array.from(new Set(artistList)).join(', ') ||
            String(item.primary_artists || item.singers || '').trim()
        );
        const candLanguage = String(item.language || '').trim();
        const candMeta = decodeHtmlEntitiesQuick(
          `${item.subtitle || ''} ${item.more_info?.album || ''}`.trim()
        );

        const score = scoreStreamCandidate({
          reqTitle,
          reqArtist,
          reqDurationSec,
          candTitle,
          candArtist,
          candDurationSec: dur,
          candLanguage,
          candMeta,
        });
        if (score < 115) continue;

        const has320 =
          item.more_info?.['320kbps'] === 'true' || item.more_info?.['320kbps'] === true;
        const targetBitrate = preferredBitrate === 320 && has320 ? 320 : 160;
        const tunedUrl = baseUrl.replace(/_(48|96|160|320)\.mp4(\?.*)?$/i, `_${targetBitrate}.mp4$2`);
        if (!isAllowedStreamUrl(tunedUrl)) continue;
        const actualBitrate = /_320\.mp4(\?|$)/i.test(tunedUrl)
          ? 320
          : /_160\.mp4(\?|$)/i.test(tunedUrl)
            ? 160
            : /_96\.mp4(\?|$)/i.test(tunedUrl)
              ? 96
              : targetBitrate;

        if (!best || score > best.score) {
          best = {
            score,
            upstreamUrl: tunedUrl,
            durationSeconds: dur,
            bitrateKbps: actualBitrate,
            matchedTitle: candTitle,
            matchedArtist: candArtist,
          };
        }
      }

      if (best) return best;
    } catch {
      // Try next term or fallback provider
    }
  }
  return null;
}

async function resolveFromSaavnMirror(
  terms: string[],
  reqTitle: string,
  reqArtist: string,
  reqDurationSec: number,
  preferredBitrate: 160 | 320
): Promise<{
  upstreamUrl: string;
  durationSeconds: number;
  bitrateKbps: number;
  matchedTitle: string;
  matchedArtist: string;
} | null> {
  for (const term of terms.slice(0, 2)) {
    try {
      const res = await fetch(
        `https://jiosaavn-api-privatecvc2.vercel.app/search/songs?query=${encodeURIComponent(term)}&limit=5`,
        { signal: AbortSignal.timeout(4800) }
      );
      if (!res.ok) continue;
      const json = (await res.json()) as {
        data?: {
          results?: Array<{
            name?: string;
            duration?: number;
            language?: string;
            label?: string;
            album?: { name?: string };
            primaryArtists?: string;
            artists?: { primary?: Array<{ name?: string }> };
            downloadUrl?: Array<{ quality?: string; url?: string; link?: string }>;
          }>;
        };
      };

      let best: {
        score: number;
        upstreamUrl: string;
        durationSeconds: number;
        bitrateKbps: number;
        matchedTitle: string;
        matchedArtist: string;
      } | null = null;

      for (const item of json.data?.results || []) {
        const dlList = item.downloadUrl || [];
        if (dlList.length === 0) continue;
        const parseKbps = (q?: string) => {
          const m = String(q || '').match(/(\d{2,3})/);
          return m ? Number(m[1]) : 0;
        };
        const sortedDl = [...dlList].sort((a, b) => parseKbps(b.quality) - parseKbps(a.quality));
        const preferredTag = preferredBitrate === 320 ? '320kbps' : '160kbps';
        const picked =
          sortedDl.find((d) => d.quality === preferredTag) ||
          sortedDl.find((d) => parseKbps(d.quality) >= 160) ||
          sortedDl[0];
        const rawUrl = picked?.url || picked?.link;
        if (!rawUrl || !isAllowedStreamUrl(rawUrl)) continue;

        const dur = Number(item.duration || 0);
        const candTitle = decodeHtmlEntitiesQuick(String(item.name || '').trim());
        const candArtist = decodeHtmlEntitiesQuick(
          String(
            item.primaryArtists ||
              item.artists?.primary?.map((a) => a.name).filter(Boolean).join(', ') ||
              ''
          ).trim()
        );

        const candMeta = decodeHtmlEntitiesQuick(String(item.label || item.album?.name || '').trim());
        const score = scoreStreamCandidate({
          reqTitle,
          reqArtist,
          reqDurationSec,
          candTitle,
          candArtist,
          candDurationSec: dur,
          candLanguage: String(item.language || '').trim(),
          candMeta,
        });
        if (score < 115) continue;

        const kbps = parseKbps(picked?.quality) || 160;
        if (!best || score > best.score) {
          best = {
            score,
            upstreamUrl: rawUrl,
            durationSeconds: dur,
            bitrateKbps: kbps,
            matchedTitle: candTitle,
            matchedArtist: candArtist,
          };
        }
      }

      if (best) return best;
    } catch {
      // Ignore mirror error
    }
  }
  return null;
}

export async function resolveFullLengthAudioStream(params: {
  title: string;
  artist: string;
  videoId?: string;
  durationSeconds?: number;
  quality?: string;
}): Promise<ResolvedAudioStream | null> {
  const rawTitle = (params.title || '').trim();
  const rawArtist = (params.artist || '').trim();
  const videoId = (params.videoId || '').trim();
  const reqDurationSec = Number(params.durationSeconds || 0);
  const preferredBitrate: 160 | 320 = params.quality === 'standard' ? 160 : 320;

  if (!rawTitle) return null;

  const trackKey = `${makeTrackCacheKey(rawTitle, rawArtist, videoId)}::${preferredBitrate}`;
  const cached = streamByTrackKey.get(trackKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached;
  }

  const cleanedTitle = collapseDottedAcronyms(cleanQueryTitle(rawTitle) || rawTitle);
  const dashHead = cleanedTitle.split(/\s+[-–—]\s+/)[0]?.trim() || '';
  const shortArtist =
    collapseDottedAcronyms(
      rawArtist
        .split(/[,&|]/)[0]
        ?.replace(/\s*-\s*Topic$/i, '')
        .replace(/\b(?:VEVO|Official)\b/gi, '')
        .trim() || ''
    );

  const terms = Array.from(
    new Set(
      [
        `${cleanedTitle} ${shortArtist}`.trim(),
        cleanedTitle,
        dashHead && shortArtist ? `${dashHead} ${shortArtist}` : '',
        dashHead,
      ].filter((t) => t.length >= 2)
    )
  );

  const match =
    (await resolveFromOfficialJioSaavn(terms, rawTitle, rawArtist, reqDurationSec, preferredBitrate)) ||
    (await resolveFromSaavnMirror(terms, rawTitle, rawArtist, reqDurationSec, preferredBitrate));

  if (!match) return null;

  const token = crypto.randomBytes(12).toString('hex');
  const entry: ResolvedAudioStream = {
    token,
    upstreamUrl: match.upstreamUrl,
    contentType: 'audio/mp4',
    durationSeconds: match.durationSeconds,
    qualityLabel: match.bitrateKbps >= 320 ? '320kbps AAC Studio' : '160kbps AAC HD',
    bitrateKbps: match.bitrateKbps,
    provider: 'jiosaavn_cdn',
    matchedTitle: match.matchedTitle,
    matchedArtist: match.matchedArtist,
    expiresAt: Date.now() + STREAM_CACHE_TTL_MS,
  };

  storeResolvedStream(trackKey, entry);
  return entry;
}
