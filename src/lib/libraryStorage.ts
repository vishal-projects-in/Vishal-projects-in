import { DEFAULT_LYRICS_SETTINGS, LyricsSettings } from '../types/lyrics';
import {
  AppCustomizationSettings,
  AudioEngineSettings,
  DEFAULT_AUDIO_SETTINGS,
  DEFAULT_CUSTOMIZATION,
  DEFAULT_DEVELOPER_OPTIONS,
  DeveloperOptionsSettings,
  GENERATED_ASSETS,
  normalizeAudioQuality,
  Playlist,
  Track,
} from '../types/music';

const KEYS = {
  liked: 'vishalwave_liked_tracks_v2',
  playlists: 'vishalwave_playlists_v2',
  recentSearches: 'vishalwave_recent_searches_v2',
  recentlyPlayed: 'vishalwave_recently_played_v2',
  profileName: 'vishalwave_profile_name_v2',
  profileAvatar: 'vishalwave_profile_avatar_v1',
  guestOnboarded: 'vishalwave_guest_onboarded_v1',
  releaseNotifications: 'vishalwave_release_notif_v1',
  audioSettings: 'vishalwave_audio_settings_v2',
  customization: 'vishalwave_customization_v2',
  offlineMode: 'vishalwave_offline_mode_v2',
  welcomeDismissed: 'vishalwave_welcome_seen_v2',
  seenReleases: 'vishalwave_seen_releases_v2',
  lyricsSettings: 'vishalwave_lyrics_settings_v1',
  developerOptions: 'vishalwave_dev_options_v1',
} as const;

export const DEFAULT_PLAYLISTS: Playlist[] = [
  {
    id: 'pl_sandalwood_vibes',
    name: 'Sandalwood Melodies',
    description: 'Evergreen Kannada romantic hits & soulful classics',
    coverImage: GENERATED_ASSETS.coverPartyHits,
    seedTopic: 'best Kannada Sandalwood romantic melody songs Sonu Nigam Vijay Prakash Sanjith Hegde',
    tracks: [],
    createdAt: 1700000000000,
  },
  {
    id: 'pl_bollywood_nights',
    name: 'Bollywood Midnight',
    description: 'Late-night Hindi acoustic, romantic, and chartbusters',
    coverImage: GENERATED_ASSETS.coverMidnightRnb,
    seedTopic: 'best Bollywood romantic late night hits Arijit Singh Shreya Ghoshal Pritam',
    tracks: [],
    createdAt: 1700000001000,
  },
];

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function loadLikedTracks(): Track[] {
  const v2 = safeRead<Track[] | null>(KEYS.liked, null);
  if (v2) return v2;
  return safeRead<Track[]>('pulsewave_liked_tracks_v1', []);
}

export function saveLikedTracks(tracks: Track[]): void {
  safeWrite(KEYS.liked, tracks);
}

export function loadPlaylists(): Playlist[] {
  const saved = safeRead<Playlist[] | null>(KEYS.playlists, null);
  if (saved && Array.isArray(saved) && saved.length > 0) {
    return saved;
  }
  return DEFAULT_PLAYLISTS;
}

export function savePlaylists(playlists: Playlist[]): void {
  safeWrite(KEYS.playlists, playlists);
}

export function loadRecentSearches(): string[] {
  return safeRead<string[]>(KEYS.recentSearches, [
    'Mungaru Male Anisuthide',
    'Dwapara Krishnam Pranaya Sakhi',
    'Kesariya Arijit Singh',
    'Sapta Sagaradaache Ello',
    'Tum Hi Ho Arijit Singh',
    'Blinding Lights The Weeknd',
  ]);
}

export function saveRecentSearches(queries: string[]): void {
  safeWrite(KEYS.recentSearches, queries.slice(0, 10));
}

export function loadRecentlyPlayed(): Track[] {
  return safeRead<Track[]>(KEYS.recentlyPlayed, []);
}

export function saveRecentlyPlayed(tracks: Track[]): void {
  safeWrite(KEYS.recentlyPlayed, tracks.slice(0, 25));
}

export function loadProfileName(): string {
  return safeRead<string>(KEYS.profileName, 'Vishal');
}

export function saveProfileName(name: string): void {
  safeWrite(KEYS.profileName, name.trim() || 'Vishal');
}

export function loadProfileAvatar(): string | null {
  const saved = safeRead<string | null>(KEYS.profileAvatar, null);
  return typeof saved === 'string' && saved.startsWith('data:image/') ? saved : null;
}

export function saveProfileAvatar(dataUrl: string | null): void {
  if (!dataUrl) {
    try {
      localStorage.removeItem(KEYS.profileAvatar);
    } catch {
      // Ignore
    }
    return;
  }
  safeWrite(KEYS.profileAvatar, dataUrl);
}

export function loadGuestOnboarded(): boolean {
  return safeRead<boolean>(KEYS.guestOnboarded, false);
}

export function saveGuestOnboarded(done: boolean): void {
  safeWrite(KEYS.guestOnboarded, done);
}

export function loadReleaseNotificationsEnabled(): boolean {
  return safeRead<boolean>(KEYS.releaseNotifications, true);
}

export function saveReleaseNotificationsEnabled(enabled: boolean): void {
  safeWrite(KEYS.releaseNotifications, enabled);
}

export function loadAudioSettings(): AudioEngineSettings {
  const saved = safeRead<Partial<AudioEngineSettings>>(KEYS.audioSettings, {});
  const dolbyMode =
    saved.dolbyMode === 'normal' || saved.dolbyMode === 'atmos_3d' || saved.dolbyMode === 'off'
      ? saved.dolbyMode
      : saved.dolbyAtmos
        ? 'atmos_3d'
        : 'off';
  const rawBass = Number(saved.bassBoostLevel ?? 0);
  const bassBoostLevel: AudioEngineSettings['bassBoostLevel'] =
    rawBass >= 16 ? 16 : rawBass >= 12 ? 12 : rawBass >= 8 ? 8 : rawBass >= 4 ? 4 : 0;
  const rawLoud = Number(saved.loudnessLevel ?? 0);
  const loudnessLevel: AudioEngineSettings['loudnessLevel'] =
    rawLoud >= 9 ? 9 : rawLoud >= 6 ? 6 : rawLoud >= 3 ? 3 : 0;
  return {
    ...DEFAULT_AUDIO_SETTINGS,
    ...saved,
    dolbyMode,
    dolbyAtmos: dolbyMode !== 'off',
    bassBoostLevel,
    loudnessLevel,
    quality: normalizeAudioQuality(saved.quality ?? DEFAULT_AUDIO_SETTINGS.quality),
  };
}

export function saveAudioSettings(settings: AudioEngineSettings): void {
  safeWrite(KEYS.audioSettings, settings);
}

export function loadCustomization(): AppCustomizationSettings {
  const saved = safeRead<Partial<AppCustomizationSettings>>(KEYS.customization, {});
  return { ...DEFAULT_CUSTOMIZATION, ...saved };
}

export function saveCustomization(settings: AppCustomizationSettings): void {
  safeWrite(KEYS.customization, settings);
}

export function loadOfflineMode(): boolean {
  return safeRead<boolean>(KEYS.offlineMode, false);
}

export function saveOfflineMode(enabled: boolean): void {
  safeWrite(KEYS.offlineMode, enabled);
}

export function loadWelcomeDismissed(): boolean {
  return safeRead<boolean>(KEYS.welcomeDismissed, false);
}

export function saveWelcomeDismissed(dismissed: boolean): void {
  safeWrite(KEYS.welcomeDismissed, dismissed);
}

export function loadSeenReleaseIds(): string[] {
  return safeRead<string[]>(KEYS.seenReleases, []);
}

export function saveSeenReleaseIds(ids: string[]): void {
  safeWrite(KEYS.seenReleases, ids.slice(0, 40));
}

export function loadLyricsSettings(): LyricsSettings {
  const saved = safeRead<Partial<LyricsSettings>>(KEYS.lyricsSettings, {});
  return { ...DEFAULT_LYRICS_SETTINGS, ...saved };
}

export function saveLyricsSettings(settings: LyricsSettings): void {
  safeWrite(KEYS.lyricsSettings, settings);
}

export function loadDeveloperOptions(): DeveloperOptionsSettings {
  const saved = safeRead<Partial<DeveloperOptionsSettings>>(KEYS.developerOptions, {});
  return { ...DEFAULT_DEVELOPER_OPTIONS, ...saved };
}

export function saveDeveloperOptions(settings: DeveloperOptionsSettings): void {
  safeWrite(KEYS.developerOptions, settings);
}

export function exportAppBackupJson(): string {
  return JSON.stringify(
    {
      app: 'Vishal Wave',
      exportedAt: new Date().toISOString(),
      profileName: loadProfileName(),
      likedTracks: loadLikedTracks(),
      playlists: loadPlaylists(),
      audioSettings: loadAudioSettings(),
      customization: loadCustomization(),
      lyricsSettings: loadLyricsSettings(),
      developerOptions: loadDeveloperOptions(),
    },
    null,
    2
  );
}

function sanitizeSafeMediaUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return '';
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('data:image/')
  ) {
    return trimmed;
  }
  return '';
}

function sanitizeImportedTrack(raw: unknown): Track | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 120) : '';
  const videoId = typeof obj.videoId === 'string' ? obj.videoId.trim().slice(0, 120) : id;
  const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, 200) : '';
  const artist = typeof obj.artist === 'string' ? obj.artist.trim().slice(0, 200) : 'Unknown Artist';
  if (!id || !title) return null;

  return {
    ...(obj as unknown as Track),
    id,
    videoId: videoId || id,
    title,
    artist: artist || 'Unknown Artist',
    thumbnail: sanitizeSafeMediaUrl(obj.thumbnail),
    highResThumbnail: sanitizeSafeMediaUrl(obj.highResThumbnail) || undefined,
    directAudioUrl: sanitizeSafeMediaUrl(obj.directAudioUrl) || undefined,
    durationSeconds:
      typeof obj.durationSeconds === 'number' && Number.isFinite(obj.durationSeconds) && obj.durationSeconds >= 0
        ? obj.durationSeconds
        : 0,
    durationLabel: typeof obj.durationLabel === 'string' ? obj.durationLabel.slice(0, 20) : '0:00',
  };
}

function sanitizeImportedPlaylist(raw: unknown): Playlist | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 120) : '';
  const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 120) : '';
  if (!id || !name) return null;

  const rawTracks = Array.isArray(obj.tracks) ? obj.tracks.slice(0, 500) : [];
  const tracks = rawTracks.map(sanitizeImportedTrack).filter((t): t is Track => t !== null);

  return {
    id,
    name,
    description: typeof obj.description === 'string' ? obj.description.slice(0, 240) : '',
    coverImage: sanitizeSafeMediaUrl(obj.coverImage) || GENERATED_ASSETS.coverPartyHits,
    seedTopic: typeof obj.seedTopic === 'string' ? obj.seedTopic.slice(0, 240) : undefined,
    tracks,
    createdAt:
      typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
        ? obj.createdAt
        : Date.now(),
  };
}

export function importAppBackupJson(rawJson: string): boolean {
  try {
    if (typeof rawJson !== 'string' || rawJson.length > 5_000_000) return false;
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;

    if (typeof parsed.profileName === 'string') {
      saveProfileName(parsed.profileName.trim().slice(0, 40) || 'Vishal');
    }
    if (Array.isArray(parsed.likedTracks)) {
      const sanitizedLikes = parsed.likedTracks
        .slice(0, 500)
        .map(sanitizeImportedTrack)
        .filter((t): t is Track => t !== null);
      saveLikedTracks(sanitizedLikes);
    }
    if (Array.isArray(parsed.playlists)) {
      const sanitizedPlaylists = parsed.playlists
        .slice(0, 100)
        .map(sanitizeImportedPlaylist)
        .filter((p): p is Playlist => p !== null);
      if (sanitizedPlaylists.length > 0) savePlaylists(sanitizedPlaylists);
    }
    if (parsed.audioSettings && typeof parsed.audioSettings === 'object' && !Array.isArray(parsed.audioSettings)) {
      const incomingAudio = parsed.audioSettings as Partial<AudioEngineSettings>;
      const dolbyMode =
        incomingAudio.dolbyMode === 'normal' ||
        incomingAudio.dolbyMode === 'atmos_3d' ||
        incomingAudio.dolbyMode === 'off'
          ? incomingAudio.dolbyMode
          : incomingAudio.dolbyAtmos
            ? 'atmos_3d'
            : 'off';
      const rawBass = Number(incomingAudio.bassBoostLevel ?? 0);
      const bassBoostLevel: AudioEngineSettings['bassBoostLevel'] =
        rawBass >= 16 ? 16 : rawBass >= 12 ? 12 : rawBass >= 8 ? 8 : rawBass >= 4 ? 4 : 0;
      const rawLoud = Number(incomingAudio.loudnessLevel ?? 0);
      const loudnessLevel: AudioEngineSettings['loudnessLevel'] =
        rawLoud >= 9 ? 9 : rawLoud >= 6 ? 6 : rawLoud >= 3 ? 3 : 0;
      saveAudioSettings({
        ...DEFAULT_AUDIO_SETTINGS,
        ...incomingAudio,
        dolbyMode,
        dolbyAtmos: dolbyMode !== 'off',
        bassBoostLevel,
        loudnessLevel,
        quality: normalizeAudioQuality(incomingAudio.quality ?? DEFAULT_AUDIO_SETTINGS.quality),
      });
    }
    if (parsed.customization && typeof parsed.customization === 'object' && !Array.isArray(parsed.customization)) {
      saveCustomization({ ...DEFAULT_CUSTOMIZATION, ...(parsed.customization as Partial<AppCustomizationSettings>) });
    }
    if (parsed.lyricsSettings && typeof parsed.lyricsSettings === 'object' && !Array.isArray(parsed.lyricsSettings)) {
      saveLyricsSettings({ ...DEFAULT_LYRICS_SETTINGS, ...(parsed.lyricsSettings as Partial<LyricsSettings>) });
    }
    if (parsed.developerOptions && typeof parsed.developerOptions === 'object' && !Array.isArray(parsed.developerOptions)) {
      saveDeveloperOptions({
        ...DEFAULT_DEVELOPER_OPTIONS,
        ...(parsed.developerOptions as Partial<DeveloperOptionsSettings>),
      });
    }
    return true;
  } catch {
    return false;
  }
}
