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

export interface Track {
  id: string;
  videoId: string;
  originalVideoId?: string;
  title: string;
  artist: string;
  rawTitle?: string;
  thumbnail: string;
  highResThumbnail?: string;
  durationSeconds: number;
  durationLabel: string;
  views?: number;
  genre?: string;
  language?: TrackLanguage;
  mood?: TrackMood;
  era?: TrackEra;
  mediaType?: 'audio' | 'video';
  isTopicAudio?: boolean;
  album?: string;
  videoVersionId?: string;
  publishedText?: string;
  source?: 'youtube_api' | 'youtube_search' | 'youtube_music_topic' | 'local_file';
  isLocalFile?: boolean;
  directAudioUrl?: string;
}

export const DOWNLOAD_DISABLED_TOOLTIP =
  'Connect to the internet or import a file to download';

export function isTrackDownloadable(track: Track | null | undefined): boolean {
  if (!track) return false;
  if (track.isLocalFile || track.source === 'local_file') return true;
  if (track.directAudioUrl && /^https?:\/\//i.test(track.directAudioUrl.trim())) return true;
  return Boolean(track.title && (track.videoId || track.id));
}

export interface Playlist {
  id: string;
  name: string;
  description?: string;
  coverImage?: string;
  seedTopic?: string;
  tracks: Track[];
  createdAt: number;
}

export type DownloadSoundProfile = 'normal' | 'normal_dolby' | 'bass' | 'dolby' | '8d';

export interface OfflineTrackMeta {
  track: Track;
  sizeBytes: number;
  savedAt: number;
  hasAudioBlob: boolean;
  hasCoverBlob: boolean;
  mimeType: string;
  isFullLocalFile?: boolean;
  qualityLabel?: string;
  dspProfile?: DownloadSoundProfile;
  fingerprint?: string;
  deletedAt?: number;
}

export type AudioQuality = 'standard' | 'high' | 'original';

export function normalizeAudioQuality(raw: unknown): AudioQuality {
  if (raw === 'standard' || raw === 'high' || raw === 'original') return raw;
  return 'original';
}

export type VisualStyle = 'liquid_glass' | 'neon_sync' | 'deep_oled';
export type ColorGradePreset =
  | 'dynamic_sync'
  | 'custom_color'
  | 'cyber_magenta'
  | 'emerald_aurora'
  | 'sunset_amber'
  | 'royal_violet';
export type HomeLayoutStyle = 'editorial_9_16' | 'immersive' | 'compact_studio';
export type PlayerArtStyle = 'portrait_9_16' | 'circular_vinyl';
export type DolbyMode = 'off' | 'normal' | 'atmos_3d';
export type YouTubeDspMixMode = 'original' | 'normal_dolby' | '8d' | 'bass' | 'loudness' | 'dolby' | 'slowed';

export interface AppCustomizationSettings {
  visualStyle: VisualStyle;
  colorGrade: ColorGradePreset;
  customColorHex: string;
  customSecondaryHex: string;
  glassBlurPx: number;
  homeLayout: HomeLayoutStyle;
  playerArtStyle: PlayerArtStyle;
  animationsEnabled: boolean;
}

export interface AudioEngineSettings {
  quality: AudioQuality;
  effect8D: boolean;
  effect8DSpeed: 'slow' | 'medium' | 'fast';
  crossfadeSeconds: 0 | 3 | 5 | 8 | 12;
  dolbyAtmos: boolean;
  dolbyMode: DolbyMode;
  spatialStage: 'studio' | 'concert' | 'club';
  bassBoostLevel: 0 | 4 | 8 | 12 | 16;
  loudnessLevel: 0 | 3 | 6 | 9;
  playbackSpeed: number;
  autoMatchQueue: boolean;
  youtubeDspMix: YouTubeDspMixMode;
  eqBands: [number, number, number, number, number];
}

export interface DeveloperOptionsSettings {
  unlocked: boolean;
  glassSheenPct: number;
  auroraGlowPct: number;
  animSpeedScale: 0.75 | 1 | 1.35;
  playerSpectrumVisualizer: boolean;
  preferOfflineDownloadedCopy: boolean;
  showTelemetryHud: boolean;
}

export const DEFAULT_DEVELOPER_OPTIONS: DeveloperOptionsSettings = {
  unlocked: false,
  glassSheenPct: 75,
  auroraGlowPct: 85,
  animSpeedScale: 1,
  playerSpectrumVisualizer: true,
  preferOfflineDownloadedCopy: true,
  showTelemetryHud: false,
};

export type NavTab = 'home' | 'search' | 'liked' | 'library';

export type GenreKey =
  | 'all'
  | 'sandalwood'
  | 'bollywood'
  | 'pop'
  | 'hip-hop'
  | 'rnb'
  | 'electronic'
  | 'lofi';

export const GENRE_TABS: Array<{ key: GenreKey; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'sandalwood', label: 'Sandalwood' },
  { key: 'bollywood', label: 'Bollywood' },
  { key: 'pop', label: 'Pop' },
  { key: 'hip-hop', label: 'Hip Hop' },
  { key: 'rnb', label: 'R&B' },
  { key: 'electronic', label: 'Electronic' },
  { key: 'lofi', label: 'Lo-Fi' },
];

export type RadioLanguageKey =
  | 'sandalwood'
  | 'bollywood'
  | 'tollywood'
  | 'kollywood'
  | 'punjabi'
  | 'english';

export type RadioMoodKey = 'romantic' | 'emotional' | 'breakup' | 'old' | 'new' | 'party';

export const RADIO_LANGUAGES: Array<{ key: RadioLanguageKey; label: string; nativeTag: string }> = [
  { key: 'sandalwood', label: 'Sandalwood', nativeTag: 'Kannada' },
  { key: 'bollywood', label: 'Bollywood', nativeTag: 'Hindi' },
  { key: 'tollywood', label: 'Tollywood', nativeTag: 'Telugu' },
  { key: 'kollywood', label: 'Kollywood', nativeTag: 'Tamil' },
  { key: 'punjabi', label: 'Punjabi', nativeTag: 'Punjabi' },
  { key: 'english', label: 'English', nativeTag: 'Global' },
];

export interface MoodCardDef {
  key: RadioMoodKey;
  title: string;
  subtitle: string;
  gradient: string;
}

export const LANGUAGE_MOOD_CARDS: MoodCardDef[] = [
  {
    key: 'romantic',
    title: 'Romantic',
    subtitle: 'Soulful love & duets',
    gradient: 'from-[#ff2a85]/75 via-[#ec4899]/60 to-[#7c3aed]/55',
  },
  {
    key: 'emotional',
    title: 'Emotional',
    subtitle: 'Deep heart-touching melodies',
    gradient: 'from-[#3b82f6]/75 via-[#6366f1]/60 to-[#1e1b4b]/65',
  },
  {
    key: 'breakup',
    title: 'Breakup',
    subtitle: 'Heartbreak & late-night feels',
    gradient: 'from-[#f43f5e]/70 via-[#9f1239]/65 to-[#1f1024]/75',
  },
  {
    key: 'old',
    title: 'Old Classics',
    subtitle: 'Evergreen 90s & golden hits',
    gradient: 'from-[#f59e0b]/75 via-[#d97706]/60 to-[#78350f]/65',
  },
  {
    key: 'new',
    title: 'New Releases',
    subtitle: 'Fresh 2025–2026 chart hits',
    gradient: 'from-[#06b6d4]/75 via-[#10b981]/60 to-[#0f766e]/65',
  },
  {
    key: 'party',
    title: 'Party & Mass',
    subtitle: 'High-energy bass anthems',
    gradient: 'from-[#a855f7]/75 via-[#ff2a9d]/65 to-[#f97316]/60',
  },
];

export const GENERATED_ASSETS = {
  heroHeadphones: '/src/assets/images/hero_headphones_neon_1797241740034.jpg',
  userAvatar: '/src/assets/images/avatar_listener_1797241741470.jpg',
  coverPartyHits: '/src/assets/images/cover_party_hits_1797241744131.jpg',
  coverMidnightRnb: '/src/assets/images/cover_midnight_rnb_1797241742332.jpg',
} as const;

export const DEFAULT_CUSTOMIZATION: AppCustomizationSettings = {
  visualStyle: 'liquid_glass',
  colorGrade: 'dynamic_sync',
  customColorHex: '#00e5ff',
  customSecondaryHex: '#ff2a9d',
  glassBlurPx: 14,
  homeLayout: 'editorial_9_16',
  playerArtStyle: 'portrait_9_16',
  animationsEnabled: true,
};

export const DEFAULT_AUDIO_SETTINGS: AudioEngineSettings = {
  quality: 'original',
  effect8D: false,
  effect8DSpeed: 'medium',
  crossfadeSeconds: 5,
  dolbyAtmos: false,
  dolbyMode: 'off',
  spatialStage: 'concert',
  bassBoostLevel: 0,
  loudnessLevel: 0,
  playbackSpeed: 1,
  autoMatchQueue: true,
  youtubeDspMix: 'original',
  eqBands: [0, 0, 0, 0, 0],
};
