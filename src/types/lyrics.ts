export type LyricsProviderId =
  | 'youtube_music'
  | 'apple_music'
  | 'spotify'
  | 'youlyplus'
  | 'lrclib'
  | 'lyricsplus'
  | 'netease'
  | 'qq_karaoke'
  | 'kugou'
  | 'betterlyrics'
  | 'genius'
  | 'megalobiz'
  | 'unison'
  | 'youtube_captions'
  | 'lrc_red';

export type LyricsSyncStatus =
  | 'word_sync_available'
  | 'line_sync_available'
  | 'estimated_word_sync'
  | 'plain_lyrics_only'
  | 'no_lyrics_found'
  | 'provider_unavailable';

export type LyricsSourceFormat =
  | 'ttml_word'
  | 'apple_syllable'
  | 'krc_karaoke'
  | 'yrc_word'
  | 'enhanced_lrc'
  | 'youtube_json3'
  | 'lrc_line'
  | 'ttml_line'
  | 'plain'
  | 'none';

export type LyricsDisplayMode = 'kinetic_3d' | 'synced_lines';
export type KineticColorTheme =
  | 'neon_video'
  | 'rgb_chromatic'
  | 'cyber_vivid'
  | 'high_contrast'
  | 'song_sync';
export type KineticRgbEffect = 'off' | 'subtle' | 'intense';
export type KineticNeonGlow = 'off' | 'soft' | 'max';
export type KineticCameraMode = 'smooth' | 'whip_90' | 'extreme';

export interface LyricsProviderMeta {
  id: LyricsProviderId;
  name: string;
  shortName: string;
  available: boolean;
  supportsWordSync: boolean;
  supportsLineSync: boolean;
  supportsPlain: boolean;
  statusNote: string;
  priority: number;
}

export interface LyricsWord {
  text: string;
  startMs: number;
  endMs: number;
  /** True only when sourced directly from provider word/syllable/karaoke timestamps */
  isExact: boolean;
  /** True when aligned via audio onset + phonetic vocal duration estimation */
  isEstimated: boolean;
  /** Optional relative vocal emphasis (0..1) used for kinetic scale contrast */
  emphasis?: number;
}

export interface LyricsLine {
  id: string;
  text: string;
  startMs: number;
  endMs: number;
  words: LyricsWord[];
  structure?: string;
  isBackground?: boolean;
  isInstrumental?: boolean;
}

export interface TrackIdentityMatch {
  queryTitle: string;
  queryArtist: string;
  matchedTitle: string;
  matchedArtist: string;
  matchedAlbum?: string;
  isrc?: string;
  appleTrackId?: string;
  durationSeconds?: number;
  confidence: number; // 0..1
}

export interface ProviderAttemptLog {
  providerId: LyricsProviderId;
  providerName: string;
  status: LyricsSyncStatus;
  reason?: string;
}

export interface LyricsDocument {
  trackKey: string;
  providerId: LyricsProviderId | null;
  providerName: string;
  status: LyricsSyncStatus;
  /** Exact sync capability returned by provider before any client-side alignment */
  rawProviderStatus: LyricsSyncStatus;
  sourceFormat: LyricsSourceFormat;
  /** True only when word timestamps came natively from the provider */
  hasNativeWordSync: boolean;
  /** True when line timestamps exist and word timestamps were forced-aligned */
  hasEstimatedWordSync: boolean;
  /** True when acoustic audio-onset forced alignment refined the word timestamps */
  audioAligned?: boolean;
  /** Human-readable explanation when unavailable or no match */
  message?: string;
  match?: TrackIdentityMatch;
  lines: LyricsLine[];
  plainLyrics?: string;
  attemptedProviders: ProviderAttemptLog[];
  fetchedAt: number;
  cached?: boolean;
}

export interface LyricsSettings {
  preferredProvider: 'auto' | LyricsProviderId;
  autoFallback: boolean;
  displayMode: LyricsDisplayMode;
  syncOffsetMs: number;
  kineticColorTheme: KineticColorTheme;
  motionBlurEnabled: boolean;
  kineticIntensity: 'subtle' | 'cinematic' | 'extreme';
  fontScale: 'normal' | 'large' | 'huge';
  showStatusBadge: boolean;
  enableForcedAlignment: boolean;
  rgbEffect?: KineticRgbEffect;
  neonGlow?: KineticNeonGlow;
  cameraMode?: KineticCameraMode;
  bgBlurPx?: number;
}

export const ALL_LYRICS_PROVIDERS: Array<{
  id: LyricsProviderId;
  name: string;
  shortName: string;
  defaultPriority: number;
}> = [
  { id: 'apple_music', name: 'Apple Music', shortName: 'Apple Music', defaultPriority: 1 },
  { id: 'betterlyrics', name: 'BetterLyrics', shortName: 'BetterLyrics', defaultPriority: 2 },
  { id: 'kugou', name: 'Kugou', shortName: 'Kugou KRC', defaultPriority: 3 },
  { id: 'netease', name: 'NetEase', shortName: 'NetEase', defaultPriority: 4 },
  { id: 'lrclib', name: 'LRCLIB', shortName: 'LRCLIB', defaultPriority: 5 },
  { id: 'qq_karaoke', name: 'QQ Karaoke', shortName: 'QQ Karaoke', defaultPriority: 6 },
  { id: 'youtube_captions', name: 'YouTube Captions', shortName: 'YT Captions', defaultPriority: 7 },
  { id: 'youtube_music', name: 'YouTube Music', shortName: 'YT Music', defaultPriority: 8 },
  { id: 'spotify', name: 'Spotify', shortName: 'Spotify', defaultPriority: 9 },
  { id: 'youlyplus', name: 'YouLyPlus', shortName: 'YouLyPlus', defaultPriority: 10 },
  { id: 'lyricsplus', name: 'LyricsPlus', shortName: 'LyricsPlus', defaultPriority: 11 },
  { id: 'genius', name: 'Genius', shortName: 'Genius', defaultPriority: 12 },
  { id: 'megalobiz', name: 'Megalobiz', shortName: 'Megalobiz', defaultPriority: 13 },
  { id: 'unison', name: 'Unison', shortName: 'Unison', defaultPriority: 14 },
  { id: 'lrc_red', name: 'lrc.red', shortName: 'lrc.red', defaultPriority: 15 },
];

export const DEFAULT_LYRICS_SETTINGS: LyricsSettings = {
  preferredProvider: 'auto',
  autoFallback: true,
  displayMode: 'kinetic_3d',
  syncOffsetMs: 0,
  kineticColorTheme: 'neon_video',
  motionBlurEnabled: true,
  kineticIntensity: 'cinematic',
  fontScale: 'large',
  showStatusBadge: true,
  enableForcedAlignment: true,
  rgbEffect: 'subtle',
  neonGlow: 'soft',
  cameraMode: 'whip_90',
  bgBlurPx: 10,
};

export function getSyncStatusLabel(status: LyricsSyncStatus): string {
  switch (status) {
    case 'word_sync_available':
      return 'Word Sync Available';
    case 'line_sync_available':
      return 'Line Sync Available';
    case 'estimated_word_sync':
      return 'Estimated Word Sync';
    case 'plain_lyrics_only':
      return 'Plain Lyrics Only';
    case 'provider_unavailable':
      return 'Provider Unavailable';
    case 'no_lyrics_found':
    default:
      return 'No Lyrics Found';
  }
}
