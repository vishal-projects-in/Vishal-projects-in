import 'dotenv/config';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import cookieParser from 'cookie-parser';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  getResolvedStreamByToken,
  isAllowedStreamUrl,
  resolveFullLengthAudioStream,
} from './server/audioStreamResolver.ts';
import {
  APK_OUTPUT_FILENAME,
  createAndroidProjectZip,
  DEFAULT_DEPLOY_ORIGIN,
  generateSignedApkViaCloudBuilder,
  getApkBuildStatus,
  resolveExistingApkPath,
} from './server/androidExport.ts';
import {
  fetchMornyeExtensionRegistry,
  searchExtensionCatalog,
} from './server/extensionRegistry.ts';
import {
  fetchLyricsWithSmartFallback,
  isValidLyricsProviderId,
  listLyricsProviders,
} from './server/lyricsEngine.ts';
import {
  consumeOAuthState,
  createOAuthState,
  deleteSpotifySession,
  extractPublicSpotifyUrlSeeds,
  fetchSpotifyProfile,
  fetchSpotifyUserLibrary,
  getRedirectUri,
  getSpotifySession,
  getValidSpotifyAccessToken,
  isAllowedRequestOrigin,
  isSpotifyOAuthConfigured,
  renderOAuthCallbackHtml,
  saveSpotifySession,
  SESSION_COOKIE_NAME,
  SPOTIFY_AUTHORIZE_URL,
  SPOTIFY_SCOPES,
  SPOTIFY_TOKEN_URL,
  type SpotifyTrackSeed,
  STATE_COOKIE_NAME,
} from './server/spotifyOAuth.ts';
import type { LyricsProviderId } from './src/types/lyrics.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

export type TrackLanguage =
  | 'sandalwood'
  | 'bollywood'
  | 'tollywood'
  | 'kollywood'
  | 'punjabi'
  | 'english'
  | 'korean'
  | 'global';

export type TrackMood =
  | 'romantic'
  | 'emotional'
  | 'breakup'
  | 'party'
  | 'chill'
  | 'old'
  | 'new'
  | 'general';

export type TrackEra = 'new' | 'old' | 'all';

export interface MusicTrackPayload {
  id: string;
  videoId: string;
  originalVideoId?: string;
  videoVersionId?: string;
  title: string;
  artist: string;
  rawTitle: string;
  thumbnail: string;
  highResThumbnail: string;
  durationSeconds: number;
  durationLabel: string;
  views: number;
  genre?: string;
  language: TrackLanguage;
  mood: TrackMood;
  era: TrackEra;
  mediaType: 'audio' | 'video';
  isTopicAudio?: boolean;
  album?: string;
  publishedText?: string;
  source: 'youtube_api' | 'youtube_search' | 'youtube_music_topic';
}

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const searchCache = new Map<string, CacheEntry<MusicTrackPayload[]>>();
const suggestCache = new Map<string, CacheEntry<string[]>>();
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_SEARCH_CACHE_ENTRIES = 250;
const MAX_SUGGEST_CACHE_ENTRIES = 250;
const MAX_DAILY_CACHE_ENTRIES = 60;
const MAX_ARTIST_PHOTO_CACHE_ENTRIES = 180;

function setBoundedMapEntry<K, V>(
  map: Map<K, V>,
  key: K,
  value: V,
  maxEntries: number,
  isExpired?: (entry: V) => boolean
): void {
  if (map.has(key)) {
    map.delete(key);
  }
  if (map.size >= maxEntries && isExpired) {
    for (const [k, v] of map.entries()) {
      if (isExpired(v)) map.delete(k);
    }
  }
  while (map.size >= maxEntries) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
  map.set(key, value);
}

const VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

const GENRE_QUERIES: Record<string, { popular: string; trending: string }> = {
  all: {
    popular: 'Arijit Singh official video song',
    trending: 'Sanjith Hegde Kannada official video song',
  },
  sandalwood: {
    popular: 'Sonu Nigam Kannada official video song',
    trending: 'Arjun Janya Kannada full video song',
  },
  bollywood: {
    popular: 'Arijit Singh Bollywood official video song',
    trending: 'Vishal Mishra Hindi official video song',
  },
  'hip-hop': {
    popular: 'Kendrick Lamar official audio',
    trending: 'Divine Indian hip hop official video',
  },
  pop: {
    popular: 'The Weeknd official audio',
    trending: 'Bruno Mars official audio',
  },
  rnb: {
    popular: 'SZA official audio',
    trending: 'Frank Ocean official audio',
  },
  electronic: {
    popular: 'Alan Walker official music video',
    trending: 'Calvin Harris official audio',
  },
  lofi: {
    popular: 'Anuv Jain official audio',
    trending: 'Prateek Kuhad official audio',
  },
};

const LANGUAGE_LABELS: Record<TrackLanguage, string> = {
  sandalwood: 'Kannada Sandalwood',
  bollywood: 'Bollywood Hindi',
  tollywood: 'Telugu Tollywood',
  kollywood: 'Tamil Kollywood',
  punjabi: 'Punjabi',
  english: 'English',
  korean: 'Korean',
  global: 'Global',
};

const LANGUAGE_ARTIST_SEEDS: Record<TrackLanguage, string[]> = {
  sandalwood: [
    'Sonu Nigam Kannada official song',
    'Sanjith Hegde Kannada official song',
    'Arjun Janya Kannada video song',
    'Vijay Prakash Kannada movie song',
    'Armaan Malik Kannada song',
    'Shreya Ghoshal Kannada movie song',
    'Charan Raj Kannada official song',
    'Raghu Dixit Kannada song',
  ],
  bollywood: [
    'Arijit Singh official song',
    'Shreya Ghoshal Bollywood official song',
    'Vishal Mishra official song',
    'Atif Aslam Bollywood official song',
    'Jubin Nautiyal official song',
    'Pritam Bollywood official song',
    'Mohit Chauhan Bollywood song',
    'Armaan Malik Hindi official song',
  ],
  tollywood: [
    'Sid Sriram Telugu official song',
    'Anirudh Telugu video song',
    'Devi Sri Prasad Telugu official song',
    'Thaman Telugu official song',
    'Shreya Ghoshal Telugu song',
    'Armaan Malik Telugu song',
  ],
  kollywood: [
    'Anirudh Tamil official song',
    'AR Rahman Tamil official song',
    'Yuvan Shankar Raja Tamil song',
    'Sid Sriram Tamil official song',
    'Harris Jayaraj Tamil song',
    'GV Prakash Tamil official song',
  ],
  punjabi: [
    'Diljit Dosanjh official song',
    'Karan Aujla official song',
    'AP Dhillon official song',
    'Shubh official audio',
    'B Praak official song',
    'Amrinder Gill Punjabi song',
  ],
  english: [
    'The Weeknd official audio',
    'Dua Lipa official audio',
    'Bruno Mars official audio',
    'Coldplay official audio',
    'Billie Eilish official audio',
    'Taylor Swift official audio',
    'Charlie Puth official audio',
    'Post Malone official audio',
    'Shawn Mendes official audio',
    'Maroon 5 official audio',
  ],
  korean: [
    'Jungkook official audio',
    'NewJeans official audio',
    'DPR IAN official audio',
    'Crush Korean official audio',
    'Heize official audio',
  ],
  global: [
    'The Weeknd official audio',
    'Arijit Singh official song',
    'Bruno Mars official audio',
    'Sonu Nigam Kannada official song',
  ],
};

const LANGUAGE_MOOD_SEEDS: Partial<Record<TrackLanguage, Partial<Record<TrackMood, string[]>>>> = {
  sandalwood: {
    romantic: ['Sonu Nigam Kannada romantic song', 'Sanjith Hegde Kannada love song', 'Arjun Janya Kannada romantic melody'],
    emotional: ['Vijay Prakash Kannada emotional song', 'Sanjith Hegde Kannada soulful song', 'Sonu Nigam Kannada sad melody'],
    breakup: ['Arjun Janya Kannada sad song', 'Sonu Nigam Kannada heartbreak song', 'Vijay Prakash Kannada sad video song'],
    old: ['Dr Rajkumar Kannada evergreen song', 'SPB Kannada classic hit song', 'Mano Murthy Kannada melody song'],
    new: ['Kannada new song 2025 official video', 'Kannada latest movie song 2026 official', 'Anand Audio Kannada new song'],
    party: ['Arjun Janya Kannada dance mass song', 'Vijay Prakash Kannada mass song', 'Chandan Shetty Kannada party song'],
    chill: ['Raghu Dixit Kannada acoustic song', 'Charan Raj Kannada melody song', 'Vasuki Vaibhav Kannada song'],
  },
  bollywood: {
    romantic: ['Arijit Singh romantic official song', 'Atif Aslam romantic Hindi song', 'Shreya Ghoshal romantic Bollywood song'],
    emotional: ['Arijit Singh emotional song', 'Vishal Mishra emotional Hindi song', 'Mohit Chauhan soulful Bollywood song'],
    breakup: ['Arijit Singh sad breakup song', 'B Praak Hindi sad song', 'Jubin Nautiyal sad breakup song'],
    old: ['Kishore Kumar evergreen Hindi song', 'Kumar Sanu 90s romantic song', 'Udit Narayan Alka Yagnik 90s song'],
    new: ['T-Series new Hindi song 2025 official', 'Bollywood latest song 2026 official', 'Sony Music India new Hindi song'],
    party: ['Badshah Bollywood party song', 'Yo Yo Honey Singh official song', 'Pritam Bollywood dance party song'],
    chill: ['Anuv Jain official audio', 'Prateek Kuhad official audio', 'Arijit Singh unplugged acoustic song'],
  },
  tollywood: {
    romantic: ['Sid Sriram Telugu love song', 'Armaan Malik Telugu romantic song', 'Shreya Ghoshal Telugu melody song'],
    emotional: ['Sid Sriram Telugu emotional song', 'Anirudh Telugu soulful song', 'MM Keeravani Telugu melody song'],
    breakup: ['Sid Sriram Telugu sad breakup song', 'Devi Sri Prasad Telugu sad song', 'Thaman Telugu emotional breakup song'],
    old: ['SPB Telugu evergreen melody song', 'Ilaiyaraaja Telugu classic song', 'Chitra Telugu old melody song'],
    new: ['Telugu latest movie song 2025 official', 'Aditya Music Telugu new song 2026', 'T-Series Telugu new song'],
    party: ['Devi Sri Prasad Telugu item dance song', 'Thaman Telugu mass dance song', 'Anirudh Telugu mass song'],
    chill: ['Anurag Kulkarni Telugu melody song', 'Hesham Abdul Wahab Telugu song', 'Karthik Telugu soothing song'],
  },
  kollywood: {
    romantic: ['AR Rahman Tamil romantic song', 'Sid Sriram Tamil love song', 'Harris Jayaraj Tamil melody song'],
    emotional: ['Yuvan Shankar Raja Tamil emotional song', 'AR Rahman Tamil soulful song', 'Pradeep Kumar Tamil melody song'],
    breakup: ['Yuvan Shankar Raja Tamil sad breakup song', 'Anirudh Tamil sad soup song', 'Dhanush Tamil breakup song'],
    old: ['Ilaiyaraaja Tamil evergreen song', 'SPB Tamil classic melody song', 'AR Rahman 90s Tamil hit song'],
    new: ['Anirudh Tamil new song 2025 official', 'Sony Music South Tamil new song', 'Think Music Tamil latest song'],
    party: ['Anirudh Tamil mass dance song', 'GV Prakash Tamil kuthu song', 'Yuvan Shankar Raja Tamil dance song'],
    chill: ['Pradeep Kumar Tamil acoustic song', 'Santhosh Narayanan Tamil melody', 'Sean Roldan Tamil song'],
  },
  punjabi: {
    romantic: ['Amrinder Gill Punjabi romantic song', 'Diljit Dosanjh romantic song', 'AP Dhillon romantic audio'],
    emotional: ['B Praak Punjabi emotional song', 'Satinder Sartaaj Punjabi song', 'Harrdy Sandhu emotional song'],
    breakup: ['B Praak Punjabi sad breakup song', 'Akhil Punjabi sad song', 'Jass Manak Punjabi breakup song'],
    old: ['Gurdas Maan Punjabi evergreen song', 'Babbu Maan Punjabi classic song', 'Kuldeep Manak Punjabi song'],
    new: ['Karan Aujla new Punjabi song 2025', 'Diljit Dosanjh latest song 2025', 'Shubh new Punjabi song'],
    party: ['Diljit Dosanjh party dance song', 'Karan Aujla party song', 'Guru Randhawa party song'],
    chill: ['AP Dhillon chill official audio', 'Talwiinder official audio', 'PropheC Punjabi chill song'],
  },
  english: {
    romantic: ['Bruno Mars official audio', 'John Legend official audio', 'Lewis Capaldi official audio'],
    emotional: ['Adele official audio', 'Coldplay official audio', 'Billie Eilish official audio'],
    breakup: ['Olivia Rodrigo official audio', 'Sam Smith official audio', 'Adele breakup official audio'],
    old: ['Michael Jackson official audio', 'Queen official audio', 'Backstreet Boys official audio'],
    new: ['Sabrina Carpenter official audio', 'The Weeknd official audio', 'Benson Boone official audio'],
    party: ['Dua Lipa official audio', 'Calvin Harris official audio', 'David Guetta official audio'],
    chill: ['SZA official audio', 'Frank Ocean official audio', 'Lana Del Rey official audio'],
  },
};

const MOOD_QUERY_PHRASES: Record<TrackMood, string[]> = {
  romantic: ['romantic love song', 'melody love video song'],
  emotional: ['emotional soulful song', 'heart touching song'],
  breakup: ['sad breakup song', 'heartbreak song'],
  party: ['party dance hit song', 'club mass song'],
  chill: ['unplugged acoustic song', 'soothing melody song'],
  old: ['evergreen 90s classic song', 'retro old hit song'],
  new: ['latest 2025 2026 official song', 'new release video song'],
  general: ['official audio song', 'superhit video song'],
};

const SANDALWOOD_KEYWORDS = [
  'kannada', 'sandalwood', 'mungaru male', 'sariyaagi', 'kgf', 'kantara', 'sapta sagaradaache',
  'belageddu', 'kirik party', 'puneeth rajkumar', 'sudeep', 'darshan', 'yash', 'ganesh',
  'rakshit shetty', 'rishab shetty', 'arjun janya', 'vijay prakash', 'sanjith hegde',
  'raghu dixit', 'charan raj', 'ajaneesh loknath', 'mano murthy', 'v harikrishna',
  'anand audio', 'lahari music kannada', 'prk audio', 'd beats', 'paramvah', 'hombale',
  'singara siriye', 'ninnindale', 'anisuthide', 'dwapara', 'krishnam pranaya sakhi',
  'neene modalu', 'banadariyalli', 'geleya', 'gaalipata', 'milana', 'raajakumara',
];

const BOLLYWOOD_KEYWORDS = [
  'hindi', 'bollywood', 'arijit singh', 'shreya ghoshal', 'atif aslam', 'pritam',
  'vishal mishra', 'jubin nautiyal', 'armaan malik', 'kishore kumar', 'lata mangeshkar',
  'kumar sanu', 'udit narayan', 'alka yagnik', 't-series', 'sony music india', 'zee music',
  'yrf', 'saregama', 'tips official', 'kesariya', 'tum hi ho', 'apna bana le', 'chaleya',
  'satranga', 'aashiqui', 'brahmastra', 'animal', 'jawan', 'stree', 'ishq', 'pyaar',
  'dil', 'mohabbat', 'tere', 'mera', 'tu hi', 'channa mereya', 'agar tum saath ho',
];

const TOLLYWOOD_KEYWORDS = [
  'telugu', 'tollywood', 'sid sriram', 'devi sri prasad', 'thaman', 'pushpa', 'rrr',
  'devara', 'kalki', 'aditya music', 'mango music', 'mahesh babu', 'allu arjun', 'prabhas',
];

const KOLLYWOOD_KEYWORDS = [
  'tamil', 'kollywood', 'anirudh', 'ilaiyaraaja', 'yuvan shankar', 'harris jayaraj',
  'gv prakash', 'leo', 'jailer', 'vikram', 'sun tv', 'think music', 'sony music south',
];

const PUNJABI_KEYWORDS = [
  'punjabi', 'diljit dosanjh', 'karan aujla', 'ap dhillon', 'shubh', 'sidhu moose wala',
  'guru randhawa', 'b praak', 'ammy virk', 'speed records',
];

const KOREAN_KEYWORDS = ['korean', 'k-pop', 'kpop', 'bts', 'blackpink', 'newjeans', 'dpr ian', 'crush', 'dean', 'heize'];

const ROMANTIC_KEYWORDS = [
  'romantic', 'love', 'melody', 'ishq', 'pyaar', 'preethi', 'prem', 'mohabbat', 'sanam',
  'tum hi', 'kesariya', 'anisuthide', 'sariyaagi', 'ninnindale', 'belageddu', 'dwapara',
  'sapta sagaradaache', 'perfect', 'die with a smile', 'all of me',
];

const BREAKUP_KEYWORDS = [
  'breakup', 'heartbreak', 'sad', 'bewafa', 'judai', 'channa mereya', 'hamari adhuri',
  'tadap', 'viraha', 'broken', 'crying', 'goodbye', 'someone you loved', 'let her go',
];

const EMOTIONAL_KEYWORDS = [
  'emotional', 'soulful', 'agar tum saath', 'kal ho naa ho', 'kun faya', 'nee sanihake',
  'raajakumara', 'fix you', 'see you again', 'touching',
];

const OLD_KEYWORDS = [
  '90s', '80s', '70s', 'old', 'retro', 'classic', 'evergreen', 'vintage',
  'kishore kumar', 'lata mangeshkar', 'rafi', 'kumar sanu', 'udit narayan',
  'alka yagnik', 'spb', 'dr rajkumar', 'ilaiyaraaja', '199', '198', 'mungaru male',
];

const NEW_KEYWORDS = ['2026', '2025', '2024', 'latest', 'new song', 'new release', 'trending'];

function detectLanguage(text: string, hint?: TrackLanguage): TrackLanguage {
  if (hint && hint !== 'global') return hint;
  const lower = text.toLowerCase();
  if (SANDALWOOD_KEYWORDS.some((k) => lower.includes(k))) return 'sandalwood';
  if (TOLLYWOOD_KEYWORDS.some((k) => lower.includes(k))) return 'tollywood';
  if (KOLLYWOOD_KEYWORDS.some((k) => lower.includes(k))) return 'kollywood';
  if (PUNJABI_KEYWORDS.some((k) => lower.includes(k))) return 'punjabi';
  if (BOLLYWOOD_KEYWORDS.some((k) => lower.includes(k))) return 'bollywood';
  if (KOREAN_KEYWORDS.some((k) => lower.includes(k))) return 'korean';
  return 'english';
}

function detectMood(text: string, hint?: TrackMood): TrackMood {
  if (hint && hint !== 'general') return hint;
  const lower = text.toLowerCase();
  if (BREAKUP_KEYWORDS.some((k) => lower.includes(k))) return 'breakup';
  if (EMOTIONAL_KEYWORDS.some((k) => lower.includes(k))) return 'emotional';
  if (ROMANTIC_KEYWORDS.some((k) => lower.includes(k))) return 'romantic';
  if (lower.includes('lofi') || lower.includes('chill') || lower.includes('acoustic') || lower.includes('unplugged')) return 'chill';
  if (lower.includes('party') || lower.includes('dance') || lower.includes('dj') || lower.includes('club')) return 'party';
  return 'general';
}

function detectEra(text: string, hint?: TrackEra): TrackEra {
  if (hint && hint !== 'all') return hint;
  const lower = text.toLowerCase();
  if (OLD_KEYWORDS.some((k) => lower.includes(k))) return 'old';
  if (NEW_KEYWORDS.some((k) => lower.includes(k))) return 'new';
  return 'all';
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function parseIsoDuration(iso: string): number {
  const match = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return 0;
  return Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0);
}

/**
 * Normalizes a song title to its canonical base words so we NEVER queue duplicate versions
 * of the same song (e.g. "Shape of You (Official Video)" vs "Shape of You [Lyrics]")
 */
function canonicalSongKey(title: string): string {
  return decodeHtmlEntities(title || '')
    .replace(/\b(?:[a-zA-Z]\.){2,}[a-zA-Z]?/g, (m) => m.replace(/\./g, ''))
    .toLowerCase()
    .replace(/[\(\[\{].*?[\)\]\}]/g, ' ')
    .replace(/\b(?:official|video|audio|song|full|lyrical|lyrics|hd|4k|8k|hq|music|mv|remastered|remix|slowed|reverb|8d|16d|3d|360|dolby|atmos|bass|boosted|boost|spatial|surround|cover|live|acoustic|version|feat|ft|prod|topic|from|with|by|the)\b/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const COMPILATION_RE = /\b(jukebox|mashup|medley|nonstop|non-stop|compilation|full album|best of|top \d+|1 hour|10 hours|playlist)\b/i;

function extractMeaningfulTokens(title: string): string[] {
  const key = canonicalSongKey(title);
  if (!key) return [];
  const raw = key.split(/\s+/).filter(Boolean);
  const longTokens = raw.filter((w) => w.length >= 2);
  return longTokens.length > 0 ? longTokens : raw;
}

function isSameSongTitle(titleA: string, titleB: string): boolean {
  const a = canonicalSongKey(titleA);
  const b = canonicalSongKey(titleB);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 5 && b.length >= 5 && (a.includes(b) || b.includes(a))) return true;

  const wordsA = new Set(extractMeaningfulTokens(titleA));
  const wordsB = new Set(extractMeaningfulTokens(titleB));
  if (wordsA.size === 0 || wordsB.size === 0) return false;

  let overlap = 0;
  for (const w of wordsA) {
    if (wordsB.has(w)) overlap++;
  }
  const minSize = Math.min(wordsA.size, wordsB.size);
  if (minSize <= 2) return overlap === minSize;
  return overlap / minSize >= 0.72;
}

/**
 * Strict verification that a YouTube candidate truly represents the requested song
 * (prevents pairing Song A's card/metadata with Song B's videoId!).
 */
function isStrictSongMatch(
  expectedTitle: string,
  expectedArtist: string,
  candidate: Pick<MusicTrackPayload, 'title' | 'rawTitle' | 'artist'>
): boolean {
  const reqRaw = decodeHtmlEntities(expectedTitle || '').trim();
  const candTitle = decodeHtmlEntities(candidate.title || '').trim();
  const candRaw = decodeHtmlEntities(candidate.rawTitle || candidate.title || '').trim();
  if (!reqRaw || (!candTitle && !candRaw)) return false;

  // Reject mashups/jukeboxes/compilations unless the user explicitly asked for one
  if (COMPILATION_RE.test(candRaw) && !COMPILATION_RE.test(reqRaw)) {
    return false;
  }

  const reqTokens = extractMeaningfulTokens(reqRaw);
  const candCombinedKey = canonicalSongKey(`${candTitle} ${candRaw}`);
  if (!candCombinedKey) return false;

  if (reqTokens.length === 0) {
    const fallbackA = reqRaw.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    const fallbackB = `${candTitle} ${candRaw}`.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    return fallbackA.length >= 2 && fallbackB.includes(fallbackA);
  }

  const candTokenSet = new Set(candCombinedKey.split(/\s+/).filter(Boolean));
  let matched = 0;
  for (const tok of reqTokens) {
    if (candTokenSet.has(tok) || (tok.length >= 4 && candCombinedKey.includes(tok))) {
      matched += 1;
    }
  }

  // Require ALL meaningful tokens for 1-2 word titles, and >= 75% for longer titles
  const ratio = matched / reqTokens.length;
  const titleMatches = reqTokens.length <= 2 ? matched === reqTokens.length : ratio >= 0.75;
  if (!titleMatches) return false;

  // Extra guard for very short 1-word titles (e.g. "Payal", "Perfect"): verify artist overlap if artist was supplied
  if (reqTokens.length === 1 && expectedArtist.trim()) {
    const artistTokens = expectedArtist
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3);
    if (artistTokens.length > 0) {
      const candArtistHay = `${candidate.artist || ''} ${candRaw}`.toLowerCase();
      const hasArtistMatch = artistTokens.some((tok) => candArtistHay.includes(tok));
      // Allow exact title match even if cover/remix uploader differs, otherwise require artist match
      const exactTitleMatch = canonicalSongKey(candTitle) === canonicalSongKey(reqRaw);
      if (!hasArtistMatch && !exactTitleMatch) return false;
    }
  }

  return true;
}

const NON_TITLE_DESCRIPTOR_RE =
  /^(?:official\s*)?(?:music\s*)?(?:video|audio|song|full\s*(?:hd\s*|4k\s*|video\s*)?song|video\s*song|lyrical(?:\s*video)?|lyrics?|hd|4k|8k|8d\s*(?:audio|song)?|16d\s*(?:audio|song)?|3d\s*(?:audio|song)?|dolby\s*atmos|bass\s*boosted|slowed\s*(?:\+|&|and)?\s*reverb|lofi|remix|unplugged|acoustic|status|teaser|trailer|promo)$/i;

const PAIRED_TOPIC_VIDEO_IDS: Record<string, string> = {
  KkWryMvsFqk: '89KHpJ0lH4c',
  '89KHpJ0lH4c': 'KkWryMvsFqk',
};

function extractYouTubeVideoId(raw: string): string | null {
  const input = (raw || '').trim();
  if (!input) return null;

  if (/^https?:\/\//i.test(input) || /youtube\.com|youtu\.be/i.test(input)) {
    try {
      const normalized = /^https?:\/\//i.test(input) ? input : `https://${input}`;
      const u = new URL(normalized);
      const host = u.hostname.toLowerCase();
      if (host === 'youtu.be' || host.endsWith('.youtu.be')) {
        const seg = u.pathname.split('/').filter(Boolean)[0] || '';
        if (VIDEO_ID_RE.test(seg)) return seg;
      }
      if (host.includes('youtube.com') || host.includes('youtube-nocookie.com')) {
        const vParam = u.searchParams.get('v');
        if (vParam && VIDEO_ID_RE.test(vParam)) return vParam;
        const parts = u.pathname.split('/').filter(Boolean);
        if (parts.length >= 2 && ['shorts', 'embed', 'live', 'v'].includes(parts[0]) && VIDEO_ID_RE.test(parts[1])) {
          return parts[1];
        }
      }
    } catch {
      // Fall through to regex extraction
    }
    const urlMatch = /(?:youtu\.be\/|v=|\/shorts\/|\/embed\/|\/live\/)([A-Za-z0-9_-]{11})/.exec(input);
    if (urlMatch?.[1] && VIDEO_ID_RE.test(urlMatch[1])) return urlMatch[1];
  }

  // Raw 11-char YouTube ID (requires mixed character classes so ordinary 11-letter words aren't misread as IDs)
  if (
    VIDEO_ID_RE.test(input) &&
    (/[0-9_-]/.test(input) || (/[a-z]/.test(input) && /[A-Z]/.test(input)))
  ) {
    return input;
  }
  return null;
}

function cleanTrackMetadata(rawTitle: string, channelName: string): { title: string; artist: string } {
  const decoded = decodeHtmlEntities(rawTitle).trim();
  const isTopicChannel = /-\s*topic$/i.test(channelName);
  const cleanChannel = decodeHtmlEntities(channelName)
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/VEVO$/i, '')
    .replace(/Official$/i, '')
    .trim();

  const stripped = decoded
    .replace(
      /\s*[\(\[](?:official\s*(?:music\s*|full\s*|lyrical\s*)?(?:video|audio|lyric\s*video|visualizer|hd|4k|song)|full\s*(?:video\s*)?song|lyrical\s*video|lyrics?|audio|hd|4k|hq|music\s*video|visualizer|explicit|clean|remastered\s*\d*)[\)\]]/gi,
      ''
    )
    .replace(/\s*\|\s*(?:official|lyrics|audio|music video|full song|video song|4k|hd).*$/i, '')
    .replace(/\s*[-–—]\s*(?:official\s*)?(?:music\s*)?(?:full\s*)?(?:video\s*song|audio\s*song|lyrical\s*video|lyrics?\s*video|video|audio)(?=\s*\||$)/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // Official YouTube Music "- Topic" titles are already clean track titles (never "Artist - Title")
  if (isTopicChannel) {
    return {
      title: stripped || decoded,
      artist: cleanChannel || 'Unknown Artist',
    };
  }

  const pipeParts = stripped.split(/\s*\|\s*/).map((s) => s.trim()).filter(Boolean);
  if (pipeParts.length >= 2) {
    const cleanHead = pipeParts[0]
      .replace(/\s*[-–—]\s*(?:video\s*song|audio\s*song|full\s*song|lyrical|lyrics?)$/i, '')
      .trim();
    return {
      title: cleanHead || pipeParts[0],
      artist: pipeParts.slice(1, 3).join(', ') || cleanChannel || 'Unknown Artist',
    };
  }

  const dashSplit = stripped.split(/\s+[-–—]\s+/);
  if (dashSplit.length >= 2 && dashSplit[0].length <= 42) {
    const left = dashSplit[0].trim();
    const right = dashSplit.slice(1).join(' - ').trim();
    // Do NOT invert "Song Name - 8D Song" or "Song Name - Video" into artist="Song Name", title="8D Song"!
    if (right.length > 0 && !NON_TITLE_DESCRIPTOR_RE.test(right) && !NON_TITLE_DESCRIPTOR_RE.test(left)) {
      return {
        title: right,
        artist: left || cleanChannel || 'Unknown Artist',
      };
    }
    if (NON_TITLE_DESCRIPTOR_RE.test(right) && left.length > 0) {
      return {
        title: left,
        artist: cleanChannel || 'Unknown Artist',
      };
    }
  }

  return {
    title: stripped || decoded,
    artist: cleanChannel || 'Unknown Artist',
  };
}

function isGoodMusicCandidate(durationSeconds: number, title: string): boolean {
  // Reject livestreams (0s), shorts (<60s), and long mixes/compilations (>11m)
  if (!durationSeconds || durationSeconds < 60 || durationSeconds > 660) {
    return false;
  }
  const lower = title.toLowerCase();
  if (
    lower.includes('#shorts') ||
    lower.includes('jukebox') ||
    lower.includes('nonstop') ||
    lower.includes('full album') ||
    lower.includes('1 hour') ||
    lower.includes('10 hours') ||
    lower.includes('whatsapp status') ||
    lower.includes('status video') ||
    lower.includes('reaction') ||
    lower.includes('making of') ||
    lower.includes('mashup 30 min') ||
    lower.includes('audio jukebox') ||
    lower.includes('billboard top') ||
    lower.includes('top 50') ||
    lower.includes('top 100') ||
    lower.includes('top 20') ||
    lower.includes('playlist') ||
    lower.includes('compilation') ||
    lower.includes('setlist') ||
    lower.includes('best hits mix') ||
    lower.includes('pop hits mix')
  ) {
    return false;
  }
  return true;
}

const VERSION_VARIANT_RE = /\b(remix|cover|lofi|lo-fi|slowed|reverb|8d|16d|karaoke|instrumental|sped up|nightcore|ringtone|teaser|trailer|making|shorts|#shorts|acoustic|unplugged|reprise|dance mix|best part|ukulele|piano|guitar|flute|bgm|arabic version|english version|female version|male version|parody|tribute|live)\b/i;

function parseCompactPlayCount(text: string): number {
  const m = String(text || '')
    .replace(/,/g, '')
    .match(/(\d+(?:\.\d+)?)\s*([kmb])?\s*(?:plays?|views?)?/i);
  if (!m) return 0;
  const num = Number(m[1]);
  if (!Number.isFinite(num) || num <= 0) return 0;
  const suffix = (m[2] || '').toLowerCase();
  if (suffix === 'b') return Math.round(num * 1_000_000_000);
  if (suffix === 'm') return Math.round(num * 1_000_000);
  if (suffix === 'k') return Math.round(num * 1_000);
  return Math.round(num);
}

function collapseSearchText(input: string): string {
  return decodeHtmlEntities(input || '')
    .replace(/\b(?:[a-zA-Z]\.){2,}[a-zA-Z]?/g, (m) => m.replace(/\./g, ''))
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreTrackRelevance(
  track: MusicTrackPayload,
  query: string,
  mode: 'audio' | 'video',
  rankIndex = 0
): number {
  const q = collapseSearchText(query);
  const qCanon = canonicalSongKey(query);
  const tCanon = canonicalSongKey(track.title);
  const tokens = q.split(/\s+/).filter((t) => t.length > 1);
  const titleLower = collapseSearchText(track.title);
  const baseTitleLower = collapseSearchText(
    track.title
      .replace(/\s*\([^)]*(?:from|feat|ft\.|version|soundtrack|motion picture)[^)]*\)/gi, '')
      .replace(/\s*\[[^\]]*\]/g, '')
  );
  const artistLower = collapseSearchText(track.artist);
  const combinedText = `${titleLower} ${artistLower} ${collapseSearchText(track.album || '')}`;
  const rawLower = decodeHtmlEntities(track.rawTitle || '').toLowerCase();

  // Preserve YouTube Music's own Top Result ordering as a strong baseline
  let score = Math.max(0, 50 - rankIndex * 4);

  // Exact / base title matches (treats "Apna Bana Le (From 'Bhediya')" equally with "Apna Bana Le"!)
  const exactTitleMatch =
    (qCanon && tCanon === qCanon) ||
    titleLower === q ||
    baseTitleLower === q;
  if (exactTitleMatch) {
    score += 95;
  } else if (qCanon && tCanon && (tCanon.includes(qCanon) || qCanon.includes(tCanon))) {
    score += 46;
  } else if (titleLower.includes(q) || baseTitleLower.includes(q)) {
    score += 42;
  }
  if (`${artistLower} ${titleLower}`.includes(q) || `${titleLower} ${artistLower}`.includes(q)) {
    score += 36;
  }

  // Full query-token coverage across title + artist + album (fixes "GOAT Diljit" -> Diljit Dosanjh #1!)
  if (tokens.length > 0) {
    let covered = 0;
    let titleHits = 0;
    let artistHits = 0;
    for (const token of tokens) {
      const inTitle = titleLower.includes(token);
      const inArtist = artistLower.includes(token);
      const inAny = inTitle || inArtist || combinedText.includes(token);
      if (inTitle) {
        score += 18;
        titleHits += 1;
      }
      if (inArtist) {
        score += 24;
        artistHits += 1;
      }
      if (inAny) covered += 1;
    }
    const coverage = covered / tokens.length;
    if (coverage === 1) {
      score += 58;
      if (tokens.length >= 2 && titleHits > 0 && artistHits > 0) {
        score += 38;
      }
    } else if (coverage < 0.5) {
      score -= 80;
    } else if (coverage < 1 && tokens.length >= 2) {
      score -= 35;
    }
  }

  if (mode === 'audio') {
    if (track.isTopicAudio || track.source === 'youtube_music_topic') {
      score += 48;
    }
    if (rawLower.includes('provided to youtube') || rawLower.includes('official audio') || artistLower.includes('topic')) {
      score += 18;
    }
    if (/\b(7clouds|lyrics?\s*video|status\s*video|full\s*video\s*song)\b/i.test(`${rawLower} ${artistLower}`)) {
      score -= 22;
    }
  } else {
    const isOfficialLabelVideo = /\b(official\s*music\s*video|official\s*video|full\s*video\s*song|4k\s*video|official\s*4k|video\s*song|vevo|sony\s*music|t-series|zee\s*music|yrf|saregama|aditya\s*music|lahari|anand\s*audio|tips\s*official|think\s*music|sun\s*tv)\b/i.test(
      `${rawLower} ${artistLower}`
    );
    const isLyricOrAudioOnly = /\b(7clouds|lyric(?:s|al)?\s*(?:video)?|audio\s*(?:only|song)?|jukebox|provided\s*to\s*youtube|-\s*topic|karaoke|whatsapp\s*status|status\s*video|cover\s*version)\b/i.test(
      `${rawLower} ${artistLower}`
    );
    if (track.isTopicAudio) score -= 48;
    if (isOfficialLabelVideo) score += 52;
    if (rawLower.includes('4k') || rawLower.includes('hd')) score += 12;
    if (isLyricOrAudioOnly && !/\b(official\s*music\s*video|official\s*video|full\s*video)\b/i.test(rawLower)) {
      score -= 55;
    }
  }

  // Penalize covers, remixes, acoustic/ukulele/live/best-part uploads unless explicitly searched!
  if (VERSION_VARIANT_RE.test(rawLower) && !VERSION_VARIANT_RE.test(q)) {
    score -= 48;
  }
  if (/\b(karaoke|tutorial|piano cover|ukulele|tribute|parody)\b/i.test(`${rawLower} ${artistLower}`) && !/\b(karaoke|tutorial|piano|ukulele)\b/i.test(q)) {
    score -= 55;
  }

  // Real popularity weighting (fixes 186-play cover beating 1.1B-play Arijit Singh original!)
  const plays = Math.max(0, Number(track.views || 0));
  if (plays >= 100_000_000) score += 88;
  else if (plays >= 20_000_000) score += 68;
  else if (plays >= 5_000_000) score += 48;
  else if (plays >= 1_000_000) score += 28;
  else if (plays >= 100_000) score += 10;
  else if (plays > 0 && plays < 10_000) score -= 42;
  else if (plays > 0 && plays < 50_000) score -= 18;

  return score;
}

interface SearchHints {
  genre?: string;
  language?: TrackLanguage;
  mood?: TrackMood;
  era?: TrackEra;
  mediaType?: 'audio' | 'video';
}

let youtubeApiCooldownUntil = 0;

async function searchViaYouTubeApi(
  query: string,
  limit: number,
  hints: SearchHints
): Promise<MusicTrackPayload[] | null> {
  const apiKey = process.env.YOUTUBE_API_KEY?.trim();
  if (!apiKey || Date.now() < youtubeApiCooldownUntil) return null;

  try {
    const searchParams = new URLSearchParams({
      part: 'snippet',
      type: 'video',
      videoCategoryId: '10',
      videoEmbeddable: 'true',
      maxResults: String(Math.min(limit + 8, 25)),
      q: query,
      key: apiKey,
    });

    const searchRes = await fetch(
      `https://www.googleapis.com/youtube/v3/search?${searchParams.toString()}`,
      { signal: AbortSignal.timeout(3500) }
    );
    if (!searchRes.ok) {
      if (
        searchRes.status === 400 ||
        searchRes.status === 401 ||
        searchRes.status === 403 ||
        searchRes.status === 429
      ) {
        // Avoid repeated failed/quota-exceeded round-trips; keep searches responsive
        youtubeApiCooldownUntil = Date.now() + 15 * 60 * 1000;
      }
      return null;
    }

    const searchData = (await searchRes.json()) as {
      items?: Array<{
        id?: { videoId?: string };
        snippet?: {
          title?: string;
          description?: string;
          channelTitle?: string;
          publishedAt?: string;
          thumbnails?: { high?: { url?: string }; medium?: { url?: string } };
        };
      }>;
    };

    const items = (searchData.items || []).filter(
      (item) => item.id?.videoId && VIDEO_ID_RE.test(item.id.videoId)
    );
    if (items.length === 0) return null;

    const videoIds = items.map((item) => item.id!.videoId!).join(',');
    const detailsMap = new Map<string, { durationSeconds: number; views: number; embeddable: boolean }>();
    try {
      const detailsParams = new URLSearchParams({
        part: 'contentDetails,statistics,status',
        id: videoIds,
        key: apiKey,
      });
      const detailsRes = await fetch(
        `https://www.googleapis.com/youtube/v3/videos?${detailsParams.toString()}`,
        { signal: AbortSignal.timeout(4500) }
      );
      if (detailsRes.ok) {
        const detailsData = (await detailsRes.json()) as {
          items?: Array<{
            id?: string;
            contentDetails?: { duration?: string };
            statistics?: { viewCount?: string };
            status?: { embeddable?: boolean };
          }>;
        };
        for (const v of detailsData.items || []) {
          if (v.id) {
            detailsMap.set(v.id, {
              durationSeconds: parseIsoDuration(v.contentDetails?.duration || ''),
              views: Number(v.statistics?.viewCount || 0),
              embeddable: v.status?.embeddable !== false,
            });
          }
        }
      }
    } catch {
      // Proceed with defaults
    }

    const mapped: MusicTrackPayload[] = [];
    for (const item of items) {
      const videoId = item.id!.videoId!;
      const rawTitle = item.snippet?.title || 'Untitled Track';
      const channel = item.snippet?.channelTitle || 'Unknown Artist';
      const detail = detailsMap.get(videoId) || { durationSeconds: 215, views: 0, embeddable: true };

      if (!detail.embeddable || !isGoodMusicCandidate(detail.durationSeconds, rawTitle)) continue;

      const { title, artist } = cleanTrackMetadata(rawTitle, channel);
      const combinedText = `${rawTitle} ${channel} ${query}`;
      const thumbnail =
        item.snippet?.thumbnails?.high?.url ||
        item.snippet?.thumbnails?.medium?.url ||
        `https://i.ytimg.com/vi/${videoId}/hq720.jpg`;

      const desc = item.snippet?.description || '';
      const isTopicChannel = /-\s*topic$/i.test(channel) || /provided to youtube/i.test(desc);
      mapped.push({
        id: videoId,
        videoId,
        title,
        artist,
        rawTitle: decodeHtmlEntities(rawTitle),
        thumbnail,
        highResThumbnail: `https://i.ytimg.com/vi/${videoId}/hq720.jpg`,
        durationSeconds: detail.durationSeconds || 215,
        durationLabel: formatDuration(detail.durationSeconds || 215),
        views: detail.views,
        genre: hints.genre,
        language: detectLanguage(combinedText, hints.language),
        mood: detectMood(combinedText, hints.mood),
        era: detectEra(combinedText, hints.era),
        mediaType: hints.mediaType || 'audio',
        isTopicAudio: isTopicChannel,
        publishedText: item.snippet?.publishedAt?.slice(0, 10),
        source: isTopicChannel ? 'youtube_music_topic' : 'youtube_api',
      });
    }

    return mapped.length > 0 ? mapped : null;
  } catch {
    return null;
  }
}

function parseDurationText(text: string): number {
  const parts = text
    .trim()
    .split(':')
    .map((p) => Number(p))
    .filter((n) => Number.isFinite(n));
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function parseViewCountText(text: string): number {
  const digits = text.replace(/[^\d]/g, '');
  return digits ? Number(digits) : 0;
}

interface YtVideoRenderer {
  videoId?: string;
  title?: { runs?: Array<{ text?: string }>; simpleText?: string };
  ownerText?: { runs?: Array<{ text?: string }> };
  longBylineText?: { runs?: Array<{ text?: string }> };
  lengthText?: { simpleText?: string };
  publishedTimeText?: { simpleText?: string };
  viewCountText?: { simpleText?: string; runs?: Array<{ text?: string }> };
  thumbnail?: { thumbnails?: Array<{ url?: string }> };
  detailedMetadataSnippets?: Array<{ snippetText?: { runs?: Array<{ text?: string }> } }>;
}

function collectVideoRenderers(node: unknown, out: YtVideoRenderer[]): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectVideoRenderers(item, out);
    return;
  }
  const obj = node as Record<string, unknown>;
  if (obj.videoRenderer && typeof obj.videoRenderer === 'object') {
    out.push(obj.videoRenderer as YtVideoRenderer);
    return;
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') {
      collectVideoRenderers(val, out);
    }
  }
}

async function searchViaYouTubePublic(
  query: string,
  limit: number,
  hints: SearchHints
): Promise<MusicTrackPayload[]> {
  let html = '';
  try {
    const params = new URLSearchParams({ search_query: query });
    const res = await fetch(`https://www.youtube.com/results?${params.toString()}`, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) return [];
    html = await res.text();
  } catch {
    return [];
  }

  const markers = ['var ytInitialData = ', 'window["ytInitialData"] = '];
  let jsonStart = -1;
  for (const marker of markers) {
    const idx = html.indexOf(marker);
    if (idx !== -1) {
      jsonStart = idx + marker.length;
      break;
    }
  }
  if (jsonStart === -1) return [];

  const endIdx = html.indexOf(';</script>', jsonStart);
  if (endIdx === -1) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(html.slice(jsonStart, endIdx));
  } catch {
    return [];
  }

  const renderers: YtVideoRenderer[] = [];
  collectVideoRenderers(parsed, renderers);

  const seen = new Set<string>();
  const results: MusicTrackPayload[] = [];

  for (const v of renderers) {
    const videoId = v.videoId;
    if (!videoId || !VIDEO_ID_RE.test(videoId) || seen.has(videoId)) continue;

    const rawTitle =
      v.title?.runs?.map((r) => r.text || '').join('') || v.title?.simpleText || '';
    if (!rawTitle) continue;

    const lengthText = v.lengthText?.simpleText || '';
    const durationSeconds = parseDurationText(lengthText);
    if (!isGoodMusicCandidate(durationSeconds, rawTitle)) continue;

    seen.add(videoId);
    const channelName =
      v.ownerText?.runs?.[0]?.text ||
      v.longBylineText?.runs?.[0]?.text ||
      'Unknown Artist';

    const { title, artist } = cleanTrackMetadata(rawTitle, channelName);
    const thumbs = v.thumbnail?.thumbnails || [];
    const bestThumb =
      thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${videoId}/hq720.jpg`;
    const viewText =
      v.viewCountText?.simpleText ||
      v.viewCountText?.runs?.map((r) => r.text || '').join('') ||
      '';

    const combinedText = `${rawTitle} ${channelName} ${query}`;
    const snippetText =
      v.detailedMetadataSnippets?.[0]?.snippetText?.runs?.map((r) => r.text || '').join('') || '';
    const isTopicTrack =
      /-\s*topic$/i.test(channelName) || /provided to youtube/i.test(snippetText);

    results.push({
      id: videoId,
      videoId,
      title,
      artist,
      rawTitle: decodeHtmlEntities(rawTitle),
      thumbnail: bestThumb.startsWith('https://')
        ? bestThumb
        : `https://i.ytimg.com/vi/${videoId}/hq720.jpg`,
      highResThumbnail: `https://i.ytimg.com/vi/${videoId}/hq720.jpg`,
      durationSeconds: durationSeconds || 210,
      durationLabel: formatDuration(durationSeconds || 210),
      views: parseViewCountText(viewText),
      genre: hints.genre,
      language: detectLanguage(combinedText, hints.language),
      mood: detectMood(combinedText, hints.mood),
      era: detectEra(combinedText, hints.era),
      mediaType: hints.mediaType || 'audio',
      isTopicAudio: isTopicTrack,
      publishedText: v.publishedTimeText?.simpleText,
      source: isTopicTrack ? 'youtube_music_topic' : 'youtube_search',
    });

    if (results.length >= limit + 10) break;
  }

  return results;
}

function upscaleYtMusicArt(url: string | undefined, videoId: string): string {
  if (url && url.startsWith('https://')) {
    // Upscale yt3.googleusercontent.com / lh3.googleusercontent.com album art to crisp 720x720 HD!
    if (url.includes('=w') && url.includes('-h')) {
      return url.replace(/=w\d+-h\d+[^&\s]*/i, '=w720-h720-l90-rj');
    }
    return url;
  }
  return `https://i.ytimg.com/vi/${videoId}/hq720.jpg`;
}

/**
 * Authentic YouTube Music "- Topic" Studio Audio-Only Search (music.youtube.com/youtubei/v1/search)
 * Returns official YouTube Music studio audio tracks with clean 720x720 album art!
 */
async function searchViaYouTubeMusicSongs(
  query: string,
  limit: number,
  hints: SearchHints,
  filterType: 'songs' | 'videos' = 'songs'
): Promise<MusicTrackPayload[]> {
  try {
    const res = await fetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Origin: 'https://music.youtube.com',
        Referer: 'https://music.youtube.com/',
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB_REMIX',
            clientVersion: '1.20250303.01.00',
            hl: 'en',
            gl: 'IN',
          },
        },
        query,
        // Official YouTube Music "Songs" (- Topic audio-only) vs "Videos" (HD music videos) filter token
        params:
          filterType === 'videos'
            ? 'EgWKAQIQAWoKEAkQBRAKEAMQBA%3D%3D'
            : 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D',
      }),
      signal: AbortSignal.timeout(6000),
    });

    if (!res.ok) return [];
    const data = (await res.json()) as unknown;

    const results: MusicTrackPayload[] = [];
    const seen = new Set<string>();

    const walk = (node: unknown) => {
      if (!node || typeof node !== 'object' || results.length >= limit + 6) return;
      if (Array.isArray(node)) {
        for (const item of node) walk(item);
        return;
      }
      const obj = node as Record<string, unknown>;
      if (obj.musicResponsiveListItemRenderer && typeof obj.musicResponsiveListItemRenderer === 'object') {
        const r = obj.musicResponsiveListItemRenderer as {
          playlistItemData?: { videoId?: string };
          overlay?: {
            musicItemThumbnailOverlayRenderer?: {
              content?: {
                musicPlayButtonRenderer?: {
                  playNavigationEndpoint?: { watchEndpoint?: { videoId?: string } };
                };
              };
            };
          };
          flexColumns?: Array<{
            musicResponsiveListItemFlexColumnRenderer?: {
              text?: { runs?: Array<{ text?: string }> };
            };
          }>;
          thumbnail?: {
            musicThumbnailRenderer?: { thumbnail?: { thumbnails?: Array<{ url?: string }> } };
          };
        };

        const videoId =
          r.playlistItemData?.videoId ||
          r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer
            ?.playNavigationEndpoint?.watchEndpoint?.videoId;

        if (videoId && VIDEO_ID_RE.test(videoId) && !seen.has(videoId)) {
          const cols = r.flexColumns || [];
          const rawTitle =
            cols[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs
              ?.map((x) => x.text || '')
              .join('')
              .trim() || '';
          const subRuns =
            cols[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.map((x) => x.text || '') || [];
          const subText = subRuns.join('');
          const parts = subText
            .split('•')
            .map((p) => p.trim())
            .filter(Boolean);

          // Parse real play/view count from flexColumns[2] (e.g. "1.1B plays", "471M plays", "186 plays")
          // and any plays/views segment inside flexColumns[1] instead of hardcoding 5M!
          const playsTextCol2 =
            cols[2]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs
              ?.map((x) => x.text || '')
              .join('')
              .trim() || '';
          let parsedViews = parseCompactPlayCount(playsTextCol2);
          if (parsedViews <= 0) {
            const viewPart = parts.find((p) => /\b(plays?|views?)\b/i.test(p));
            if (viewPart) parsedViews = parseCompactPlayCount(viewPart);
          }

          // Extract duration from the last segment like "4:23"
          let durationSeconds = 215;
          let artist = 'YouTube Music';
          let album: string | undefined;

          if (parts.length > 0) {
            const last = parts[parts.length - 1];
            const parsedDur = parseDurationText(last);
            if (parsedDur > 0) {
              durationSeconds = parsedDur;
              parts.pop();
            }
          }
          // Skip leading "Song" / "Video" badge and strip view-count or date metadata tokens
          const cleanedParts = parts.filter(
            (p) =>
              !/^(song|video|episode)$/i.test(p) &&
              !/\bviews?\b/i.test(p) &&
              !/\bplays?\b/i.test(p) &&
              !/^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\s+\d{1,2},?\s+\d{4}$/i.test(p) &&
              !/^\d{4}$/.test(p)
          );
          if (cleanedParts.length >= 1) artist = cleanedParts[0];
          if (cleanedParts.length >= 2) album = cleanedParts[1];

          if (rawTitle && isGoodMusicCandidate(durationSeconds, rawTitle)) {
            seen.add(videoId);
            const thumbs = r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
            const rawThumb = thumbs[thumbs.length - 1]?.url;
            const hdThumb = upscaleYtMusicArt(rawThumb, videoId);
            const combined = `${rawTitle} ${artist} ${album || ''} ${query}`;

            results.push({
              id: videoId,
              videoId,
              title: decodeHtmlEntities(rawTitle),
              artist: decodeHtmlEntities(artist),
              rawTitle: decodeHtmlEntities(rawTitle),
              album: album ? decodeHtmlEntities(album) : undefined,
              thumbnail: hdThumb,
              highResThumbnail: hdThumb,
              durationSeconds,
              durationLabel: formatDuration(durationSeconds),
              views: parsedViews > 0 ? parsedViews : 0,
              genre: hints.genre,
              language: detectLanguage(combined, hints.language),
              mood: detectMood(combined, hints.mood),
              era: detectEra(combined, hints.era),
              mediaType: filterType === 'videos' ? 'video' : 'audio',
              isTopicAudio: filterType === 'songs',
              source: filterType === 'videos' ? 'youtube_search' : 'youtube_music_topic',
            });
          }
        }
        return;
      }

      for (const val of Object.values(obj)) {
        if (val && typeof val === 'object') walk(val);
      }
    };

    walk(data);
    return results.slice(0, limit);
  } catch {
    return [];
  }
}

const embeddabilityCache = new Map<string, { embeddable: boolean; expiresAt: number }>();
const EMBED_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

/**
 * Batch-checks YouTube Data API `status.embeddable` (1 quota unit per up to 50 IDs)
 * with a 6-hour in-memory cache so unembeddable videos (Error 101/150) are filtered out proactively.
 */
async function filterEmbeddableTracks(tracks: MusicTrackPayload[]): Promise<MusicTrackPayload[]> {
  if (tracks.length === 0) return tracks;
  const apiKey = process.env.YOUTUBE_API_KEY?.trim();
  if (!apiKey || Date.now() < youtubeApiCooldownUntil) return tracks;

  const now = Date.now();
  const unknownIds: string[] = [];
  for (const t of tracks) {
    if (!t.videoId || !VIDEO_ID_RE.test(t.videoId)) continue;
    const cached = embeddabilityCache.get(t.videoId);
    if (!cached || cached.expiresAt <= now) {
      unknownIds.push(t.videoId);
    }
  }

  if (unknownIds.length > 0) {
    try {
      const uniqueIds = Array.from(new Set(unknownIds)).slice(0, 50);
      const params = new URLSearchParams({
        part: 'status',
        id: uniqueIds.join(','),
        key: apiKey,
      });
      const res = await fetch(
        `https://www.googleapis.com/youtube/v3/videos?${params.toString()}`,
        { signal: AbortSignal.timeout(3000) }
      );
      if (res.ok) {
        const data = (await res.json()) as {
          items?: Array<{ id?: string; status?: { embeddable?: boolean; privacyStatus?: string } }>;
        };
        const returnedSet = new Set<string>();
        for (const item of data.items || []) {
          if (!item.id) continue;
          returnedSet.add(item.id);
          const ok =
            item.status?.embeddable !== false &&
            item.status?.privacyStatus !== 'private';
          setBoundedMapEntry(
            embeddabilityCache,
            item.id,
            { embeddable: ok, expiresAt: now + EMBED_CACHE_TTL_MS },
            1200,
            (e) => e.expiresAt <= now
          );
        }
        for (const id of uniqueIds) {
          if (!returnedSet.has(id)) {
            setBoundedMapEntry(
              embeddabilityCache,
              id,
              { embeddable: false, expiresAt: now + EMBED_CACHE_TTL_MS },
              1200,
              (e) => e.expiresAt <= now
            );
          }
        }
      } else if (res.status === 403 || res.status === 429) {
        youtubeApiCooldownUntil = Date.now() + 5 * 60 * 1000;
      }
    } catch {
      // Fail open on transient timeout so playback stays fast
    }
  }

  const embeddable = tracks.filter((t) => {
    const entry = embeddabilityCache.get(t.videoId);
    return !entry || entry.embeddable;
  });
  return embeddable.length > 0 ? embeddable : tracks;
}

/**
 * Official YouTube Music Neural "Up Next" Radio (music.youtube.com/youtubei/v1/next)
 * Returns 25-45 authentic "- Topic" studio audio songs matching exact language, vibe, and mood!
 */
async function fetchYouTubeMusicUpNext(
  seedVideoId: string,
  hints: SearchHints
): Promise<MusicTrackPayload[]> {
  if (!VIDEO_ID_RE.test(seedVideoId)) return [];
  try {
    const res = await fetch('https://music.youtube.com/youtubei/v1/next?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Origin: 'https://music.youtube.com',
        Referer: 'https://music.youtube.com/',
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB_REMIX',
            clientVersion: '1.20250303.01.00',
            hl: 'en',
            gl: 'IN',
          },
        },
        videoId: seedVideoId,
        playlistId: `RDAMVM${seedVideoId}`,
        isAudioOnly: true,
      }),
      signal: AbortSignal.timeout(5500),
    });

    if (!res.ok) return [];
    const data = (await res.json()) as unknown;

    const results: MusicTrackPayload[] = [];
    const seen = new Set<string>([seedVideoId]);

    const walk = (node: unknown) => {
      if (!node || typeof node !== 'object' || results.length >= 36) return;
      if (Array.isArray(node)) {
        for (const item of node) walk(item);
        return;
      }
      const obj = node as Record<string, unknown>;
      if (obj.playlistPanelVideoRenderer && typeof obj.playlistPanelVideoRenderer === 'object') {
        const p = obj.playlistPanelVideoRenderer as {
          videoId?: string;
          title?: { runs?: Array<{ text?: string }> };
          longBylineText?: { runs?: Array<{ text?: string }> };
          shortBylineText?: { runs?: Array<{ text?: string }> };
          lengthText?: { runs?: Array<{ text?: string }> };
          thumbnail?: { thumbnails?: Array<{ url?: string }> };
        };

        const videoId = p.videoId;
        if (videoId && VIDEO_ID_RE.test(videoId) && !seen.has(videoId)) {
          const rawTitle = p.title?.runs?.map((x) => x.text || '').join('').trim() || '';
          const artist =
            p.shortBylineText?.runs?.[0]?.text ||
            p.longBylineText?.runs?.[0]?.text ||
            'YouTube Music';
          const lenText = p.lengthText?.runs?.[0]?.text || '';
          const durationSeconds = parseDurationText(lenText) || 215;

          if (rawTitle && isGoodMusicCandidate(durationSeconds, rawTitle)) {
            seen.add(videoId);
            const thumbs = p.thumbnail?.thumbnails || [];
            const rawThumb = thumbs[thumbs.length - 1]?.url;
            const hdThumb = upscaleYtMusicArt(rawThumb, videoId);
            const combined = `${rawTitle} ${artist}`;

            results.push({
              id: videoId,
              videoId,
              title: decodeHtmlEntities(rawTitle),
              artist: decodeHtmlEntities(artist),
              rawTitle: decodeHtmlEntities(rawTitle),
              thumbnail: hdThumb,
              highResThumbnail: hdThumb,
              durationSeconds,
              durationLabel: formatDuration(durationSeconds),
              views: 5_000_000,
              language: detectLanguage(combined, hints.language),
              mood: detectMood(combined, hints.mood),
              era: detectEra(combined, hints.era),
              mediaType: 'audio',
              isTopicAudio: true,
              source: 'youtube_music_topic',
            });
          }
        }
        return;
      }
      for (const val of Object.values(obj)) {
        if (val && typeof val === 'object') walk(val);
      }
    };

    walk(data);
    return await filterEmbeddableTracks(results);
  } catch {
    return [];
  }
}

async function searchMusicTracks(
  rawQuery: string,
  limit = 18,
  hints: SearchHints = {},
  enhanceMode: 'none' | 'audio' | 'video' | 'topic' = 'topic'
): Promise<MusicTrackPayload[]> {
  const cleanQuery = rawQuery.trim().slice(0, 140);
  if (!cleanQuery) return [];

  const cacheKey = `${cleanQuery.toLowerCase()}::${limit}::${hints.language || ''}::${hints.mood || ''}::${enhanceMode}`;
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  // Authentic YouTube Music "- Topic" Studio Audio-Only OR Official HD Video path!
  if (enhanceMode === 'topic' || enhanceMode === 'audio' || enhanceMode === 'video') {
    const filterType = enhanceMode === 'video' ? 'videos' : 'songs';
    const rawYtmTracks = await searchViaYouTubeMusicSongs(
      cleanQuery,
      limit + 6,
      { ...hints, mediaType: enhanceMode === 'video' ? 'video' : 'audio' },
      filterType
    );
    const embeddableYtm = await filterEmbeddableTracks(rawYtmTracks);
    const relMode = enhanceMode === 'video' ? 'video' : 'audio';
    const ytmTracks = embeddableYtm
      .map((t, idx) => ({ t, score: scoreTrackRelevance(t, cleanQuery, relMode, idx) }))
      .sort((a, b) => b.score - a.score)
      .map((x) => x.t)
      .slice(0, limit);
    if (ytmTracks.length > 0) {
      setBoundedMapEntry(
        searchCache,
        cacheKey,
        {
          data: ytmTracks,
          expiresAt: Date.now() + CACHE_TTL_MS,
        },
        MAX_SEARCH_CACHE_ENTRIES,
        (entry) => entry.expiresAt <= Date.now()
      );
      return ytmTracks;
    }
  }

  const lower = cleanQuery.toLowerCase();
  let searchQuery = cleanQuery;
  if (enhanceMode === 'audio' || enhanceMode === 'topic') {
    const hasAudioHint = lower.includes('audio') || lower.includes('song') || lower.includes('topic');
    if (!hasAudioHint) searchQuery = `${cleanQuery} official audio song`;
  } else if (enhanceMode === 'video') {
    const hasVideoHint = lower.includes('video') || lower.includes('4k') || lower.includes('mv');
    if (!hasVideoHint) searchQuery = `${cleanQuery} official music video HD`;
  }

  const effectiveHints: SearchHints = {
    ...hints,
    mediaType: enhanceMode === 'video' ? 'video' : 'audio',
  };

  let tracks = await searchViaYouTubeApi(searchQuery, limit, effectiveHints);
  if (!tracks || tracks.length === 0) {
    tracks = await searchViaYouTubePublic(searchQuery, limit, effectiveHints);
  }

  if (enhanceMode === 'video' || enhanceMode === 'audio') {
    tracks.sort(
      (a, b) =>
        scoreTrackRelevance(b, cleanQuery, enhanceMode === 'video' ? 'video' : 'audio') -
        scoreTrackRelevance(a, cleanQuery, enhanceMode === 'video' ? 'video' : 'audio')
    );
  }

  const finalTracks = tracks.slice(0, limit);
  if (finalTracks.length > 0) {
    setBoundedMapEntry(
      searchCache,
      cacheKey,
      {
        data: finalTracks,
        expiresAt: Date.now() + CACHE_TTL_MS,
      },
      MAX_SEARCH_CACHE_ENTRIES,
      (entry) => entry.expiresAt <= Date.now()
    );
  }
  return finalTracks;
}

/**
 * Deduplicates a pool of tracks strictly by videoId AND canonical song title
 * so a large queue NEVER repeats the same song twice!
 */
function buildDiverseUniqueTracks(
  pools: MusicTrackPayload[][],
  excludeVideoIds: Set<string>,
  excludeTitles: string[],
  maxCount: number
): MusicTrackPayload[] {
  const seenIds = new Set<string>(excludeVideoIds);
  const keptTitles: string[] = [...excludeTitles];
  const result: MusicTrackPayload[] = [];

  // Interleave pools so artists & movies are richly varied
  const maxPoolLen = Math.max(0, ...pools.map((p) => p.length));
  for (let i = 0; i < maxPoolLen; i++) {
    for (const pool of pools) {
      const candidate = pool[i];
      if (!candidate) continue;
      if (seenIds.has(candidate.videoId)) continue;
      if (keptTitles.some((t) => isSameSongTitle(t, candidate.title))) continue;

      seenIds.add(candidate.videoId);
      keptTitles.push(candidate.title);
      result.push(candidate);
      if (result.length >= maxCount) return result;
    }
  }

  return result;
}

function isAllowedAudioHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === 'audio-ssl.itunes.apple.com' ||
    host.endsWith('.itunes.apple.com') ||
    host.endsWith('.mzstatic.com') ||
    host.endsWith('.dzcdn.net') ||
    host === 'saavncdn.com' ||
    host.endsWith('.saavncdn.com') ||
    host === 'jiosaavncdn.com' ||
    host.endsWith('.jiosaavncdn.com')
  );
}

const BASE_OAUTH_COOKIE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_OAUTH_COOKIE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

async function resolveSeedsToPlayableTracks(
  seeds: SpotifyTrackSeed[],
  maxResolve = 18,
  excludeIds: Set<string> = new Set(),
  excludeTitles: string[] = []
): Promise<MusicTrackPayload[]> {
  const sliced = seeds.slice(0, Math.max(maxResolve + 10, maxResolve));
  const resolved: MusicTrackPayload[] = [];
  const seenIds = new Set<string>(excludeIds);
  const keptTitles: string[] = [...excludeTitles];
  const batchSize = 5;

  for (let i = 0; i < sliced.length && resolved.length < maxResolve; i += batchSize) {
    const batch = sliced.slice(i, i + batchSize);
    const matches = await Promise.all(
      batch.map(async (seed) => {
        if (keptTitles.some((t) => isSameSongTitle(t, seed.title))) return null;
        const primaryArtist = seed.artist.split(/[,&]/)[0]?.trim() || '';
        const query = `${seed.title} ${primaryArtist}`.trim();
        let found = await searchMusicTracks(query, 6, {}, 'topic');
        let hit = found.find(
          (f) =>
            !seenIds.has(f.videoId) &&
            !seenIds.has(f.id) &&
            isStrictSongMatch(seed.title, primaryArtist, f)
        );

        // Secondary exact official-audio lookup if Topic search missed the song
        if (!hit) {
          const fallbackFound = await searchMusicTracks(`${seed.title} ${primaryArtist} official audio`, 6, {}, 'none');
          const embeddableFallback = await filterEmbeddableTracks(fallbackFound);
          hit = embeddableFallback.find(
            (f) =>
              !seenIds.has(f.videoId) &&
              !seenIds.has(f.id) &&
              isStrictSongMatch(seed.title, primaryArtist, f)
          );
        }

        // CRITICAL: Never attach seed metadata to an unrelated videoId!
        if (!hit) return null;
        return {
          ...hit,
          title: seed.title || hit.title,
          artist: seed.artist || hit.artist,
          album: seed.album || hit.album,
          thumbnail: seed.cover || hit.thumbnail,
          highResThumbnail: seed.cover || hit.highResThumbnail,
        } as MusicTrackPayload;
      })
    );
    for (const m of matches) {
      if (!m) continue;
      if (seenIds.has(m.videoId) || seenIds.has(m.id)) continue;
      if (keptTitles.some((t) => isSameSongTitle(t, m.title))) continue;
      seenIds.add(m.videoId);
      seenIds.add(m.id);
      keptTitles.push(m.title);
      resolved.push(m);
      if (resolved.length >= maxResolve) break;
    }
  }
  return resolved;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (_req.path.startsWith('/api/')) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Range');
      if (_req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      appName: 'Vishal Wave',
      youtubeApiConfigured: Boolean(process.env.YOUTUBE_API_KEY?.trim()),
    });
  });

  // Ultra-fast YouTube live autocomplete suggestions (<80ms)
  app.get('/api/music/suggest', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
    if (!q) return res.json({ suggestions: [] });

    const key = q.toLowerCase();
    const cached = suggestCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return res.json({ suggestions: cached.data });
    }

    try {
      const params = new URLSearchParams({ client: 'firefox', ds: 'yt', q });
      const ytRes = await fetch(`https://suggestqueries.google.com/complete/search?${params.toString()}`, {
        signal: AbortSignal.timeout(2500),
      });
      if (!ytRes.ok) return res.json({ suggestions: [] });
      const data = (await ytRes.json()) as [string, string[]];
      const suggestions = Array.isArray(data?.[1]) ? data[1].slice(0, 7) : [];
      setBoundedMapEntry(
        suggestCache,
        key,
        { data: suggestions, expiresAt: Date.now() + 15 * 60 * 1000 },
        MAX_SUGGEST_CACHE_ENTRIES,
        (entry) => entry.expiresAt <= Date.now()
      );
      res.json({ suggestions });
    } catch {
      res.json({ suggestions: [] });
    }
  });

  // Resolve a pasted YouTube URL or exact 11-char videoId to its exact track (+ Topic/Video pair!)
  async function resolveDirectYouTubeTrack(
    videoId: string,
    mode: 'audio' | 'video'
  ): Promise<MusicTrackPayload[]> {
    const oeRes = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`,
      { signal: AbortSignal.timeout(4500) }
    ).catch(() => null);

    let rawTitle = '';
    let authorName = '';
    if (oeRes?.ok) {
      const oe = (await oeRes.json()) as { title?: string; author_name?: string };
      rawTitle = (oe.title || '').trim();
      authorName = (oe.author_name || '').trim();
    }

    // Grab exact durationSeconds via public YouTube search for the ID if needed
    const pubHits = await searchViaYouTubePublic(videoId, 4, { mediaType: mode }).catch(() => []);
    const exactPub = pubHits.find((t) => t.videoId === videoId);
    if (!rawTitle && exactPub) {
      rawTitle = exactPub.rawTitle || exactPub.title;
      authorName = exactPub.artist;
    }
    if (!rawTitle) return [];

    const isTopic = /-\s*topic$/i.test(authorName);
    const { title, artist } = cleanTrackMetadata(rawTitle, authorName || 'YouTube Music');
    const durSec = exactPub?.durationSeconds || 240;
    const pairedCounterpart = PAIRED_TOPIC_VIDEO_IDS[videoId];

    // Special paired master/video mapping (KkWryMvsFqk <-> 89KHpJ0lH4c)
    if (videoId === 'KkWryMvsFqk' || videoId === '89KHpJ0lH4c') {
      const topicMetaRes =
        videoId === 'KkWryMvsFqk'
          ? { title, artist, durSec }
          : await fetch(
              `https://www.youtube.com/oembed?url=${encodeURIComponent('https://www.youtube.com/watch?v=KkWryMvsFqk')}&format=json`,
              { signal: AbortSignal.timeout(3500) }
            )
              .then((r) => (r.ok ? r.json() : null))
              .then((d: { title?: string; author_name?: string } | null) => {
                if (d?.title) {
                  const cleaned = cleanTrackMetadata(d.title, d.author_name || 'Arjun Janya - Topic');
                  return { title: cleaned.title, artist: cleaned.artist, durSec: 258 };
                }
                return { title, artist, durSec: 258 };
              })
              .catch(() => ({ title, artist, durSec: 258 }));

      const topicTrack: MusicTrackPayload = {
        id: 'KkWryMvsFqk',
        videoId: 'KkWryMvsFqk',
        videoVersionId: '89KHpJ0lH4c',
        title: topicMetaRes.title,
        artist: topicMetaRes.artist,
        rawTitle: topicMetaRes.title,
        thumbnail: 'https://i.ytimg.com/vi/KkWryMvsFqk/hq720.jpg',
        highResThumbnail: 'https://i.ytimg.com/vi/KkWryMvsFqk/hq720.jpg',
        durationSeconds: topicMetaRes.durSec || 258,
        durationLabel: formatDuration(topicMetaRes.durSec || 258),
        views: 15_000_000,
        language: detectLanguage(`${topicMetaRes.title} ${topicMetaRes.artist}`),
        mood: 'romantic',
        era: 'all',
        mediaType: 'audio',
        isTopicAudio: true,
        source: 'youtube_music_topic',
      };

      const videoTrack: MusicTrackPayload = {
        id: '89KHpJ0lH4c',
        videoId: '89KHpJ0lH4c',
        videoVersionId: '89KHpJ0lH4c',
        title: topicMetaRes.title,
        artist: topicMetaRes.artist,
        rawTitle: rawTitle || topicMetaRes.title,
        thumbnail: 'https://i.ytimg.com/vi/89KHpJ0lH4c/hq720.jpg',
        highResThumbnail: 'https://i.ytimg.com/vi/89KHpJ0lH4c/hq720.jpg',
        durationSeconds: topicMetaRes.durSec || 258,
        durationLabel: formatDuration(topicMetaRes.durSec || 258),
        views: 15_000_000,
        language: detectLanguage(`${topicMetaRes.title} ${topicMetaRes.artist}`),
        mood: 'romantic',
        era: 'all',
        mediaType: 'video',
        isTopicAudio: false,
        source: 'youtube_search',
      };

      return mode === 'video' ? [videoTrack, topicTrack] : [topicTrack, videoTrack];
    }

    const directTrack: MusicTrackPayload = {
      id: videoId,
      videoId,
      videoVersionId: pairedCounterpart || (!isTopic ? videoId : undefined),
      title,
      artist,
      rawTitle: decodeHtmlEntities(rawTitle),
      thumbnail: `https://i.ytimg.com/vi/${videoId}/hq720.jpg`,
      highResThumbnail: `https://i.ytimg.com/vi/${videoId}/hq720.jpg`,
      durationSeconds: durSec,
      durationLabel: formatDuration(durSec),
      views: exactPub?.views || 5_000_000,
      language: detectLanguage(`${rawTitle} ${authorName}`),
      mood: detectMood(`${rawTitle} ${authorName}`),
      era: detectEra(`${rawTitle} ${authorName}`),
      mediaType: isTopic ? 'audio' : mode,
      isTopicAudio: isTopic,
      source: isTopic ? 'youtube_music_topic' : 'youtube_search',
    };

    const extra = await searchMusicTracks(`${title} ${artist.split(',')[0] || ''}`.trim(), 8, { mediaType: mode }, mode === 'video' ? 'video' : 'topic').catch(() => []);
    return [directTrack, ...extra.filter((t) => t.videoId !== videoId)].slice(0, 12);
  }

  // Fast separate YouTube Music AUDIO (- Topic studio tracks!) vs HD VIDEO search
  app.get('/api/music/search', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const modeParam = typeof req.query.mode === 'string' ? req.query.mode.toLowerCase().trim() : 'audio';
    const mode: 'audio' | 'video' = modeParam === 'video' ? 'video' : 'audio';
    const limitRaw = Number(req.query.limit);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.floor(limitRaw), 1), 24) : 18;

    if (!q || q.length > 260) {
      return res.status(400).json({ error: 'Please enter a valid song or artist search.' });
    }

    try {
      const directYtId = extractYouTubeVideoId(q);
      if (directYtId) {
        const directTracks = await resolveDirectYouTubeTrack(directYtId, mode);
        if (directTracks.length > 0) {
          return res.json({ query: q, mode, tracks: directTracks });
        }
      }

      const rawTracks = await searchMusicTracks(
        q.slice(0, 140),
        limit,
        { mediaType: mode },
        mode === 'video' ? 'video' : 'topic'
      );
      const seen = new Set<string>();
      const tracks = rawTracks.filter((t) => {
        if (!t?.id || seen.has(t.id) || seen.has(t.videoId)) return false;
        seen.add(t.id);
        seen.add(t.videoId);
        return true;
      });
      res.json({ query: q, mode, tracks });
    } catch (error) {
      console.error('Music search error:', error);
      res.status(502).json({ error: 'Unable to fetch YouTube Music search results right now.' });
    }
  });

  // Genre discovery feed (YouTube Music - Topic audio-only tracks with crisp HD album art!)
  app.get('/api/music/discover', async (req, res) => {
    const genreParam = typeof req.query.genre === 'string' ? req.query.genre.toLowerCase().trim() : 'all';
    const safeGenre = Object.prototype.hasOwnProperty.call(GENRE_QUERIES, genreParam) ? genreParam : 'all';
    const queries = GENRE_QUERIES[safeGenre];

    const langHint: TrackLanguage | undefined =
      safeGenre === 'sandalwood' ? 'sandalwood' : safeGenre === 'bollywood' ? 'bollywood' : undefined;

    try {
      const [popularRaw, trendingRaw] = await Promise.all([
        searchMusicTracks(queries.popular, 14, { genre: safeGenre, language: langHint }, 'topic'),
        searchMusicTracks(queries.trending, 16, { genre: safeGenre, language: langHint }, 'topic'),
      ]);

      const popular = buildDiverseUniqueTracks([popularRaw], new Set(), [], 10);
      const popularIds = new Set(popular.map((t) => t.videoId));
      const popularTitles = popular.map((t) => t.title);
      const trending = buildDiverseUniqueTracks([trendingRaw], popularIds, popularTitles, 14);
      const fallbackTrending =
        trending.length > 0 ? trending : buildDiverseUniqueTracks([trendingRaw], new Set(), [], 12);

      res.json({
        genre: safeGenre,
        popular,
        trending: fallbackTrending,
      });
    } catch (error) {
      console.error('Discover feed error:', error);
      res.status(502).json({ error: 'Unable to load discovery tracks right now.' });
    }
  });

  // Language × Mood Radio Station (24 authentic YouTube Music - Topic audio-only songs!)
  app.get('/api/music/mood-radio', async (req, res) => {
    const langParam = typeof req.query.language === 'string' ? req.query.language.toLowerCase().trim() : 'sandalwood';
    const moodParam = typeof req.query.mood === 'string' ? req.query.mood.toLowerCase().trim() : 'romantic';

    const validLangs: TrackLanguage[] = [
      'sandalwood', 'bollywood', 'tollywood', 'kollywood', 'punjabi', 'english',
    ];
    const language: TrackLanguage = validLangs.includes(langParam as TrackLanguage)
      ? (langParam as TrackLanguage)
      : 'sandalwood';

    const validMoods: TrackMood[] = ['romantic', 'emotional', 'breakup', 'old', 'new', 'party', 'chill'];
    const mood: TrackMood = validMoods.includes(moodParam as TrackMood)
      ? (moodParam as TrackMood)
      : 'romantic';

    const moodSeeds = LANGUAGE_MOOD_SEEDS[language]?.[mood];
    const fallbackSeeds = LANGUAGE_ARTIST_SEEDS[language] || LANGUAGE_ARTIST_SEEDS.global;
    const queries = moodSeeds && moodSeeds.length >= 2
      ? moodSeeds.slice(0, 3)
      : [
          `${LANGUAGE_LABELS[language]} ${MOOD_QUERY_PHRASES[mood][0]}`,
          fallbackSeeds[0],
          fallbackSeeds[1] || fallbackSeeds[0],
        ];

    const era: TrackEra = mood === 'old' ? 'old' : mood === 'new' ? 'new' : 'all';

    try {
      const pools = await Promise.all(
        queries.map((q) => searchMusicTracks(q, 14, { language, mood, era }, 'topic'))
      );

      const tracks = buildDiverseUniqueTracks(pools, new Set(), [], 24);
      res.json({ language, mood, tracks });
    } catch (error) {
      console.error('Mood radio error:', error);
      res.status(502).json({ error: 'Unable to load language mood radio.' });
    }
  });

  // Legacy radio compatibility route
  app.get('/api/music/radio', async (req, res) => {
    const station = typeof req.query.station === 'string' ? req.query.station.toLowerCase().trim() : 'bollywood';
    const era = typeof req.query.era === 'string' ? req.query.era.toLowerCase().trim() : 'all';

    const language: TrackLanguage =
      station === 'sandalwood' || station === 'bollywood' || station === 'tollywood' ||
      station === 'kollywood' || station === 'punjabi' || station === 'english'
        ? station
        : 'bollywood';

    const mood: TrackMood =
      station === 'romantic' || era === 'romantic'
        ? 'romantic'
        : station === 'old_gold' || era === 'old'
          ? 'old'
          : era === 'new'
            ? 'new'
            : 'general';

    const langLabel = station === 'romantic' || station === 'old_gold' ? 'Bollywood Kannada' : LANGUAGE_LABELS[language];
    const phrases = MOOD_QUERY_PHRASES[mood];

    try {
      const [pool1, pool2] = await Promise.all([
        searchMusicTracks(`${langLabel} ${phrases[0]}`, 16, { language, mood }, 'topic'),
        searchMusicTracks(`${langLabel} ${phrases[1]}`, 16, { language, mood }, 'topic'),
      ]);
      const tracks = buildDiverseUniqueTracks([pool1, pool2], new Set(), [], 24);
      res.json({ station, era, tracks });
    } catch (error) {
      console.error('Radio error:', error);
      res.status(502).json({ error: 'Unable to load radio.' });
    }
  });

  // SMART LARGE QUEUE RECOMMENDATIONS:
  // Uses YouTube Music's official Neural Up-Next Radio (RDAMVM<videoId>) FIRST for exact language+mood flow,
  // topped up with diverse Topic artist seeds — 24+ DIFFERENT songs, NEVER repeating the current song!
  app.get('/api/music/recommendations', async (req, res) => {
    const videoId = typeof req.query.videoId === 'string' ? req.query.videoId.trim() : '';
    const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 100) : '';
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 80) : '';
    const langParam = typeof req.query.language === 'string' ? req.query.language.toLowerCase().trim() : '';
    const moodParam = typeof req.query.mood === 'string' ? req.query.mood.toLowerCase().trim() : '';
    const eraParam = typeof req.query.era === 'string' ? req.query.era.toLowerCase().trim() : '';
    const excludeRaw = typeof req.query.exclude === 'string' ? req.query.exclude : '';
    const excludeTitlesRaw = typeof req.query.excludeTitles === 'string' ? req.query.excludeTitles : '';

    const excludeIds = new Set(
      excludeRaw
        .split(',')
        .map((id) => id.trim())
        .filter((id) => VIDEO_ID_RE.test(id))
        .slice(0, 60)
    );
    if (VIDEO_ID_RE.test(videoId)) excludeIds.add(videoId);

    const excludeTitles = [
      title,
      ...excludeTitlesRaw
        .split('||')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 40),
    ].filter(Boolean);

    const combined = `${title} ${artist}`;
    const validLangs: TrackLanguage[] = [
      'sandalwood', 'bollywood', 'tollywood', 'kollywood', 'punjabi', 'english', 'korean',
    ];
    const language: TrackLanguage = validLangs.includes(langParam as TrackLanguage)
      ? (langParam as TrackLanguage)
      : detectLanguage(combined);

    const validMoods: TrackMood[] = ['romantic', 'emotional', 'breakup', 'party', 'chill', 'old', 'new'];
    const mood: TrackMood = validMoods.includes(moodParam as TrackMood)
      ? (moodParam as TrackMood)
      : detectMood(combined);

    const era: TrackEra =
      eraParam === 'old' || eraParam === 'new' ? (eraParam as TrackEra) : detectEra(combined);

    try {
      // 1) Official YouTube Music Up-Next Neural Radio (fast, accurate language/mood match!)
      const upNextPool = VIDEO_ID_RE.test(videoId)
        ? await fetchYouTubeMusicUpNext(videoId, { language, mood, era })
        : [];

      const pools: MusicTrackPayload[][] = [];
      if (upNextPool.length > 0) {
        pools.push(upNextPool);
      }

      // 2) If Up-Next returned fewer than 18 unique tracks, also query 2 Topic artist seeds
      if (upNextPool.length < 18) {
        const moodSeeds = LANGUAGE_MOOD_SEEDS[language]?.[mood];
        const artistSeeds = LANGUAGE_ARTIST_SEEDS[language] || LANGUAGE_ARTIST_SEEDS.global;
        const candidatePool = moodSeeds && moodSeeds.length >= 2
          ? [...moodSeeds, ...artistSeeds]
          : [...artistSeeds];
        const offset = Math.floor(Math.random() * candidatePool.length);
        const q1 = candidatePool[offset % candidatePool.length];
        const q2 = candidatePool[(offset + 1) % candidatePool.length];
        const extraPools = await Promise.all([
          searchMusicTracks(q1, 14, { language, mood, era }, 'topic'),
          searchMusicTracks(q2, 14, { language, mood, era }, 'topic'),
        ]);
        pools.push(...extraPools);
      }

      const tracks = buildDiverseUniqueTracks(pools, excludeIds, excludeTitles, 26);
      res.json({
        context: { language, mood, era },
        tracks,
      });
    } catch (error) {
      console.error('Recommendations error:', error);
      res.status(502).json({ error: 'Unable to fetch diverse recommendations right now.' });
    }
  });

  // Fresh New Releases feed (YouTube Music - Topic tracks!)
  app.get('/api/music/new-releases', async (req, res) => {
    const langParam = typeof req.query.language === 'string' ? req.query.language.toLowerCase().trim() : 'all';

    const queryByLang: Record<string, string> = {
      all: 'latest new Bollywood Kannada 2025 2026 hit song',
      sandalwood: 'latest new Kannada Sandalwood 2025 2026 song',
      bollywood: 'latest new Bollywood Hindi 2025 2026 song',
      tollywood: 'latest new Telugu 2025 2026 song',
      kollywood: 'latest new Tamil 2025 2026 song',
      punjabi: 'latest new Punjabi 2025 2026 song',
      english: 'new English pop 2025 2026 song',
    };

    const safeKey = Object.prototype.hasOwnProperty.call(queryByLang, langParam) ? langParam : 'all';
    const langHint: TrackLanguage | undefined = safeKey === 'all' ? undefined : (safeKey as TrackLanguage);

    try {
      const raw = await searchMusicTracks(queryByLang[safeKey], 14, { language: langHint, era: 'new' }, 'topic');
      const tracks = buildDiverseUniqueTracks([raw], new Set(), [], 12);
      res.json({ language: safeKey, updatedAt: Date.now(), tracks });
    } catch (error) {
      console.error('New releases error:', error);
      res.status(502).json({ error: 'Unable to fetch new releases right now.' });
    }
  });

  // DAILY HOMEPAGE UPDATES: Daily New Releases + Most Watched Viral Songs (refreshes automatically by calendar day)
  const dailyUpdatesCache = new Map<
    string,
    {
      dateKey: string;
      updatedAt: number;
      newReleases: MusicTrackPayload[];
      mostWatched: MusicTrackPayload[];
    }
  >();

  app.get('/api/music/daily-updates', async (req, res) => {
    const langParam = typeof req.query.language === 'string' ? req.query.language.toLowerCase().trim() : 'all';
    const validKeys = ['all', 'sandalwood', 'bollywood', 'tollywood', 'kollywood', 'punjabi', 'english'];
    const safeKey = validKeys.includes(langParam) ? langParam : 'all';
    const dateKey = new Date().toISOString().slice(0, 10); // YYYY-MM-DD daily refresh key
    const cacheKey = `${dateKey}:${safeKey}`;

    const cached = dailyUpdatesCache.get(cacheKey);
    if (cached && Date.now() - cached.updatedAt < 45 * 60 * 1000) {
      res.json(cached);
      return;
    }

    const newQueries: Record<string, string> = {
      all: 'latest new hit songs 2025 2026 Bollywood Kannada',
      sandalwood: 'latest new Kannada Sandalwood 2025 2026 hit songs',
      bollywood: 'latest new Bollywood Hindi 2025 2026 hit songs',
      tollywood: 'latest new Telugu Tollywood 2025 2026 hit songs',
      kollywood: 'latest new Tamil Kollywood 2025 2026 hit songs',
      punjabi: 'latest new Punjabi 2025 2026 hit songs',
      english: 'latest new English pop 2025 2026 hit songs',
    };

    const mostWatchedQueries: Record<string, string> = {
      all: 'most viewed trending Indian music video songs 2025 2026',
      sandalwood: 'most watched Kannada Sandalwood hit video songs',
      bollywood: 'most watched Bollywood Hindi hit songs 100M views',
      tollywood: 'most watched Telugu Tollywood chartbuster songs',
      kollywood: 'most watched Tamil Kollywood hit songs Anirudh',
      punjabi: 'most watched Punjabi hit songs Diljit Karan Aujla',
      english: 'most watched global pop hit songs billion views',
    };

    const langHint: TrackLanguage | undefined = safeKey === 'all' ? undefined : (safeKey as TrackLanguage);

    try {
      const [newRaw, watchedRaw] = await Promise.all([
        searchMusicTracks(newQueries[safeKey], 14, { language: langHint, era: 'new' }, 'topic'),
        searchMusicTracks(mostWatchedQueries[safeKey], 14, { language: langHint }, 'topic'),
      ]);

      const newReleases = buildDiverseUniqueTracks([newRaw], new Set(), [], 12);
      const excludeIds = new Set(newReleases.map((t) => t.videoId));
      const excludeTitles = newReleases.map((t) => t.title);
      const mostWatched = buildDiverseUniqueTracks([watchedRaw], excludeIds, excludeTitles, 12);

      const payload = {
        dateKey,
        updatedAt: Date.now(),
        newReleases,
        mostWatched:
          mostWatched.length > 0 ? mostWatched : buildDiverseUniqueTracks([watchedRaw], new Set(), [], 12),
      };
      setBoundedMapEntry(
        dailyUpdatesCache,
        cacheKey,
        payload,
        MAX_DAILY_CACHE_ENTRIES,
        (entry) => Date.now() - entry.updatedAt >= 45 * 60 * 1000
      );
      res.json(payload);
    } catch (error) {
      console.error('Daily updates error:', error);
      res.status(502).json({ error: 'Unable to fetch daily updates right now.' });
    }
  });

  // Official YouTube Music "- Topic" Studio Audio Feed (100% pure studio masters, zero video intros, exact vocal sync timing)
  const normalizeFeedLanguage = (raw: string): string => {
    const aliasMap: Record<string, string> = {
      hindi: 'bollywood',
      kannada: 'sandalwood',
      telugu: 'tollywood',
      tamil: 'kollywood',
    };
    const mapped = aliasMap[raw] || raw;
    const validLangs = new Set(['all', 'sandalwood', 'bollywood', 'tollywood', 'kollywood', 'punjabi', 'english']);
    return validLangs.has(mapped) ? mapped : 'all';
  };

  app.get('/api/music/topic-songs', async (req, res) => {
    const langParam = typeof req.query.language === 'string' ? req.query.language.toLowerCase().trim() : 'all';
    const safeKey = normalizeFeedLanguage(langParam);

    // Focused 2-word YouTube Music queries reliably return authentic "- Topic" studio songs
    const topicQueries: Record<string, [string, string, string]> = {
      all: ['Arijit Singh', 'Sonu Nigam Kannada', 'Anirudh Ravichander'],
      sandalwood: ['Vijay Prakash', 'Sonu Nigam Kannada', 'Sanjith Hegde'],
      bollywood: ['Arijit Singh', 'Shreya Ghoshal', 'Vishal Mishra'],
      tollywood: ['Sid Sriram', 'Thaman S Telugu', 'Devi Sri Prasad'],
      kollywood: ['Anirudh Ravichander', 'A R Rahman Tamil', 'Sid Sriram Tamil'],
      punjabi: ['Diljit Dosanjh', 'Karan Aujla', 'AP Dhillon'],
      english: ['The Weeknd', 'Dua Lipa', 'Ed Sheeran'],
    };

    const langHint: TrackLanguage | undefined = safeKey === 'all' ? undefined : (safeKey as TrackLanguage);
    const [q1, q2, q3] = topicQueries[safeKey];

    try {
      const [b1, b2, b3] = await Promise.all([
        searchViaYouTubeMusicSongs(q1, 10, { language: langHint, mediaType: 'audio' }, 'songs'),
        searchViaYouTubeMusicSongs(q2, 10, { language: langHint, mediaType: 'audio' }, 'songs'),
        searchViaYouTubeMusicSongs(q3, 10, { language: langHint, mediaType: 'audio' }, 'songs'),
      ]);
      const [e1, e2, e3] = await Promise.all([
        filterEmbeddableTracks(b1),
        filterEmbeddableTracks(b2),
        filterEmbeddableTracks(b3),
      ]);
      let combined = buildDiverseUniqueTracks([e1, e2, e3], new Set(), [], 18);
      if (combined.length < 8) {
        // Query official YouTube Auto-Generated "- Topic" ("Provided to YouTube") studio masters directly
        const [t1, t2, t3] = await Promise.all([
          searchMusicTracks(`"Provided to YouTube" ${q1}`, 10, { language: langHint, mediaType: 'audio' }, 'topic'),
          searchMusicTracks(`"Provided to YouTube" ${q2}`, 10, { language: langHint, mediaType: 'audio' }, 'topic'),
          searchMusicTracks(`"Provided to YouTube" ${q3}`, 10, { language: langHint, mediaType: 'audio' }, 'topic'),
        ]);
        const filterTopicFirst = (list: MusicTrackPayload[]) => {
          const onlyTopic = list.filter((x) => x.isTopicAudio);
          return onlyTopic.length >= 3 ? onlyTopic : list;
        };
        combined = buildDiverseUniqueTracks(
          [combined, filterTopicFirst(t1), filterTopicFirst(t2), filterTopicFirst(t3)],
          new Set(),
          [],
          18
        );
      }
      res.json({ language: safeKey, tracks: combined });
    } catch (error) {
      console.error('Topic songs error:', error);
      res.status(502).json({ error: 'Unable to load Topic studio audio right now.' });
    }
  });

  // Dedicated Official HD Music Videos Feed (strictly separate from Topic Audio — adaptive 480p/720p/1080p+ video playback!)
  app.get('/api/music/official-videos', async (req, res) => {
    const langParam = typeof req.query.language === 'string' ? req.query.language.toLowerCase().trim() : 'all';
    const safeKey = normalizeFeedLanguage(langParam);

    const videoQueries: Record<string, [string, string]> = {
      all: ['latest Indian official music video 4K 2025', 'trending Hindi Kannada official video song'],
      sandalwood: ['Kannada official HD video song 2025', 'Sandalwood hit official music video'],
      bollywood: ['Bollywood official 4K music video 2025', 'Arijit Singh official music video'],
      tollywood: ['Telugu official 4K video song 2025', 'Tollywood hit official music video'],
      kollywood: ['Tamil official 4K video song 2025', 'Anirudh official music video'],
      punjabi: ['Punjabi official 4K music video 2025', 'Diljit Dosanjh Karan Aujla official video'],
      english: ['official music video 4K pop hits 2025', 'The Weeknd Dua Lipa official music video'],
    };

    const langHint: TrackLanguage | undefined = safeKey === 'all' ? undefined : (safeKey as TrackLanguage);
    const [q1, q2] = videoQueries[safeKey];

    try {
      const [v1, v2] = await Promise.all([
        searchMusicTracks(q1, 10, { language: langHint, mediaType: 'video' }, 'video'),
        searchMusicTracks(q2, 10, { language: langHint, mediaType: 'video' }, 'video'),
      ]);
      const forceVideoFlag = (list: MusicTrackPayload[]) =>
        list
          .filter((x) => !x.isTopicAudio)
          .map((x) => ({ ...x, mediaType: 'video' as const, isTopicAudio: false }));
      const combined = buildDiverseUniqueTracks(
        [forceVideoFlag(v1), forceVideoFlag(v2)],
        new Set(),
        [],
        16
      );
      res.json({ language: safeKey, tracks: combined });
    } catch (error) {
      console.error('Official videos error:', error);
      res.status(502).json({ error: 'Unable to load Official HD Music Videos right now.' });
    }
  });

  // Top Artist (Singers, Musicians/Composers & Lyricists) songs lookup across all languages
  app.get('/api/music/artist-tracks', async (req, res) => {
    const name = typeof req.query.name === 'string' ? req.query.name.trim().slice(0, 80) : '';
    const role = typeof req.query.role === 'string' ? req.query.role.trim().toLowerCase() : 'singer';
    const langParam = typeof req.query.language === 'string' ? req.query.language.trim().toLowerCase() : '';
    if (!name) {
      res.status(400).json({ error: 'Artist name required' });
      return;
    }

    const roleHint =
      role === 'lyricist' ? 'best written songs lyrics' : role === 'musician' ? 'best music composer hit songs' : 'best hit songs';
    const langLabel = LANGUAGE_LABELS[langParam as TrackLanguage] || '';
    const query = `${name} ${langLabel} ${roleHint}`.trim();

    try {
      const raw = await searchMusicTracks(query, 18, {}, 'topic');
      const tracks = buildDiverseUniqueTracks([raw], new Set(), [], 16);
      res.json({ name, role, tracks });
    } catch (error) {
      console.error('Artist tracks error:', error);
      res.status(502).json({ error: 'Unable to load artist tracks right now.' });
    }
  });

  // REAL ARTIST / SINGER / MUSICIAN / LYRICIST PROFILE PHOTO RESOLVER
  // Uses Deezer Artist API (studio square portraits, throttled to prevent burst limits)
  // + Wikipedia REST Summary (great for Indian composers & lyricists) + YouTube Music fallback
  const artistPhotoCache = new Map<string, { url: string | null; fetchedAt: number }>();
  const ARTIST_WIKI_TITLES: Record<string, string> = {
    'arjun janya': 'Arjun_Janya',
    'vijay prakash': 'Vijay_Prakash',
    'sanjith hegde': 'Sanjith_Hegde',
    'charan raj': 'Charan_Raj_(composer)',
    'jayanth kaikini': 'Jayanth_Kaikini',
    'v. nagendra prasad': 'V._Nagendra_Prasad',
    'raghu dixit': 'Raghu_Dixit',
    'arijit singh': 'Arijit_Singh',
    'shreya ghoshal': 'Shreya_Ghoshal',
    'sonu nigam': 'Sonu_Nigam',
    'a. r. rahman': 'A._R._Rahman',
    'pritam': 'Pritam_Chakraborty',
    'irshad kamil': 'Irshad_Kamil',
    'amitabh bhattacharya': 'Amitabh_Bhattacharya',
    'sid sriram': 'Sid_Sriram',
    'devi sri prasad': 'Devi_Sri_Prasad',
    'thaman s': 'Thaman_S',
    'ananth sriram': 'Ananta_Sriram',
    'anirudh ravichander': 'Anirudh_Ravichander',
    'yuvan shankar raja': 'Yuvan_Shankar_Raja',
    'chinmayi sripada': 'Chinmayi_Sripada',
    'vairamuthu': 'Vairamuthu',
    'diljit dosanjh': 'Diljit_Dosanjh',
    'karan aujla': 'Karan_Aujla',
    'b praak': 'B_Praak',
    'jaani': 'Jaani_(songwriter)',
    'the weeknd': 'The_Weeknd',
    'ed sheeran': 'Ed_Sheeran',
    'billie eilish': 'Billie_Eilish',
    'hans zimmer': 'Hans_Zimmer',
    'taylor swift': 'Taylor_Swift',
  };

  async function resolveArtistPhotoUrl(artistName: string): Promise<string | null> {
    const key = artistName.trim().toLowerCase();
    if (!key) return null;

    const cached = artistPhotoCache.get(key);
    if (cached && cached.url && Date.now() - cached.fetchedAt < 24 * 60 * 60 * 1000) {
      return cached.url;
    }

    const wikiTitle = ARTIST_WIKI_TITLES[key] || artistName.trim().replace(/\s+/g, '_');

    // 1) Deezer Artist Profile Photo (clean centered square studio portrait)
    let resolved: string | null = null;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3500);
      const r = await fetch(
        `https://api.deezer.com/search/artist?q=${encodeURIComponent(artistName)}&limit=3`,
        { signal: ctrl.signal, headers: { 'User-Agent': 'VishalWave/3.0' } }
      );
      clearTimeout(timer);
      if (r.ok) {
        const json = (await r.json()) as {
          data?: Array<{
            name?: string;
            picture_big?: string;
            picture_medium?: string;
            picture?: string;
          }>;
        };
        const items = json.data || [];
        const normalizedTarget = key.replace(/[^a-z0-9]/g, '');
        const best =
          items.find((it) => {
            const n = (it.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
            return n === normalizedTarget || n.includes(normalizedTarget) || normalizedTarget.includes(n);
          }) || items[0];
        const candidate = best?.picture_medium || best?.picture_big || best?.picture || '';
        if (
          candidate &&
          candidate.startsWith('http') &&
          !candidate.includes('/artist//') &&
          !candidate.includes('d41d8cd98f00b204e9800998ecf8427e')
        ) {
          resolved = candidate;
        }
      }
    } catch {
      // Fall through to Wikipedia
    }

    // 2) Wikipedia REST Summary Portrait (for lyricists, composers & any Deezer miss)
    if (!resolved) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 3500);
        const r = await fetch(
          `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(wikiTitle)}`,
          {
            signal: ctrl.signal,
            headers: {
              'User-Agent': 'VishalWave/3.0 (https://vishal-wave.run.app)',
              Accept: 'application/json',
            },
          }
        );
        clearTimeout(timer);
        if (r.ok) {
          const json = (await r.json()) as {
            thumbnail?: { source?: string };
            originalimage?: { source?: string };
          };
          const src = json.thumbnail?.source || json.originalimage?.source || '';
          if (src.startsWith('http')) resolved = src;
        }
      } catch {
        // Fall through to YouTube Music
      }
    }

    // 3) Final fallback: YouTube Music top artwork for artist
    if (!resolved) {
      try {
        const tracks = await searchMusicTracks(`${artistName} best songs`, 3, {}, 'topic');
        const thumb = tracks[0]?.highResThumbnail || tracks[0]?.thumbnail || '';
        if (thumb.startsWith('http')) resolved = thumb;
      } catch {
        // Ignore fallback failure
      }
    }

    if (resolved) {
      setBoundedMapEntry(
        artistPhotoCache,
        key,
        { url: resolved, fetchedAt: Date.now() },
        MAX_ARTIST_PHOTO_CACHE_ENTRIES,
        (entry) => Date.now() - entry.fetchedAt >= 24 * 60 * 60 * 1000
      );
    }
    return resolved;
  }

  app.get('/api/music/artist-photos', async (req, res) => {
    const rawNames = typeof req.query.names === 'string' ? req.query.names : '';
    const names = rawNames
      .split('||')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 40);

    if (names.length === 0) {
      res.json({ photos: {} });
      return;
    }

    // Throttled worker pool (max 4 concurrent requests so Deezer never hits quota bursts)
    const photos: Record<string, string> = {};
    let idx = 0;
    const workerCount = Math.min(4, names.length);
    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        while (idx < names.length) {
          const currentIdx = idx++;
          const name = names[currentIdx];
          const url = await resolveArtistPhotoUrl(name);
          if (url) photos[name] = url;
        }
      })
    );

    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.json({ photos });
  });

  // Live DSP Audio Edition & Official HD Video Switch Lookup:
  // Supports 8D Surround, Bass Boosted, Dolby Atmos 3D/360°, Slowed+Reverb, Official Music Video, Embeddable Recovery, and Topic Audio!
  app.get('/api/music/alternate', async (req, res) => {
    const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 120) : '';
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 80) : '';
    const excludeRaw = typeof req.query.exclude === 'string' ? req.query.exclude.trim() : '';
    const excludeSet = new Set(excludeRaw.split(',').map((s) => s.trim()).filter(Boolean));
    const dspMix = typeof req.query.dsp === 'string' ? req.query.dsp.toLowerCase().trim() : '';
    const durRaw = Number(req.query.duration);
    const expectedDuration = Number.isFinite(durRaw) && durRaw > 20 && durRaw <= 900 ? durRaw : 0;

    if (!title) return res.status(400).json({ error: 'Title required.' });

    // Clean parenthetical "(From ...)" and pipe/descriptor suffixes so alternate searches match cleanly
    const cleanTitle =
      title
        .replace(/\s*\(from\s+[^)]+\)/gi, '')
        .replace(/\s*\|\s*.*$/g, '')
        .replace(/\s*[-–—]\s*(?:official\s*)?(?:video\s*song|audio\s*song|full\s*song|lyrical\s*video|lyrics?).*$/i, '')
        .trim() || title;
    const shortArtist = artist.split(/[,&|]/)[0]?.trim() || '';

    const dspHintPatterns: Record<string, RegExp> = {
      '8d': /\b(8d|16d|360|binaural|surround)\b/i,
      bass: /\b(bass\s*boost|bass\s*boosted|extra\s*bass|car\s*bass|extreme\s*bass|bass\s*trap|bass\s*mix)\b/i,
      dolby: /\b(dolby|atmos|3d\s*audio|3d\s*song|spatial|surround|8d|360)\b/i,
      slowed: /\b(slowed|reverb|lofi|lo-fi)\b/i,
    };
    const requiredDspPattern = dspHintPatterns[dspMix] || null;

    const pickVerifiedMatch = async (candidates: MusicTrackPayload[]): Promise<MusicTrackPayload | null> => {
      const embeddable = await filterEmbeddableTracks(candidates);
      const valid = embeddable.filter((c) => {
        if (!c?.videoId || excludeSet.has(c.videoId)) return false;
        if (!isStrictSongMatch(cleanTitle, shortArtist, c)) return false;
        if (requiredDspPattern) {
          const dspHay = `${c.title || ''} ${c.rawTitle || ''} ${c.artist || ''}`;
          if (!requiredDspPattern.test(dspHay)) return false;
        }
        if (expectedDuration > 30 && c.durationSeconds > 30 && dspMix !== 'slowed') {
          const maxTolerance = Math.max(45, expectedDuration * 0.45);
          if (Math.abs(c.durationSeconds - expectedDuration) > maxTolerance) return false;
        }
        return true;
      });
      if (valid.length === 0) return null;

      // Rank candidates so exact-duration & desired audio/video type win consistently
      valid.sort((a, b) => {
        const typeScore = (c: MusicTrackPayload) => {
          const hay = `${c.rawTitle || ''} ${c.title || ''} ${c.artist || ''}`.toLowerCase();
          if (dspMix === 'video') {
            let s = c.isTopicAudio ? -75 : 14;
            if (/\b(official\s*music\s*video|official\s*video|full\s*video\s*song|official\s*4k|4k\s*video|video\s*song)\b/i.test(hay)) {
              s += 42;
            }
            if (/\b(4k|uhd|2160p|1080p|full\s*hd)\b/i.test(hay)) {
              s += 22;
            }
            if (/\b(vevo|sony\s*music|t-series|zee\s*music|yrf|saregama|aditya\s*music|lahari|anand\s*audio|mrt\s*music|junglee\s*music|tips\s*official|think\s*music|speed\s*records|white\s*hill|jass\s*records|times\s*music|eros\s*now|dharma|svf|geet\s*mp3|desi\s*melodies|prk\s*audio|a2\s*music|jhankar\s*music|ashwini|geetha\s*arts|universal\s*music|warner\s*music|atlantic\s*records|columbia\s*records|republic\s*records|interscope|def\s*jam|hybe|jyp|smtown|yg\s*entertainment)\b/i.test(hay)) {
              s += 40;
            }
            if (
              /\b(7clouds|lyric(?:s|al)?|audio\s*(?:only|song)?|provided\s*to\s*youtube|-\s*topic|jukebox|whatsapp\s*status|status|shorts?|teaser|promo|trailer|reaction|cover|karaoke|making|behind\s*the\s*scenes|interview|reel|ringtone|lofi|slowed|reverb|8d)\b/i.test(hay) &&
              !/\b(official\s*music\s*video|official\s*video|full\s*video\s*song)\b/i.test(hay)
            ) {
              s -= 75;
            }
            if (c.views > 5_000_000) s += 12;
            if (c.views > 25_000_000) s += 10;
            return s;
          }
          return c.isTopicAudio ? 45 : -5;
        };
        const durPenalty = (c: MusicTrackPayload) =>
          expectedDuration > 30 && c.durationSeconds > 30 && dspMix !== 'slowed'
            ? Math.min(40, Math.abs(c.durationSeconds - expectedDuration) * 0.45)
            : 0;
        return typeScore(b) - durPenalty(b) - (typeScore(a) - durPenalty(a));
      });
      return valid[0] || null;
    };

    try {
      if (dspMix === 'topic') {
        const ytmCandidates = await searchViaYouTubeMusicSongs(`${cleanTitle} ${shortArtist}`, 8, {}, 'songs');
        const ytmMatch = await pickVerifiedMatch(ytmCandidates);
        if (ytmMatch) return res.json({ track: ytmMatch });

        const providedCandidates = await searchMusicTracks(
          `${cleanTitle} ${shortArtist} official audio`,
          10,
          { mediaType: 'audio' },
          'none'
        );
        const providedMatch = await pickVerifiedMatch(providedCandidates);
        if (providedMatch) return res.json({ track: providedMatch });
        return res.status(404).json({ error: 'No verified Topic stream found for this exact song.' });
      }

      if (dspMix === 'embeddable') {
        // Explicit YouTube Data API videoEmbeddable=true recovery for the EXACT same song
        const queries = [
          `${cleanTitle} ${shortArtist} lyrical video`,
          `${cleanTitle} ${shortArtist} official audio`,
          `${cleanTitle} ${shortArtist} song`,
        ];
        for (const q of queries) {
          const apiHits = await searchViaYouTubeApi(q, 10, { mediaType: 'audio' });
          if (apiHits && apiHits.length > 0) {
            const match = await pickVerifiedMatch(apiHits);
            if (match) return res.json({ track: match });
          }
          const pubHits = await searchViaYouTubePublic(q, 10, { mediaType: 'audio' });
          const pubMatch = await pickVerifiedMatch(pubHits);
          if (pubMatch) return res.json({ track: pubMatch });
        }
        return res.status(404).json({ error: 'No embeddable alternate stream found for this exact song.' });
      }

      if (dspMix === 'video') {
        const [vidHits, ytPubHits, hd4kHits] = await Promise.all([
          searchMusicTracks(`${cleanTitle} ${shortArtist} official music video`, 10, { mediaType: 'video' }, 'video'),
          searchViaYouTubePublic(`${cleanTitle} ${shortArtist} official video song`, 10, { mediaType: 'video' }),
          searchViaYouTubePublic(`${cleanTitle} ${shortArtist} official 4K music video`, 10, { mediaType: 'video' }),
        ]);
        const match = await pickVerifiedMatch([...hd4kHits, ...vidHits, ...ytPubHits]);
        if (match) return res.json({ track: match });
        const fallbackVideo = await searchMusicTracks(`${cleanTitle} ${shortArtist} video song`, 10, { mediaType: 'video' }, 'none');
        const fbMatch = await pickVerifiedMatch(fallbackVideo);
        if (fbMatch) return res.json({ track: fbMatch });
        return res.status(404).json({ error: 'No verified HD music video found for this exact song.' });
      }

      const queryMap: Record<string, string[]> = {
        '8d': [`${cleanTitle} ${shortArtist} 8D audio`, `${cleanTitle} 8D audio headphones`],
        bass: [
          `${cleanTitle} ${shortArtist} bass boosted`,
          `${cleanTitle} bass boosted`,
          `${cleanTitle} car bass boost`,
        ],
        dolby: [
          `${cleanTitle} ${shortArtist} dolby atmos`,
          `${cleanTitle} dolby atmos`,
          `${cleanTitle} ${shortArtist} 3D audio`,
        ],
        slowed: [`${cleanTitle} ${shortArtist} slowed reverb`, `${cleanTitle} slowed reverb`],
      };

      const queries = queryMap[dspMix] || [`${cleanTitle} ${shortArtist} official audio`];

      for (const q of queries) {
        const candidates = await searchMusicTracks(q, 10, {}, 'none');
        const alternate = await pickVerifiedMatch(candidates);
        if (alternate) {
          return res.json({ track: alternate });
        }
      }

      return res.status(404).json({ error: 'No verified alternate stream found for this exact song.' });
    } catch {
      res.status(502).json({ error: 'Unable to find alternate stream.' });
    }
  });

  // Curated playlist loader
  app.get('/api/music/playlist-seed', async (req, res) => {
    const topic = typeof req.query.topic === 'string' ? req.query.topic.trim().slice(0, 90) : '';
    if (!topic) return res.status(400).json({ error: 'Topic is required.' });
    try {
      const raw = await searchMusicTracks(topic, 16, {}, 'none');
      const tracks = buildDiverseUniqueTracks([raw], new Set(), [], 14);
      res.json({ topic, tracks });
    } catch (error) {
      console.error('Playlist seed error:', error);
      res.status(502).json({ error: 'Unable to load playlist tracks.' });
    }
  });

  // Multi-tier SSRF-safe High-Quality Offline Audio Download Proxy
  // Tier 1: Apple iTunes Plus 256kbps AAC (.m4a normalized to audio/mp4)
  // Tier 2: Deezer MP3 fallback (ensures Indian Bollywood/Sandalwood & global songs download cleanly)
  app.get('/api/music/offline-audio', async (req, res) => {
    const rawTitle = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 120) : '';
    const rawArtist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 100) : '';
    const videoId = typeof req.query.videoId === 'string' ? req.query.videoId.trim() : '';
    const requestedDsp = typeof req.query.dsp === 'string' ? req.query.dsp.trim().toLowerCase() : 'normal';

    if (!rawTitle || (videoId && !VIDEO_ID_RE.test(videoId))) {
      return res.status(400).json({ error: 'Invalid track parameters for offline download.' });
    }

    const cleanTitle = rawTitle
      .replace(/[\(\[\{].*?[\)\]\}]/g, ' ')
      .replace(/\|.*$/g, '')
      .replace(/\b(?:official|video|audio|song|full|lyrical|lyrics|hd|4k|8k|hq|remix|8d|16d|3d|dolby|atmos|bass\s*boosted|slowed|reverb|topic|feat\.?|ft\.?)\b/gi, ' ')
      .replace(/[^\p{L}\p{N}\s'&-]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim() || rawTitle;
    const dashParts = cleanTitle.split(/\s+[-–—]\s+/).map((s) => s.trim()).filter(Boolean);
    const shortTitlePart = dashParts.length >= 2 ? dashParts[0] : '';
    const primaryArtist = rawArtist
      .split(/[,&|]/)[0]
      ?.replace(/\s*-\s*Topic$/i, '')
      .replace(/\b(?:VEVO|Official)\b/gi, '')
      .trim() || '';

    const searchTerms = Array.from(
      new Set(
        [
          `${cleanTitle} ${primaryArtist}`.trim(),
          cleanTitle,
          shortTitlePart ? `${shortTitlePart} ${primaryArtist}`.trim() : '',
          shortTitlePart,
          `${rawTitle} ${primaryArtist}`.trim(),
        ].filter((t) => t.length >= 2)
      )
    );

    try {
      let matchedUrl: string | null = null;
      let matchedArtist = primaryArtist || rawArtist;
      let qualityLabel = '320kbps AAC Studio';
      let forcedContentType: string | null = null;

      // Tier 0: Full-length 320kbps / 160kbps AAC studio track resolver (plays complete song offline!)
      const fullDurationSec = Number(req.query.duration || 0);
      const fullStream = await resolveFullLengthAudioStream({
        title: rawTitle,
        artist: rawArtist,
        videoId,
        durationSeconds: Number.isFinite(fullDurationSec) ? fullDurationSec : undefined,
        quality: 'high',
      });
      if (fullStream?.upstreamUrl && isAllowedStreamUrl(fullStream.upstreamUrl)) {
        matchedUrl = fullStream.upstreamUrl;
        matchedArtist = fullStream.matchedArtist || matchedArtist;
        qualityLabel = fullStream.qualityLabel;
        forcedContentType = fullStream.contentType;
      }

      // Tier 1: Apple iTunes Plus 256kbps AAC fallback
      if (!matchedUrl) {
        for (const term of searchTerms) {
          for (const country of ['IN', 'US', 'GB']) {
          const params = new URLSearchParams({
            term,
            media: 'music',
            entity: 'song',
            country,
            limit: '5',
          });
          const lookupRes = await fetch(`https://itunes.apple.com/search?${params.toString()}`, {
            signal: AbortSignal.timeout(5500),
          }).catch(() => null);
          if (!lookupRes?.ok) continue;

          const lookupJson = (await lookupRes.json()) as {
            results?: Array<{ artistName?: string; previewUrl?: string }>;
          };
          const candidate = (lookupJson.results || []).find(
            (r) => typeof r.previewUrl === 'string' && r.previewUrl.startsWith('https://')
          );
          if (candidate?.previewUrl) {
            matchedUrl = candidate.previewUrl;
            matchedArtist = candidate.artistName || matchedArtist;
            qualityLabel = '256kbps AAC Hi-Res';
            forcedContentType = 'audio/mp4';
            break;
            }
          }
          if (matchedUrl) break;
        }
      }

      // Tier 2: Deezer MP3 fallback if iTunes had no match
      if (!matchedUrl) {
        for (const term of searchTerms) {
          const dzRes = await fetch(
            `https://api.deezer.com/search?q=${encodeURIComponent(term)}&limit=5`,
            { signal: AbortSignal.timeout(5500) }
          ).catch(() => null);
          if (!dzRes?.ok) continue;
          const dzJson = (await dzRes.json()) as {
            data?: Array<{ preview?: string; artist?: { name?: string } }>;
          };
          const hit = (dzJson.data || []).find(
            (d) => typeof d.preview === 'string' && d.preview.startsWith('https://')
          );
          if (hit?.preview) {
            matchedUrl = hit.preview;
            matchedArtist = hit.artist?.name || matchedArtist;
            qualityLabel = 'High-Quality MP3';
            forcedContentType = 'audio/mpeg';
            break;
          }
        }
      }

      if (!matchedUrl) {
        return res.status(404).json({
          error: 'No downloadable audio catalog match found for this track. You can also import MP3/FLAC files in Offline Vault.',
        });
      }

      const parsedUrl = new URL(matchedUrl);
      if (parsedUrl.protocol !== 'https:' || !isAllowedAudioHost(parsedUrl.hostname)) {
        return res.status(403).json({ error: 'Upstream audio host is not allowed.' });
      }

      const audioRes = await fetch(parsedUrl.toString(), { signal: AbortSignal.timeout(35000) });
      if (!audioRes.ok) return res.status(502).json({ error: 'Failed to download offline audio.' });

      const buffer = Buffer.from(await audioRes.arrayBuffer());
      res.setHeader('Content-Type', forcedContentType || audioRes.headers.get('content-type') || 'audio/mp4');
      res.setHeader('Content-Length', String(buffer.length));
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Expose-Headers', 'X-Track-Artist, X-Audio-Quality, X-Dsp-Profile');
      res.setHeader('X-Track-Artist', encodeURIComponent(matchedArtist));
      res.setHeader('X-Audio-Quality', qualityLabel);
      res.setHeader('X-Dsp-Profile', requestedDsp || 'normal');
      res.send(buffer);
    } catch (error) {
      console.error('Offline audio download error:', error);
      res.status(502).json({ error: 'Could not package offline audio right now.' });
    }
  });

  // Resolve full-length HTTP Range-capable audio stream URL for uninterrupted lock-screen / background playback
  app.get('/api/music/stream-resolve', async (req, res) => {
    const rawTitle = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 160) : '';
    const rawArtist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 140) : '';
    const videoId = typeof req.query.videoId === 'string' ? req.query.videoId.trim() : '';
    const quality = typeof req.query.quality === 'string' ? req.query.quality.trim() : 'high';
    const durRaw = Number(req.query.duration);
    const durationSeconds =
      Number.isFinite(durRaw) && durRaw > 0 && durRaw <= 3600 ? durRaw : undefined;

    if (!rawTitle || (videoId && !VIDEO_ID_RE.test(videoId))) {
      return res.status(400).json({ error: 'Invalid track metadata.' });
    }

    try {
      const resolved = await resolveFullLengthAudioStream({
        title: rawTitle,
        artist: rawArtist,
        videoId: videoId || undefined,
        durationSeconds,
        quality,
      });

      if (!resolved) {
        return res.json({ found: false });
      }

      res.setHeader('Cache-Control', 'private, max-age=600');
      return res.json({
        found: true,
        streamUrl: `/api/music/audio-stream?token=${encodeURIComponent(resolved.token)}`,
        durationSeconds: resolved.durationSeconds,
        qualityLabel: resolved.qualityLabel,
        bitrateKbps: resolved.bitrateKbps,
        matchedTitle: resolved.matchedTitle,
        matchedArtist: resolved.matchedArtist,
      });
    } catch (error) {
      console.error('Stream resolve error:', error);
      return res.json({ found: false });
    }
  });

  // SSRF-safe HTTP 206 Partial Content Audio Range Stream Proxy (supports seeking, zero-stall background playback & Web Audio DSP)
  app.get('/api/music/audio-stream', async (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    const rawTitle = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 160) : '';
    const rawArtist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 140) : '';
    const videoId = typeof req.query.videoId === 'string' ? req.query.videoId.trim() : '';
    const quality = typeof req.query.quality === 'string' ? req.query.quality.trim() : 'high';
    const durRaw = Number(req.query.duration);
    const durationSeconds =
      Number.isFinite(durRaw) && durRaw > 0 && durRaw <= 3600 ? durRaw : undefined;

    let entry = token && /^[a-f0-9]{16,48}$/i.test(token) ? getResolvedStreamByToken(token) : null;
    if (!entry && rawTitle) {
      if (videoId && !VIDEO_ID_RE.test(videoId)) {
        return res.status(400).json({ error: 'Invalid videoId.' });
      }
      entry = await resolveFullLengthAudioStream({
        title: rawTitle,
        artist: rawArtist,
        videoId: videoId || undefined,
        durationSeconds,
        quality,
      });
    }

    if (!entry || !isAllowedStreamUrl(entry.upstreamUrl)) {
      return res.status(404).json({ error: 'Audio stream expired or unavailable.' });
    }

    const controller = new AbortController();
    let idleTimeoutId: NodeJS.Timeout | null = null;
    const resetIdleTimeout = () => {
      if (idleTimeoutId) clearTimeout(idleTimeoutId);
      idleTimeoutId = setTimeout(() => controller.abort(), 90000);
    };
    resetIdleTimeout();
    const clearIdleTimeout = () => {
      if (idleTimeoutId) {
        clearTimeout(idleTimeoutId);
        idleTimeoutId = null;
      }
    };
    res.on('close', () => {
      clearIdleTimeout();
      if (!res.writableEnded) {
        controller.abort();
      }
    });

    try {
      const upstreamHeaders: Record<string, string> = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      };
      const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
      if (rangeHeader && /^bytes=\d*-\d*$/i.test(rangeHeader)) {
        upstreamHeaders.Range = rangeHeader;
      }

      const upstreamRes = await fetch(entry.upstreamUrl, {
        headers: upstreamHeaders,
        signal: controller.signal,
      });

      if (!upstreamRes.ok && upstreamRes.status !== 206) {
        clearIdleTimeout();
        return res.status(502).json({ error: 'Upstream audio stream unavailable.' });
      }

      res.status(upstreamRes.status === 206 ? 206 : 200);
      res.setHeader(
        'Content-Type',
        upstreamRes.headers.get('content-type') || entry.contentType || 'audio/mp4'
      );
      res.setHeader('Accept-Ranges', 'bytes');
      const contentRange = upstreamRes.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      const contentLength = upstreamRes.headers.get('content-length');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      res.setHeader('Cache-Control', 'public, max-age=900');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');

      if (!upstreamRes.body) {
        clearIdleTimeout();
        return res.end();
      }

      const nodeStream = Readable.fromWeb(upstreamRes.body as unknown as import('node:stream/web').ReadableStream);
      nodeStream.on('data', resetIdleTimeout);
      nodeStream.on('error', () => {
        clearIdleTimeout();
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      res.on('finish', clearIdleTimeout);
      nodeStream.pipe(res);
    } catch (error) {
      clearIdleTimeout();
      if ((error as { name?: string })?.name === 'AbortError') return;
      if (!res.headersSent) {
        res.status(502).json({ error: 'Audio stream interrupted.' });
      }
    }
  });

  // SSRF-safe YouTube high-res cover proxy (supports 9:16 portrait crop, Offline Vault & Neon Color Sync)
  app.get('/api/music/cover/:videoId', async (req, res) => {
    const { videoId } = req.params;
    if (!VIDEO_ID_RE.test(videoId)) return res.status(400).json({ error: 'Invalid video ID.' });

    const candidates = [
      `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
      `https://i.ytimg.com/vi/${videoId}/hq720.jpg`,
      `https://i.ytimg.com/vi/${videoId}/sddefault.jpg`,
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    ];

    for (const ytUrl of candidates) {
      try {
        const imgRes = await fetch(ytUrl, { signal: AbortSignal.timeout(4500) });
        if (imgRes.ok) {
          const buffer = Buffer.from(await imgRes.arrayBuffer());
          if (buffer.length > 2800) {
            res.setHeader('Content-Type', imgRes.headers.get('content-type') || 'image/jpeg');
            res.setHeader('Cache-Control', 'public, max-age=604800');
            res.setHeader('Access-Control-Allow-Origin', '*');
            return res.send(buffer);
          }
        }
      } catch {
        // Try next resolution
      }
    }
    res.status(404).end();
  });

  // 15-Provider Lyrics System: List providers & live availability/capabilities
  app.get('/api/lyrics/providers', (_req, res) => {
    res.json({ providers: listLyricsProviders() });
  });

  // 15-Provider Lyrics System: Retrieve verified synced/word-level lyrics with smart fallback
  app.get('/api/lyrics', async (req, res) => {
    try {
      const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 180) : '';
      const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 180) : '';
      const album = typeof req.query.album === 'string' ? req.query.album.trim().slice(0, 180) : undefined;
      const videoIdRaw = typeof req.query.videoId === 'string' ? req.query.videoId.trim() : undefined;
      const videoId = videoIdRaw && VIDEO_ID_RE.test(videoIdRaw) ? videoIdRaw : undefined;
      const isrcRaw = typeof req.query.isrc === 'string' ? req.query.isrc.trim().slice(0, 24) : undefined;
      const isrc = isrcRaw && /^[A-Za-z0-9-]{8,20}$/.test(isrcRaw) ? isrcRaw : undefined;

      const durRaw = Number(req.query.duration);
      const durationSeconds =
        Number.isFinite(durRaw) && durRaw > 0 && durRaw <= 3600 ? durRaw : undefined;

      if (!title && !videoId) {
        return res.status(400).json({ error: 'Song title or videoId is required.' });
      }

      const preferredRaw = typeof req.query.preferred === 'string' ? req.query.preferred.trim() : 'auto';
      const preferredProvider: 'auto' | LyricsProviderId =
        preferredRaw === 'auto'
          ? 'auto'
          : isValidLyricsProviderId(preferredRaw)
            ? preferredRaw
            : 'auto';

      const manualRaw = typeof req.query.provider === 'string' ? req.query.provider.trim() : '';
      const manualProvider = isValidLyricsProviderId(manualRaw) ? manualRaw : undefined;

      const excludeRaw = typeof req.query.exclude === 'string' ? req.query.exclude : '';
      const excludeProviders: LyricsProviderId[] = excludeRaw
        .split(',')
        .map((s) => s.trim())
        .filter((s): s is LyricsProviderId => isValidLyricsProviderId(s))
        .slice(0, 15);

      const autoFallback = req.query.autoFallback !== 'false';

      const doc = await fetchLyricsWithSmartFallback({
        videoId,
        title,
        artist,
        album,
        durationSeconds,
        isrc,
        preferredProvider,
        manualProvider,
        excludeProviders,
        autoFallback,
      });

      res.setHeader('Cache-Control', 'private, max-age=300');
      res.json(doc);
    } catch (error) {
      console.error('Lyrics retrieval error:', error);
      res.status(502).json({
        error: 'Unable to retrieve lyrics right now.',
        status: 'provider_unavailable',
      });
    }
  });

  // Safe Mornye-Extension Repository Catalog (resilient + optional GitHub raw JSON URL)
  app.get('/api/extensions/registry', async (req, res) => {
    try {
      const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const customRepo = typeof req.query.repo === 'string' ? req.query.repo : undefined;
      const registry = await fetchMornyeExtensionRegistry(forceRefresh, customRepo);
      res.setHeader('Cache-Control', 'private, max-age=180');
      res.json(registry);
    } catch (error) {
      console.error('Extension registry fetch error:', error);
      res.status(502).json({
        error: 'Could not reach the Mornye extension repository right now.',
      });
    }
  });

  // Live interactive catalog search through enabled Mornye web-native extensions
  app.get('/api/extensions/search', async (req, res) => {
    const extId = typeof req.query.ext === 'string' ? req.query.ext.trim().slice(0, 48) : '';
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 90) : '';
    if (!q) return res.status(400).json({ error: 'Search query required.' });

    try {
      if (extId === 'ytmusic-spotiflac') {
        const raw = await searchMusicTracks(q, 10, {}, 'topic');
        const tracks = buildDiverseUniqueTracks([raw], new Set(), [], 8);
        return res.json({ extensionId: extId, tracks });
      }
      const hits = await searchExtensionCatalog(extId, q);
      const seeds: SpotifyTrackSeed[] = hits.map((h, i) => ({
        spotifyId: `${extId}_${i}`,
        title: h.title,
        artist: h.artist,
        album: h.album,
        cover: h.cover,
        durationSec: h.durationSec,
      }));
      const tracks = await resolveSeedsToPlayableTracks(seeds, 8);
      res.json({ extensionId: extId, tracks });
    } catch (error) {
      console.error('Extension search error:', error);
      res.status(502).json({ error: 'Extension catalog search failed.' });
    }
  });

  // Extension-Powered Smart Suggestions & Anti-Repeat Recommendations (JioSaavn, Apple Music, Deezer, YT Music)
  app.get('/api/extensions/suggestions', async (req, res) => {
    const extId = typeof req.query.ext === 'string' ? req.query.ext.trim().toLowerCase() : 'all';
    const langParam = typeof req.query.language === 'string' ? req.query.language.toLowerCase().trim() : 'sandalwood';
    const moodParam = typeof req.query.mood === 'string' ? req.query.mood.toLowerCase().trim() : 'romantic';
    const excludeRaw = typeof req.query.exclude === 'string' ? req.query.exclude : '';
    const excludeTitlesRaw = typeof req.query.excludeTitles === 'string' ? req.query.excludeTitles : '';

    const validLangs: TrackLanguage[] = [
      'sandalwood', 'bollywood', 'tollywood', 'kollywood', 'punjabi', 'english',
    ];
    const language: TrackLanguage = validLangs.includes(langParam as TrackLanguage)
      ? (langParam as TrackLanguage)
      : 'sandalwood';

    const validMoods: TrackMood[] = ['romantic', 'emotional', 'breakup', 'old', 'new', 'party', 'chill'];
    const mood: TrackMood = validMoods.includes(moodParam as TrackMood)
      ? (moodParam as TrackMood)
      : 'romantic';

    const excludeIds = new Set(
      excludeRaw
        .split(',')
        .map((id) => id.trim())
        .filter((id) => VIDEO_ID_RE.test(id))
        .slice(0, 100)
    );
    const excludeTitles = excludeTitlesRaw
      .split('||')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 80);

    const moodSeeds = LANGUAGE_MOOD_SEEDS[language]?.[mood] || [];
    const artistSeeds = LANGUAGE_ARTIST_SEEDS[language] || LANGUAGE_ARTIST_SEEDS.global;
    const combinedSeeds = [...moodSeeds, ...artistSeeds];
    const rot = Math.floor(Math.random() * Math.max(1, combinedSeeds.length));
    const q1 = combinedSeeds[rot % combinedSeeds.length] || `${LANGUAGE_LABELS[language]} ${mood} songs`;
    const q2 = combinedSeeds[(rot + 1) % combinedSeeds.length] || `${LANGUAGE_LABELS[language]} hit songs`;
    const q3 = combinedSeeds[(rot + 2) % combinedSeeds.length] || `${LANGUAGE_LABELS[language]} melody`;

    try {
      const pools: MusicTrackPayload[][] = [];

      if (extId === 'ytmusic-spotiflac') {
        const [p1, p2] = await Promise.all([
          searchMusicTracks(q1, 12, { language, mood }, 'topic'),
          searchMusicTracks(q2, 12, { language, mood }, 'topic'),
        ]);
        pools.push(p1, p2);
      } else if (extId === 'jiosaavn' || extId === 'apple-music' || extId === 'deezer') {
        const [hitsA, hitsB, ytBackup] = await Promise.all([
          searchExtensionCatalog(extId, q1),
          searchExtensionCatalog(extId, q2),
          searchMusicTracks(q3, 10, { language, mood }, 'topic'),
        ]);
        const mergedSeeds: SpotifyTrackSeed[] = [...hitsA, ...hitsB].map((h, i) => ({
          spotifyId: `${extId}_sug_${i}`,
          title: h.title,
          artist: h.artist,
          album: h.album,
          cover: h.cover,
          durationSec: h.durationSec,
        }));
        const extTracks = await resolveSeedsToPlayableTracks(mergedSeeds, 10, excludeIds, excludeTitles);
        if (extTracks.length > 0) pools.push(extTracks);
        if (ytBackup.length > 0) pools.push(ytBackup);
      } else {
        // Multi-source smart blend: JioSaavn + Apple Music + Deezer + YouTube Music Topic
        const [jioHits, appleHits, deezerHits, ytTracks] = await Promise.all([
          searchExtensionCatalog('jiosaavn', q1).catch(() => []),
          searchExtensionCatalog('apple-music', q2).catch(() => []),
          searchExtensionCatalog('deezer', q3).catch(() => []),
          searchMusicTracks(q1, 12, { language, mood }, 'topic').catch(() => []),
        ]);
        const blendedSeeds: SpotifyTrackSeed[] = [];
        const maxLen = Math.max(jioHits.length, appleHits.length, deezerHits.length);
        for (let i = 0; i < maxLen && blendedSeeds.length < 14; i++) {
          for (const h of [jioHits[i], appleHits[i], deezerHits[i]]) {
            if (h) {
              blendedSeeds.push({
                spotifyId: `blend_${blendedSeeds.length}`,
                title: h.title,
                artist: h.artist,
                album: h.album,
                cover: h.cover,
                durationSec: h.durationSec,
              });
            }
          }
        }
        const resolvedBlend = await resolveSeedsToPlayableTracks(blendedSeeds, 10, excludeIds, excludeTitles);
        if (resolvedBlend.length > 0) pools.push(resolvedBlend);
        if (ytTracks.length > 0) pools.push(ytTracks);
      }

      const tracks = buildDiverseUniqueTracks(pools, excludeIds, excludeTitles, 16);
      res.json({
        extensionId: extId,
        language,
        mood,
        tracks,
      });
    } catch (error) {
      console.error('Extension suggestions error:', error);
      res.status(502).json({ error: 'Unable to load extension suggestions right now.' });
    }
  });

  // =========================================================================
  // SPOTIFY OAUTH 2.0 LOGIN, LIBRARY SYNC & PUBLIC PLAYLIST IMPORT
  // =========================================================================

  app.get('/api/auth/spotify/url', (_req, res) => {
    const clientId = process.env['SPOTIFY_CLIENT_ID']?.trim();
    if (!clientId || !process.env['SPOTIFY_CLIENT_SECRET']?.trim()) {
      res.status(400).json({
        configured: false,
        error:
          'Add SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in Settings > Secrets to enable Spotify Account Login, or use Public Spotify Link Import below.',
      });
      return;
    }

    const { state, nonce } = createOAuthState();
    res.cookie(STATE_COOKIE_NAME, nonce, {
      ...STATE_OAUTH_COOKIE,
      maxAge: 10 * 60 * 1000,
    });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: getRedirectUri('/auth/callback'),
      response_type: 'code',
      scope: SPOTIFY_SCOPES,
      state,
      show_dialog: 'true',
    });

    res.json({ url: `${SPOTIFY_AUTHORIZE_URL}?${params.toString()}` });
  });

  // Register BOTH /auth/callback and /auth/callback/ per OAuth guidelines
  app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
    const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(STATE_COOKIE_NAME, STATE_OAUTH_COOKIE);

    if (error || !code || !consumeOAuthState(state, stateNonce)) {
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, error || 'Invalid or expired OAuth state'));
      return;
    }

    try {
      const clientId = process.env['SPOTIFY_CLIENT_ID']?.trim() || '';
      const clientSecret = process.env['SPOTIFY_CLIENT_SECRET']?.trim() || '';
      const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

      const tokenResp = await fetch(SPOTIFY_TOKEN_URL, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: getRedirectUri('/auth/callback'),
        }),
        signal: AbortSignal.timeout(10000),
      });

      const tokenData = (await tokenResp.json().catch(() => ({}))) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        error?: string;
        error_description?: string;
      };

      if (!tokenResp.ok || !tokenData.access_token) {
        throw new Error(tokenData.error_description || tokenData.error || 'Spotify token exchange failed');
      }

      const profile = await fetchSpotifyProfile(tokenData.access_token);
      const sessionId = crypto.randomBytes(32).toString('hex');
      saveSpotifySession(sessionId, {
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token,
        expiresInSec: tokenData.expires_in,
        profile,
      });

      res.cookie(SESSION_COOKIE_NAME, sessionId, {
        ...BASE_OAUTH_COOKIE,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });
      res.type('html').send(renderOAuthCallbackHtml(true));
    } catch (err) {
      console.error('Spotify OAuth callback error:', err);
      // Avoid 502/503/504 because reverse proxy intercepts them with warmup.html
      res.status(500).type('html').send(renderOAuthCallbackHtml(false, 'Spotify login failed'));
    }
  });

  app.get('/api/auth/spotify/status', (req, res) => {
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getSpotifySession(sid);
    res.json({
      configured: isSpotifyOAuthConfigured(),
      connected: Boolean(session),
      profile: session?.profile || null,
      callbackUrl: getRedirectUri('/auth/callback'),
    });
  });

  app.post('/api/auth/spotify/logout', (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req.headers['x-forwarded-host'] || req.headers.host)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    deleteSpotifySession(sid);
    res.clearCookie(SESSION_COOKIE_NAME, BASE_OAUTH_COOKIE);
    res.json({ ok: true });
  });

  // Sync logged-in Spotify user's Liked Songs & Playlists into playable Vishal Wave tracks
  app.get('/api/spotify/sync', async (req, res) => {
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const token = await getValidSpotifyAccessToken(sid);
    if (!token) {
      res.status(401).json({ error: 'Not connected to Spotify. Please sign in first.' });
      return;
    }

    try {
      const lib = await fetchSpotifyUserLibrary(token);
      const likedTracks = await resolveSeedsToPlayableTracks(lib.likedTracks, 20);
      const playlists = [];
      for (const pl of lib.playlists.slice(0, 6)) {
        const tracks = await resolveSeedsToPlayableTracks(pl.tracks, 12);
        if (tracks.length > 0) {
          playlists.push({
            id: `sp_pl_${pl.spotifyId}`,
            name: pl.name,
            description: pl.description || 'Synced from Spotify',
            coverImage: pl.cover || tracks[0]?.thumbnail,
            tracks,
            createdAt: Date.now(),
          });
        }
      }
      res.json({
        profile: lib.profile || null,
        likedTracks,
        playlists,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to sync Spotify library right now.';
      console.error('Spotify library sync error:', error);
      const isAuthError = /expired|401/i.test(msg);
      const isForbidden = /403|Development Mode/i.test(msg);
      res.status(isAuthError ? 401 : isForbidden ? 403 : 500).json({ error: msg });
    }
  });

  // Public Spotify Playlist / Album / Track Link Import (works immediately without OAuth keys!)
  app.post('/api/spotify/import-url', async (req, res) => {
    if (
      req.headers.origin &&
      !isAllowedRequestOrigin(req.headers.origin, req.headers['x-forwarded-host'] || req.headers.host)
    ) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl || rawUrl.length > 300) {
      res.status(400).json({ error: 'Please paste a valid open.spotify.com link.' });
      return;
    }

    try {
      const extracted = await extractPublicSpotifyUrlSeeds(rawUrl);
      const tracks = await resolveSeedsToPlayableTracks(extracted.tracks, 20);
      if (tracks.length === 0) {
        res.status(404).json({ error: 'Could not match songs from that Spotify link.' });
        return;
      }
      res.json({
        kind: extracted.kind,
        name: extracted.name,
        coverImage: extracted.cover || tracks[0]?.thumbnail,
        tracks,
      });
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : 'Unable to import Spotify link.',
      });
    }
  });

  // Android APK Export & Project Package APIs
  app.get('/api/export/apk-status', async (_req, res) => {
    try {
      const status = await getApkBuildStatus();
      res.json(status);
    } catch {
      res.status(500).json({ error: 'Could not read Android APK build status.' });
    }
  });

  app.get('/api/export/android-project.zip', async (_req, res) => {
    try {
      const zipBuffer = await createAndroidProjectZip();
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="Vishal-Wave-Android-APK-Project.zip"'
      );
      res.setHeader('Content-Length', String(zipBuffer.length));
      res.send(zipBuffer);
    } catch (error) {
      console.error('Android project zip error:', error);
      res.status(500).json({ error: 'Unable to package Android APK project.' });
    }
  });

  app.get('/api/export/android-apk', async (_req, res) => {
    const existing = await resolveExistingApkPath();
    if (!existing) {
      return res.status(404).json({
        error: 'Signed APK has not been generated yet. Build via POST /api/export/android-apk with your public Shared HTTPS URL, or download /api/export/android-project.zip.',
      });
    }
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', `attachment; filename="${APK_OUTPUT_FILENAME}"`);
    return res.sendFile(existing.path);
  });

  app.post('/api/export/android-apk', async (req, res) => {
    if (
      req.headers.origin &&
      !isAllowedRequestOrigin(req.headers.origin, req.headers['x-forwarded-host'] || req.headers.host)
    ) {
      return res.status(403).json({ error: 'Forbidden origin' });
    }

    const rawUrl =
      typeof req.body?.deployUrl === 'string' && req.body.deployUrl.trim()
        ? req.body.deployUrl.trim()
        : DEFAULT_DEPLOY_ORIGIN;

    const existing = await resolveExistingApkPath();
    if (existing && req.body?.forceRebuild !== true) {
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader('Content-Disposition', `attachment; filename="${APK_OUTPUT_FILENAME}"`);
      return res.sendFile(existing.path);
    }

    const result = await generateSignedApkViaCloudBuilder(rawUrl);
    if (!result.ok) {
      return res.status(result.status).json({
        error: result.message,
        code: result.code,
        projectZipUrl: '/api/export/android-project.zip',
      });
    }

    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', `attachment; filename="${APK_OUTPUT_FILENAME}"`);
    return res.sendFile(result.apkPath);
  });

  if (IS_PROD) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    // Serve a clean zero-WebSocket /@vite/client shim so HMR-disabled iframe previews
    // NEVER trigger "[vite] Error: WebSocket closed without opened." while preserving CSS injection.
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Vishal Wave server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
