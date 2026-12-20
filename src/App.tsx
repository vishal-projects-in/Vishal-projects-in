import {
  Bell,
  BellRing,
  Calendar,
  Clock,
  Code2,
  Disc3,
  Download,
  Eye,
  Flame,
  HardDrive,
  Heart,
  Home,
  ListMusic,
  ListPlus,
  Loader2,
  Music2,
  Pause,
  Play,
  Plus,
  Puzzle,
  Radio,
  RefreshCw,
  Search,
  Settings,
  Shuffle,
  Smartphone,
  Sparkles,
  Tv,
  User,
  WifiOff,
  X,
} from 'lucide-react';
import { BackgroundMode } from '@anuradev/capacitor-background-mode';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { AnimatePresence, motion } from 'motion/react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

interface NativeMediaPlaybackPlugin {
  updateState: (opts: {
    title: string;
    artist: string;
    album: string;
    artworkUrl: string;
    isPlaying: boolean;
    durationMs: number;
    positionMs: number;
  }) => Promise<void>;
  stop: () => Promise<void>;
  addListener: (
    eventName: 'mediaAction',
    listener: (data: { action?: string; positionSec?: number }) => void
  ) => Promise<{ remove: () => Promise<void> }>;
}

const NativeMediaPlayback = registerPlugin<NativeMediaPlaybackPlugin>('MediaPlayback');
import { ArtworkImage } from './components/ArtworkImage';
import { DownloadModeModal } from './components/DownloadModeModal';
import { GuestLoginModal } from './components/GuestLoginModal';
import { KineticLyricsStage } from './components/KineticLyricsStage';
import { LibraryView } from './components/LibraryView';
import { MarqueeTitle } from './components/MarqueeTitle';
import { NowPlayingPanel } from './components/NowPlayingPanel';
import { PlaylistModal } from './components/PlaylistModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SettingsModal, SettingsTabId } from './components/SettingsModal';
import { SplashScreen, VISHAL_WAVE_CUSTOM_LOGO } from './components/SplashScreen';
import { TopArtistProfile, TopArtistsBar } from './components/TopArtistsBar';
import { TrackRow } from './components/TrackRow';
import { VishalWaveLogo } from './components/VishalWaveLogo';
import { useLyricsEngine } from './hooks/useLyricsEngine';
import { dedupeTrackList, useMusicEngine } from './hooks/useMusicEngine';
import { useNetworkStatus } from './hooks/useNetworkStatus';
import { fetchJsonWithTimeout, getFriendlyNetworkError, NetworkRequestError, resolveApiUrl } from './lib/network';
import {
  extractPaletteFromVideoId,
  paletteFromCustomColors,
  PRESET_PALETTES,
} from './lib/colorSync';
import {
  loadAudioSettings,
  loadCustomization,
  loadDeveloperOptions,
  loadGuestOnboarded,
  loadLikedTracks,
  loadLyricsSettings,
  loadOfflineMode,
  loadPlaylists,
  loadProfileAvatar,
  loadProfileName,
  loadRecentlyPlayed,
  loadRecentSearches,
  loadReleaseNotificationsEnabled,
  loadSeenReleaseIds,
  saveAudioSettings,
  saveCustomization,
  saveDeveloperOptions,
  saveGuestOnboarded,
  saveLikedTracks,
  saveLyricsSettings,
  saveOfflineMode,
  savePlaylists,
  saveProfileAvatar,
  saveProfileName,
  saveRecentlyPlayed,
  saveRecentSearches,
  saveReleaseNotificationsEnabled,
  saveSeenReleaseIds,
} from './lib/libraryStorage';
import {
  APP_NOTIFICATION_NAME,
  formatMediaSessionAlbum,
  formatMediaSessionArtistLine,
  formatMediaSessionTitle,
  getNotificationPermissionState,
  requestReleaseNotificationPermission,
  sendNewReleaseNotification,
} from './lib/notifications';
import { LyricsSettings } from './types/lyrics';
import {
  exportOfflineTrackToDevice,
  getOfflineRecord,
  importLocalAudioFile,
  listOfflineTracks,
  listRecentlyDeletedOfflineTracks,
  permanentlyDeleteOfflineTrack,
  restoreOfflineTrack,
  saveDownloadedOfflineTrack,
  softDeleteOfflineTrack,
  updateOfflineTrackCover,
} from './lib/offlineDb';
import {
  DOWNLOAD_PROFILE_LABELS,
  renderDownloadedAudioWithProfile,
} from './lib/offlineDspRender';
import { fetchCatalogAudioBlob } from './lib/staticApiFallback';
import {
  loadYouTubeIframeApi,
  qualityToYouTubeSetting,
  YTPlayerInstance,
} from './lib/youtubePlayer';
import {
  AppCustomizationSettings,
  AudioEngineSettings,
  AudioQuality,
  DeveloperOptionsSettings,
  DOWNLOAD_DISABLED_TOOLTIP,
  DownloadSoundProfile,
  GENERATED_ASSETS,
  GENRE_TABS,
  GenreKey,
  isTrackDownloadable,
  LANGUAGE_MOOD_CARDS,
  NavTab,
  OfflineTrackMeta,
  Playlist,
  RADIO_LANGUAGES,
  RadioLanguageKey,
  RadioMoodKey,
  Track,
  YouTubeDspMixMode,
} from './types/music';

// Explicit separate YouTube Video IDs: Audio/Topic master clock vs. Music Video stream
const TOPIC_AUDIO_VIDEO_ID = 'KkWryMvsFqk';
const MUSIC_VIDEO_ID = '89KHpJ0lH4c';

const QUICK_SEARCH_PROMPTS = [
  'Sariyaagi Mungaru Male 2',
  'Dwapara Krishnam Pranaya Sakhi',
  'Anisuthide Mungaru Male',
  'Kesariya Arijit Singh',
  'Tum Hi Ho Arijit Singh',
  'Shape of You Ed Sheeran',
  'Blinding Lights The Weeknd',
  'Sapta Sagaradaache Ello',
];

const PortraitTrackCard = React.memo(function PortraitTrackCard({
  track,
  isCurrent,
  isPlaying,
  isLiked,
  onPlay,
  onToggleLike,
  badgeText,
}: {
  track: Track;
  isCurrent: boolean;
  isPlaying: boolean;
  isLiked: boolean;
  onPlay: () => void;
  onToggleLike: () => void;
  badgeText?: string;
}) {
  // Use direct crisp HD YouTube Music album art (loads in <40ms, zero black boxes, zero proxy lag!)
  const artSrc = track.highResThumbnail || track.thumbnail;
  const fallbackSrc =
    track.videoId && !track.isLocalFile
      ? `https://i.ytimg.com/vi/${encodeURIComponent(track.originalVideoId || track.videoId)}/hqdefault.jpg`
      : undefined;

  return (
    <div
      className={`group relative w-40 sm:w-44 aspect-[9/16] shrink-0 snap-start rounded-[26px] overflow-hidden border transition-colors ${
        isCurrent
          ? 'border-white/65 shadow-pulse-glow'
          : 'border-white/[0.18] hover:border-white/40'
      }`}
    >
      <button
        type="button"
        onClick={onPlay}
        className="absolute inset-0 w-full h-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        aria-label={`Play ${track.title} by ${track.artist}`}
      >
        <ArtworkImage
          src={artSrc}
          fallbackSrc={fallbackSrc}
          alt={track.title}
          className="w-full h-full object-cover object-center group-hover:scale-105 transition-transform duration-300"
          iconSize={34}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-transparent via-45% to-black/92" />
      </button>

      {/* Top row: duration / Topic badge + play indicator */}
      <div className="absolute top-3 inset-x-3 flex items-center justify-between gap-2 pointer-events-none">
        <span className="text-[10px] font-semibold text-white/95 bg-black/55 px-2.5 py-1 rounded-full border border-white/15">
          {badgeText || (track.isTopicAudio ? 'YT Audio' : track.durationLabel)}
        </span>

        <div
          className={`w-9 h-9 rounded-full bg-pulse-gradient shadow-pulse-glow flex items-center justify-center text-white transition-opacity ${
            isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          {isCurrent && isPlaying ? (
            <Pause size={14} className="fill-white" />
          ) : (
            <Play size={14} className="fill-white ml-0.5" />
          )}
        </div>
      </div>

      {/* Lightweight GPU-fast translucent bottom info bar */}
      <div className="absolute bottom-0 inset-x-0 p-3 bg-gradient-to-t from-black/92 via-black/60 to-transparent flex items-end justify-between gap-2">
        <button type="button" onClick={onPlay} className="min-w-0 flex-1 text-left">
          <p className="text-sm font-bold text-white truncate leading-snug">{track.title}</p>
          <p className="text-[11px] text-white/75 truncate mt-0.5">{track.artist}</p>
        </button>
        <button
          type="button"
          onClick={onToggleLike}
          aria-label={isLiked ? `Unlike ${track.title}` : `Like ${track.title}`}
          className="w-9 h-9 rounded-full bg-white/15 border border-white/20 flex items-center justify-center shrink-0 hover:bg-white/25 active:scale-95 transition-transform"
        >
          <Heart
            size={14}
            className={isLiked ? 'text-[#ff3b6b] fill-[#ff3b6b]' : 'text-white'}
          />
        </button>
      </div>
    </div>
  );
});

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [activeGenre, setActiveGenre] = useState<GenreKey>('all');
  const [popularTracks, setPopularTracks] = useState<Track[]>([]);
  const [trendingTracks, setTrendingTracks] = useState<Track[]>([]);
  const [discoverLoading, setDiscoverLoading] = useState(true);
  const [discoverError, setDiscoverError] = useState<string | null>(null);
  const [showAllTrending, setShowAllTrending] = useState(false);

  // Interactive Language × Mood Studio right on Home
  const [selectedLanguage, setSelectedLanguage] = useState<RadioLanguageKey>('sandalwood');
  const [selectedMood, setSelectedMood] = useState<RadioMoodKey>('romantic');
  const [moodTracks, setMoodTracks] = useState<Track[]>([]);
  const [moodLoading, setMoodLoading] = useState(true);
  const [likedRadioLoading, setLikedRadioLoading] = useState(false);

  // Daily Updates: Fresh New Releases + Most Watched Today + Release Alerts
  const [newReleases, setNewReleases] = useState<Track[]>([]);
  const [mostWatchedTracks, setMostWatchedTracks] = useState<Track[]>([]);
  const [dailyDateKey, setDailyDateKey] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [newReleasesLang, setNewReleasesLang] = useState<string>('all');
  const [newReleasesLoading, setNewReleasesLoading] = useState(false);
  const [topicTracks, setTopicTracks] = useState<Track[]>([]);
  const [topicLang, setTopicLang] = useState<string>('all');
  const [topicLoading, setTopicLoading] = useState(false);
  const [officialVideos, setOfficialVideos] = useState<Track[]>([]);
  const [videosLang, setVideosLang] = useState<string>('all');
  const [videosLoading, setVideosLoading] = useState(false);
  const [seenReleaseIds, setSeenReleaseIds] = useState<string[]>(() => loadSeenReleaseIds());
  const [releaseNotifsEnabled, setReleaseNotifsEnabled] = useState<boolean>(() =>
    loadReleaseNotificationsEnabled()
  );

  // Launch White Animated Splash (runs ONLY on initial app open) & Guest Login + Profile Photo
  const [showSplash, setShowSplash] = useState<boolean>(true);
  const [guestOnboarded, setGuestOnboarded] = useState<boolean>(() => loadGuestOnboarded());
  const [guestModalOpen, setGuestModalOpen] = useState<boolean>(false);
  const [profileAvatar, setProfileAvatar] = useState<string | null>(() => loadProfileAvatar());
  const [selectedArtist, setSelectedArtist] = useState<TopArtistProfile | null>(null);

  // Blazing-Fast Search with separate Audio vs Video mode + instant autocomplete
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMode, setSearchMode] = useState<'audio' | 'video'>('audio');
  const [searchSuggestions, setSearchSuggestions] = useState<string[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [searchResults, setSearchResults] = useState<Track[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches());

  // Library, Audio DSP & Customization Settings
  const [profileName, setProfileName] = useState<string>(() => loadProfileName());
  const [likedTracks, setLikedTracks] = useState<Track[]>(() => dedupeTrackList(loadLikedTracks()));
  const [playlists, setPlaylists] = useState<Playlist[]>(() => loadPlaylists());
  const [recentlyPlayed, setRecentlyPlayed] = useState<Track[]>(() =>
    dedupeTrackList(loadRecentlyPlayed())
  );

  // Home Screen Extensions & Repository Anti-Repeat Suggestions Hub
  const [homeExtSource, setHomeExtSource] = useState<string>('all');
  const [homeExtSuggestions, setHomeExtSuggestions] = useState<Track[]>([]);
  const [homeExtLoading, setHomeExtLoading] = useState<boolean>(false);
  const homeExtSeenIdsRef = useRef<Set<string>>(new Set());
  const homeExtSeenTitlesRef = useRef<Set<string>>(new Set());
  const [audioSettings, setAudioSettings] = useState<AudioEngineSettings>(() => loadAudioSettings());
  const [customization, setCustomization] = useState<AppCustomizationSettings>(() => loadCustomization());
  const [devOptions, setDevOptions] = useState<DeveloperOptionsSettings>(() => loadDeveloperOptions());
  const [offlineMode, setOfflineMode] = useState<boolean>(() => loadOfflineMode());
  const network = useNetworkStatus();
  const isBrowserOffline = network.isOffline;
  const [offlineTracks, setOfflineTracks] = useState<OfflineTrackMeta[]>([]);
  const [deletedOfflineTracks, setDeletedOfflineTracks] = useState<OfflineTrackMeta[]>([]);
  const [downloadingIds, setDownloadingIds] = useState<Set<string>>(() => new Set());
  const [downloadModalTrack, setDownloadModalTrack] = useState<Track | null>(null);
  const [downloadStatusMessage, setDownloadStatusMessage] = useState<string | null>(null);
  const [librarySectionRequest, setLibrarySectionRequest] = useState<
    'playlists' | 'offline' | 'settings' | undefined
  >(undefined);

  // Player & Full-Screen Zoom Video Overlays
  const [mobilePlayerOpen, setMobilePlayerOpen] = useState(false);
  const [queueDrawerOpen, setQueueDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'queue' | 'releases'>('queue');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTabId>('audio');
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [lyricsSettings, setLyricsSettings] = useState<LyricsSettings>(() => loadLyricsSettings());
  const [playlistModalTrack, setPlaylistModalTrack] = useState<Track | null>(null);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);

  // Separate Audio and Video states using two distinct YouTube Video IDs:
  // Audio/Topic master clock -> KkWryMvsFqk, Music Video stream -> 89KHpJ0lH4c.
  const [audioPlaybackState, setAudioPlaybackState] = useState<{
    videoId: string | null;
    prioritizeContinuous: boolean;
  }>({
    videoId: TOPIC_AUDIO_VIDEO_ID,
    prioritizeContinuous: true,
  });
  const [videoPresentationState, setVideoPresentationState] = useState<{
    videoId: string | null;
    enabled: boolean;
    fit: 'fill' | 'fit';
    fullScreen: boolean;
  }>({
    videoId: MUSIC_VIDEO_ID,
    enabled: false,
    fit: 'fill',
    fullScreen: false,
  });
  const [resolvedVideoIdsByAudio, setResolvedVideoIdsByAudio] = useState<Record<string, string>>({
    [TOPIC_AUDIO_VIDEO_ID]: MUSIC_VIDEO_ID,
  });
  const [videoIframeFailed, setVideoIframeFailed] = useState(false);
  const videoMode = videoPresentationState.enabled;
  const videoFit = videoPresentationState.fit;
  const fullScreenVideo = videoPresentationState.fullScreen;

  const setVideoFit = useCallback((updater: 'fill' | 'fit' | ((prev: 'fill' | 'fit') => 'fill' | 'fit')) => {
    setVideoPresentationState((prev) => ({
      ...prev,
      fit: typeof updater === 'function' ? updater(prev.fit) : updater,
    }));
  }, []);

  const setFullScreenVideo = useCallback((next: boolean) => {
    setVideoPresentationState((prev) => ({
      ...prev,
      fullScreen: next,
    }));
  }, []);

  const [toast, setToast] = useState<string | null>(null);
  const [releaseAlertDismissed, setReleaseAlertDismissed] = useState(false);

  const toastTimerRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const suggestAbortRef = useRef<AbortController | null>(null);
  const logoTapCountRef = useRef(0);
  const logoTapTimerRef = useRef<number | null>(null);
  const notifiedReleaseIdsRef = useRef<Set<string>>(new Set());
  const backExitStampRef = useRef<number>(0);
  const videoPlayerHostRef = useRef<HTMLDivElement | null>(null);
  const companionVideoPlayerRef = useRef<YTPlayerInstance | null>(null);
  const companionVideoReadyRef = useRef<boolean>(false);
  const companionLoadedVideoIdRef = useRef<string | null>(null);
  const lastVideoSeekStampRef = useRef<number>(0);
  const prevMasterAudioSecRef = useRef<number>(0);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  const handleTrackPlayed = useCallback((track: Track) => {
    setRecentlyPlayed((prev) => {
      const next = [track, ...prev.filter((t) => t.id !== track.id)].slice(0, 25);
      saveRecentlyPlayed(next);
      return next;
    });
  }, []);

  const handleAutoQueueAdded = useCallback(
    (label: string, count: number) => {
      showToast(`Queued ${count} different ${label} songs up next`);
    },
    [showToast]
  );

  const engine = useMusicEngine({
    audioSettings,
    offlineMode,
    isOnline: network.isOnline,
    preferOfflineDownloadedCopy: devOptions.preferOfflineDownloadedCopy,
    onTrackPlayed: handleTrackPlayed,
    onAutoQueueAdded: handleAutoQueueAdded,
  });

  // Resolve separate Audio/Topic vs Video YouTube Video IDs (Audio stays master clock!)
  const rawTrackVideoId = engine.currentTrack
    ? engine.currentTrack.originalVideoId || engine.currentTrack.videoId
    : null;
  const isPairedCustomTrack =
    Boolean(rawTrackVideoId) &&
    (rawTrackVideoId === TOPIC_AUDIO_VIDEO_ID ||
      rawTrackVideoId === MUSIC_VIDEO_ID ||
      engine.currentTrack?.videoVersionId === MUSIC_VIDEO_ID);

  const activeAudioVideoId = isPairedCustomTrack ? TOPIC_AUDIO_VIDEO_ID : rawTrackVideoId;
  const activeVideoStreamId = isPairedCustomTrack
    ? MUSIC_VIDEO_ID
    : (engine.currentTrack?.videoVersionId &&
        engine.currentTrack.videoVersionId !== rawTrackVideoId
        ? engine.currentTrack.videoVersionId
        : resolvedVideoIdsByAudio[rawTrackVideoId || '']) ||
      rawTrackVideoId ||
      null;

  // Quietly resolve a track's official separate Music Video ID when playing other online songs
  useEffect(() => {
    const track = engine.currentTrack;
    if (!track || track.isLocalFile || isPairedCustomTrack || !rawTrackVideoId) return;
    if (track.videoVersionId && track.videoVersionId !== rawTrackVideoId) return;
    if (resolvedVideoIdsByAudio[rawTrackVideoId]) return;

    let cancelled = false;
    const durParam =
      track.durationSeconds && track.durationSeconds > 20
        ? `&duration=${Math.round(track.durationSeconds)}`
        : '';
    void fetchJsonWithTimeout<{ track?: Track }>(
      `/api/music/alternate?title=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(track.artist)}&dsp=video&exclude=${encodeURIComponent(rawTrackVideoId)}${durParam}`,
      {},
      8000
    )
      .then((data) => {
        if (!cancelled && data.track?.videoId && data.track.videoId !== rawTrackVideoId) {
          if (
            track.durationSeconds > 20 &&
            data.track.durationSeconds > 20 &&
            Math.abs(track.durationSeconds - data.track.durationSeconds) > 90
          ) {
            return;
          }
          const foundVid = data.track.videoId;
          setResolvedVideoIdsByAudio((prev) =>
            prev[rawTrackVideoId] === foundVid ? prev : { ...prev, [rawTrackVideoId]: foundVid }
          );
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [engine.currentTrack, isPairedCustomTrack, rawTrackVideoId, resolvedVideoIdsByAudio]);

  useEffect(() => {
    setAudioPlaybackState((prev) =>
      prev.videoId === activeAudioVideoId ? prev : { ...prev, videoId: activeAudioVideoId }
    );
    setVideoPresentationState((prev) =>
      prev.videoId === activeVideoStreamId ? prev : { ...prev, videoId: activeVideoStreamId }
    );
  }, [activeAudioVideoId, activeVideoStreamId]);

  const lyrics = useLyricsEngine(
    engine.currentTrack,
    lyricsSettings,
    network.isOnline,
    network.reconnectEpoch
  );

  // Live Theme Application: Any Custom Color + Neon Song Color Sync + GPU-safe Liquid Glass Blur + Dev Tuning
  useEffect(() => {
    const root = document.documentElement;
    const safeBlur = Math.min(14, Math.max(4, customization.glassBlurPx || 12));
    root.style.setProperty('--vw-glass-blur', `${safeBlur}px`);
    root.style.setProperty('--vw-glass-sheen', `${((devOptions.glassSheenPct / 100) * 0.42).toFixed(2)}`);
    root.style.setProperty('--vw-aurora-opacity', `${(devOptions.auroraGlowPct / 100).toFixed(2)}`);
    root.style.setProperty('--vw-anim-speed', `${devOptions.animSpeedScale}`);

    const applyPalette = (p: typeof PRESET_PALETTES.cyber_magenta) => {
      root.style.setProperty('--vw-primary', p.primary);
      root.style.setProperty('--vw-secondary', p.secondary);
      root.style.setProperty('--vw-tertiary', p.tertiary);
      root.style.setProperty('--vw-glow', p.glowRgba);
      root.style.setProperty('--vw-glow-secondary', p.secondaryGlowRgba);
    };

    if (customization.colorGrade === 'custom_color') {
      applyPalette(
        paletteFromCustomColors(
          customization.customColorHex || '#00e5ff',
          customization.customSecondaryHex || '#ff2a9d'
        )
      );
      return;
    }

    if (customization.colorGrade !== 'dynamic_sync') {
      applyPalette(PRESET_PALETTES[customization.colorGrade]);
      return;
    }

    const activeVideoId = engine.currentTrack?.videoId;
    if (!activeVideoId || engine.currentTrack?.isLocalFile) {
      applyPalette(PRESET_PALETTES.cyber_magenta);
      return;
    }

    let cancelled = false;
    extractPaletteFromVideoId(activeVideoId).then((palette) => {
      if (!cancelled) applyPalette(palette);
    });
    return () => {
      cancelled = true;
    };
  }, [
    customization.colorGrade,
    customization.customColorHex,
    customization.customSecondaryHex,
    customization.glassBlurPx,
    devOptions.glassSheenPct,
    devOptions.auroraGlowPct,
    devOptions.animSpeedScale,
    engine.currentTrack?.videoId,
    engine.currentTrack?.isLocalFile,
  ]);

  // Connectivity transition toasts (preserves current screen & local playback!)
  const prevOnlineRef = useRef<boolean>(network.isOnline);
  useEffect(() => {
    if (prevOnlineRef.current && !network.isOnline) {
      showToast(
        network.reason === 'server_unreachable'
          ? 'Online services unreachable — Local Vault stays ready'
          : 'You are offline — Local Audio Vault & saved lists remain available'
      );
    } else if (!prevOnlineRef.current && network.isOnline) {
      showToast('Back online — restoring YouTube Music & Lyrics');
    }
    prevOnlineRef.current = network.isOnline;
  }, [network.isOnline, network.reason, showToast]);

  const refreshOfflineList = useCallback(async () => {
    const [items, deleted] = await Promise.all([
      listOfflineTracks(),
      listRecentlyDeletedOfflineTracks(),
    ]);
    setOfflineTracks(items);
    setDeletedOfflineTracks(deleted);
  }, []);

  useEffect(() => {
    void refreshOfflineList();
  }, [refreshOfflineList]);

  // Seed default playlists on first run when online (retries cleanly on reconnect)
  useEffect(() => {
    const emptySeeded = playlists.filter((p) => p.seedTopic && p.tracks.length === 0);
    if (emptySeeded.length === 0 || !network.isOnline) return;

    let cancelled = false;
    (async () => {
      const updates = await Promise.all(
        emptySeeded.map(async (pl) => {
          try {
            const data = await fetchJsonWithTimeout<{ tracks?: Track[] }>(
              `/api/music/playlist-seed?topic=${encodeURIComponent(pl.seedTopic!)}`,
              {},
              10_000
            );
            return { id: pl.id, tracks: data.tracks || [] };
          } catch {
            return { id: pl.id, tracks: [] as Track[] };
          }
        })
      );

      if (cancelled) return;
      setPlaylists((prev) => {
        const next = prev.map((pl) => {
          const found = updates.find((u) => u.id === pl.id);
          if (found && found.tracks.length > 0 && pl.tracks.length === 0) {
            return { ...pl, tracks: found.tracks };
          }
          return pl;
        });
        savePlaylists(next);
        return next;
      });
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network.isOnline, network.reconnectEpoch]);

  // Load Language × Mood 9:16 Showcase Reel (skips failing calls when offline, refreshes once on reconnect)
  useEffect(() => {
    if (!network.isOnline) {
      setMoodLoading(false);
      return;
    }
    let cancelled = false;
    setMoodLoading(true);
    fetchJsonWithTimeout<{ tracks?: Track[] }>(
      `/api/music/mood-radio?language=${encodeURIComponent(selectedLanguage)}&mood=${encodeURIComponent(selectedMood)}`,
      {},
      10_000
    )
      .then((data) => {
        if (!cancelled) {
          setMoodTracks(dedupeTrackList(data.tracks || []));
          setMoodLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setMoodLoading(false);
          if (err instanceof NetworkRequestError && err.kind === 'offline') {
            network.reportNetworkFailure();
          }
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedLanguage, selectedMood, network.isOnline, network.reconnectEpoch, network.reportNetworkFailure]);

  // Fetch Popular & Trending tracks (with lightweight offline snapshot cache + reconnect restore)
  useEffect(() => {
    if (!network.isOnline) {
      setDiscoverLoading(false);
      try {
        const cached = JSON.parse(localStorage.getItem('vishalwave_discover_cache_v1') || 'null') as {
          popular?: Track[];
          trending?: Track[];
        } | null;
        if (cached && popularTracks.length === 0 && (cached.popular?.length || cached.trending?.length)) {
          setPopularTracks(dedupeTrackList(cached.popular || []));
          setTrendingTracks(dedupeTrackList(cached.trending || []));
        }
      } catch {
        // Ignore cache parse error
      }
      setDiscoverError(
        'Offline — online YouTube charts require internet. Your Local Audio Vault, Playlists & Liked Songs are ready.'
      );
      return;
    }

    let cancelled = false;
    setDiscoverLoading(true);
    setDiscoverError(null);

    fetchJsonWithTimeout<{ popular: Track[]; trending: Track[] }>(
      `/api/music/discover?genre=${encodeURIComponent(activeGenre)}`,
      {},
      10_000
    )
      .then((data) => {
        if (cancelled) return;
        const pop = dedupeTrackList(data.popular || []);
        const trend = dedupeTrackList(data.trending || []);
        setPopularTracks(pop);
        setTrendingTracks(trend);
        setDiscoverLoading(false);
        try {
          localStorage.setItem(
            'vishalwave_discover_cache_v1',
            JSON.stringify({ popular: pop.slice(0, 12), trending: trend.slice(0, 12) })
          );
        } catch {
          // Ignore storage quota
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setDiscoverLoading(false);
        setDiscoverError(
          getFriendlyNetworkError(err, 'Unable to reach YouTube Music. Check your internet or open Local Vault.')
        );
        if (err instanceof NetworkRequestError && err.kind === 'offline') {
          network.reportNetworkFailure();
        }
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeGenre, network.isOnline, network.reconnectEpoch]);

  // Fetch Daily Homepage Updates (New Releases + Most Watched Today)
  useEffect(() => {
    if (!network.isOnline) {
      setNewReleasesLoading(false);
      return;
    }
    let cancelled = false;
    setNewReleasesLoading(true);
    fetchJsonWithTimeout<{
      dateKey?: string;
      newReleases?: Track[];
      mostWatched?: Track[];
    }>(`/api/music/daily-updates?language=${encodeURIComponent(newReleasesLang)}`, {}, 10_000)
      .then((data) => {
        if (!cancelled) {
          setNewReleases(dedupeTrackList(data.newReleases || []));
          setMostWatchedTracks(dedupeTrackList(data.mostWatched || []));
          if (data.dateKey) setDailyDateKey(data.dateKey);
          setNewReleasesLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setNewReleasesLoading(false);
          if (err instanceof NetworkRequestError && err.kind === 'offline') {
            network.reportNetworkFailure();
          }
        }
      });

    return () => {
      cancelled = true;
    };
  }, [newReleasesLang, network.isOnline, network.reconnectEpoch, network.reportNetworkFailure]);

  // Fetch Official YouTube Music "- Topic" Studio Audio Shelf (zero video intro, high quality & exact lyrics sync)
  useEffect(() => {
    if (!network.isOnline) {
      setTopicLoading(false);
      return;
    }
    let cancelled = false;
    setTopicLoading(true);
    fetchJsonWithTimeout<{ tracks?: Track[] }>(
      `/api/music/topic-songs?language=${encodeURIComponent(topicLang)}`,
      {},
      10_000
    )
      .then((data) => {
        if (!cancelled) {
          setTopicTracks(dedupeTrackList(data.tracks || []));
          setTopicLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setTopicLoading(false);
          if (err instanceof NetworkRequestError && err.kind === 'offline') {
            network.reportNetworkFailure();
          }
        }
      });

    return () => {
      cancelled = true;
    };
  }, [topicLang, network.isOnline, network.reconnectEpoch, network.reportNetworkFailure]);

  // Fetch Official HD Music Videos separately from Topic Studio Audio
  useEffect(() => {
    if (!network.isOnline) {
      setVideosLoading(false);
      return;
    }
    let cancelled = false;
    setVideosLoading(true);
    fetchJsonWithTimeout<{ tracks?: Track[] }>(
      `/api/music/official-videos?language=${encodeURIComponent(videosLang)}`,
      {},
      10_000
    )
      .then((data) => {
        if (!cancelled) {
          setOfficialVideos(dedupeTrackList(data.tracks || []));
          setVideosLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setVideosLoading(false);
          if (err instanceof NetworkRequestError && err.kind === 'offline') {
            network.reportNetworkFailure();
          }
        }
      });

    return () => {
      cancelled = true;
    };
  }, [videosLang, network.isOnline, network.reconnectEpoch, network.reportNetworkFailure]);

  // Trigger Guest Login modal right after startup splash finishes for first-time users
  const handleSplashFinish = useCallback(() => {
    setShowSplash(false);
    if (!guestOnboarded) {
      setGuestModalOpen(true);
    }
  }, [guestOnboarded]);

  const handleCompleteGuestLogin = useCallback(
    (name: string, avatarDataUrl: string | null) => {
      const clean = name.trim() || 'Guest';
      setProfileName(clean);
      saveProfileName(clean);
      setProfileAvatar(avatarDataUrl);
      saveProfileAvatar(avatarDataUrl);
      setGuestOnboarded(true);
      saveGuestOnboarded(true);
      setGuestModalOpen(false);
      showToast(`Welcome to Vishal Wave, ${clean}!`);
    },
    [showToast]
  );

  // System / Hardware Back Button Step-by-Step Navigation Guard
  // Prevents pressing Back from exiting the app directly — closes modals, player, sub-views, and tabs first!
  const navStateRef = useRef({
    guestModalOpen,
    guestOnboarded,
    playlistModalTrack,
    lyricsOpen,
    fullScreenVideo,
    settingsOpen,
    queueDrawerOpen,
    mobilePlayerOpen,
    selectedArtist,
    selectedPlaylistId,
    activeTab,
  });
  navStateRef.current = {
    guestModalOpen,
    guestOnboarded,
    playlistModalTrack,
    lyricsOpen,
    fullScreenVideo,
    settingsOpen,
    queueDrawerOpen,
    mobilePlayerOpen,
    selectedArtist,
    selectedPlaylistId,
    activeTab,
  };

  const hasActiveLayer = Boolean(
    (guestModalOpen && guestOnboarded) ||
      playlistModalTrack ||
      lyricsOpen ||
      fullScreenVideo ||
      settingsOpen ||
      queueDrawerOpen ||
      mobilePlayerOpen ||
      selectedArtist ||
      selectedPlaylistId ||
      activeTab !== 'home'
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    // Seed initial root history entry so hardware/browser Back stays inside Vishal Wave
    if (!window.history.state?.vwGuard) {
      window.history.pushState({ vwGuard: true, ts: Date.now() }, '');
    }

    const onPopState = () => {
      const s = navStateRef.current;
      if (s.guestModalOpen && s.guestOnboarded) {
        setGuestModalOpen(false);
        window.history.pushState({ vwGuard: true, ts: Date.now() }, '');
        return;
      }
      if (s.playlistModalTrack) {
        setPlaylistModalTrack(null);
        window.history.pushState({ vwGuard: true, ts: Date.now() }, '');
        return;
      }
      if (s.lyricsOpen) {
        setLyricsOpen(false);
        window.history.pushState({ vwGuard: true, ts: Date.now() }, '');
        return;
      }
      if (s.fullScreenVideo) {
        setFullScreenVideo(false);
        window.history.pushState({ vwGuard: true, ts: Date.now() }, '');
        return;
      }
      if (s.settingsOpen) {
        setSettingsOpen(false);
        window.history.pushState({ vwGuard: true, ts: Date.now() }, '');
        return;
      }
      if (s.queueDrawerOpen) {
        setQueueDrawerOpen(false);
        window.history.pushState({ vwGuard: true, ts: Date.now() }, '');
        return;
      }
      if (s.mobilePlayerOpen) {
        setMobilePlayerOpen(false);
        window.history.pushState({ vwGuard: true, ts: Date.now() }, '');
        return;
      }
      if (s.selectedArtist) {
        setSelectedArtist(null);
        window.history.pushState({ vwGuard: true, ts: Date.now() }, '');
        return;
      }
      if (s.selectedPlaylistId) {
        setSelectedPlaylistId(null);
        window.history.pushState({ vwGuard: true, ts: Date.now() }, '');
        return;
      }
      if (s.activeTab !== 'home') {
        setActiveTab('home');
        window.history.pushState({ vwGuard: true, ts: Date.now() }, '');
        return;
      }

      // Already on Home root: require double-back within 2.2s instead of exiting immediately
      const now = Date.now();
      if (now - backExitStampRef.current > 2200) {
        backExitStampRef.current = now;
        window.history.pushState({ vwGuard: true, ts: now }, '');
        showToast('Press back again to exit Vishal Wave');
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [showToast]);

  // Push a history guard step whenever a new overlay/sub-view opens
  useEffect(() => {
    if (typeof window === 'undefined' || !hasActiveLayer) return;
    window.history.pushState({ vwGuard: true, layer: true, ts: Date.now() }, '');
  }, [hasActiveLayer]);

  // Fetch Home Extensions Hub Smart Non-Repeating Suggestions
  const fetchHomeExtensionSuggestions = useCallback(
    async (sourceOverride?: string, avoidPreviouslyShown = false) => {
      if (isBrowserOffline) return;
      const source = sourceOverride ?? homeExtSource;
      setHomeExtLoading(true);
      try {
        const excludeIds = new Set<string>([
          ...engine.queue.flatMap((t) => [t.id, t.videoId, t.originalVideoId || '']).filter(Boolean),
          ...recentlyPlayed.flatMap((t) => [t.id, t.videoId, t.originalVideoId || '']).filter(Boolean),
          ...(avoidPreviouslyShown ? Array.from(homeExtSeenIdsRef.current) : []),
        ]);
        const excludeTitles = new Set<string>([
          ...engine.queue.map((t) => t.title).filter(Boolean),
          ...recentlyPlayed.map((t) => t.title).filter(Boolean),
          ...(avoidPreviouslyShown ? Array.from(homeExtSeenTitlesRef.current) : []),
        ]);

        const params = new URLSearchParams({
          ext: source,
          language: selectedLanguage,
          mood: selectedMood,
          exclude: Array.from(excludeIds).slice(-90).join(','),
          excludeTitles: Array.from(excludeTitles).slice(-70).join('||'),
        });
        const data = await fetchJsonWithTimeout<{ tracks?: Track[] }>(
          `/api/extensions/suggestions?${params.toString()}`,
          {},
          9000
        );
        const fresh = dedupeTrackList(data.tracks || []);
        for (const t of fresh) {
          homeExtSeenIdsRef.current.add(t.id);
          if (t.videoId) homeExtSeenIdsRef.current.add(t.videoId);
          if (t.title) homeExtSeenTitlesRef.current.add(t.title);
        }
        setHomeExtSuggestions(fresh);
      } catch {
        // Silent fallback
      } finally {
        setHomeExtLoading(false);
      }
    },
    [engine.queue, homeExtSource, isBrowserOffline, recentlyPlayed, selectedLanguage, selectedMood]
  );

  useEffect(() => {
    if (!network.isOnline) return;
    void fetchHomeExtensionSuggestions(homeExtSource, false);
    // Re-fetch when extension source, Home language/mood, or connectivity restores
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [homeExtSource, selectedLanguage, selectedMood, network.isOnline, network.reconnectEpoch]);

  // ULTRA-FAST SEARCH EXECUTOR (Offline searches Local Vault + Saved Library; Online searches YouTube with timeouts!)
  const executeSearch = useCallback(
    async (rawQuery: string, modeOverride?: 'audio' | 'video', recordHistory = true) => {
      const q = rawQuery.trim();
      const targetMode = modeOverride || searchMode;
      if (!q) {
        setSearchResults([]);
        setHasSearched(false);
        setSearchError(null);
        return;
      }

      searchAbortRef.current?.abort();

      if (recordHistory) {
        setRecentSearches((prev) => {
          const next = [q, ...prev.filter((item) => item.toLowerCase() !== q.toLowerCase())].slice(0, 8);
          saveRecentSearches(next);
          return next;
        });
      }

      // Genuine offline search across user's Local Audio Vault, Playlists & Liked Songs!
      if (!network.isOnline) {
        const lower = q.toLowerCase();
        const localPool = dedupeTrackList([
          ...offlineTracks.map((m) => m.track),
          ...likedTracks,
          ...playlists.flatMap((p) => p.tracks),
        ]);
        const matches = localPool.filter(
          (t) =>
            t.title.toLowerCase().includes(lower) ||
            t.artist.toLowerCase().includes(lower) ||
            (t.album || '').toLowerCase().includes(lower)
        );
        setHasSearched(true);
        setSearchLoading(false);
        setSearchResults(matches);
        setSearchError(
          matches.length === 0
            ? 'Offline — no matches in your Local Vault or saved playlists. Connect to internet for YouTube search.'
            : null
        );
        return;
      }

      const controller = new AbortController();
      searchAbortRef.current = controller;

      setSearchLoading(true);
      setSearchError(null);
      setHasSearched(true);

      try {
        const data = await fetchJsonWithTimeout<{ tracks?: Track[] }>(
          `/api/music/search?q=${encodeURIComponent(q)}&mode=${encodeURIComponent(targetMode)}&limit=18`,
          { signal: controller.signal },
          10_000
        );
        setSearchResults(dedupeTrackList(data.tracks || []));
      } catch (err) {
        if (err instanceof NetworkRequestError && err.kind === 'aborted') return;
        if ((err as Error).name === 'AbortError') return;
        setSearchError(
          getFriendlyNetworkError(err, 'Could not load YouTube Music search results. Please retry.')
        );
        if (err instanceof NetworkRequestError && err.kind === 'offline') {
          network.reportNetworkFailure();
        }
      } finally {
        if (!controller.signal.aborted) setSearchLoading(false);
      }
    },
    [likedTracks, network.isOnline, network.reportNetworkFailure, offlineTracks, playlists, searchMode]
  );

  // Instant autocomplete + fast live debounced search while typing (skipped cleanly when offline!)
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchSuggestions((prev) => (prev.length === 0 ? prev : []));
      return;
    }

    if (!network.isOnline) {
      setSearchSuggestions((prev) => (prev.length === 0 ? prev : []));
      const localTimer =
        activeTab === 'search' && q.length >= 2
          ? window.setTimeout(() => {
              void executeSearch(q, searchMode, false);
            }, 220)
          : null;
      return () => {
        if (localTimer) window.clearTimeout(localTimer);
      };
    }

    // 1) Instant YouTube autocomplete suggestions (<80ms)
    const suggestTimer = window.setTimeout(async () => {
      suggestAbortRef.current?.abort();
      const ctrl = new AbortController();
      suggestAbortRef.current = ctrl;
      try {
        const data = await fetchJsonWithTimeout<{ suggestions?: string[] }>(
          `/api/music/suggest?q=${encodeURIComponent(q)}`,
          { signal: ctrl.signal },
          5000
        );
        setSearchSuggestions(data.suggestions || []);
      } catch {
        // Ignore aborted suggestion fetch
      }
    }, 90);

    // 2) Live debounced search results if already on Search tab (300ms!)
    const searchTimer =
      activeTab === 'search' && q.length >= 2
        ? window.setTimeout(() => {
            void executeSearch(q, searchMode, false);
          }, 300)
        : null;

    return () => {
      window.clearTimeout(suggestTimer);
      if (searchTimer) window.clearTimeout(searchTimer);
    };
  }, [searchQuery, activeTab, searchMode, executeSearch, network.isOnline]);

  const likedIds = useMemo(() => new Set(likedTracks.map((t) => t.id)), [likedTracks]);
  const offlineIds = useMemo(
    () => new Set(offlineTracks.map((m) => m.track.id)),
    [offlineTracks]
  );

  const unseenNewReleases = useMemo(() => {
    const seen = new Set(seenReleaseIds);
    return newReleases.filter((t) => !seen.has(t.id));
  }, [newReleases, seenReleaseIds]);

  const markReleasesSeen = useCallback(() => {
    const allIds = Array.from(new Set([...seenReleaseIds, ...newReleases.map((t) => t.id)]));
    setSeenReleaseIds(allIds);
    saveSeenReleaseIds(allIds);
    setReleaseAlertDismissed(true);
  }, [newReleases, seenReleaseIds]);

  const handleToggleReleaseNotifications = useCallback(async () => {
    if (releaseNotifsEnabled) {
      setReleaseNotifsEnabled(false);
      saveReleaseNotificationsEnabled(false);
      showToast('New song release notifications paused');
      return;
    }
    const perm = await requestReleaseNotificationPermission();
    if (perm === 'granted') {
      setReleaseNotifsEnabled(true);
      saveReleaseNotificationsEnabled(true);
      showToast('New song release notifications enabled!');
      if (newReleases[0]) {
        sendNewReleaseNotification(newReleases[0]);
        notifiedReleaseIdsRef.current.add(newReleases[0].id);
      }
    } else if (perm === 'unsupported') {
      setReleaseNotifsEnabled(true);
      saveReleaseNotificationsEnabled(true);
      showToast('In-app new release alerts enabled');
    } else {
      showToast('Allow notifications in browser settings to get new release alerts');
    }
  }, [newReleases, releaseNotifsEnabled, showToast]);

  // Automatically notify user when a fresh unseen song release arrives
  useEffect(() => {
    if (!releaseNotifsEnabled || unseenNewReleases.length === 0) return;
    const latest = unseenNewReleases[0];
    if (!latest || notifiedReleaseIdsRef.current.has(latest.id)) return;
    notifiedReleaseIdsRef.current.add(latest.id);
    if (getNotificationPermissionState() === 'granted') {
      sendNewReleaseNotification(latest);
    }
  }, [releaseNotifsEnabled, unseenNewReleases]);

  const launchLikedMusicRadio = useCallback(async () => {
    if (likedTracks.length > 0) {
      const shuffled = [...likedTracks].sort(() => Math.random() - 0.5);
      engine.playTrackFromList(shuffled[0], shuffled, 'Liked Songs');
      void engine.fetchSmartAutoQueue(shuffled[0], false);
      showToast('Playing Liked Music Radio with large diverse queue');
      return;
    }

    setLikedRadioLoading(true);
    try {
      const data = await fetchJsonWithTimeout<{ tracks?: Track[] }>(
        '/api/music/mood-radio?language=sandalwood&mood=romantic',
        {},
        9000
      );
      if (data.tracks && data.tracks.length > 0) {
        engine.playTrackFromList(data.tracks[0], data.tracks, 'Liked Mix Radio');
        showToast('Started Liked Mix Radio — heart songs to personalize!');
      }
    } catch {
      showToast('Unable to start Liked Mix Radio right now.');
    } finally {
      setLikedRadioLoading(false);
    }
  }, [engine, likedTracks, showToast]);

  const handlePlayLanguageMoodStation = useCallback(
    async (lang: RadioLanguageKey, mood: RadioMoodKey) => {
      setSelectedLanguage(lang);
      setSelectedMood(mood);
      const langObj = RADIO_LANGUAGES.find((l) => l.key === lang);
      const moodObj = LANGUAGE_MOOD_CARDS.find((m) => m.key === mood);
      const label = `${langObj?.label || lang} · ${moodObj?.title || mood}`;

      try {
        const data = await fetchJsonWithTimeout<{ tracks?: Track[] }>(
          `/api/music/mood-radio?language=${encodeURIComponent(lang)}&mood=${encodeURIComponent(mood)}`,
          {},
          9000
        );
        if (data.tracks && data.tracks.length > 0) {
          setMoodTracks(data.tracks);
          engine.playTrackFromList(data.tracks[0], data.tracks, label);
          showToast(`Playing ${label} (${data.tracks.length} songs queued)`);
        }
      } catch {
        showToast('Unable to start mood radio right now.');
      }
    },
    [engine, showToast]
  );

  // Playing a Search Result:
  // - Uses playSingleTrackWithSmartQueue so next songs are 22+ COMPLETELY DIFFERENT tracks!
  // - If Video tab is active, automatically launches FULL-SCREEN ZOOMED HD VIDEO!
  const handlePlaySearchTrack = useCallback(
    (track: Track) => {
      setShowSuggestions(false);
      const rawVid = track.originalVideoId || track.videoId;
      const isMappedPair =
        rawVid === TOPIC_AUDIO_VIDEO_ID ||
        rawVid === MUSIC_VIDEO_ID ||
        track.videoVersionId === MUSIC_VIDEO_ID;
      const audioVid = isMappedPair ? TOPIC_AUDIO_VIDEO_ID : rawVid;
      const videoVid = isMappedPair
        ? MUSIC_VIDEO_ID
        : track.videoVersionId && track.videoVersionId !== rawVid
          ? track.videoVersionId
          : resolvedVideoIdsByAudio[rawVid] || rawVid;
      const masterAudioTrack: Track = {
        ...track,
        videoId: audioVid,
        originalVideoId: audioVid,
        videoVersionId: track.videoVersionId || (isMappedPair ? MUSIC_VIDEO_ID : undefined),
      };
      setAudioPlaybackState({ videoId: audioVid, prioritizeContinuous: true });
      if (searchMode === 'video') {
        setVideoPresentationState({
          videoId: videoVid,
          enabled: true,
          fit: 'fill',
          fullScreen: true,
        });
        engine.setMediaPresentationFlag(true);
        setMobilePlayerOpen(true);
        engine.playSingleTrackWithSmartQueue(masterAudioTrack, `HD Video · ${masterAudioTrack.artist}`);
      } else {
        setVideoPresentationState((prev) => ({
          ...prev,
          videoId: videoVid,
          enabled: false,
          fullScreen: false,
        }));
        engine.setMediaPresentationFlag(false);
        engine.playSingleTrackWithSmartQueue(masterAudioTrack, 'YouTube Music Radio');
      }
    },
    [engine, resolvedVideoIdsByAudio, searchMode]
  );

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setShowSuggestions(false);
    setActiveTab('search');
    void executeSearch(searchQuery, searchMode, true);
  };

  const toggleLike = useCallback(
    (track: Track) => {
      setLikedTracks((prev) => {
        const exists = prev.some((t) => t.id === track.id);
        const next = exists ? prev.filter((t) => t.id !== track.id) : [track, ...prev];
        saveLikedTracks(next);
        showToast(exists ? 'Removed from Liked Songs' : `Liked "${track.title}"`);
        return next;
      });
    },
    [showToast]
  );

  const defaultDownloadProfile: DownloadSoundProfile =
    audioSettings.dolbyMode === 'atmos_3d' || audioSettings.youtubeDspMix === 'dolby'
      ? 'dolby'
      : audioSettings.dolbyMode === 'normal' || audioSettings.youtubeDspMix === 'normal_dolby'
        ? 'normal_dolby'
        : audioSettings.bassBoostLevel > 0 || audioSettings.youtubeDspMix === 'bass'
          ? 'bass'
          : audioSettings.effect8D || audioSettings.youtubeDspMix === '8d'
            ? '8d'
            : 'normal';

  const handleDownloadOffline = useCallback(
    async (track: Track) => {
      if (!isTrackDownloadable(track)) {
        showToast(DOWNLOAD_DISABLED_TOOLTIP);
        return;
      }
      const hasOfflineCopy = track.isLocalFile || track.source === 'local_file' || offlineIds.has(track.id);
      if (!hasOfflineCopy && !network.isOnline) {
        showToast('Connect to the internet to download this song.');
        return;
      }
      setDownloadStatusMessage(null);
      setDownloadModalTrack(track);
    },
    [network.isOnline, offlineIds, showToast]
  );

  const handleConfirmDownloadOffline = useCallback(
    async ({
      track,
      profile,
      quality,
      saveToDevice,
    }: {
      track: Track;
      profile: DownloadSoundProfile;
      quality: AudioQuality;
      saveToDevice: boolean;
    }) => {
      if (!isTrackDownloadable(track)) {
        showToast(DOWNLOAD_DISABLED_TOOLTIP);
        return;
      }

      setDownloadingIds((prev) => {
        const next = new Set(prev);
        next.add(track.id);
        return next;
      });
      setDownloadStatusMessage(`Preparing audio for "${track.title}"...`);

      try {
        let rawAudioBlob: Blob | null = null;
        let coverBlob: Blob | null = null;
        let baseQuality = 'Original Source';
        let fromLocalRecord = false;

        // 1. Check Offline Vault / Local File record first (allows instant offline EQ re-renders & device export!)
        const existingRecord = await getOfflineRecord(track.id).catch(() => null);
        if (existingRecord?.audioBlob && existingRecord.audioBlob.size > 0) {
          rawAudioBlob = existingRecord.audioBlob;
          coverBlob = existingRecord.coverBlob || null;
          baseQuality = existingRecord.qualityLabel || 'Offline Vault';
          fromLocalRecord = Boolean(track.isLocalFile || track.source === 'local_file');
        } else if (track.isLocalFile || track.source === 'local_file') {
          throw new Error('Local audio file was not found in Offline Vault.');
        } else if (track.directAudioUrl && /^https?:\/\//i.test(track.directAudioUrl)) {
          const audioRes = await fetch(track.directAudioUrl, { mode: 'cors' });
          if (!audioRes.ok) {
            throw new Error(`Could not fetch direct audio URL (HTTP ${audioRes.status}).`);
          }
          rawAudioBlob = await audioRes.blob();
          baseQuality = 'Direct Audio Stream';
        } else {
          // 2. Online Catalog Audio (works on both Node server `/api/music/offline-audio` and static/ZIP builds!)
          setDownloadStatusMessage(`Fetching studio audio for "${track.title}"...`);
          const fetched = await fetchCatalogAudioBlob(track, profile);
          if (!fetched?.blob) {
            throw new Error(
              'Could not fetch downloadable audio for this track right now. You can also import MP3/M4A files in Local Vault.'
            );
          }
          rawAudioBlob = fetched.blob;
          baseQuality = fetched.qualityLabel || '256kbps AAC Hi-Res';
        }

        if (!rawAudioBlob || rawAudioBlob.size === 0) {
          throw new Error('Audio source was empty.');
        }

        // Fetch lightweight thumbnail cover blob for crisp offline album art if not already stored
        if (!coverBlob && !fromLocalRecord) {
          const coverCandidate =
            track.highResThumbnail ||
            track.thumbnail ||
            (track.videoId && !track.isLocalFile
              ? `https://i.ytimg.com/vi/${encodeURIComponent(track.originalVideoId || track.videoId)}/hqdefault.jpg`
              : '');
          if (coverCandidate && /^https?:\/\//i.test(coverCandidate)) {
            try {
              const imgRes = await fetch(coverCandidate, { signal: AbortSignal.timeout(4500) });
              if (imgRes.ok) {
                const b = await imgRes.blob();
                if (b.size > 512) coverBlob = b;
              }
            } catch {
              // Optional cover caching
            }
          }
        }

        if (profile !== 'normal' || quality !== 'original') {
          setDownloadStatusMessage(`Rendering ${DOWNLOAD_PROFILE_LABELS[profile]} EQ offline...`);
        } else {
          setDownloadStatusMessage('Preparing file download...');
        }

        const rendered = await renderDownloadedAudioWithProfile(
          rawAudioBlob,
          profile,
          baseQuality,
          quality,
          audioSettings.loudnessLevel || 0
        );

        if (!fromLocalRecord) {
          await saveDownloadedOfflineTrack({
            track,
            audioBlob: rendered.blob,
            coverBlob,
            mimeType: rendered.mimeType,
            qualityLabel: rendered.qualityLabel,
            dspProfile: profile,
          });
          await refreshOfflineList();
        }

        if (saveToDevice || fromLocalRecord) {
          setDownloadStatusMessage('Saving audio file to device Downloads...');
          const mime = (rendered.mimeType || rendered.blob.type || '').toLowerCase();
          const ext = mime.includes('wav')
            ? 'wav'
            : mime.includes('flac')
              ? 'flac'
              : mime.includes('ogg') || mime.includes('opus')
                ? 'ogg'
                : mime.includes('mpeg') || mime.includes('mp3')
                  ? 'mp3'
                  : 'm4a';
          const suffix = profile === 'normal' ? '' : ` (${DOWNLOAD_PROFILE_LABELS[profile]})`;
          const safeFileName = `${track.title}${suffix} - ${track.artist}`
            .replace(/[<>:"/\\|?*]+/g, '')
            .trim()
            .slice(0, 96);
          const url = URL.createObjectURL(rendered.blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `${safeFileName || 'vishalwave-track'}.${ext}`;
          a.rel = 'noopener';
          a.style.display = 'none';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          // Keep object URL alive for 60s so Android Download Manager finishes reading large AAC/WAV files!
          window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
        }

        setDownloadModalTrack(null);
        setDownloadStatusMessage(null);
        showToast(`Downloaded "${track.title}" (${DOWNLOAD_PROFILE_LABELS[profile]})`);
      } catch (err) {
        setDownloadStatusMessage(null);
        showToast(
          err instanceof Error
            ? err.message
            : 'Unable to download this track right now. Please try again.'
        );
      } finally {
        setDownloadingIds((prev) => {
          const next = new Set(prev);
          next.delete(track.id);
          return next;
        });
      }
    },
    [refreshOfflineList, showToast]
  );

  const handleDeleteOffline = useCallback(
    async (trackId: string) => {
      try {
        await softDeleteOfflineTrack(trackId);
        await refreshOfflineList();
        showToast('Moved to Recently Removed — you can restore it in Local Vault.');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to remove track.');
      }
    },
    [refreshOfflineList, showToast]
  );

  const handleRestoreOffline = useCallback(
    async (trackId: string) => {
      try {
        const restored = await restoreOfflineTrack(trackId);
        await refreshOfflineList();
        if (restored) {
          showToast(`Restored "${restored.track.title}" to Local Vault`);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to restore track.');
      }
    },
    [refreshOfflineList, showToast]
  );

  const handlePermanentlyDeleteOffline = useCallback(
    async (trackId: string) => {
      try {
        await permanentlyDeleteOfflineTrack(trackId);
        await refreshOfflineList();
        showToast('Permanently deleted from device storage');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to delete track.');
      }
    },
    [refreshOfflineList, showToast]
  );

  const handleUpdateLocalTrackCover = useCallback(
    async (trackId: string, file: File) => {
      try {
        const updated = await updateOfflineTrackCover(trackId, file);
        await refreshOfflineList();
        if (updated) {
          showToast(`Updated artwork for "${updated.track.title}"`);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to save cover image.');
      }
    },
    [refreshOfflineList, showToast]
  );

  const handleImportLocalFiles = useCallback(
    async (files: FileList) => {
      let imported = 0;
      let duplicates = 0;
      let firstError: string | null = null;

      for (const file of Array.from(files)) {
        try {
          const result = await importLocalAudioFile(file);
          if (result.status === 'duplicate') {
            duplicates++;
          } else {
            imported++;
          }
        } catch (err) {
          if (!firstError) {
            firstError = err instanceof Error ? err.message : `Could not import "${file.name}".`;
          }
        }
      }
      await refreshOfflineList();
      if (imported > 0) {
        const dupNote = duplicates > 0 ? ` (${duplicates} duplicate skipped)` : '';
        showToast(`Imported ${imported} local ${imported === 1 ? 'track' : 'tracks'}${dupNote}`);
      } else if (duplicates > 0 && !firstError) {
        showToast(
          duplicates === 1
            ? 'This audio file is already in your Local Audio Vault'
            : `${duplicates} duplicate files were already in your Local Audio Vault`
        );
      } else if (firstError) {
        showToast(firstError);
      }
    },
    [refreshOfflineList, showToast]
  );

  const handleAddDirectAudioUrl = useCallback(
    (rawUrl: string, customTitle?: string) => {
      const cleanUrl = rawUrl.trim();
      if (!/^https?:\/\//i.test(cleanUrl)) {
        showToast('Enter a valid http:// or https:// audio file URL.');
        return;
      }
      let derivedTitle = customTitle?.trim() || '';
      if (!derivedTitle) {
        try {
          const parsed = new URL(cleanUrl);
          const lastSeg = parsed.pathname.split('/').filter(Boolean).pop() || '';
          derivedTitle = decodeURIComponent(lastSeg.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')).trim();
        } catch {
          derivedTitle = '';
        }
      }
      const id = `direct_${Date.now()}`;
      const directTrack: Track = {
        id,
        videoId: id,
        title: derivedTitle || 'Direct Audio Stream',
        artist: 'Direct Audio URL',
        thumbnail: '',
        durationSeconds: 0,
        durationLabel: '--:--',
        source: 'local_file',
        isLocalFile: false,
        directAudioUrl: cleanUrl,
      };
      engine.playTrackFromList(directTrack, [directTrack], 'Direct Audio Stream');
      showToast(`Loading direct audio "${directTrack.title}"`);
    },
    [engine, showToast]
  );

  const handleCreatePlaylist = useCallback(
    (name: string, description: string, initialTrack?: Track) => {
      const nextPlaylist: Playlist = {
        id: `pl_${Date.now()}`,
        name,
        description,
        tracks: initialTrack ? [initialTrack] : [],
        createdAt: Date.now(),
      };
      setPlaylists((prev) => {
        const next = [nextPlaylist, ...prev];
        savePlaylists(next);
        return next;
      });
      showToast(initialTrack ? `Created "${name}" & added song` : `Created playlist "${name}"`);
    },
    [showToast]
  );

  const handleToggleTrackInPlaylist = useCallback(
    (playlistId: string, track: Track) => {
      setPlaylists((prev) => {
        const next = prev.map((pl) => {
          if (pl.id !== playlistId) return pl;
          const exists = pl.tracks.some((t) => t.id === track.id);
          showToast(exists ? `Removed from "${pl.name}"` : `Added to "${pl.name}"`);
          return {
            ...pl,
            tracks: exists ? pl.tracks.filter((t) => t.id !== track.id) : [track, ...pl.tracks],
          };
        });
        savePlaylists(next);
        return next;
      });
    },
    [showToast]
  );

  const handleDeletePlaylist = useCallback(
    (playlistId: string) => {
      setPlaylists((prev) => {
        const next = prev.filter((p) => p.id !== playlistId);
        savePlaylists(next);
        return next;
      });
      showToast('Playlist deleted');
    },
    [showToast]
  );

  const handleRemoveTrackFromPlaylist = useCallback(
    (playlistId: string, trackId: string) => {
      setPlaylists((prev) => {
        const next = prev.map((p) =>
          p.id === playlistId ? { ...p, tracks: p.tracks.filter((t) => t.id !== trackId) } : p
        );
        savePlaylists(next);
        return next;
      });
      showToast('Removed track from playlist');
    },
    [showToast]
  );

  const handleUpdateDevOptions = useCallback((next: DeveloperOptionsSettings) => {
    setDevOptions(next);
    saveDeveloperOptions(next);
  }, []);

  const handleLogoSecretTap = useCallback(() => {
    logoTapCountRef.current += 1;
    if (logoTapTimerRef.current) window.clearTimeout(logoTapTimerRef.current);
    logoTapTimerRef.current = window.setTimeout(() => {
      logoTapCountRef.current = 0;
    }, 1800);

    if (logoTapCountRef.current >= 5) {
      logoTapCountRef.current = 0;
      const unlockedNext = { ...devOptions, unlocked: true };
      setDevOptions(unlockedNext);
      saveDeveloperOptions(unlockedNext);
      setSettingsInitialTab('developer');
      setSettingsOpen(true);
      showToast('Developer Options unlocked — Vishal Wave Studio by Vishal Nyk');
    } else if (logoTapCountRef.current >= 3 && !devOptions.unlocked) {
      showToast(`${5 - logoTapCountRef.current} more taps to unlock Developer Options`);
    }
  }, [devOptions, showToast]);

  const handleImportSpotifyLibrary = useCallback(
    ({ likedTracks: incomingLiked, playlists: incomingPlaylists }: { likedTracks: Track[]; playlists: Playlist[] }) => {
      let addedLiked = 0;
      if (incomingLiked.length > 0) {
        setLikedTracks((prev) => {
          const existingIds = new Set(prev.map((t) => t.id));
          const fresh = incomingLiked.filter((t) => !existingIds.has(t.id));
          addedLiked = fresh.length;
          const merged = [...fresh, ...prev];
          saveLikedTracks(merged);
          return merged;
        });
      }

      let addedPlaylists = 0;
      if (incomingPlaylists.length > 0) {
        setPlaylists((prev) => {
          const byId = new Map(prev.map((p) => [p.id, p]));
          for (const pl of incomingPlaylists) {
            if (!byId.has(pl.id)) {
              addedPlaylists += 1;
              byId.set(pl.id, pl);
            } else {
              const cur = byId.get(pl.id)!;
              const seen = new Set(cur.tracks.map((t) => t.id));
              byId.set(pl.id, {
                ...cur,
                tracks: [...pl.tracks.filter((t) => !seen.has(t.id)), ...cur.tracks],
              });
            }
          }
          const merged = Array.from(byId.values());
          savePlaylists(merged);
          return merged;
        });
      }

      showToast(
        `Spotify Synced: ${incomingLiked.length} liked${addedLiked !== incomingLiked.length ? ` (${addedLiked} new)` : ''} & ${incomingPlaylists.length} playlists${addedPlaylists > 0 ? ` (${addedPlaylists} new)` : ''}`
      );
    },
    [showToast]
  );

  // Auto-sync Spotify Liked Songs & Playlists immediately after mobile / Median.co redirect login returns
  const spotifyRedirectHandledRef = useRef(false);
  useEffect(() => {
    if (spotifyRedirectHandledRef.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const shouldSync = params.get('spotify_sync') === '1';
    const spotifyError = params.get('spotify_error');
    if (!shouldSync && !spotifyError) return;
    spotifyRedirectHandledRef.current = true;

    params.delete('spotify_sync');
    params.delete('spotify_error');
    const cleanQuery = params.toString();
    const cleanUrl = `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', cleanUrl);

    if (spotifyError) {
      showToast(`Spotify login failed: ${spotifyError}`);
      return;
    }

    showToast('Spotify connected! Syncing Liked Songs & Playlists...');
    void (async () => {
      try {
        const data = await fetchJsonWithTimeout<{
          likedTracks?: Track[];
          playlists?: Playlist[];
          error?: string;
        }>('/api/spotify/sync', { credentials: 'include' }, 35_000);
        handleImportSpotifyLibrary({
          likedTracks: data.likedTracks || [],
          playlists: data.playlists || [],
        });
      } catch (err) {
        showToast(getFriendlyNetworkError(err, 'Spotify connected, but auto-sync failed. Retry in Settings → Spotify.'));
      }
    })();
  }, [handleImportSpotifyLibrary, showToast]);

  const handleBackupRestored = useCallback(() => {
    setProfileName(loadProfileName());
    setLikedTracks(dedupeTrackList(loadLikedTracks()));
    setPlaylists(loadPlaylists());
    setAudioSettings(loadAudioSettings());
    setCustomization(loadCustomization());
    setLyricsSettings(loadLyricsSettings());
    setDevOptions(loadDeveloperOptions());
    showToast('App backup restored cleanly!');
  }, [showToast]);

  const handleAddTrackToQueue = useCallback(
    (track: Track) => {
      const added = engine.addTrackToQueue(track);
      if (added) {
        showToast(`Added "${track.title}" to queue`);
      } else {
        showToast(`"${track.title}" is already in queue — no repeats!`);
      }
    },
    [engine, showToast]
  );

  const handlePlayTrackNext = useCallback(
    (track: Track) => {
      const res = engine.playTrackNext(track);
      if (res.status === 'playing_now') {
        showToast(`Playing "${track.title}" now`);
      } else if (res.status === 'already_playing') {
        showToast(`"${track.title}" is already playing`);
      } else {
        showToast(`Playing "${track.title}" next!`);
      }
    },
    [engine, showToast]
  );

  const handleAddTracksToQueue = useCallback(
    (tracks: Track[], label?: string) => {
      const { added, skipped } = engine.addTracksToQueue(tracks, label);
      if (added > 0) {
        showToast(
          `Queued ${added} fresh songs${skipped > 0 ? ` (${skipped} duplicates skipped)` : ''}`
        );
      } else {
        showToast('All songs are already in your queue — tap Fresh Picks for new songs!');
      }
    },
    [engine, showToast]
  );

  const handleUpdateAudioSettings = useCallback(
    (next: AudioEngineSettings) => {
      const normalizedDolbyMode =
        next.dolbyMode === 'normal' || next.dolbyMode === 'atmos_3d' || next.dolbyMode === 'off'
          ? next.dolbyMode
          : next.dolbyAtmos
            ? 'atmos_3d'
            : 'off';
      const resolved: AudioEngineSettings = {
        ...next,
        dolbyMode: normalizedDolbyMode,
        dolbyAtmos: normalizedDolbyMode !== 'off',
      };
      setAudioSettings(resolved);
      saveAudioSettings(resolved);
      // Synchronously unlock & apply Web Audio DSP inside the user tap gesture (fixes silent/suspended WebView DSP!)
      engine.unlockAndApplyDsp(resolved);

      // If user enabled Dolby / Bass / Loudness / 8D while on YouTube iframe, hand off immediately to native <audio> DSP!
      if (
        engine.playbackMode === 'youtube' &&
        (resolved.dolbyMode !== 'off' ||
          resolved.bassBoostLevel > 0 ||
          (resolved.loudnessLevel || 0) > 0 ||
          resolved.effect8D)
      ) {
        const handoffMode: YouTubeDspMixMode =
          resolved.dolbyMode === 'atmos_3d'
            ? 'dolby'
            : resolved.dolbyMode === 'normal'
              ? 'normal_dolby'
              : resolved.bassBoostLevel > 0
                ? 'bass'
                : (resolved.loudnessLevel || 0) > 0
                  ? 'loudness'
                  : '8d';
        void engine.switchLiveYouTubeDspMix(handoffMode, resolved);
      }

      if (resolved.effect8D !== audioSettings.effect8D) {
        showToast(resolved.effect8D ? '8D Headphone Surround enabled' : '8D Surround turned off');
      } else if (resolved.dolbyMode !== audioSettings.dolbyMode) {
        showToast(
          resolved.dolbyMode === 'normal'
            ? 'Normal Dolby enabled'
            : resolved.dolbyMode === 'atmos_3d'
              ? `3D Dolby Atmos (${resolved.spatialStage}) enabled`
              : 'Dolby turned off'
        );
      } else if (resolved.bassBoostLevel !== audioSettings.bassBoostLevel) {
        showToast(
          resolved.bassBoostLevel > 0
            ? `Deep Bass Boosted (+${resolved.bassBoostLevel}dB)`
            : 'Bass Boost turned off'
        );
      } else if ((resolved.loudnessLevel || 0) !== (audioSettings.loudnessLevel || 0)) {
        showToast(
          (resolved.loudnessLevel || 0) > 0
            ? `Loudness Enhancer (+${resolved.loudnessLevel}dB)`
            : 'Loudness Enhancer turned off'
        );
      } else if (resolved.crossfadeSeconds !== audioSettings.crossfadeSeconds) {
        showToast(
          resolved.crossfadeSeconds > 0
            ? `Dual-Deck Crossfade enabled (${resolved.crossfadeSeconds}s overlap)`
            : 'Crossfade turned off'
        );
      }
    },
    [audioSettings, engine, showToast]
  );

  const handleSwitchLiveDspMix = useCallback(
    (mode: YouTubeDspMixMode) => {
      const nextDolbyMode =
        mode === 'normal_dolby'
          ? 'normal'
          : mode === 'dolby'
            ? 'atmos_3d'
            : mode === 'original'
              ? 'off'
              : audioSettings.dolbyMode;
      const next: AudioEngineSettings = {
        ...audioSettings,
        youtubeDspMix: mode,
        dolbyMode: nextDolbyMode,
        dolbyAtmos: nextDolbyMode !== 'off',
        effect8D: mode === '8d' ? !audioSettings.effect8D : mode === 'original' ? false : audioSettings.effect8D,
        bassBoostLevel:
          mode === 'bass'
            ? audioSettings.bassBoostLevel === 0
              ? 12
              : audioSettings.bassBoostLevel === 12
                ? 16
                : 0
            : mode === 'original'
              ? 0
              : audioSettings.bassBoostLevel,
        loudnessLevel:
          mode === 'loudness'
            ? (audioSettings.loudnessLevel || 0) === 0
              ? 6
              : audioSettings.loudnessLevel === 6
                ? 9
                : 0
            : mode === 'original'
              ? 0
              : audioSettings.loudnessLevel || 0,
      };
      setAudioSettings(next);
      saveAudioSettings(next);
      engine.unlockAndApplyDsp(next);
      void engine.switchLiveYouTubeDspMix(mode, next);
      const label =
        mode === 'original'
          ? 'Original Clean Audio'
          : mode === 'normal_dolby'
            ? 'Normal Dolby'
            : mode === '8d'
              ? next.effect8D
                ? '8D Surround ON'
                : '8D Surround OFF'
              : mode === 'dolby'
                ? '3D Dolby Atmos'
                : mode === 'bass'
                  ? next.bassBoostLevel > 0
                    ? `Deep Bass Boosted (+${next.bassBoostLevel}dB)`
                    : 'Bass Boost OFF'
                  : mode === 'loudness'
                    ? next.loudnessLevel > 0
                      ? `Loudness Enhancer (+${next.loudnessLevel}dB)`
                      : 'Loudness Enhancer OFF'
                    : 'Slowed + Reverb';
      showToast(`Audio DSP: ${label}`);
    },
    [audioSettings, engine, showToast]
  );

  const handleToggleVideoMode = useCallback(
    (next: boolean) => {
      const audioId = activeAudioVideoId || TOPIC_AUDIO_VIDEO_ID;
      const videoId = activeVideoStreamId || MUSIC_VIDEO_ID;
      setAudioPlaybackState((prev) => ({
        ...prev,
        videoId: audioId,
        prioritizeContinuous: true,
      }));
      setVideoPresentationState((prev) => ({
        ...prev,
        videoId,
        enabled: next,
        fullScreen: next ? prev.fullScreen : false,
      }));
      void engine.switchMediaPresentation(
        next,
        next && videoId && videoId !== audioId ? videoId : undefined
      );
    },
    [activeAudioVideoId, activeVideoStreamId, engine]
  );

  const handleUpdateCustomization = useCallback((next: AppCustomizationSettings) => {
    setCustomization(next);
    saveCustomization(next);
  }, []);

  const handleUpdateProfileName = useCallback(
    (name: string) => {
      const clean = name.trim() || 'Vishal';
      setProfileName(clean);
      saveProfileName(clean);
      showToast(`Greeting updated to Hi, ${clean}`);
    },
    [showToast]
  );

  const handleChangeQuality = useCallback(
    (q: AudioQuality) => {
      const next = { ...audioSettings, quality: q };
      setAudioSettings(next);
      saveAudioSettings(next);
      showToast(
        q === 'original'
          ? 'Original quality enabled'
          : q === 'high'
            ? 'High quality enabled'
            : 'Standard quality enabled'
      );
    },
    [audioSettings, showToast]
  );

  const handleToggleOfflineMode = useCallback(() => {
    setOfflineMode((prev) => {
      const next = !prev;
      saveOfflineMode(next);
      showToast(next ? 'Offline Mode enabled' : 'Online YouTube Music enabled');
      return next;
    });
  }, [showToast]);

  const toMasterAudioTrack = useCallback((t: Track): Track => {
    const raw = t.originalVideoId || t.videoId;
    const isPaired =
      raw === TOPIC_AUDIO_VIDEO_ID ||
      raw === MUSIC_VIDEO_ID ||
      t.videoVersionId === MUSIC_VIDEO_ID;
    const audioId = isPaired ? TOPIC_AUDIO_VIDEO_ID : raw;
    return {
      ...t,
      videoId: audioId,
      originalVideoId: audioId,
      videoVersionId: t.videoVersionId || (isPaired ? MUSIC_VIDEO_ID : undefined),
    };
  }, []);

  const handlePlayTrack = useCallback(
    (track: Track, list: Track[], contextLabel?: string) => {
      const audioTrack = toMasterAudioTrack(track);
      const audioVid = audioTrack.videoId;
      const videoVid =
        audioVid === TOPIC_AUDIO_VIDEO_ID
          ? MUSIC_VIDEO_ID
          : audioTrack.videoVersionId || resolvedVideoIdsByAudio[audioVid] || audioVid;
      const normalizedList = list.map(toMasterAudioTrack);
      const playingAudioId = engine.currentTrack?.originalVideoId || engine.currentTrack?.videoId;

      setAudioPlaybackState({ videoId: audioVid, prioritizeContinuous: true });
      if (track.mediaType === 'video' && !track.isTopicAudio) {
        setVideoPresentationState((prev) => ({ ...prev, videoId: videoVid, enabled: true, fit: 'fill' }));
        if (playingAudioId === audioVid && engine.currentTrack && engine.isPlaying) {
          void engine.switchMediaPresentation(true, videoVid !== audioVid ? videoVid : undefined);
          return;
        }
        engine.setMediaPresentationFlag(true);
        engine.playTrackFromList(audioTrack, normalizedList, contextLabel || 'Official HD Videos');
        return;
      }
      setVideoPresentationState((prev) => ({ ...prev, videoId: videoVid }));
      engine.playTrackFromList(audioTrack, normalizedList, contextLabel || 'Vishal Wave');
    },
    [engine, resolvedVideoIdsByAudio, toMasterAudioTrack]
  );

  const handlePlayTopicTrack = useCallback(
    (track: Track, list: Track[]) => {
      const audioTrack = toMasterAudioTrack(track);
      const audioVid = audioTrack.videoId;
      const videoVid =
        audioVid === TOPIC_AUDIO_VIDEO_ID
          ? MUSIC_VIDEO_ID
          : audioTrack.videoVersionId || resolvedVideoIdsByAudio[audioVid] || audioVid;
      const playingAudioId = engine.currentTrack?.originalVideoId || engine.currentTrack?.videoId;

      setAudioPlaybackState({ videoId: audioVid, prioritizeContinuous: true });
      setVideoPresentationState((prev) => ({
        ...prev,
        videoId: videoVid,
        enabled: false,
        fullScreen: false,
      }));
      // Keep the master audio player running without restarting if the same audio stream is active
      if (playingAudioId && playingAudioId === audioVid && engine.currentTrack && engine.isPlaying) {
        void engine.switchMediaPresentation(false);
        return;
      }
      engine.setMediaPresentationFlag(false);
      engine.playTrackFromList(audioTrack, list.map(toMasterAudioTrack), 'Topic Studio Audio');
    },
    [engine, resolvedVideoIdsByAudio, toMasterAudioTrack]
  );

  const handlePlayOfficialVideoTrack = useCallback(
    (track: Track, list: Track[]) => {
      const audioTrack = toMasterAudioTrack(track);
      const audioVid = audioTrack.videoId;
      const rawVid = track.originalVideoId || track.videoId;
      const videoVid =
        audioVid === TOPIC_AUDIO_VIDEO_ID
          ? MUSIC_VIDEO_ID
          : rawVid !== audioVid
            ? rawVid
            : audioTrack.videoVersionId || resolvedVideoIdsByAudio[audioVid] || rawVid;
      const playingAudioId = engine.currentTrack?.originalVideoId || engine.currentTrack?.videoId;

      setAudioPlaybackState({ videoId: audioVid, prioritizeContinuous: true });
      setVideoPresentationState({
        videoId: videoVid,
        enabled: true,
        fit: 'fill',
        fullScreen: false,
      });
      if (playingAudioId && playingAudioId === audioVid && engine.currentTrack && engine.isPlaying) {
        void engine.switchMediaPresentation(true, videoVid !== audioVid ? videoVid : undefined);
        setMobilePlayerOpen(true);
        return;
      }
      engine.setMediaPresentationFlag(true);
      setMobilePlayerOpen(true);
      // Keep the audio master clock uninterrupted if the audio stream is already playing
      if (playingAudioId && playingAudioId === audioVid && engine.currentTrack && engine.isPlaying) {
        showToast(`HD Video · ${engine.adaptiveQualityLabel}`);
        return;
      }
      engine.playTrackFromList(audioTrack, list.map(toMasterAudioTrack), 'Official HD Videos');
      showToast(`HD Video · ${engine.adaptiveQualityLabel}`);
    },
    [engine, resolvedVideoIdsByAudio, showToast, toMasterAudioTrack]
  );

  const displayedTrending = showAllTrending ? trendingTracks : trendingTracks.slice(0, 6);
  const canRenderVideoBackdrop =
    videoMode &&
    Boolean(
      videoPresentationState.videoId &&
        engine.currentTrack &&
        !engine.currentTrack.isLocalFile &&
        (engine.playbackMode === 'youtube' || engine.playbackMode === 'native_stream')
    );

  // Lock-Screen & Notification Bar Media Controls (navigator.mediaSession)
  const mediaControlRefs = useRef({
    resumePlayback: engine.resumePlayback,
    pausePlayback: engine.pausePlayback,
    playPrevious: engine.playPrevious,
    playNext: engine.playNext,
    seekTo: engine.seekTo,
    skipBy: engine.skipBy,
  });
  mediaControlRefs.current = {
    resumePlayback: engine.resumePlayback,
    pausePlayback: engine.pausePlayback,
    playPrevious: engine.playPrevious,
    playNext: engine.playNext,
    seekTo: engine.seekTo,
    skipBy: engine.skipBy,
  };

  // 1. Update navigator.mediaSession.metadata whenever the active track or artwork changes
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') {
      return;
    }
    const track = engine.currentTrack;
    if (!track) {
      try {
        navigator.mediaSession.metadata = null;
      } catch {
        // Ignore
      }
      return;
    }

    let cancelled = false;
    const applyMediaMetadata = (artSrc: string) => {
      if (cancelled) return;
      try {
        const originBase =
          typeof window !== 'undefined' && /^https?:/i.test(window.location.origin)
            ? window.location.origin
            : 'https://vishalwave.local';
        const fallback192 = new URL('/pwa-192x192.png', originBase).href;
        const fallback512 = new URL('/pwa-512x512.png', originBase).href;
        const ytVid =
          track.videoId && !track.isLocalFile
            ? encodeURIComponent(track.originalVideoId || track.videoId)
            : '';
        const ytHqDefault = ytVid ? `https://i.ytimg.com/vi/${ytVid}/hqdefault.jpg` : '';
        const ytSdDefault = ytVid ? `https://i.ytimg.com/vi/${ytVid}/sddefault.jpg` : '';
        const coverTarget = ytVid ? resolveApiUrl(`/api/music/cover/${ytVid}`) : '';
        const sameOriginCover = coverTarget ? new URL(coverTarget, originBase).href : '';

        const cleanArt = artSrc.trim();
        const guessMime = (src: string): string =>
          /\.png(\?|$)/i.test(src) || src.startsWith('data:image/png')
            ? 'image/png'
            : /\.webp(\?|$)/i.test(src) || src.startsWith('data:image/webp')
              ? 'image/webp'
              : 'image/jpeg';

        // Prefer crisp HTTPS / same-origin square artwork across all sizes Android SystemUI / MediaNotification inspects
        const primaryType = cleanArt ? guessMime(cleanArt) : 'image/jpeg';
        const artwork: MediaImage[] = cleanArt
          ? [
              { src: cleanArt, sizes: '96x96', type: primaryType },
              { src: cleanArt, sizes: '128x128', type: primaryType },
              { src: cleanArt, sizes: '192x192', type: primaryType },
              { src: cleanArt, sizes: '256x256', type: primaryType },
              { src: cleanArt, sizes: '384x384', type: primaryType },
              { src: cleanArt, sizes: '512x512', type: primaryType },
              ...(sameOriginCover && sameOriginCover !== cleanArt
                ? [{ src: sameOriginCover, sizes: '512x512', type: 'image/jpeg' }]
                : []),
              ...(ytSdDefault && ytSdDefault !== cleanArt
                ? [{ src: ytSdDefault, sizes: '640x480', type: 'image/jpeg' }]
                : []),
              ...(ytHqDefault && ytHqDefault !== cleanArt
                ? [{ src: ytHqDefault, sizes: '480x360', type: 'image/jpeg' }]
                : []),
              { src: fallback512, sizes: '512x512', type: 'image/png' },
              { src: fallback192, sizes: '192x192', type: 'image/png' },
            ]
          : [
              ...(sameOriginCover
                ? [{ src: sameOriginCover, sizes: '512x512', type: 'image/jpeg' }]
                : []),
              { src: fallback512, sizes: '512x512', type: 'image/png' },
              { src: fallback192, sizes: '192x192', type: 'image/png' },
            ];

        navigator.mediaSession.metadata = new MediaMetadata({
          title: formatMediaSessionTitle(track),
          artist: formatMediaSessionArtistLine(track),
          album: formatMediaSessionAlbum(track),
          artwork,
        });
      } catch {
        // Ignore unsupported MediaMetadata errors
      }
    };

    const rawArt =
      engine.activeCoverOverride ||
      track.highResThumbnail ||
      track.thumbnail ||
      (track.videoId && !track.isLocalFile
        ? `https://i.ytimg.com/vi/${encodeURIComponent(track.originalVideoId || track.videoId)}/hqdefault.jpg`
        : '');

    let resolvedArt = rawArt;
    if (rawArt && !rawArt.startsWith('blob:') && !rawArt.startsWith('data:')) {
      try {
        const mappedArt = rawArt.startsWith('/api/') ? resolveApiUrl(rawArt) : rawArt;
        resolvedArt = new URL(mappedArt, window.location.origin).href;
      } catch {
        resolvedArt = rawArt;
      }
    }

    // Set metadata synchronously right away, and if artwork is a blob: URL (Offline Vault),
    // also convert it to a data: URL so Android Chrome lock-screen notification renders it reliably!
    applyMediaMetadata(resolvedArt);
    if (resolvedArt.startsWith('blob:')) {
      fetch(resolvedArt)
        .then((r) => r.blob())
        .then((blob) => {
          if (cancelled) return;
          const reader = new FileReader();
          reader.onloadend = () => {
            if (!cancelled && typeof reader.result === 'string') {
              applyMediaMetadata(reader.result);
            }
          };
          reader.readAsDataURL(blob);
        })
        .catch(() => undefined);
    }

    return () => {
      cancelled = true;
    };
  }, [
    engine.activeCoverOverride,
    engine.currentTrack?.id,
    engine.currentTrack?.title,
    engine.currentTrack?.artist,
    engine.currentTrack?.album,
    engine.currentTrack?.thumbnail,
    engine.currentTrack?.highResThumbnail,
    engine.currentTrack?.videoId,
    engine.currentTrack?.originalVideoId,
    engine.currentTrack?.isLocalFile,
  ]);

  // 2. Sync navigator.mediaSession.playbackState ("playing" | "paused") with actual playback state
  // Keep 'playing' while briefly buffering next lock-screen song so notification controls stay pinned!
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const applyState = () => {
      try {
        navigator.mediaSession.playbackState = !engine.currentTrack
          ? 'none'
          : engine.isPlaying || engine.isBuffering
            ? 'playing'
            : 'paused';
      } catch {
        // Ignore
      }
    };
    applyState();
    document.addEventListener('visibilitychange', applyState);
    return () => document.removeEventListener('visibilitychange', applyState);
  }, [engine.currentTrack, engine.isBuffering, engine.isPlaying]);

  // 3. Register lock-screen / Control Centre action handlers cleanly once via stable refs.
  // Explicitly register previoustrack + nexttrack without seekbackward/seekforward so mobile Control Centre
  // and top notifications prioritize Previous, Play/Pause, and Next buttons!
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const safeRegister = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null
    ) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Action unsupported on this browser
      }
    };

    safeRegister('play', () => mediaControlRefs.current.resumePlayback());
    safeRegister('pause', () => mediaControlRefs.current.pausePlayback());
    safeRegister('previoustrack', () => mediaControlRefs.current.playPrevious());
    safeRegister('nexttrack', () => mediaControlRefs.current.playNext());
    safeRegister('seekbackward', null);
    safeRegister('seekforward', null);
    safeRegister('seekto', (details) => {
      if (typeof details.seekTime === 'number' && Number.isFinite(details.seekTime)) {
        mediaControlRefs.current.seekTo(details.seekTime);
      }
    });
    safeRegister('stop', () => mediaControlRefs.current.pausePlayback());

    return () => {
      safeRegister('play', null);
      safeRegister('pause', null);
      safeRegister('previoustrack', null);
      safeRegister('nexttrack', null);
      safeRegister('seekbackward', null);
      safeRegister('seekforward', null);
      safeRegister('seekto', null);
      safeRegister('stop', null);
    };
  }, []);

  // 4. Native Android MediaPlaybackService (MediaSessionCompat + MediaStyle Notification + Control Center + WakeLock)
  // On Android APKs, System WebView does NOT expose navigator.mediaSession in Control Center / Lock Screen,
  // so this native plugin publishes a real foreground mediaPlayback notification with artwork and Prev/Play-Pause/Next controls.
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('MediaPlayback')) return;
    let handle: { remove: () => Promise<void> } | null = null;
    let mounted = true;
    void NativeMediaPlayback.addListener('mediaAction', (data) => {
      if (!data?.action) return;
      if (data.action === 'play') mediaControlRefs.current.resumePlayback();
      else if (data.action === 'pause' || data.action === 'stop') mediaControlRefs.current.pausePlayback();
      else if (data.action === 'prev') mediaControlRefs.current.playPrevious();
      else if (data.action === 'next') mediaControlRefs.current.playNext();
      else if (data.action === 'seek' && typeof data.positionSec === 'number' && Number.isFinite(data.positionSec)) {
        mediaControlRefs.current.seekTo(data.positionSec);
      }
    })
      .then((h) => {
        if (mounted) handle = h;
        else void h.remove();
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
      if (handle) void handle.remove();
    };
  }, []);

  const backgroundModeEnabledRef = useRef(false);
  useEffect(() => {
    const isNative = Capacitor.isNativePlatform();
    if (!isNative) return;

    const hasNativeMediaService = Capacitor.isPluginAvailable('MediaPlayback');
    const track = engine.currentTrack;
    let cancelled = false;

    const syncNativeBackgroundAndControls = async () => {
      try {
        if (!track) {
          if (hasNativeMediaService) {
            await NativeMediaPlayback.stop().catch(() => undefined);
          }
          if (backgroundModeEnabledRef.current) {
            backgroundModeEnabledRef.current = false;
            await BackgroundMode.disable();
          }
          return;
        }

        const title = formatMediaSessionTitle(track);
        const artist = formatMediaSessionArtistLine(track);
        const album = formatMediaSessionAlbum(track);
        const rawArt =
          engine.activeCoverOverride ||
          track.highResThumbnail ||
          track.thumbnail ||
          (track.videoId && !track.isLocalFile
            ? `https://i.ytimg.com/vi/${encodeURIComponent(track.originalVideoId || track.videoId)}/hqdefault.jpg`
            : '');
        const artworkUrl =
          rawArt && /^https?:\/\//i.test(rawArt)
            ? rawArt
            : track.videoId && !track.isLocalFile
              ? `https://i.ytimg.com/vi/${encodeURIComponent(track.originalVideoId || track.videoId)}/hqdefault.jpg`
              : '';

        if (hasNativeMediaService) {
          await NativeMediaPlayback.updateState({
            title,
            artist,
            album,
            artworkUrl,
            isPlaying: Boolean(engine.isPlaying || engine.isBuffering),
            durationMs: Math.max(0, Math.round((engine.duration || track.durationSeconds || 0) * 1000)),
            positionMs: Math.max(0, Math.round((engine.currentTime || 0) * 1000)),
          });
          // MediaPlaybackService owns the foreground notification & wake lock — avoid duplicate notifications.
          return;
        }

        // Fallback if native MediaPlayback plugin isn't present in an older APK build
        if (engine.isPlaying) {
          if (!backgroundModeEnabledRef.current) {
            try {
              const perm = await BackgroundMode.checkNotificationsPermission();
              if (perm.notifications !== 'granted') {
                await BackgroundMode.requestNotificationsPermission();
              }
            } catch {
              // Proceed on older Android versions
            }
            if (cancelled) return;
            await BackgroundMode.enable({
              title,
              text: artist,
              subText: 'Vishal Wave',
              resume: true,
              silent: false,
              hidden: false,
              disableWebViewOptimization: true,
              allowMicrophoneInBackground: false,
              autoStartOnBackground: true,
              visibility: 'public',
              channelName: 'Background Playback',
              channelDescription: 'Keeps music playing smoothly when the screen is off',
            });
            backgroundModeEnabledRef.current = true;
            try {
              await BackgroundMode.disableWebViewOptimizations();
            } catch {
              // Safe to ignore on unsupported devices
            }
          } else {
            await BackgroundMode.updateNotification({
              title,
              text: artist,
              subText: 'Vishal Wave',
            });
          }
        } else if (backgroundModeEnabledRef.current) {
          await BackgroundMode.updateNotification({
            title,
            text: `Paused · ${artist}`,
            subText: 'Vishal Wave',
          });
        }
      } catch {
        // Safely ignore plugin errors on web or restricted OEM states without crashing playback
      }
    };

    void syncNativeBackgroundAndControls();
    return () => {
      cancelled = true;
    };
  }, [
    engine.activeCoverOverride,
    engine.isPlaying,
    engine.isBuffering,
    engine.duration,
    Math.floor((engine.currentTime || 0) / 5),
    engine.currentTrack?.id,
    engine.currentTrack?.title,
    engine.currentTrack?.artist,
    engine.currentTrack?.album,
    engine.currentTrack?.thumbnail,
    engine.currentTrack?.highResThumbnail,
    engine.currentTrack?.videoId,
    engine.currentTrack?.originalVideoId,
    engine.currentTrack?.durationSeconds,
    engine.currentTrack?.isLocalFile,
  ]);

  // Refs for stable companion video player callbacks synchronized to the master audio clock
  const masterPlayingRef = useRef(engine.isPlaying);
  masterPlayingRef.current = engine.isPlaying;
  const masterSpeedRef = useRef(audioSettings.playbackSpeed);
  masterSpeedRef.current = audioSettings.playbackSpeed;
  const masterQualityRef = useRef(audioSettings.quality);
  masterQualityRef.current = audioSettings.quality;
  const videoBackdropActiveRef = useRef(canRenderVideoBackdrop);
  videoBackdropActiveRef.current = canRenderVideoBackdrop;
  const desiredVideoIdRef = useRef<string>(videoPresentationState.videoId || rawTrackVideoId || '');
  desiredVideoIdRef.current = videoPresentationState.videoId || rawTrackVideoId || '';
  const getMasterTimeSecRef = useRef<() => number>(() => 0);
  getMasterTimeSecRef.current = () => Math.max(0, engine.getPreciseCurrentTimeMs() / 1000);

  // Companion Video Player Lifecycle:
  // Loads and actively plays the Music Video stream muted inside the video container,
  // syncing its playback position (seekTo) and play/pause state tightly to the master audio player.
  useEffect(() => {
    const targetVideoId = videoPresentationState.videoId || rawTrackVideoId || '';
    setVideoIframeFailed(false);

    if (!canRenderVideoBackdrop || !targetVideoId) {
      if (companionVideoPlayerRef.current) {
        try {
          companionVideoPlayerRef.current.destroy();
        } catch {
          // Ignore destroy errors on unmounted/initializing iframe
        }
        companionVideoPlayerRef.current = null;
        companionVideoReadyRef.current = false;
        companionLoadedVideoIdRef.current = null;
      }
      if (videoPlayerHostRef.current) {
        videoPlayerHostRef.current.replaceChildren();
      }
      return;
    }

    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return;
    }

    let cancelled = false;
    const suggestedQuality = qualityToYouTubeSetting(audioSettings.quality, true, 0);
    const masterSec = getMasterTimeSecRef.current();

    const syncExistingCompanion = (player: YTPlayerInstance) => {
      try {
        player.mute();
        player.setVolume(0);
        player.setPlaybackQuality?.(suggestedQuality);
        player.setPlaybackRate?.(audioSettings.playbackSpeed);
        if (companionLoadedVideoIdRef.current !== targetVideoId) {
          companionLoadedVideoIdRef.current = targetVideoId;
          if (engine.isPlaying) {
            player.loadVideoById({
              videoId: targetVideoId,
              startSeconds: masterSec,
              suggestedQuality,
            });
          } else {
            player.cueVideoById({
              videoId: targetVideoId,
              startSeconds: masterSec,
              suggestedQuality,
            });
          }
          lastVideoSeekStampRef.current = Date.now();
        } else {
          const vidDur = player.getDuration?.() || 0;
          if (vidDur > 10 && masterSec >= vidDur - 1.5) {
            player.pauseVideo();
            return;
          }
          const vidSec = player.getCurrentTime?.();
          if (!Number.isFinite(vidSec) || (Math.abs(vidSec - masterSec) > 2.8 && Date.now() - lastVideoSeekStampRef.current > 5000)) {
            player.seekTo(masterSec, true);
            lastVideoSeekStampRef.current = Date.now();
          }
          if (engine.isPlaying) {
            player.playVideo();
          } else {
            player.pauseVideo();
          }
        }
      } catch {
        // Ignore transient YT API error
      }
    };

    if (companionVideoPlayerRef.current && companionVideoReadyRef.current) {
      syncExistingCompanion(companionVideoPlayerRef.current);
      return;
    }

    if (!companionVideoPlayerRef.current) {
      const isNestedFrame = (() => {
        try {
          return window.self !== window.top;
        } catch {
          return true;
        }
      })();
      void loadYouTubeIframeApi()
        .then((YT) => {
          if (cancelled || !videoPlayerHostRef.current || companionVideoPlayerRef.current) return;
          const mountEl = document.createElement('div');
          mountEl.className = 'w-full h-full';
          videoPlayerHostRef.current.replaceChildren(mountEl);
          companionLoadedVideoIdRef.current = targetVideoId;
          const playerVars: Record<string, string | number> = {
            autoplay: masterPlayingRef.current ? 1 : 0,
            mute: 1,
            start: Math.max(0, Math.floor(getMasterTimeSecRef.current())),
            controls: 0,
            modestbranding: 1,
            playsinline: 1,
            rel: 0,
            iv_load_policy: 3,
            fs: 0,
            disablekb: 1,
          };
          if (!isNestedFrame) {
            playerVars.origin = window.location.origin;
          }
          companionVideoPlayerRef.current = new YT.Player(mountEl, {
            width: '100%',
            height: '100%',
            videoId: targetVideoId,
            playerVars,
            events: {
              onReady: (event) => {
                companionVideoReadyRef.current = true;
                const p = event.target;
                try {
                  p.mute();
                  p.setVolume(0);
                  const latestTarget = desiredVideoIdRef.current;
                  const q = qualityToYouTubeSetting(masterQualityRef.current, true, 0);
                  const liveSec = getMasterTimeSecRef.current();
                  p.setPlaybackQuality?.(q);
                  p.setPlaybackRate?.(masterSpeedRef.current);
                  if (latestTarget && companionLoadedVideoIdRef.current !== latestTarget) {
                    companionLoadedVideoIdRef.current = latestTarget;
                    p.loadVideoById({ videoId: latestTarget, startSeconds: liveSec, suggestedQuality: q });
                  } else {
                    p.seekTo(liveSec, true);
                  }
                  lastVideoSeekStampRef.current = Date.now();
                  if (videoBackdropActiveRef.current && masterPlayingRef.current) {
                    p.playVideo();
                  } else {
                    p.pauseVideo();
                  }
                } catch {
                  // Ignore YT init errors
                }
              },
              onStateChange: (event) => {
                const p = event.target;
                try {
                  p.mute();
                  p.setVolume(0);
                  if (event.data === YT.PlayerState.PLAYING) {
                    if (!videoBackdropActiveRef.current || !masterPlayingRef.current) {
                      p.pauseVideo();
                      return;
                    }
                    const liveSec = getMasterTimeSecRef.current();
                    const vidSec = p.getCurrentTime();
                    if (
                      Number.isFinite(vidSec) &&
                      Math.abs(vidSec - liveSec) > 2.8 &&
                      Date.now() - lastVideoSeekStampRef.current > 5000
                    ) {
                      p.seekTo(liveSec, true);
                      lastVideoSeekStampRef.current = Date.now();
                    }
                  }
                } catch {
                  // Ignore
                }
              },
              onError: () => {
                // Hide broken iframe and display crisp HD video poster while master audio + DSP keep playing
                setVideoIframeFailed(true);
              },
            },
          });
        })
        .catch(() => undefined);
    }

    return () => {
      cancelled = true;
    };
  }, [
    audioSettings.playbackSpeed,
    audioSettings.quality,
    canRenderVideoBackdrop,
    engine.isPlaying,
    rawTrackVideoId,
    videoPresentationState.videoId,
  ]);

  // Continuous Master-Clock Sync: lightweight 1s tick paused when hidden/paused so mobile WebViews never crash
  useEffect(() => {
    if (!canRenderVideoBackdrop || videoIframeFailed) return;
    const syncTimer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const player = companionVideoPlayerRef.current;
      if (!player || !companionVideoReadyRef.current) return;
      try {
        const pState = player.getPlayerState?.();
        if (!masterPlayingRef.current) {
          if (pState === 1) player.pauseVideo();
          return;
        }
        const masterSec = getMasterTimeSecRef.current();
        const vidDur = player.getDuration?.() || 0;
        if (vidDur > 10 && masterSec >= vidDur - 1.5) {
          if (pState === 1) player.pauseVideo();
          return;
        }
        if (pState !== 1 && pState !== 3) {
          player.mute();
          player.setVolume(0);
          player.playVideo();
        }
        const videoSec = player.getCurrentTime();
        if (
          Number.isFinite(videoSec) &&
          Math.abs(videoSec - masterSec) > 2.8 &&
          Date.now() - lastVideoSeekStampRef.current > 5000
        ) {
          player.seekTo(masterSec, true);
          lastVideoSeekStampRef.current = Date.now();
        }
      } catch {
        // Ignore transient sync error
      }
    }, 1000);
    return () => window.clearInterval(syncTimer);
  }, [canRenderVideoBackdrop, videoIframeFailed]);

  // Immediate Seek Sync when user scrubs/skips the master audio timeline while in Video mode
  useEffect(() => {
    const prevSec = prevMasterAudioSecRef.current;
    prevMasterAudioSecRef.current = engine.currentTime;
    if (!canRenderVideoBackdrop) return;
    const player = companionVideoPlayerRef.current;
    if (!player || !companionVideoReadyRef.current) return;
    if (Math.abs(engine.currentTime - prevSec) > 0.35) {
      try {
        player.seekTo(Math.max(0, engine.currentTime), true);
        lastVideoSeekStampRef.current = Date.now();
      } catch {
        // Ignore
      }
    }
  }, [canRenderVideoBackdrop, engine.currentTime]);

  // Cleanup companion video player only on App unmount
  useEffect(() => {
    return () => {
      if (companionVideoPlayerRef.current) {
        try {
          companionVideoPlayerRef.current.destroy();
        } catch {
          // Ignore
        }
        companionVideoPlayerRef.current = null;
        companionVideoReadyRef.current = false;
      }
    };
  }, []);

  // Video Player Container classes — supports 9:16 docked, mobile full-screen, AND full-viewport zoomed HD video!
  const ytHostClassName = canRenderVideoBackdrop
    ? fullScreenVideo
      ? `fixed inset-0 z-[55] overflow-hidden bg-black ${videoFit === 'fill' ? 'yt-video-fullscreen-zoom' : 'yt-video-fit'}`
      : mobilePlayerOpen
        ? `fixed inset-0 z-50 overflow-hidden bg-black ${videoFit === 'fill' ? 'yt-video-fill' : 'yt-video-fit'}`
        : `hidden xl:block xl:fixed xl:top-0 xl:right-0 xl:w-[390px] xl:h-screen z-10 overflow-hidden bg-black ${videoFit === 'fill' ? 'yt-video-fill' : 'yt-video-fit'}`
    : 'fixed -top-[9999px] -left-[9999px] w-[320px] h-[180px] opacity-0 pointer-events-none';

  const animDuration = customization.animationsEnabled ? 0.26 : 0;
  const currentLangLabel = RADIO_LANGUAGES.find((l) => l.key === selectedLanguage)?.label || 'Sandalwood';
  const currentMoodLabel = LANGUAGE_MOOD_CARDS.find((m) => m.key === selectedMood)?.title || 'Romantic';

  return (
    <div
      className={`min-h-screen pulse-ambient-bg text-white flex flex-col lg:flex-row vw-theme-${customization.visualStyle}`}
    >
      {/* PURE WHITE ANIMATED VISHAL WAVE STARTUP SPLASH (runs ONLY on initial app open) */}
      {showSplash && <SplashScreen onFinish={handleSplashFinish} />}

      {/* GUEST LOGIN + PROFILE PICTURE MODAL */}
      <GuestLoginModal
        open={guestModalOpen}
        initialName={profileName}
        initialAvatar={profileAvatar}
        canDismiss={guestOnboarded}
        onComplete={handleCompleteGuestLogin}
        onClose={() => setGuestModalOpen(false)}
      />

      {/* MASTER AUDIO/TOPIC PLAYER CONTAINER (persistent offscreen master clock — never interrupted on mode toggle!) */}
      <div
        className="fixed -top-[9999px] -left-[9999px] w-[320px] h-[180px] opacity-0 pointer-events-none"
        aria-hidden="true"
      >
        <div ref={engine.ytContainerRef} className="w-full h-full" />
      </div>

      {/* SEPARATE OFFICIAL HD MUSIC VIDEO CONTAINER (poster-backed, muted & synced to native studio audio + live DSP) */}
      <div className={ytHostClassName} aria-hidden={!canRenderVideoBackdrop}>
        {canRenderVideoBackdrop && videoPresentationState.videoId && (
          <img
            src={`https://i.ytimg.com/vi/${encodeURIComponent(videoPresentationState.videoId)}/hq720.jpg`}
            alt={engine.currentTrack?.title || 'Official music video'}
            className="absolute inset-0 w-full h-full object-cover object-center"
            loading="eager"
          />
        )}
        <div
          ref={videoPlayerHostRef}
          className={`relative z-10 w-full h-full ${videoIframeFailed ? 'hidden' : ''}`}
        />
      </div>

      {/* DESKTOP FULL-SCREEN ZOOMED HD VIDEO PLAYER OVERLAY */}
      {fullScreenVideo && canRenderVideoBackdrop && (
        <div className="fixed inset-0 z-[60] bg-transparent overflow-y-auto">
          <NowPlayingPanel
            track={engine.currentTrack}
            queueLabel={engine.queueLabel}
            queueCount={engine.queue.length}
            coverOverride={engine.activeCoverOverride}
            isPlaying={engine.isPlaying}
            isBuffering={engine.isBuffering}
            isCrossfading={engine.isCrossfading}
            currentTime={engine.currentTime}
            duration={engine.duration}
            volume={engine.volume}
            isMuted={engine.isMuted}
            shuffle={engine.shuffle}
            repeat={engine.repeat}
            audioSettings={audioSettings}
            customization={customization}
            playbackMode={engine.playbackMode}
            dspStatus={engine.dspStatus}
            isLiked={engine.currentTrack ? likedIds.has(engine.currentTrack.id) : false}
            isOfflineSaved={engine.currentTrack ? offlineIds.has(engine.currentTrack.id) : false}
            isDownloading={engine.currentTrack ? downloadingIds.has(engine.currentTrack.id) : false}
            playerNotice={engine.playerNotice}
            videoMode={videoMode}
            videoFit={videoFit}
            fullScreenVideo={true}
            adaptiveQualityLabel={engine.adaptiveQualityLabel}
            isModal
            onClose={() => {
              setFullScreenVideo(false);
              setMobilePlayerOpen(false);
            }}
            onTogglePlay={engine.togglePlayPause}
            onNext={engine.playNext}
            onPrev={engine.playPrevious}
            onSeek={engine.seekTo}
            onVolumeChange={engine.setVolume}
            onToggleMute={engine.toggleMute}
            onToggleShuffle={() => engine.setShuffle((s) => !s)}
            onCycleRepeat={engine.cycleRepeat}
            onToggleLike={() => engine.currentTrack && toggleLike(engine.currentTrack)}
            onDownloadOffline={() =>
              engine.currentTrack && void handleDownloadOffline(engine.currentTrack)
            }
            onAddToPlaylist={() =>
              engine.currentTrack && setPlaylistModalTrack(engine.currentTrack)
            }
            onOpenSettings={() => {
              setSettingsInitialTab('audio');
              setSettingsOpen(true);
            }}
            onOpenQueue={() => {
              setDrawerTab('queue');
              setQueueDrawerOpen(true);
            }}
            onToggleVideoMode={handleToggleVideoMode}
            onToggleVideoFit={() => setVideoFit((f) => (f === 'fill' ? 'fit' : 'fill'))}
            onToggleFullScreenVideo={() => setFullScreenVideo(false)}
            onSwitchLiveDspMix={handleSwitchLiveDspMix}
            lyricsAvailable={Boolean(lyrics.lyricsDoc && (lyrics.lyricsDoc.lines.length > 0 || lyrics.lyricsDoc.plainLyrics))}
            showSpectrumVisualizer={devOptions.playerSpectrumVisualizer}
            onOpenLyrics={() => {
              setFullScreenVideo(false);
              setLyricsOpen(true);
            }}
            onOpenLyricsSettings={() => {
              setSettingsInitialTab('lyrics');
              setSettingsOpen(true);
            }}
          />
        </div>
      )}

      {/* DESKTOP LEFT SIDEBAR (Liquid Glass) */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 border-r border-white/[0.14] glass-surface-strong px-4 py-6 sticky top-0 h-screen overflow-y-auto no-scrollbar z-20">
        <div className="px-1 mb-6">
          <VishalWaveLogo
            variant="sidebar"
            isPlaying={engine.isPlaying}
            onClick={handleLogoSecretTap}
          />
        </div>

        <nav className="space-y-1.5" aria-label="Main navigation">
          {[
            { id: 'home' as const, label: 'Home & Moods', icon: Home },
            { id: 'search' as const, label: 'Fast Search', icon: Search },
            { id: 'liked' as const, label: 'Liked Songs', icon: Heart, count: likedTracks.length },
            { id: 'library' as const, label: 'Library & Offline', icon: ListMusic, count: playlists.length },
          ].map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  if (item.id !== 'library') setSelectedPlaylistId(null);
                  if (item.id === 'search') {
                    window.setTimeout(() => searchInputRef.current?.focus(), 60);
                  }
                }}
                className={`w-full h-11 px-3.5 rounded-full flex items-center justify-between text-sm font-medium transition-all whitespace-nowrap ${
                  active
                    ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                    : 'text-white/80 hover:text-white hover:bg-white/[0.09]'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon size={18} />
                  {item.label}
                </span>
                {typeof item.count === 'number' && item.count > 0 && (
                  <span className="text-xs opacity-85 tabular-nums">{item.count}</span>
                )}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => {
              setSettingsInitialTab('extensions');
              setSettingsOpen(true);
            }}
            className="w-full h-11 px-3.5 rounded-full flex items-center gap-3 text-sm font-medium text-cyan-200 hover:text-white hover:bg-cyan-400/15 transition-all whitespace-nowrap"
          >
            <Puzzle size={18} />
            Extensions &amp; Repo
          </button>

          <button
            type="button"
            onClick={() => {
              setSettingsInitialTab('spotify');
              setSettingsOpen(true);
            }}
            className="w-full h-11 px-3.5 rounded-full flex items-center gap-3 text-sm font-medium text-[#1ed760] hover:text-white hover:bg-[#1DB954]/15 transition-all whitespace-nowrap"
          >
            <Disc3 size={18} />
            Spotify Sync
          </button>

          <button
            type="button"
            onClick={() => {
              setSettingsInitialTab('audio');
              setSettingsOpen(true);
            }}
            className="w-full h-11 px-3.5 rounded-full flex items-center gap-3 text-sm font-medium text-white/80 hover:text-white hover:bg-white/[0.09] transition-all whitespace-nowrap"
          >
            <Settings size={18} />
            DSP &amp; Liquid Glass
          </button>

          <button
            type="button"
            onClick={() => {
              setSettingsInitialTab('export');
              setSettingsOpen(true);
            }}
            className="w-full h-11 px-3.5 rounded-full flex items-center gap-3 text-sm font-medium text-cyan-200 hover:text-white hover:bg-cyan-400/15 transition-all whitespace-nowrap"
          >
            <Smartphone size={18} />
            Export &amp; APK
          </button>

          <button
            type="button"
            onClick={() => {
              setSettingsInitialTab('developer');
              setSettingsOpen(true);
            }}
            className="w-full h-11 px-3.5 rounded-full flex items-center gap-3 text-sm font-medium text-white/75 hover:text-white hover:bg-white/[0.09] transition-all whitespace-nowrap"
          >
            <Code2 size={18} />
            Developer &amp; Credits
          </button>

          <PWAInstallButton compact className="w-full justify-center" />
        </nav>

        {/* Offline Vault Quick Card */}
        <div className="mt-5 glass-surface rounded-2xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-white flex items-center gap-1.5">
              <HardDrive size={14} style={{ color: 'var(--vw-tertiary)' }} />
              Offline Vault
            </span>
            <span className="text-xs text-white/60 tabular-nums">{offlineTracks.length} saved</span>
          </div>
          <button
            type="button"
            onClick={handleToggleOfflineMode}
            className={`w-full h-9 rounded-full text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
              offlineMode || isBrowserOffline
                ? 'bg-pulse-gradient text-white'
                : 'glass-button text-white/85 hover:bg-white/[0.15]'
            }`}
          >
            <WifiOff size={13} />
            {isBrowserOffline ? 'Device Offline' : offlineMode ? 'Offline Active' : 'Offline Mode'}
          </button>
        </div>

        {/* Playlists List */}
        <div className="mt-5 flex-1 min-h-0 flex flex-col">
          <div className="flex items-center justify-between px-2 mb-2">
            <span className="text-xs font-semibold text-white/60">Your Playlists</span>
            <button
              type="button"
              onClick={() => {
                setActiveTab('library');
                setSelectedPlaylistId(null);
              }}
              aria-label="Create playlist"
              className="w-7 h-7 rounded-full hover:bg-white/10 flex items-center justify-center text-white/70 hover:text-white"
            >
              <Plus size={15} />
            </button>
          </div>
          <div className="space-y-1 overflow-y-auto no-scrollbar pr-1">
            {playlists.map((pl) => {
              const cover = pl.coverImage || pl.tracks[0]?.thumbnail;
              const isSelected = activeTab === 'library' && selectedPlaylistId === pl.id;
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => {
                    setSelectedPlaylistId(pl.id);
                    setActiveTab('library');
                  }}
                  className={`w-full flex items-center gap-2.5 p-2 rounded-2xl text-left transition-colors ${
                    isSelected ? 'bg-white/[0.15]' : 'hover:bg-white/[0.08]'
                  }`}
                >
                  <div className="w-9 h-9 rounded-xl overflow-hidden shrink-0">
                    <ArtworkImage src={cover} alt={pl.name} className="w-full h-full" iconSize={16} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-white truncate">{pl.name}</p>
                    <p className="text-[11px] text-white/55 tabular-nums">
                      {pl.tracks.length} {pl.tracks.length === 1 ? 'song' : 'songs'}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </aside>

      {/* CENTER MAIN STAGE */}
      <main className="flex-1 min-w-0 pb-36 lg:pb-10 px-4 sm:px-6 lg:px-8 pt-0 max-w-5xl mx-auto w-full relative z-10">
        {/* STICKY TOP HEADER — Vishal Wave stays pinned at top while scrolling */}
        <header className="sticky top-0 z-30 glass-surface-strong rounded-b-[24px] -mx-4 sm:-mx-6 lg:-mx-8 px-4 sm:px-6 lg:px-8 py-3 mb-5 flex items-center justify-between gap-3 shadow-lg">
          <div className="flex items-center gap-2.5 min-w-0">
            {/* Pinned Vishal Wave Brand Logo */}
            <button
              type="button"
              onClick={() => {
                setActiveTab('home');
                setSelectedPlaylistId(null);
                setSelectedArtist(null);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              aria-label="Vishal Wave Home"
              className="w-10 h-10 rounded-xl bg-white p-1 shrink-0 shadow-md flex items-center justify-center hover:scale-105 transition-transform"
            >
              <img
                src={VISHAL_WAVE_CUSTOM_LOGO}
                alt="Vishal Wave"
                className="w-full h-full object-contain"
              />
            </button>

            {/* User Profile Avatar + Greeting (tap to edit Guest Name & Profile Picture) */}
            <button
              type="button"
              onClick={() => setGuestModalOpen(true)}
              title="Tap to edit Guest Name & Profile Picture"
              className="flex items-center gap-2.5 min-w-0 text-left group"
            >
              <div className="w-10 h-10 rounded-full overflow-hidden ring-2 ring-white/30 group-hover:ring-white/65 shrink-0 transition-all">
                <ArtworkImage
                  src={profileAvatar || GENERATED_ASSETS.userAvatar}
                  alt={profileName}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-display text-sm sm:text-base font-extrabold text-white tracking-tight whitespace-nowrap">
                    Vishal Wave
                  </span>
                  <span className="text-white/40 text-xs">·</span>
                  <h1 className="font-display text-xs sm:text-sm font-semibold text-white/90 truncate">
                    Hi, {profileName}
                  </h1>
                </div>
                <p className="text-[11px] text-white/60 truncate">
                  {isBrowserOffline || offlineMode
                    ? `Offline Mode · ${offlineTracks.length} saved`
                    : [
                        audioSettings.quality === 'original'
                          ? 'Original'
                          : audioSettings.quality === 'high'
                            ? 'High'
                            : 'Standard',
                        audioSettings.dolbyMode === 'atmos_3d'
                          ? '3D Dolby Atmos'
                          : audioSettings.dolbyMode === 'normal'
                            ? 'Normal Dolby'
                            : null,
                        audioSettings.bassBoostLevel > 0
                          ? `Bass +${audioSettings.bassBoostLevel}dB`
                          : null,
                        (audioSettings.loudnessLevel || 0) > 0
                          ? `Loud +${audioSettings.loudnessLevel}dB`
                          : null,
                        audioSettings.effect8D ? '8D' : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                </p>
              </div>
            </button>
          </div>

          {/* Desktop Fast Search with Built-in Audio | Video Switch */}
          <form
            onSubmit={handleSearchSubmit}
            className="hidden md:flex items-center flex-1 max-w-md relative"
          >
            <Search size={16} className="absolute left-4 text-white/60 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onFocus={() => setShowSuggestions(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setShowSuggestions(true);
              }}
              placeholder={
                searchMode === 'video'
                  ? 'Fast search 4K/HD Music Videos...'
                  : 'Fast search YouTube Music songs...'
              }
              aria-label="Fast search YouTube Music"
              className="w-full h-11 pl-10 pr-28 rounded-full glass-surface text-sm text-white placeholder:text-white/50 focus:outline-none focus:border-white/50"
            />
            <div className="absolute right-1.5 flex items-center p-0.5 rounded-full bg-black/35 border border-white/15">
              <button
                type="button"
                onClick={() => {
                  setSearchMode('audio');
                  if (searchQuery.trim() && activeTab === 'search') {
                    void executeSearch(searchQuery, 'audio', false);
                  }
                }}
                className={`h-8 px-2.5 rounded-full text-[11px] font-semibold transition-all ${
                  searchMode === 'audio' ? 'bg-pulse-gradient text-white' : 'text-white/70'
                }`}
              >
                Audio
              </button>
              <button
                type="button"
                onClick={() => {
                  setSearchMode('video');
                  if (searchQuery.trim() && activeTab === 'search') {
                    void executeSearch(searchQuery, 'video', false);
                  }
                }}
                className={`h-8 px-2.5 rounded-full text-[11px] font-semibold transition-all ${
                  searchMode === 'video' ? 'bg-pulse-gradient text-white' : 'text-white/70'
                }`}
              >
                Video
              </button>
            </div>
          </form>

          {/* Home Export APK, Extensions, Settings & New Releases Bell */}
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton compact className="lg:hidden" />

            <button
              type="button"
              onClick={() => {
                setSettingsInitialTab('export');
                setSettingsOpen(true);
              }}
              aria-label="Open Export & Android APK Menu"
              title="Export & Download Android APK (.apk)"
              className="h-11 px-3.5 rounded-full glass-button flex items-center gap-1.5 text-xs font-semibold text-emerald-200 hover:text-white hover:bg-white/20 transition-colors"
            >
              <Smartphone size={16} />
              <span className="hidden sm:inline">Export APK</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSettingsInitialTab('extensions');
                setSettingsOpen(true);
              }}
              aria-label="Open Extensions & Mornye Repository"
              title="Extensions & Repository"
              className="h-11 px-3.5 rounded-full glass-button flex items-center gap-1.5 text-xs font-semibold text-cyan-200 hover:text-white hover:bg-white/20 transition-colors"
            >
              <Puzzle size={16} />
              <span className="hidden sm:inline">Extensions</span>
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Open DSP and color customization settings"
              className="w-11 h-11 rounded-full glass-button flex items-center justify-center text-white hover:bg-white/20 transition-colors"
            >
              <Settings size={19} />
            </button>

            <button
              type="button"
              onClick={() => {
                setDrawerTab(unseenNewReleases.length > 0 ? 'releases' : 'queue');
                setQueueDrawerOpen(true);
                markReleasesSeen();
              }}
              aria-label="Open queue and new song notifications"
              className="w-11 h-11 rounded-full glass-button flex items-center justify-center text-white hover:bg-white/20 transition-colors relative"
            >
              <Bell size={19} />
              {unseenNewReleases.length > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-pulse-gradient text-[10px] font-bold text-white flex items-center justify-center tabular-nums">
                  {Math.min(unseenNewReleases.length, 9)}
                </span>
              )}
            </button>
          </div>
        </header>

        {/* NON-INTRUSIVE OFFLINE / SERVER-UNREACHABLE STATUS BANNER */}
        {!network.isOnline && (
          <div
            role="status"
            className="mb-5 rounded-[24px] bg-amber-500/15 border border-amber-400/35 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              <WifiOff size={17} className="text-amber-300 shrink-0 mt-0.5 sm:mt-0" />
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-semibold text-white">
                  {network.reason === 'server_unreachable'
                    ? 'Online services temporarily unavailable'
                    : 'Offline Mode — No internet connection'}
                </p>
                <p className="text-[11px] text-amber-100/85">
                  YouTube streaming &amp; Spotify sync require internet. Local Audio Vault ({offlineTracks.length} {offlineTracks.length === 1 ? 'track' : 'tracks'}), Playlists, Favorites &amp; cached lyrics stay ready.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void network.checkNow()}
                disabled={network.isChecking}
                className="h-9 px-3.5 rounded-full glass-button text-xs font-semibold text-white inline-flex items-center gap-1.5 hover:bg-white/20 disabled:opacity-60"
              >
                <RefreshCw size={13} className={network.isChecking ? 'animate-spin' : ''} />
                {network.isChecking ? 'Checking...' : 'Retry'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setLibrarySectionRequest('offline');
                  setSelectedPlaylistId(null);
                  setActiveTab('library');
                }}
                className="h-9 px-3.5 rounded-full bg-pulse-gradient text-xs font-semibold text-white shadow-pulse-glow inline-flex items-center gap-1.5"
              >
                <HardDrive size={13} />
                Local Vault
              </button>
            </div>
          </div>
        )}

        <AnimatePresence mode="wait">
          {/* VIBRANT 9:16 LIQUID GLASS HOME SCREEN */}
          {activeTab === 'home' && (
            <motion.div
              key="home-tab"
              initial={{ opacity: 0, y: customization.animationsEnabled ? 8 : 0 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: animDuration }}
              className="space-y-8"
            >
              {/* BIG SHINING & ANIMATING VISHAL WAVE HERO LOGO */}
              <VishalWaveLogo
                variant="hero"
                isPlaying={engine.isPlaying}
                onClick={handleLogoSecretTap}
              />

              {/* New Song Arrival Notification Banner */}
              {!releaseAlertDismissed && unseenNewReleases.length > 0 && (
                <div className="glass-surface-strong rounded-[24px] p-3.5 sm:px-5 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      handlePlayTrack(unseenNewReleases[0], newReleases, 'Fresh New Releases');
                      markReleasesSeen();
                    }}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left"
                  >
                    <div className="w-11 h-14 rounded-xl overflow-hidden shrink-0 ring-1 ring-white/25">
                      <ArtworkImage
                        src={unseenNewReleases[0].highResThumbnail || unseenNewReleases[0].thumbnail}
                        fallbackSrc={`https://i.ytimg.com/vi/${encodeURIComponent(unseenNewReleases[0].videoId)}/hqdefault.jpg`}
                        alt={unseenNewReleases[0].title}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold" style={{ color: 'var(--vw-tertiary)' }}>
                        New Release Dropped · Tap to Stream
                      </p>
                      <p className="text-sm font-bold text-white truncate">
                        {unseenNewReleases[0].title} · {unseenNewReleases[0].artist}
                      </p>
                    </div>
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleToggleReleaseNotifications()}
                      title={releaseNotifsEnabled ? 'Release notifications ON' : 'Enable new song notifications'}
                      className={`h-8 px-3 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 ${
                        releaseNotifsEnabled
                          ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/30'
                          : 'glass-button text-white'
                      }`}
                    >
                      <BellRing size={12} />
                      <span className="hidden sm:inline">
                        {releaseNotifsEnabled ? 'Alerts ON' : 'Notify Me'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={markReleasesSeen}
                      aria-label="Dismiss notification"
                      className="w-9 h-9 rounded-full hover:bg-white/10 flex items-center justify-center text-white/70 hover:text-white shrink-0"
                    >
                      <X size={16} />
                    </button>
                  </div>
                </div>
              )}

              {/* TOP ARTISTS CIRCLE BAR — SINGERS, MUSICIANS & LYRICISTS (ALL LANGUAGES) */}
              <TopArtistsBar
                selectedArtist={selectedArtist}
                onSelectArtist={setSelectedArtist}
                onPlayTrack={handlePlayTrack}
                onAddTrackToQueue={handleAddTrackToQueue}
                onDownloadOffline={(track) => void handleDownloadOffline(track)}
                offlineIds={offlineIds}
              />

              {/* INTERACTIVE LANGUAGE × MOOD STUDIO (Sandalwood, Bollywood, etc. × Romantic, Emotional, Breakup, Old, New, Party) */}
              <section className="glass-surface rounded-[30px] p-5 sm:p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-xl sm:text-2xl font-bold text-white flex items-center gap-2">
                      <Radio size={20} style={{ color: 'var(--vw-primary)' }} />
                      Language &amp; Mood Radios
                    </h2>
                    <p className="text-xs text-white/65 mt-0.5">
                      Choose your language and mood for a 24-song diverse YouTube Music queue
                    </p>
                  </div>

                  {/* Liked Music Radio Quick Launch */}
                  <button
                    type="button"
                    onClick={() => void launchLikedMusicRadio()}
                    disabled={likedRadioLoading}
                    className="h-11 px-5 rounded-full bg-pulse-gradient shadow-pulse-glow text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 active:scale-95 transition-transform"
                  >
                    {likedRadioLoading ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <Heart size={15} className="fill-white" />
                    )}
                    Liked Music Radio
                  </button>
                </div>

                {/* Language Selector Row */}
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                  {RADIO_LANGUAGES.map((lang) => {
                    const active = selectedLanguage === lang.key;
                    return (
                      <button
                        key={lang.key}
                        type="button"
                        onClick={() => setSelectedLanguage(lang.key)}
                        className={`h-10 px-4 rounded-full text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-all ${
                          active
                            ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                            : 'glass-button text-white/80 hover:text-white hover:bg-white/15'
                        }`}
                      >
                        {lang.label}
                        <span className="opacity-70 font-normal ml-1.5 text-[11px]">
                          {lang.nativeTag}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Mood Cards for the Selected Language (Romantic, Emotional, Breakup, Old Classics, New Releases, Party) */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                  {LANGUAGE_MOOD_CARDS.map((m) => {
                    const active = selectedMood === m.key;
                    return (
                      <button
                        key={m.key}
                        type="button"
                        onClick={() => void handlePlayLanguageMoodStation(selectedLanguage, m.key)}
                        className={`group relative overflow-hidden rounded-2xl p-3.5 text-left border transition-all active:scale-95 ${
                          active
                            ? 'border-white/60 shadow-pulse-glow'
                            : 'border-white/15 hover:border-white/35'
                        }`}
                      >
                        <div
                          className={`absolute inset-0 bg-gradient-to-br ${m.gradient} ${
                            active ? 'opacity-85' : 'opacity-45 group-hover:opacity-70'
                          } transition-opacity`}
                        />
                        <div className="relative z-10">
                          <p className="font-display text-sm font-bold text-white leading-snug">
                            {m.title}
                          </p>
                          <p className="text-[11px] text-white/80 mt-0.5 line-clamp-1">
                            {m.subtitle}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* LIVE 9:16 PORTRAIT REEL OF THE SELECTED LANGUAGE × MOOD */}
                <div className="space-y-3 pt-1">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-base font-bold text-white">
                      {currentLangLabel} · {currentMoodLabel} 9:16 Mix
                    </h3>
                    {moodTracks.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          handlePlayTrack(
                            moodTracks[0],
                            moodTracks,
                            `${currentLangLabel} · ${currentMoodLabel}`
                          )
                        }
                        className="text-xs font-semibold text-white/80 hover:text-white inline-flex items-center gap-1"
                      >
                        <Play size={12} className="fill-white" />
                        Play All ({moodTracks.length})
                      </button>
                    )}
                  </div>

                  {moodLoading ? (
                    <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-1">
                      {[0, 1, 2, 3, 4].map((i) => (
                        <div
                          key={i}
                          className="w-40 sm:w-44 aspect-[9/16] rounded-[26px] glass-surface shrink-0 animate-pulse"
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-1 snap-x">
                      {moodTracks.slice(0, 14).map((track) => (
                        <PortraitTrackCard
                          key={`mood_${track.id}`}
                          track={track}
                          isCurrent={engine.currentTrack?.id === track.id}
                          isPlaying={engine.isPlaying}
                          isLiked={likedIds.has(track.id)}
                          onPlay={() =>
                            handlePlayTrack(
                              track,
                              moodTracks,
                              `${currentLangLabel} · ${currentMoodLabel}`
                            )
                          }
                          onToggleLike={() => toggleLike(track)}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </section>

              {/* GENRE FILTER TABS */}
              <div
                className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1"
                role="tablist"
                aria-label="Music genres"
              >
                {GENRE_TABS.map((tab) => {
                  const isActive = activeGenre === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveGenre(tab.key)}
                      className={`h-10 px-5 rounded-full text-sm font-medium whitespace-nowrap shrink-0 transition-all ${
                        isActive
                          ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                          : 'glass-button text-white/80 hover:text-white hover:bg-white/[0.15]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* POPULAR 9:16 AUDIO THUMBNAIL REEL (Default 9:16 portrait cards on Home!) */}
              <section className="space-y-4" aria-labelledby="popular-heading">
                <div className="flex items-center justify-between">
                  <h2 id="popular-heading" className="font-display text-xl font-bold text-white">
                    Popular YouTube Music
                  </h2>
                  {popularTracks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handlePlayTrack(popularTracks[0], popularTracks, 'Popular Mix')}
                      className="text-xs font-semibold text-white/75 hover:text-white"
                    >
                      Play Mix
                    </button>
                  )}
                </div>

                {discoverLoading ? (
                  <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2">
                    {[0, 1, 2, 3, 4].map((idx) => (
                      <div
                        key={idx}
                        className="w-40 sm:w-44 aspect-[9/16] rounded-[26px] glass-surface shrink-0 animate-pulse"
                      />
                    ))}
                  </div>
                ) : discoverError ? (
                  <div className="glass-surface rounded-[26px] p-6 text-center space-y-3">
                    <p className="text-sm text-white/80">{discoverError}</p>
                    <button
                      type="button"
                      onClick={() => setActiveTab('library')}
                      className="h-10 px-5 rounded-full bg-pulse-gradient text-xs font-semibold text-white"
                    >
                      Open Offline Vault
                    </button>
                  </div>
                ) : customization.homeLayout === 'compact_studio' ? (
                  <div className="space-y-2">
                    {popularTracks.map((track) => (
                      <TrackRow
                        key={track.id}
                        track={track}
                        isCurrent={engine.currentTrack?.id === track.id}
                        isPlaying={engine.isPlaying}
                        isLiked={likedIds.has(track.id)}
                        isOfflineSaved={offlineIds.has(track.id)}
                        isDownloading={downloadingIds.has(track.id)}
                        onPlay={() => handlePlayTrack(track, popularTracks, 'Popular Mix')}
                        onToggleLike={() => toggleLike(track)}
                        onDownloadOffline={() => handleDownloadOffline(track)}
                        onAddToPlaylist={() => setPlaylistModalTrack(track)}
                        onPlayNext={() => handlePlayTrackNext(track)}
                        onAddToQueue={() => handleAddTrackToQueue(track)}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2 snap-x">
                    {popularTracks.map((track) => (
                      <PortraitTrackCard
                        key={track.id}
                        track={track}
                        isCurrent={engine.currentTrack?.id === track.id}
                        isPlaying={engine.isPlaying}
                        isLiked={likedIds.has(track.id)}
                        onPlay={() => handlePlayTrack(track, popularTracks, 'Popular Mix')}
                        onToggleLike={() => toggleLike(track)}
                      />
                    ))}
                  </div>
                )}
              </section>

              {/* DAILY NEW RELEASES 9:16 STRIP */}
              <section className="space-y-3.5" aria-labelledby="new-releases-heading">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h2
                      id="new-releases-heading"
                      className="font-display text-xl font-bold text-white flex items-center gap-2"
                    >
                      <Sparkles size={18} style={{ color: 'var(--vw-tertiary)' }} />
                      Daily New Releases
                    </h2>
                    <span className="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-white/80 inline-flex items-center gap-1">
                      <Calendar size={10} />
                      {dailyDateKey}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {[
                      { id: 'all', label: 'All New' },
                      { id: 'sandalwood', label: 'Sandalwood' },
                      { id: 'bollywood', label: 'Bollywood' },
                      { id: 'tollywood', label: 'Telugu' },
                      { id: 'kollywood', label: 'Tamil' },
                      { id: 'punjabi', label: 'Punjabi' },
                      { id: 'english', label: 'English' },
                    ].map((lang) => (
                      <button
                        key={lang.id}
                        type="button"
                        onClick={() => setNewReleasesLang(lang.id)}
                        className={`h-8 px-3 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-all ${
                          newReleasesLang === lang.id
                            ? 'bg-pulse-gradient text-white'
                            : 'glass-button text-white/75 hover:text-white'
                        }`}
                      >
                        {lang.label}
                      </button>
                    ))}
                  </div>
                </div>

                {newReleasesLoading ? (
                  <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2">
                    {[0, 1, 2, 3].map((i) => (
                      <div
                        key={i}
                        className="w-40 sm:w-44 aspect-[9/16] rounded-[26px] glass-surface shrink-0 animate-pulse"
                      />
                    ))}
                  </div>
                ) : (
                  <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2 snap-x">
                    {newReleases.slice(0, 10).map((track) => (
                      <PortraitTrackCard
                        key={`new_${track.id}`}
                        track={track}
                        badgeText="NEW"
                        isCurrent={engine.currentTrack?.id === track.id}
                        isPlaying={engine.isPlaying}
                        isLiked={likedIds.has(track.id)}
                        onPlay={() => handlePlayTrack(track, newReleases, 'Daily New Releases')}
                        onToggleLike={() => toggleLike(track)}
                      />
                    ))}
                  </div>
                )}
              </section>

              {/* DAILY MOST WATCHED & VIRAL TODAY 9:16 STRIP */}
              <section className="space-y-3.5" aria-labelledby="most-watched-heading">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2
                      id="most-watched-heading"
                      className="font-display text-xl font-bold text-white flex items-center gap-2"
                    >
                      <Eye size={19} style={{ color: 'var(--vw-primary)' }} />
                      Most Watched Today
                    </h2>
                    <span className="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-fuchsia-500/20 border border-fuchsia-400/25 text-fuchsia-200">
                      Daily Chart
                    </span>
                  </div>
                  {mostWatchedTracks.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        handlePlayTrack(mostWatchedTracks[0], mostWatchedTracks, 'Most Watched Today')
                      }
                      className="text-xs font-semibold text-white/80 hover:text-white inline-flex items-center gap-1"
                    >
                      <Play size={12} className="fill-white" />
                      Play Top ({mostWatchedTracks.length})
                    </button>
                  )}
                </div>

                {newReleasesLoading ? (
                  <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2">
                    {[0, 1, 2, 3].map((i) => (
                      <div
                        key={i}
                        className="w-40 sm:w-44 aspect-[9/16] rounded-[26px] glass-surface shrink-0 animate-pulse"
                      />
                    ))}
                  </div>
                ) : (
                  <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2 snap-x">
                    {mostWatchedTracks.slice(0, 10).map((track, idx) => (
                      <PortraitTrackCard
                        key={`watched_${track.id}`}
                        track={track}
                        badgeText={`#${idx + 1} WATCHED`}
                        isCurrent={engine.currentTrack?.id === track.id}
                        isPlaying={engine.isPlaying}
                        isLiked={likedIds.has(track.id)}
                        onPlay={() => handlePlayTrack(track, mostWatchedTracks, 'Most Watched Today')}
                        onToggleLike={() => toggleLike(track)}
                      />
                    ))}
                  </div>
                )}
              </section>

              {/* OFFICIAL YOUTUBE MUSIC TOPIC STUDIO AUDIO · HI-RES (ZERO VIDEO INTRO · EXACT VOCAL LYRICS SYNC) */}
              <section className="space-y-3.5" aria-labelledby="topic-studio-heading">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2
                      id="topic-studio-heading"
                      className="font-display text-xl font-bold text-white flex items-center gap-2"
                    >
                      <Disc3 size={19} style={{ color: 'var(--vw-tertiary)' }} />
                      Topic Studio Audio
                    </h2>
                    <span className="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-cyan-500/20 border border-cyan-400/30 text-cyan-200">
                      Hi-Res · Exact Vocal Sync
                    </span>
                  </div>

                  {topicTracks.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handlePlayTopicTrack(topicTracks[0], topicTracks)}
                        className="text-xs font-semibold text-white/80 hover:text-white inline-flex items-center gap-1"
                      >
                        <Play size={12} className="fill-white" />
                        Play All Topic ({topicTracks.length})
                      </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {[
                    { id: 'all', label: 'All Topic' },
                    { id: 'sandalwood', label: 'Sandalwood' },
                    { id: 'bollywood', label: 'Bollywood' },
                    { id: 'tollywood', label: 'Tollywood' },
                    { id: 'kollywood', label: 'Kollywood' },
                    { id: 'punjabi', label: 'Punjabi' },
                    { id: 'english', label: 'English' },
                  ].map((lang) => (
                    <button
                      key={`topic_lang_${lang.id}`}
                      type="button"
                      onClick={() => setTopicLang(lang.id)}
                      className={`h-7 px-3 rounded-full text-[11px] font-semibold whitespace-nowrap transition-all shrink-0 ${
                        topicLang === lang.id
                          ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                          : 'bg-white/[0.08] text-white/75 hover:bg-white/[0.15]'
                      }`}
                    >
                      {lang.label}
                    </button>
                  ))}
                </div>

                {topicLoading ? (
                  <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2">
                    {[0, 1, 2, 3].map((i) => (
                      <div
                        key={i}
                        className="w-40 sm:w-44 aspect-[9/16] rounded-[26px] glass-surface shrink-0 animate-pulse"
                      />
                    ))}
                  </div>
                ) : (
                  <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2 snap-x">
                    {topicTracks.slice(0, 14).map((track) => (
                      <PortraitTrackCard
                        key={`topic_${track.id}`}
                        track={track}
                        badgeText="Topic Audio"
                        isCurrent={engine.currentTrack?.id === track.id && !videoMode}
                        isPlaying={engine.isPlaying}
                        isLiked={likedIds.has(track.id)}
                        onPlay={() => handlePlayTopicTrack(track, topicTracks)}
                        onToggleLike={() => toggleLike(track)}
                      />
                    ))}
                  </div>
                )}
              </section>

              {/* SEPARATE OFFICIAL HD MUSIC VIDEOS SHELF (NETWORK-ADAPTIVE 480P / 720P / 1080P+) */}
              <section className="space-y-3.5" aria-labelledby="official-videos-heading">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2
                      id="official-videos-heading"
                      className="font-display text-xl font-bold text-white flex items-center gap-2"
                    >
                      <Tv size={19} style={{ color: 'var(--vw-primary)' }} />
                      Official HD Music Videos
                    </h2>
                    <span className="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-fuchsia-500/20 border border-fuchsia-400/30 text-fuchsia-200">
                      {engine.adaptiveQualityLabel}
                    </span>
                  </div>

                  {officialVideos.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handlePlayOfficialVideoTrack(officialVideos[0], officialVideos)}
                      className="text-xs font-semibold text-white/80 hover:text-white inline-flex items-center gap-1"
                    >
                      <Play size={12} className="fill-white" />
                      Watch All ({officialVideos.length})
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {[
                    { id: 'all', label: 'All Videos' },
                    { id: 'sandalwood', label: 'Sandalwood' },
                    { id: 'bollywood', label: 'Bollywood' },
                    { id: 'tollywood', label: 'Tollywood' },
                    { id: 'kollywood', label: 'Kollywood' },
                    { id: 'punjabi', label: 'Punjabi' },
                    { id: 'english', label: 'English' },
                  ].map((lang) => (
                    <button
                      key={`vid_lang_${lang.id}`}
                      type="button"
                      onClick={() => setVideosLang(lang.id)}
                      className={`h-7 px-3 rounded-full text-[11px] font-semibold whitespace-nowrap transition-all shrink-0 ${
                        videosLang === lang.id
                          ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                          : 'bg-white/[0.08] text-white/75 hover:bg-white/[0.15]'
                      }`}
                    >
                      {lang.label}
                    </button>
                  ))}
                </div>

                {videosLoading ? (
                  <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2">
                    {[0, 1, 2, 3].map((i) => (
                      <div
                        key={i}
                        className="w-40 sm:w-44 aspect-[9/16] rounded-[26px] glass-surface shrink-0 animate-pulse"
                      />
                    ))}
                  </div>
                ) : (
                  <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2 snap-x">
                    {officialVideos.slice(0, 14).map((track) => (
                      <PortraitTrackCard
                        key={`offvid_${track.id}`}
                        track={track}
                        badgeText="HD VIDEO"
                        isCurrent={engine.currentTrack?.id === track.id && videoMode}
                        isPlaying={engine.isPlaying}
                        isLiked={likedIds.has(track.id)}
                        onPlay={() => handlePlayOfficialVideoTrack(track, officialVideos)}
                        onToggleLike={() => toggleLike(track)}
                      />
                    ))}
                  </div>
                )}
              </section>

              {/* HOT & TRENDING GLASS LIST */}
              <section className="space-y-3.5" aria-labelledby="trending-heading">
                <div className="flex items-center justify-between">
                  <h2
                    id="trending-heading"
                    className="font-display text-xl font-bold text-white flex items-center gap-2"
                  >
                    Hot &amp; Trending
                    <Flame size={19} className="text-[#ff6a3d] fill-[#ff6a3d]/80" />
                  </h2>
                  {trendingTracks.length > 6 && (
                    <button
                      type="button"
                      onClick={() => setShowAllTrending((v) => !v)}
                      className="text-xs font-medium text-white/70 hover:text-white"
                    >
                      {showAllTrending ? 'Show Less' : 'See All'}
                    </button>
                  )}
                </div>

                {discoverLoading ? (
                  <div className="space-y-2.5">
                    {[0, 1, 2, 3].map((i) => (
                      <div key={i} className="h-18 rounded-[26px] glass-surface animate-pulse" />
                    ))}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {displayedTrending.map((track) => (
                      <TrackRow
                        key={track.id}
                        track={track}
                        isCurrent={engine.currentTrack?.id === track.id}
                        isPlaying={engine.isPlaying}
                        isLiked={likedIds.has(track.id)}
                        isOfflineSaved={offlineIds.has(track.id)}
                        isDownloading={downloadingIds.has(track.id)}
                        onPlay={() => handlePlayTrack(track, trendingTracks, 'Hot & Trending')}
                        onToggleLike={() => toggleLike(track)}
                        onDownloadOffline={() => handleDownloadOffline(track)}
                        onAddToPlaylist={() => setPlaylistModalTrack(track)}
                        onPlayNext={() => handlePlayTrackNext(track)}
                        onAddToQueue={() => handleAddTrackToQueue(track)}
                      />
                    ))}
                  </div>
                )}
              </section>

              {/* HOME SCREEN EXTENSIONS & REPOSITORY SMART SUGGESTIONS HUB (ANTI-REPEAT QUEUE!) */}
              <section className="glass-surface-strong rounded-[28px] p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
                      <Puzzle size={18} style={{ color: 'var(--vw-tertiary)' }} />
                      Extensions &amp; Smart Recommendations
                    </h2>
                    <p className="text-xs text-white/60 mt-0.5">
                      Powered by Mornye-Extension Repository · {currentLangLabel} {currentMoodLabel} · Zero song repeats
                    </p>
                  </div>

                  <div className="flex items-center flex-wrap gap-2">
                    {homeExtSuggestions.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          handleAddTracksToQueue(
                            homeExtSuggestions,
                            `Extension Mix · ${currentLangLabel}`
                          )
                        }
                        className="h-9 px-3.5 rounded-full bg-pulse-gradient text-xs font-semibold text-white inline-flex items-center gap-1.5 shadow-pulse-glow"
                      >
                        <ListPlus size={14} />
                        Queue All ({homeExtSuggestions.length})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void fetchHomeExtensionSuggestions(homeExtSource, true)}
                      disabled={homeExtLoading}
                      className="h-9 px-3.5 rounded-full glass-button text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-60"
                    >
                      <RefreshCw size={13} className={homeExtLoading ? 'animate-spin' : ''} />
                      Fresh Picks
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsInitialTab('extensions');
                        setSettingsOpen(true);
                      }}
                      className="h-9 px-3.5 rounded-full glass-button text-xs font-semibold text-cyan-200 hover:text-white inline-flex items-center gap-1.5"
                    >
                      <Puzzle size={13} />
                      Open Repository
                    </button>
                  </div>
                </div>

                {/* Extension Source Pills */}
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                  {[
                    { id: 'all', label: 'All Extensions Mix' },
                    { id: 'jiosaavn', label: 'JioSaavn' },
                    { id: 'apple-music', label: 'Apple Music' },
                    { id: 'deezer', label: 'Deezer' },
                    { id: 'ytmusic-spotiflac', label: 'YouTube Music' },
                  ].map((src) => (
                    <button
                      key={src.id}
                      type="button"
                      onClick={() => setHomeExtSource(src.id)}
                      className={`h-8 px-3.5 rounded-full text-xs font-semibold shrink-0 transition-all ${
                        homeExtSource === src.id
                          ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                          : 'bg-white/[0.08] text-white/75 hover:text-white border border-white/12'
                      }`}
                    >
                      {src.label}
                    </button>
                  ))}
                </div>

                {homeExtLoading ? (
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    {[0, 1, 2, 3].map((i) => (
                      <div key={i} className="h-16 rounded-2xl bg-white/[0.06] animate-pulse" />
                    ))}
                  </div>
                ) : homeExtSuggestions.length > 0 ? (
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    {homeExtSuggestions.slice(0, 8).map((track) => {
                      const isCur = engine.currentTrack?.id === track.id;
                      const saved = offlineIds.has(track.id);
                      return (
                        <div
                          key={`home_ext_${track.id}`}
                          className={`flex items-center justify-between gap-2.5 p-2.5 rounded-2xl border transition-all ${
                            isCur
                              ? 'bg-white/[0.16] border-white/45 shadow-pulse-glow'
                              : 'bg-white/[0.06] border-white/12 hover:bg-white/[0.11]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              handlePlayTrack(
                                track,
                                homeExtSuggestions,
                                `Extensions · ${currentLangLabel}`
                              )
                            }
                            className="flex items-center gap-3 min-w-0 flex-1 text-left"
                          >
                            <div className="w-11 h-11 rounded-xl overflow-hidden shrink-0 ring-1 ring-white/20">
                              <ArtworkImage
                                src={track.highResThumbnail || track.thumbnail}
                                alt={track.title}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs sm:text-sm font-semibold text-white truncate">
                                {track.title}
                              </p>
                              <p className="text-[11px] text-white/60 truncate">{track.artist}</p>
                            </div>
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleAddTrackToQueue(track)}
                              aria-label={`Add ${track.title} to queue`}
                              title="Add to Queue (No Repeats)"
                              className="w-8 h-8 rounded-full glass-button flex items-center justify-center text-white/85 hover:text-white"
                            >
                              <ListPlus size={14} />
                            </button>
                            {(() => {
                              const canDownload = isTrackDownloadable(track);
                              const tip = !canDownload
                                ? DOWNLOAD_DISABLED_TOOLTIP
                                : saved
                                  ? 'Download / Render offline EQ'
                                  : 'Download Audio';
                              return (
                                <button
                                  type="button"
                                  onClick={() => canDownload && void handleDownloadOffline(track)}
                                  disabled={!canDownload}
                                  aria-label={tip}
                                  title={tip}
                                  className="w-8 h-8 rounded-full glass-button flex items-center justify-center text-white/85 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed"
                                >
                                  <Download
                                    size={14}
                                    className={saved && canDownload ? 'text-emerald-300' : ''}
                                  />
                                </button>
                              );
                            })()}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-white/55">
                    Tap Fresh Picks or Open Repository to explore extension recommendations.
                  </p>
                )}
              </section>
            </motion.div>
          )}

          {/* BLAZING-FAST SEARCH VIEW WITH SEPARATE AUDIO & FULL-SCREEN VIDEO TABS */}
          {activeTab === 'search' && (
            <motion.div
              key="search-tab"
              initial={{ opacity: 0, y: customization.animationsEnabled ? 8 : 0 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: animDuration }}
              className="space-y-5"
            >
              {/* Separate YouTube Music AUDIO vs Full-Screen Zoom VIDEO Selector */}
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div className="inline-flex items-center p-1 rounded-full glass-surface-strong">
                  <button
                    type="button"
                    onClick={() => {
                      setSearchMode('audio');
                      if (searchQuery.trim()) void executeSearch(searchQuery, 'audio', false);
                    }}
                    className={`h-10 px-5 rounded-full text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-all ${
                      searchMode === 'audio'
                        ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                        : 'text-white/75 hover:text-white'
                    }`}
                  >
                    <Music2 size={15} />
                    YT Music Topic Audio
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchMode('video');
                      if (searchQuery.trim()) void executeSearch(searchQuery, 'video', false);
                    }}
                    className={`h-10 px-5 rounded-full text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-all ${
                      searchMode === 'video'
                        ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                        : 'text-white/75 hover:text-white'
                    }`}
                  >
                    <Tv size={15} />
                    HD Video (Full Zoom)
                  </button>
                </div>

                <span className="text-xs text-white/60">
                  Playing any result auto-builds a 22+ different-song queue
                </span>
              </div>

              {/* Instant Search Box + Live Autocomplete Dropdown */}
              <div className="relative">
                <form onSubmit={handleSearchSubmit} className="flex items-center gap-2.5">
                  <div className="relative flex-1">
                    <Search
                      size={18}
                      className="absolute left-4 top-1/2 -translate-y-1/2 text-white/60 pointer-events-none"
                    />
                    <input
                      ref={searchInputRef}
                      type="search"
                      value={searchQuery}
                      onFocus={() => setShowSuggestions(true)}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        setShowSuggestions(true);
                      }}
                      placeholder={
                        searchMode === 'video'
                          ? 'Search any HD music video (instant results)...'
                          : 'Search any song or artist (instant results)...'
                      }
                      aria-label="Fast search YouTube Music"
                      className="w-full h-12 pl-12 pr-10 rounded-full glass-surface text-sm sm:text-base text-white placeholder:text-white/50 focus:outline-none focus:border-white/50"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setSearchResults([]);
                          setHasSearched(false);
                          setSearchSuggestions([]);
                          searchInputRef.current?.focus();
                        }}
                        aria-label="Clear search"
                        className="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-white/60 hover:text-white"
                      >
                        <X size={16} />
                      </button>
                    )}
                  </div>
                  <button
                    type="submit"
                    disabled={!searchQuery.trim() || searchLoading}
                    className="h-12 px-6 rounded-full bg-pulse-gradient text-sm font-semibold text-white shadow-pulse-glow disabled:opacity-45 whitespace-nowrap shrink-0"
                  >
                    {searchLoading ? <Loader2 size={18} className="animate-spin" /> : 'Search'}
                  </button>
                </form>

                {/* Instant Autocomplete Suggestions */}
                {showSuggestions && searchSuggestions.length > 0 && (
                  <div className="mt-2 rounded-2xl glass-surface-strong p-2 space-y-0.5 shadow-2xl">
                    {searchSuggestions.map((sug) => (
                      <button
                        key={sug}
                        type="button"
                        onClick={() => {
                          setSearchQuery(sug);
                          setShowSuggestions(false);
                          void executeSearch(sug, searchMode, true);
                        }}
                        className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-left text-sm text-white/90 hover:bg-white/10 transition-colors"
                      >
                        <Search size={14} className="text-white/50 shrink-0" />
                        <span className="truncate">{sug}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Quick / Recent Searches */}
              {!hasSearched && (
                <div className="space-y-6">
                  {recentSearches.length > 0 && (
                    <div className="space-y-3">
                      <h2 className="text-sm font-semibold text-white/75 flex items-center gap-2">
                        <Clock size={15} />
                        Recent Searches
                      </h2>
                      <div className="flex flex-wrap gap-2">
                        {recentSearches.map((item) => (
                          <button
                            key={item}
                            type="button"
                            onClick={() => {
                              setSearchQuery(item);
                              void executeSearch(item, searchMode, true);
                            }}
                            className="h-10 px-4 rounded-full glass-button text-xs sm:text-sm text-white/90 hover:bg-white/15"
                          >
                            {item}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="space-y-3">
                    <h2 className="text-sm font-semibold text-white/75">Instant Picks</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {QUICK_SEARCH_PROMPTS.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => {
                            setSearchQuery(prompt);
                            void executeSearch(prompt, searchMode, true);
                          }}
                          className="glass-surface hover:bg-white/[0.12] rounded-2xl px-4 py-3.5 text-left flex items-center justify-between text-sm text-white/90 transition-colors"
                        >
                          <span className="truncate">{prompt}</span>
                          <Search size={15} className="text-white/50 shrink-0 ml-2" />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Search Results */}
              {hasSearched && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-lg font-bold text-white">
                      {searchLoading
                        ? `Searching ${searchMode === 'video' ? 'HD Videos' : 'YouTube Audio'}...`
                        : `${searchMode === 'video' ? 'HD Video' : 'Audio'} Results for "${searchQuery}"`}
                    </h2>
                    {!searchLoading && searchResults.length > 0 && (
                      <span className="text-xs text-white/60 tabular-nums">
                        {searchResults.length} found
                      </span>
                    )}
                  </div>

                  {searchLoading ? (
                    <div className="space-y-2.5">
                      {[0, 1, 2, 3, 4].map((i) => (
                        <div key={i} className="h-18 rounded-[26px] glass-surface animate-pulse" />
                      ))}
                    </div>
                  ) : searchError ? (
                    <div className="glass-surface rounded-[26px] p-8 text-center space-y-3">
                      <p className="text-sm text-white/85">{searchError}</p>
                      <div className="flex items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (!network.isOnline) {
                              void network.checkNow().then((ok) => {
                                if (ok) void executeSearch(searchQuery, searchMode, false);
                              });
                            } else {
                              void executeSearch(searchQuery, searchMode, false);
                            }
                          }}
                          className="h-9 px-4 rounded-full glass-button text-xs font-semibold text-white inline-flex items-center gap-1.5"
                        >
                          <RefreshCw size={13} />
                          Retry Search
                        </button>
                        {!network.isOnline && (
                          <button
                            type="button"
                            onClick={() => {
                              setLibrarySectionRequest('offline');
                              setSelectedPlaylistId(null);
                              setActiveTab('library');
                            }}
                            className="h-9 px-4 rounded-full bg-pulse-gradient text-xs font-semibold text-white"
                          >
                            Open Local Vault
                          </button>
                        )}
                      </div>
                    </div>
                  ) : searchResults.length === 0 ? (
                    <div className="glass-surface rounded-[26px] p-10 text-center">
                      <p className="text-base font-semibold text-white">No matches found</p>
                      <p className="text-sm text-white/60 mt-1">Try another song or artist name.</p>
                    </div>
                  ) : searchMode === 'video' ? (
                    /* Dedicated Full-Screen Zoom HD Video Search Cards */
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
                      {searchResults.map((track) => (
                        <PortraitTrackCard
                          key={`vid_${track.id}`}
                          track={track}
                          badgeText="HD VIDEO"
                          isCurrent={engine.currentTrack?.id === track.id}
                          isPlaying={engine.isPlaying}
                          isLiked={likedIds.has(track.id)}
                          onPlay={() => handlePlaySearchTrack(track)}
                          onToggleLike={() => toggleLike(track)}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {searchResults.map((track) => (
                        <TrackRow
                          key={`aud_${track.id}`}
                          track={track}
                          isCurrent={engine.currentTrack?.id === track.id}
                          isPlaying={engine.isPlaying}
                          isLiked={likedIds.has(track.id)}
                          isOfflineSaved={offlineIds.has(track.id)}
                          isDownloading={downloadingIds.has(track.id)}
                          onPlay={() => handlePlaySearchTrack(track)}
                          onToggleLike={() => toggleLike(track)}
                          onDownloadOffline={() => handleDownloadOffline(track)}
                          onAddToPlaylist={() => setPlaylistModalTrack(track)}
                          onPlayNext={() => handlePlayTrackNext(track)}
                          onAddToQueue={() => handleAddTrackToQueue(track)}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          )}

          {/* LIKED SONGS VIEW */}
          {activeTab === 'liked' && (
            <motion.div
              key="liked-tab"
              initial={{ opacity: 0, y: customization.animationsEnabled ? 8 : 0 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: animDuration }}
              className="space-y-6"
            >
              <div className="glass-surface rounded-[28px] p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="w-16 h-16 rounded-2xl bg-pulse-gradient shadow-pulse-glow flex items-center justify-center shrink-0">
                    <Heart size={28} className="text-white fill-white" />
                  </div>
                  <div>
                    <h2 className="font-display text-2xl font-bold text-white">Liked Songs</h2>
                    <p className="text-xs text-white/65 mt-0.5 tabular-nums">
                      {likedTracks.length} {likedTracks.length === 1 ? 'song' : 'songs'} · Powers Liked Music Radio
                    </p>
                  </div>
                </div>

                {likedTracks.length > 0 && (
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => handlePlayTrack(likedTracks[0], likedTracks, 'Liked Songs')}
                      className="h-11 px-6 rounded-full bg-pulse-gradient text-sm font-semibold text-white inline-flex items-center gap-2 shadow-pulse-glow"
                    >
                      <Play size={16} className="fill-white" />
                      Play All
                    </button>
                    <button
                      type="button"
                      onClick={() => void launchLikedMusicRadio()}
                      className="h-11 px-4 rounded-full glass-button text-sm font-medium text-white inline-flex items-center gap-1.5"
                    >
                      <Shuffle size={15} />
                      Start Radio
                    </button>
                  </div>
                )}
              </div>

              {likedTracks.length === 0 ? (
                <div className="glass-surface rounded-[26px] p-10 text-center space-y-2">
                  <Heart size={30} className="mx-auto text-white/40" />
                  <p className="text-base font-semibold text-white">No liked songs yet</p>
                  <p className="text-sm text-white/65">
                    Tap the heart on any song to save it here and power your Liked Music Radio.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {likedTracks.map((track) => (
                    <TrackRow
                      key={track.id}
                      track={track}
                      isCurrent={engine.currentTrack?.id === track.id}
                      isPlaying={engine.isPlaying}
                      isLiked={true}
                      isOfflineSaved={offlineIds.has(track.id)}
                      isDownloading={downloadingIds.has(track.id)}
                      onPlay={() => handlePlayTrack(track, likedTracks, 'Liked Songs')}
                      onToggleLike={() => toggleLike(track)}
                      onDownloadOffline={() => handleDownloadOffline(track)}
                      onAddToPlaylist={() => setPlaylistModalTrack(track)}
                      onPlayNext={() => handlePlayTrackNext(track)}
                      onAddToQueue={() => handleAddTrackToQueue(track)}
                    />
                  ))}
                </div>
              )}
            </motion.div>
          )}

          {/* LIBRARY & OFFLINE VAULT VIEW */}
          {activeTab === 'library' && (
            <motion.div
              key="library-tab"
              initial={{ opacity: 0, y: customization.animationsEnabled ? 8 : 0 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: animDuration }}
            >
              <LibraryView
                profileName={profileName}
                onUpdateProfileName={handleUpdateProfileName}
                playlists={playlists}
                selectedPlaylistId={selectedPlaylistId}
                onSelectPlaylist={setSelectedPlaylistId}
                onCreatePlaylist={handleCreatePlaylist}
                onDeletePlaylist={handleDeletePlaylist}
                onRemoveTrackFromPlaylist={handleRemoveTrackFromPlaylist}
                offlineTracks={offlineTracks}
                deletedOfflineTracks={deletedOfflineTracks}
                offlineMode={offlineMode}
                isOnline={network.isOnline}
                onToggleOfflineMode={handleToggleOfflineMode}
                audioQuality={audioSettings.quality}
                onChangeQuality={handleChangeQuality}
                onOpenStudioSettings={() => setSettingsOpen(true)}
                onDeleteOfflineTrack={handleDeleteOffline}
                onRestoreOfflineTrack={handleRestoreOffline}
                onPermanentlyDeleteOfflineTrack={handlePermanentlyDeleteOffline}
                onUpdateLocalTrackCover={handleUpdateLocalTrackCover}
                onImportLocalFiles={handleImportLocalFiles}
                onAddDirectAudioUrl={handleAddDirectAudioUrl}
                currentTrack={engine.currentTrack}
                isPlaying={engine.isPlaying}
                likedIds={likedIds}
                offlineIds={offlineIds}
                downloadingIds={downloadingIds}
                onPlayTrack={handlePlayTrack}
                onToggleLike={toggleLike}
                onDownloadOffline={handleDownloadOffline}
                onOpenPlaylistModal={setPlaylistModalTrack}
                initialSection={librarySectionRequest}
                onOpenSpotifySync={() => {
                  setSettingsInitialTab('spotify');
                  setSettingsOpen(true);
                }}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* DESKTOP RIGHT-DOCKED 9:16 FULL-BLEED LIQUID GLASS PLAYER STUDIO (xl+) */}
      <aside
        className={`hidden xl:flex flex-col w-[390px] shrink-0 border-l border-white/[0.16] sticky top-0 h-screen overflow-hidden z-20 ${
          canRenderVideoBackdrop ? 'bg-transparent' : 'vw-player-liquid-shell'
        }`}
      >
        <NowPlayingPanel
          track={engine.currentTrack}
          queueLabel={engine.queueLabel}
          queueCount={engine.queue.length}
          coverOverride={engine.activeCoverOverride}
          isPlaying={engine.isPlaying}
          isBuffering={engine.isBuffering}
          isCrossfading={engine.isCrossfading}
          currentTime={engine.currentTime}
          duration={engine.duration}
          volume={engine.volume}
          isMuted={engine.isMuted}
          shuffle={engine.shuffle}
          repeat={engine.repeat}
          audioSettings={audioSettings}
          customization={customization}
          playbackMode={engine.playbackMode}
          dspStatus={engine.dspStatus}
          isLiked={engine.currentTrack ? likedIds.has(engine.currentTrack.id) : false}
          isOfflineSaved={engine.currentTrack ? offlineIds.has(engine.currentTrack.id) : false}
          isDownloading={engine.currentTrack ? downloadingIds.has(engine.currentTrack.id) : false}
          playerNotice={engine.playerNotice}
          videoMode={videoMode}
          videoFit={videoFit}
          fullScreenVideo={false}
          adaptiveQualityLabel={engine.adaptiveQualityLabel}
          onTogglePlay={engine.togglePlayPause}
          onNext={engine.playNext}
          onPrev={engine.playPrevious}
          onSeek={engine.seekTo}
          onVolumeChange={engine.setVolume}
          onToggleMute={engine.toggleMute}
          onToggleShuffle={() => engine.setShuffle((s) => !s)}
          onCycleRepeat={engine.cycleRepeat}
          onToggleLike={() => engine.currentTrack && toggleLike(engine.currentTrack)}
          onDownloadOffline={() =>
            engine.currentTrack && void handleDownloadOffline(engine.currentTrack)
          }
          onAddToPlaylist={() =>
            engine.currentTrack && setPlaylistModalTrack(engine.currentTrack)
          }
          onOpenSettings={() => {
            setSettingsInitialTab('audio');
            setSettingsOpen(true);
          }}
          onOpenQueue={() => {
            setDrawerTab('queue');
            setQueueDrawerOpen(true);
          }}
          onToggleVideoMode={handleToggleVideoMode}
          onToggleVideoFit={() => setVideoFit((f) => (f === 'fill' ? 'fit' : 'fill'))}
          onToggleFullScreenVideo={() => setFullScreenVideo(true)}
          onSwitchLiveDspMix={handleSwitchLiveDspMix}
          lyricsAvailable={Boolean(lyrics.lyricsDoc && (lyrics.lyricsDoc.lines.length > 0 || lyrics.lyricsDoc.plainLyrics))}
          showSpectrumVisualizer={devOptions.playerSpectrumVisualizer}
          onOpenLyrics={() => setLyricsOpen(true)}
          onOpenLyricsSettings={() => {
            setSettingsInitialTab('lyrics');
            setSettingsOpen(true);
          }}
        />
      </aside>

      {/* FLOATING LIQUID GLASS MINI-PLAYER (< xl) */}
      {engine.currentTrack && !mobilePlayerOpen && !fullScreenVideo && (
        <div className="xl:hidden fixed bottom-[82px] lg:bottom-5 left-4 right-4 lg:left-72 lg:right-6 z-30">
          <div className="max-w-2xl mx-auto glass-surface-strong rounded-full pl-2.5 pr-2.5 py-2 flex items-center gap-3 shadow-2xl">
            <button
              type="button"
              onClick={() => setMobilePlayerOpen(true)}
              className="flex items-center gap-3 flex-1 min-w-0 text-left"
              aria-label="Open full 9:16 player"
            >
              <div className="w-11 h-11 rounded-full overflow-hidden shrink-0 ring-1 ring-white/25">
                <ArtworkImage
                  src={engine.activeCoverOverride || engine.currentTrack.thumbnail}
                  alt={engine.currentTrack.title}
                  className="w-full h-full"
                />
              </div>
              <div className="min-w-0 flex-1">
                <MarqueeTitle
                  as="p"
                  text={engine.currentTrack.title}
                  animate={true}
                  isPlaying={engine.isPlaying}
                  className="text-sm font-semibold text-white"
                />
                <p className="text-xs text-white/65 truncate">
                  {engine.currentTrack.artist} · {engine.queue.length} in queue
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => toggleLike(engine.currentTrack!)}
              aria-label="Like current track"
              className="w-10 h-10 rounded-full flex items-center justify-center text-white/85 shrink-0"
            >
              <Heart
                size={18}
                className={likedIds.has(engine.currentTrack.id) ? 'text-[#ff3b6b] fill-[#ff3b6b]' : ''}
              />
            </button>

            <button
              type="button"
              onClick={engine.togglePlayPause}
              aria-label={engine.isPlaying ? 'Pause' : 'Play'}
              className="w-11 h-11 rounded-full bg-pulse-gradient shadow-pulse-glow flex items-center justify-center text-white shrink-0"
            >
              {engine.isBuffering ? (
                <Loader2 size={18} className="animate-spin" />
              ) : engine.isPlaying ? (
                <Pause size={18} className="fill-white" />
              ) : (
                <Play size={18} className="fill-white ml-0.5" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* MOBILE FLOATING LIQUID GLASS BOTTOM NAV (< lg) */}
      <nav className="lg:hidden fixed bottom-3 left-4 right-4 z-40" aria-label="Mobile navigation">
        <div className="max-w-md mx-auto glass-surface-strong rounded-full p-1.5 flex items-center justify-between shadow-2xl">
          {[
            { id: 'home' as const, label: 'Home', icon: Home },
            { id: 'search' as const, label: 'Search', icon: Search },
            { id: 'liked' as const, label: 'Liked', icon: Heart },
            { id: 'library' as const, label: 'Library', icon: User },
          ].map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  if (item.id !== 'library') setSelectedPlaylistId(null);
                  if (item.id === 'search') {
                    window.setTimeout(() => searchInputRef.current?.focus(), 80);
                  }
                }}
                aria-label={item.label}
                aria-current={active ? 'page' : undefined}
                className={`h-12 rounded-full flex items-center justify-center gap-2 transition-all duration-200 ${
                  active
                    ? 'px-5 bg-pulse-gradient text-white shadow-pulse-glow font-semibold text-sm'
                    : 'w-12 text-white/75 hover:text-white'
                }`}
              >
                <Icon size={20} />
                {active && <span>{item.label}</span>}
              </button>
            );
          })}
        </div>
      </nav>

      {/* FULL-SCREEN 9:16 PLAYING MODAL (< xl) */}
      <AnimatePresence>
        {mobilePlayerOpen && !fullScreenVideo && (
          <motion.div
            key="mobile-player-modal"
            initial={{ y: customization.animationsEnabled ? '100%' : 0 }}
            animate={{ y: 0 }}
            exit={{ y: customization.animationsEnabled ? '100%' : 0 }}
            transition={{ type: 'spring', damping: 28, stiffness: 280 }}
            className={`xl:hidden fixed inset-0 z-50 overflow-y-auto ${
              canRenderVideoBackdrop ? 'bg-transparent' : 'vw-player-liquid-shell'
            }`}
          >
            <NowPlayingPanel
              track={engine.currentTrack}
              queueLabel={engine.queueLabel}
              queueCount={engine.queue.length}
              coverOverride={engine.activeCoverOverride}
              isPlaying={engine.isPlaying}
              isBuffering={engine.isBuffering}
              isCrossfading={engine.isCrossfading}
              currentTime={engine.currentTime}
              duration={engine.duration}
              volume={engine.volume}
              isMuted={engine.isMuted}
              shuffle={engine.shuffle}
              repeat={engine.repeat}
              audioSettings={audioSettings}
              customization={customization}
              playbackMode={engine.playbackMode}
              dspStatus={engine.dspStatus}
              isLiked={engine.currentTrack ? likedIds.has(engine.currentTrack.id) : false}
              isOfflineSaved={engine.currentTrack ? offlineIds.has(engine.currentTrack.id) : false}
              isDownloading={engine.currentTrack ? downloadingIds.has(engine.currentTrack.id) : false}
              playerNotice={engine.playerNotice}
              videoMode={videoMode}
              videoFit={videoFit}
              fullScreenVideo={false}
              adaptiveQualityLabel={engine.adaptiveQualityLabel}
              isModal
              onClose={() => setMobilePlayerOpen(false)}
              onTogglePlay={engine.togglePlayPause}
              onNext={engine.playNext}
              onPrev={engine.playPrevious}
              onSeek={engine.seekTo}
              onVolumeChange={engine.setVolume}
              onToggleMute={engine.toggleMute}
              onToggleShuffle={() => engine.setShuffle((s) => !s)}
              onCycleRepeat={engine.cycleRepeat}
              onToggleLike={() => engine.currentTrack && toggleLike(engine.currentTrack)}
              onDownloadOffline={() =>
                engine.currentTrack && void handleDownloadOffline(engine.currentTrack)
              }
              onAddToPlaylist={() =>
                engine.currentTrack && setPlaylistModalTrack(engine.currentTrack)
              }
              onOpenSettings={() => {
                setSettingsInitialTab('audio');
                setSettingsOpen(true);
              }}
              onOpenQueue={() => {
                setMobilePlayerOpen(false);
                setDrawerTab('queue');
                setQueueDrawerOpen(true);
              }}
              onToggleVideoMode={handleToggleVideoMode}
              onToggleVideoFit={() => setVideoFit((f) => (f === 'fill' ? 'fit' : 'fill'))}
              onToggleFullScreenVideo={() => setFullScreenVideo(true)}
              onSwitchLiveDspMix={handleSwitchLiveDspMix}
              lyricsAvailable={Boolean(lyrics.lyricsDoc && (lyrics.lyricsDoc.lines.length > 0 || lyrics.lyricsDoc.plainLyrics))}
              showSpectrumVisualizer={devOptions.playerSpectrumVisualizer}
              onOpenLyrics={() => setLyricsOpen(true)}
              onOpenLyricsSettings={() => {
                setSettingsInitialTab('lyrics');
                setSettingsOpen(true);
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* LARGE QUEUE, HISTORY & NEW SONG NOTIFICATIONS DRAWER */}
      {queueDrawerOpen && (
        <div
          className="fixed inset-0 z-[65] bg-black/65 backdrop-blur-sm flex justify-end"
          onClick={() => setQueueDrawerOpen(false)}
        >
          <div
            className="w-full max-w-md glass-surface-strong h-full p-6 flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDrawerTab('queue')}
                  className={`h-9 px-4 rounded-full text-xs font-semibold ${
                    drawerTab === 'queue'
                      ? 'bg-pulse-gradient text-white'
                      : 'glass-button text-white/75'
                  }`}
                >
                  Up Next ({engine.queue.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerTab('releases')}
                  className={`h-9 px-4 rounded-full text-xs font-semibold ${
                    drawerTab === 'releases'
                      ? 'bg-pulse-gradient text-white'
                      : 'glass-button text-white/75'
                  }`}
                >
                  New Songs ({newReleases.length})
                </button>
              </div>
              <button
                type="button"
                onClick={() => setQueueDrawerOpen(false)}
                aria-label="Close drawer"
                className="w-10 h-10 rounded-full glass-button flex items-center justify-center text-white/80 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-5 pr-1">
              {drawerTab === 'queue' ? (
                <>
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold text-white/65">
                        Large Diverse Queue · {engine.queueLabel}
                      </h3>
                      {engine.autoQueueLoading && (
                        <span className="text-[11px] text-white/65 inline-flex items-center gap-1">
                          <Loader2 size={12} className="animate-spin" />
                          Adding songs
                        </span>
                      )}
                    </div>
                    {engine.queue.length === 0 ? (
                      <p className="text-xs text-white/50">
                        Play any song to automatically build a 22+ diverse song queue.
                      </p>
                    ) : (
                      engine.queue.map((track) => (
                        <TrackRow
                          key={`q_${track.id}`}
                          track={track}
                          isCurrent={engine.currentTrack?.id === track.id}
                          isPlaying={engine.isPlaying}
                          isLiked={likedIds.has(track.id)}
                          isOfflineSaved={offlineIds.has(track.id)}
                          isDownloading={downloadingIds.has(track.id)}
                          onPlay={() => handlePlayTrack(track, engine.queue, engine.queueLabel)}
                          onToggleLike={() => toggleLike(track)}
                          onDownloadOffline={() => handleDownloadOffline(track)}
                          onAddToPlaylist={() => setPlaylistModalTrack(track)}
                          onPlayNext={() => handlePlayTrackNext(track)}
                          onAddToQueue={() => handleAddTrackToQueue(track)}
                        />
                      ))
                    )}
                  </div>

                  {recentlyPlayed.length > 0 && (
                    <div className="space-y-2.5">
                      <h3 className="text-xs font-semibold text-white/60">Recently Played</h3>
                      {recentlyPlayed.map((track) => (
                        <TrackRow
                          key={`hist_${track.id}`}
                          track={track}
                          isCurrent={engine.currentTrack?.id === track.id}
                          isPlaying={engine.isPlaying}
                          isLiked={likedIds.has(track.id)}
                          isOfflineSaved={offlineIds.has(track.id)}
                          isDownloading={downloadingIds.has(track.id)}
                          onPlay={() => handlePlayTrack(track, recentlyPlayed, 'Recently Played')}
                          onToggleLike={() => toggleLike(track)}
                          onDownloadOffline={() => handleDownloadOffline(track)}
                          onAddToPlaylist={() => setPlaylistModalTrack(track)}
                          onPlayNext={() => handlePlayTrackNext(track)}
                          onAddToQueue={() => handleAddTrackToQueue(track)}
                        />
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="space-y-3">
                  <div className="rounded-2xl bg-white/[0.06] border border-white/15 p-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white">New Release Push Alerts</p>
                      <p className="text-[11px] text-white/60">
                        Get notified on your device when new songs release ({dailyDateKey})
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleToggleReleaseNotifications()}
                      className={`h-8 px-3 rounded-full text-[11px] font-semibold shrink-0 inline-flex items-center gap-1.5 ${
                        releaseNotifsEnabled
                          ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/35'
                          : 'bg-pulse-gradient text-white'
                      }`}
                    >
                      <BellRing size={12} />
                      {releaseNotifsEnabled ? 'Enabled' : 'Enable'}
                    </button>
                  </div>
                  <p className="text-xs text-white/65">
                    Daily fresh releases from YouTube Music across Sandalwood, Bollywood, Telugu, Tamil, Punjabi &amp; Global charts.
                  </p>
                  {newReleases.map((track) => (
                    <TrackRow
                      key={`notif_${track.id}`}
                      track={track}
                      isCurrent={engine.currentTrack?.id === track.id}
                      isPlaying={engine.isPlaying}
                      isLiked={likedIds.has(track.id)}
                      isOfflineSaved={offlineIds.has(track.id)}
                      isDownloading={downloadingIds.has(track.id)}
                      onPlay={() => {
                        handlePlayTrack(track, newReleases, 'Daily New Releases');
                        setQueueDrawerOpen(false);
                      }}
                      onToggleLike={() => toggleLike(track)}
                      onDownloadOffline={() => handleDownloadOffline(track)}
                      onAddToPlaylist={() => setPlaylistModalTrack(track)}
                      onPlayNext={() => handlePlayTrackNext(track)}
                      onAddToQueue={() => handleAddTrackToQueue(track)}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* VOCAL-SYNCHRONIZED 3D KINETIC LYRICS STUDIO OVERLAY */}
      {lyricsOpen && (
        <KineticLyricsStage
          track={engine.currentTrack}
          lyricsDoc={lyrics.lyricsDoc}
          loading={lyrics.loading}
          providers={lyrics.providers}
          manualProviderOverride={lyrics.manualProviderOverride}
          lyricsSettings={lyricsSettings}
          isPlaying={engine.isPlaying}
          duration={engine.duration}
          getPreciseCurrentTimeMs={engine.getPreciseCurrentTimeMs}
          onClose={() => setLyricsOpen(false)}
          onTogglePlay={engine.togglePlayPause}
          onNext={engine.playNext}
          onPrev={engine.playPrevious}
          onSeek={engine.seekTo}
          onSelectProvider={(id) => {
            lyrics.selectProviderManually(id);
            showToast(id === 'auto' ? 'Lyrics provider: Auto Smart Priority' : `Switched lyrics source`);
          }}
          onTryAnotherSource={() => {
            lyrics.tryAnotherSource();
            showToast('Trying next available lyrics provider...');
          }}
          onUpdateLyricsSettings={(next) => {
            setLyricsSettings(next);
            saveLyricsSettings(next);
          }}
          onOpenLyricsSettings={() => {
            setSettingsInitialTab('lyrics');
            setSettingsOpen(true);
          }}
        />
      )}

      {/* STUDIO AUDIO DSP, ANY-COLOR LIQUID GLASS, SPOTIFY SYNC, EXTENSIONS & DEVELOPER SETTINGS MODAL */}
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        initialTab={settingsInitialTab}
        audioSettings={audioSettings}
        onUpdateAudio={handleUpdateAudioSettings}
        onSwitchLiveDspMix={handleSwitchLiveDspMix}
        customization={customization}
        onUpdateCustomization={handleUpdateCustomization}
        profileName={profileName}
        onUpdateProfileName={handleUpdateProfileName}
        sleepTimerRemainingSec={engine.sleepTimerRemainingSec}
        onSetSleepTimer={(mins) => {
          engine.setSleepTimerMinutes(mins);
          showToast(mins > 0 ? `Sleep timer set for ${mins} minutes` : 'Sleep timer off');
        }}
        lyricsSettings={lyricsSettings}
        onUpdateLyricsSettings={(next) => {
          setLyricsSettings(next);
          saveLyricsSettings(next);
        }}
        lyricsProviders={lyrics.providers}
        onClearLyricsCache={() => {
          lyrics.clearCacheAndRefetch();
          showToast('Lyrics cache cleared and refreshed');
        }}
        devOptions={devOptions}
        onUpdateDevOptions={handleUpdateDevOptions}
        onBackupRestored={handleBackupRestored}
        onImportSpotifyLibrary={handleImportSpotifyLibrary}
        onPlayTrack={handlePlayTrack}
        onDownloadOffline={handleDownloadOffline}
        onAddTrackToQueue={handleAddTrackToQueue}
        onAddTracksToQueue={handleAddTracksToQueue}
        queueTracks={engine.queue}
        recentlyPlayed={recentlyPlayed}
        defaultLanguage={selectedLanguage}
        defaultMood={selectedMood}
        offlineIds={offlineIds}
        isOnline={network.isOnline}
        adaptiveQualityLabel={engine.adaptiveQualityLabel}
        dspStatus={engine.dspStatus}
      />

      {/* ADD TO PLAYLIST MODAL */}
      <PlaylistModal
        track={playlistModalTrack}
        playlists={playlists}
        onClose={() => setPlaylistModalTrack(null)}
        onToggleTrackInPlaylist={handleToggleTrackInPlaylist}
        onCreatePlaylist={handleCreatePlaylist}
      />

      {/* DOWNLOAD SOUND PROFILE MODAL (Normal / Bass Boosted / 3D Surround / 8D Spatial + Quality) */}
      <DownloadModeModal
        track={downloadModalTrack}
        defaultProfile={defaultDownloadProfile}
        defaultQuality={audioSettings.quality}
        isAlreadySaved={downloadModalTrack ? offlineIds.has(downloadModalTrack.id) : false}
        isBusy={downloadModalTrack ? downloadingIds.has(downloadModalTrack.id) : false}
        statusMessage={downloadStatusMessage}
        onClose={() => {
          setDownloadStatusMessage(null);
          setDownloadModalTrack(null);
        }}
        onConfirmDownload={(opts) => void handleConfirmDownloadOffline(opts)}
      />

      {/* TOAST FEEDBACK */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-5 left-1/2 -translate-x-1/2 z-[85] px-5 py-2.5 rounded-full glass-surface-strong text-xs sm:text-sm font-medium text-white shadow-2xl border border-white/25 max-w-[90vw] truncate"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
