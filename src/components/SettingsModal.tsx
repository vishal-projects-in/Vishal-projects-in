import {
  AudioLines,
  Check,
  Clock,
  Code2,
  Disc3,
  Gauge,
  Headphones,
  Layers,
  LayoutGrid,
  Music2,
  Palette,
  Puzzle,
  Quote,
  Radio,
  RefreshCw,
  Sliders,
  Smartphone,
  Sparkles,
  Volume2,
  Waves,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { DeveloperOptionsTab } from './DeveloperOptionsTab';
import { ExportApkPanel } from './ExportApkPanel';
import { ExtensionsAndPublishTab } from './ExtensionsAndPublishTab';
import { SpotifySyncTab } from './SpotifySyncTab';
import {
  KineticColorTheme,
  LyricsProviderId,
  LyricsProviderMeta,
  LyricsSettings,
} from '../types/lyrics';
import {
  AppCustomizationSettings,
  AudioEngineSettings,
  AudioQuality,
  ColorGradePreset,
  DeveloperOptionsSettings,
  HomeLayoutStyle,
  PlayerArtStyle,
  Playlist,
  RadioLanguageKey,
  RadioMoodKey,
  Track,
  VisualStyle,
  YouTubeDspMixMode,
} from '../types/music';

export type SettingsTabId = 'audio' | 'look' | 'lyrics' | 'spotify' | 'export' | 'extensions' | 'developer';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  audioSettings: AudioEngineSettings;
  onUpdateAudio: (next: AudioEngineSettings) => void;
  onSwitchLiveDspMix: (mode: YouTubeDspMixMode) => void;
  customization: AppCustomizationSettings;
  onUpdateCustomization: (next: AppCustomizationSettings) => void;
  profileName: string;
  onUpdateProfileName: (name: string) => void;
  sleepTimerRemainingSec: number | null;
  onSetSleepTimer: (minutes: number) => void;
  initialTab?: SettingsTabId;
  lyricsSettings: LyricsSettings;
  onUpdateLyricsSettings: (next: LyricsSettings) => void;
  lyricsProviders: LyricsProviderMeta[];
  onClearLyricsCache: () => void;
  devOptions: DeveloperOptionsSettings;
  onUpdateDevOptions: (next: DeveloperOptionsSettings) => void;
  onBackupRestored: () => void;
  onImportSpotifyLibrary: (payload: { likedTracks: Track[]; playlists: Playlist[] }) => void;
  onPlayTrack: (track: Track, list: Track[], label?: string) => void;
  onDownloadOffline: (track: Track) => Promise<void> | void;
  onAddTrackToQueue?: (track: Track) => void;
  onAddTracksToQueue?: (tracks: Track[], label?: string) => void;
  queueTracks?: Track[];
  recentlyPlayed?: Track[];
  defaultLanguage?: RadioLanguageKey;
  defaultMood?: RadioMoodKey;
  offlineIds: Set<string>;
  isOnline?: boolean;
  adaptiveQualityLabel?: string;
  dspStatus?: 'active' | 'suspended' | 'standby' | 'iframe';
}

const EQ_LABELS = ['60Hz', '230Hz', '910Hz', '3.6kHz', '14kHz'];

const ANY_COLOR_SWATCHES = [
  { name: 'Electric Cyan', primary: '#00e5ff', secondary: '#2563eb' },
  { name: 'Neon Magenta', primary: '#ff2a9d', secondary: '#7c3aed' },
  { name: 'Solar Gold', primary: '#ffb703', secondary: '#fb5607' },
  { name: 'Emerald Mint', primary: '#10f5a8', secondary: '#0891b2' },
  { name: 'Crimson Ruby', primary: '#ff2e55', secondary: '#ff7b00' },
  { name: 'Royal Indigo', primary: '#8b5cf6', secondary: '#ec4899' },
  { name: 'Acid Lime', primary: '#a3e635', secondary: '#06b6d4' },
  { name: 'Frost Silver', primary: '#e2e8f0', secondary: '#38bdf8' },
];

function formatCountdown(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

export function SettingsModal({
  open,
  onClose,
  audioSettings,
  onUpdateAudio,
  onSwitchLiveDspMix,
  customization,
  onUpdateCustomization,
  profileName,
  onUpdateProfileName,
  sleepTimerRemainingSec,
  onSetSleepTimer,
  initialTab = 'audio',
  lyricsSettings,
  onUpdateLyricsSettings,
  lyricsProviders,
  onClearLyricsCache,
  devOptions,
  onUpdateDevOptions,
  onBackupRestored,
  onImportSpotifyLibrary,
  onPlayTrack,
  onDownloadOffline,
  onAddTrackToQueue,
  onAddTracksToQueue,
  queueTracks,
  recentlyPlayed,
  defaultLanguage,
  defaultMood,
  offlineIds,
  isOnline = true,
  adaptiveQualityLabel,
  dspStatus = 'standby',
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTabId>(initialTab);
  const [nameDraft, setNameDraft] = useState(profileName);
  const [nameSaved, setNameSaved] = useState(false);
  const [cacheCleared, setCacheCleared] = useState(false);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
    }
  }, [open, initialTab]);

  if (!open) return null;

  const visualStyles: Array<{ id: VisualStyle; title: string; desc: string }> = [
    { id: 'liquid_glass', title: 'Liquid Glass', desc: 'Luminous frosted glass for all' },
    { id: 'neon_sync', title: 'Neon Color Glass', desc: 'Tinted neon specular glass' },
    { id: 'deep_oled', title: 'Deep OLED Glass', desc: 'Pure dark high-contrast glass' },
  ];

  const colorGrades: Array<{ id: ColorGradePreset; label: string; swatch: string }> = [
    {
      id: 'dynamic_sync',
      label: 'Song Color Sync',
      swatch: 'linear-gradient(135deg, #ff2a9d, #fbbf24, #2ecbff)',
    },
    {
      id: 'custom_color',
      label: 'Any Custom Color',
      swatch: `linear-gradient(135deg, ${customization.customColorHex}, ${customization.customSecondaryHex})`,
    },
    {
      id: 'cyber_magenta',
      label: 'Neon Magenta',
      swatch: 'linear-gradient(135deg, #ff2a9d, #b84dff, #2ecbff)',
    },
    {
      id: 'emerald_aurora',
      label: 'Emerald Aurora',
      swatch: 'linear-gradient(135deg, #10f5a8, #06b6d4, #38bdf8)',
    },
    {
      id: 'sunset_amber',
      label: 'Sunset Gold',
      swatch: 'linear-gradient(135deg, #ff5e3a, #ff2a85, #fbbf24)',
    },
    {
      id: 'royal_violet',
      label: 'Royal Violet',
      swatch: 'linear-gradient(135deg, #a855f7, #6366f1, #ec4899)',
    },
  ];

  const homeLayouts: Array<{ id: HomeLayoutStyle; title: string; desc: string }> = [
    { id: 'editorial_9_16', title: '9:16 Portrait Reels', desc: 'Big 9:16 artwork across Home' },
    { id: 'immersive', title: 'Immersive Cards', desc: 'Widescreen cards + Moods' },
    { id: 'compact_studio', title: 'Compact Studio', desc: 'High-density audiophile view' },
  ];

  const playerStyles: Array<{ id: PlayerArtStyle; title: string; desc: string }> = [
    { id: 'portrait_9_16', title: '9:16 Full-Bleed', desc: 'Edge-to-edge song canvas' },
    { id: 'circular_vinyl', title: 'Circular Vinyl', desc: 'Spinning disc & glow ring' },
  ];

  const qualities: Array<{ id: AudioQuality; title: string; sub: string }> = [
    { id: 'standard', title: 'Standard', sub: 'Data saver · 480p / balanced' },
    { id: 'high', title: 'High', sub: 'HD audio & 720p smooth' },
    { id: 'original', title: 'Original', sub: 'Peak Original · Highest HD' },
  ];

  const updateEqBand = (index: number, value: number) => {
    const nextBands: [number, number, number, number, number] = [...audioSettings.eqBands];
    nextBands[index] = value;
    onUpdateAudio({ ...audioSettings, eqBands: nextBands });
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-md p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="vishal-settings-title"
    >
      <div
        className="w-full sm:max-w-2xl glass-surface-strong rounded-t-[32px] sm:rounded-[30px] max-h-[89vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 pt-5 pb-4 border-b border-white/10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-pulse-gradient shadow-pulse-glow flex items-center justify-center shrink-0">
              <Sliders size={18} className="text-white" />
            </div>
            <div>
              <h2 id="vishal-settings-title" className="font-display text-lg font-bold text-white">
                Vishal Wave Studio Settings
              </h2>
              <p className="text-xs text-white/65">
                Live DSP Audio Engine, 5-Band EQ, Any-Color Picker &amp; Liquid Glass
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="w-10 h-10 rounded-full glass-button flex items-center justify-center text-white/80 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        {/* Mode Switch Tabs */}
        <div className="px-6 pt-4 pb-2 flex items-center gap-2 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setTab('audio')}
            className={`h-10 px-4 sm:px-5 rounded-full text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-all shrink-0 ${
              tab === 'audio'
                ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                : 'glass-button text-white/75 hover:text-white'
            }`}
          >
            <Headphones size={15} />
            Audio &amp; DSP
          </button>
          <button
            type="button"
            onClick={() => setTab('look')}
            className={`h-10 px-4 sm:px-5 rounded-full text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-all shrink-0 ${
              tab === 'look'
                ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                : 'glass-button text-white/75 hover:text-white'
            }`}
          >
            <Palette size={15} />
            Colors &amp; Glass
          </button>
          <button
            type="button"
            onClick={() => setTab('lyrics')}
            className={`h-10 px-4 sm:px-5 rounded-full text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-all shrink-0 ${
              tab === 'lyrics'
                ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                : 'glass-button text-white/75 hover:text-white'
            }`}
          >
            <Quote size={15} />
            Lyrics &amp; Sync
          </button>
          <button
            type="button"
            onClick={() => setTab('spotify')}
            className={`h-10 px-4 sm:px-5 rounded-full text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-all shrink-0 ${
              tab === 'spotify'
                ? 'bg-[#1DB954] text-black shadow-lg shadow-[#1DB954]/30'
                : 'glass-button text-white/80 hover:text-white'
            }`}
          >
            <Music2 size={15} />
            Spotify Sync
          </button>
          <button
            type="button"
            onClick={() => setTab('export')}
            className={`h-10 px-4 sm:px-5 rounded-full text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-all shrink-0 ${
              tab === 'export'
                ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                : 'glass-button text-cyan-200 hover:text-white'
            }`}
          >
            <Smartphone size={15} />
            Export &amp; APK
          </button>
          <button
            type="button"
            onClick={() => setTab('extensions')}
            className={`h-10 px-4 sm:px-5 rounded-full text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-all shrink-0 ${
              tab === 'extensions'
                ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                : 'glass-button text-white/75 hover:text-white'
            }`}
          >
            <Puzzle size={15} />
            Extensions &amp; APK
          </button>
          <button
            type="button"
            onClick={() => setTab('developer')}
            className={`h-10 px-4 sm:px-5 rounded-full text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-all shrink-0 ${
              tab === 'developer'
                ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                : 'glass-button text-white/75 hover:text-white'
            }`}
          >
            <Code2 size={15} />
            Developer &amp; Credits
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
          {tab === 'audio' && (
            <>
              {/* Live Audio DSP Edition Switch (immediately audible on ALL songs!) */}
              <div className="glass-surface rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <Waves size={17} style={{ color: 'var(--vw-tertiary)' }} />
                    Live Audio DSP Edition
                  </div>
                  <span
                    className={`text-[11px] font-medium px-2.5 py-0.5 rounded-full inline-flex items-center gap-1.5 border ${
                      dspStatus === 'active'
                        ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                        : dspStatus === 'suspended'
                          ? 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                          : dspStatus === 'iframe'
                            ? 'bg-cyan-500/15 border-cyan-400/35 text-cyan-200'
                            : 'bg-white/10 border-white/15 text-white/75'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        dspStatus === 'active'
                          ? 'bg-emerald-400'
                          : dspStatus === 'suspended'
                            ? 'bg-amber-400'
                            : dspStatus === 'iframe'
                              ? 'bg-cyan-400'
                              : 'bg-white/50'
                      }`}
                    />
                    {dspStatus === 'active'
                      ? 'Web Audio DSP Active'
                      : dspStatus === 'suspended'
                        ? 'Tap any effect to activate'
                        : dspStatus === 'iframe'
                          ? 'Video Mode · Switches on tap'
                          : 'Ready (Flat Studio)'}
                  </span>
                </div>
                <p className="text-xs text-white/60">
                  Switch any playing YT Music Topic song live into Normal Dolby, 3D Dolby Atmos, Deep Bass Boosted, Loudness+, 8D Orbit, or Slowed + Reverb.
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(
                    [
                      { id: 'original', label: 'Original' },
                      { id: 'normal_dolby', label: 'Normal Dolby' },
                      { id: 'dolby', label: '3D Atmos' },
                      { id: 'bass', label: 'Deep Bass+' },
                      { id: 'loudness', label: 'Loudness+' },
                      { id: '8d', label: '8D Orbit' },
                      { id: 'slowed', label: 'Slowed+Reverb' },
                    ] as const
                  ).map((mode) => {
                    const active =
                      mode.id === 'normal_dolby'
                        ? audioSettings.dolbyMode === 'normal'
                        : mode.id === 'dolby'
                          ? audioSettings.dolbyMode === 'atmos_3d'
                          : mode.id === 'bass'
                            ? audioSettings.bassBoostLevel > 0
                            : mode.id === 'loudness'
                              ? (audioSettings.loudnessLevel || 0) > 0
                              : mode.id === '8d'
                                ? audioSettings.effect8D
                                : mode.id === 'slowed'
                                  ? audioSettings.youtubeDspMix === 'slowed'
                                  : audioSettings.dolbyMode === 'off' &&
                                    audioSettings.bassBoostLevel === 0 &&
                                    (audioSettings.loudnessLevel || 0) === 0 &&
                                    !audioSettings.effect8D &&
                                    audioSettings.youtubeDspMix === 'original';
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => onSwitchLiveDspMix(mode.id)}
                        className={`h-10 rounded-full text-xs font-semibold transition-all ${
                          active
                            ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                            : 'bg-white/[0.08] text-white/80 hover:bg-white/[0.14]'
                        }`}
                      >
                        {mode.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Hi-Res Quality & Network-Adaptive Video */}
              <div className="glass-surface rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <Sparkles size={16} style={{ color: 'var(--vw-primary)' }} />
                    High-Res Streaming &amp; Adaptive Video
                  </div>
                  <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-cyan-500/20 border border-cyan-400/30 text-cyan-200">
                    {adaptiveQualityLabel || 'Adaptive HD'}
                  </span>
                </div>
                <p className="text-[11px] text-white/60">
                  Video automatically switches to 480p on slow networks, 720p on medium networks, and Highest HD (1080p+) on fast networks to prevent buffering.
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {qualities.map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => onUpdateAudio({ ...audioSettings, quality: q.id })}
                      className={`p-3 rounded-xl text-left border transition-all ${
                        audioSettings.quality === q.id
                          ? 'bg-white/[0.16] border-white/45'
                          : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.08]'
                      }`}
                    >
                      <p className="text-xs font-semibold text-white">{q.title}</p>
                      <p className="text-[11px] text-white/55 mt-0.5 leading-snug">{q.sub}</p>
                    </button>
                  ))}
                </div>
              </div>

              {/* 5-Band Graphic Equalizer + Bass Boost + Dolby Atmos + 8D Web Audio DSP */}
              <div className="glass-surface rounded-2xl p-4 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <AudioLines size={17} style={{ color: 'var(--vw-primary)' }} />
                    5-Band Studio Equalizer
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateAudio({ ...audioSettings, eqBands: [0, 0, 0, 0, 0] })
                    }
                    className="text-xs text-white/60 hover:text-white"
                  >
                    Reset Flat
                  </button>
                </div>

                <div className="grid grid-cols-5 gap-3">
                  {EQ_LABELS.map((freq, idx) => {
                    const val = audioSettings.eqBands[idx] ?? 0;
                    return (
                      <div key={freq} className="flex flex-col items-center gap-2">
                        <span className="text-[10px] font-mono tabular-nums text-white/75">
                          {val > 0 ? `+${val}` : val}dB
                        </span>
                        <input
                          type="range"
                          min={-8}
                          max={12}
                          step={1}
                          value={val}
                          onChange={(e) => updateEqBand(idx, Number(e.target.value))}
                          aria-label={`${freq} band`}
                          className="pulse-slider w-full"
                          style={{
                            background: `linear-gradient(90deg, var(--vw-primary), var(--vw-tertiary))`,
                          }}
                        />
                        <span className="text-[10px] text-white/55">{freq}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Normal Dolby + 3D Dolby Atmos + 8D Orbital Panner */}
              <div className="grid sm:grid-cols-2 gap-3.5">
                <div className="glass-surface rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-white">Dolby Sound Engine</p>
                      <p className="text-[11px] text-white/55">
                        {audioSettings.dolbyMode === 'normal'
                          ? 'Normal Dolby: warm clarity & loudness'
                          : audioSettings.dolbyMode === 'atmos_3d'
                            ? '3D Dolby Atmos: wide spatial hall'
                            : 'Choose Normal Dolby or 3D Atmos'}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'off', label: 'Off' },
                        { id: 'normal', label: 'Normal Dolby' },
                        { id: 'atmos_3d', label: '3D Atmos' },
                      ] as const
                    ).map((mode) => {
                      const active =
                        (audioSettings.dolbyMode || (audioSettings.dolbyAtmos ? 'atmos_3d' : 'off')) ===
                        mode.id;
                      return (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() =>
                            onUpdateAudio({
                              ...audioSettings,
                              dolbyMode: mode.id,
                              dolbyAtmos: mode.id !== 'off',
                              youtubeDspMix:
                                mode.id === 'normal'
                                  ? 'normal_dolby'
                                  : mode.id === 'atmos_3d'
                                    ? 'dolby'
                                    : audioSettings.youtubeDspMix === 'dolby' ||
                                        audioSettings.youtubeDspMix === 'normal_dolby'
                                      ? 'original'
                                      : audioSettings.youtubeDspMix,
                            })
                          }
                          className={`h-9 rounded-full text-[11px] font-semibold transition-all ${
                            active
                              ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                              : 'bg-white/[0.08] text-white/75 hover:text-white'
                          }`}
                        >
                          {mode.label}
                        </button>
                      );
                    })}
                  </div>
                  {audioSettings.dolbyMode === 'atmos_3d' && (
                    <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                      {(['studio', 'concert', 'club'] as const).map((stage) => (
                        <button
                          key={stage}
                          type="button"
                          onClick={() => onUpdateAudio({ ...audioSettings, spatialStage: stage })}
                          className={`h-8 rounded-full text-[11px] font-medium capitalize ${
                            audioSettings.spatialStage === stage
                              ? 'bg-white/25 text-white ring-1 ring-white/40'
                              : 'bg-white/[0.06] text-white/65 hover:text-white'
                          }`}
                        >
                          {stage}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="glass-surface rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-white">8D Headphone Orbit</p>
                      <p className="text-[11px] text-white/55">360° stereo auto-pan</p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={audioSettings.effect8D}
                      onClick={() =>
                        onUpdateAudio({ ...audioSettings, effect8D: !audioSettings.effect8D })
                      }
                      className={`w-11 h-6 rounded-full p-0.5 transition-all shrink-0 ${
                        audioSettings.effect8D ? 'bg-pulse-gradient' : 'bg-white/15'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                          audioSettings.effect8D ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                  {audioSettings.effect8D && (
                    <div className="grid grid-cols-3 gap-1.5">
                      {(['slow', 'medium', 'fast'] as const).map((spd) => (
                        <button
                          key={spd}
                          type="button"
                          onClick={() => onUpdateAudio({ ...audioSettings, effect8DSpeed: spd })}
                          className={`h-8 rounded-full text-[11px] font-medium capitalize ${
                            audioSettings.effect8DSpeed === spd
                              ? 'bg-pulse-gradient text-white'
                              : 'bg-white/[0.08] text-white/75'
                          }`}
                        >
                          {spd}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Deep Bass Boost + Loudness / Volume Enhancer */}
              <div className="glass-surface rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-white">
                      <Volume2 size={17} style={{ color: 'var(--vw-secondary)' }} />
                      Deep Bass Boosted (Tight &amp; Clear)
                    </div>
                    <p className="text-[10px] text-white/55 mt-0.5">
                      Phase-clean 68Hz sub + 112Hz kick punch · bass stays centered &amp; clear even in 3D Atmos
                    </p>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-white/75 shrink-0">
                    {audioSettings.bassBoostLevel === 0
                      ? 'Off'
                      : audioSettings.bassBoostLevel === 16
                        ? 'Xtreme Clean'
                        : audioSettings.bassBoostLevel === 12
                          ? 'Club Clean'
                          : audioSettings.bassBoostLevel === 8
                            ? 'Deep Clean'
                            : 'Soft'}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {[
                    { val: 0 as const, label: 'Off' },
                    { val: 4 as const, label: 'Soft' },
                    { val: 8 as const, label: 'Deep' },
                    { val: 12 as const, label: 'Club' },
                    { val: 16 as const, label: 'Xtreme' },
                  ].map((item) => (
                    <button
                      key={item.val}
                      type="button"
                      onClick={() =>
                        onUpdateAudio({
                          ...audioSettings,
                          bassBoostLevel: item.val,
                          youtubeDspMix:
                            item.val > 0
                              ? 'bass'
                              : audioSettings.youtubeDspMix === 'bass'
                                ? 'original'
                                : audioSettings.youtubeDspMix,
                        })
                      }
                      className={`h-9 rounded-full text-[11px] font-medium transition-all ${
                        audioSettings.bassBoostLevel === item.val
                          ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                          : 'bg-white/[0.07] text-white/75 hover:text-white'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="glass-surface rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-white">
                      <AudioLines size={17} style={{ color: 'var(--vw-tertiary)' }} />
                      Loudness / Volume Enhancer
                    </div>
                    <p className="text-[10px] text-white/55 mt-0.5">
                      Transparent mastering gain + peak limiter for louder, clear sound with zero distortion
                    </p>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-white/75 shrink-0">
                    {(audioSettings.loudnessLevel || 0) === 0
                      ? 'Off'
                      : `+${audioSettings.loudnessLevel} dB`}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {[
                    { val: 0 as const, label: 'Off' },
                    { val: 3 as const, label: 'Boost +3dB' },
                    { val: 6 as const, label: 'Loud +6dB' },
                    { val: 9 as const, label: 'Max +9dB' },
                  ].map((item) => (
                    <button
                      key={item.val}
                      type="button"
                      onClick={() =>
                        onUpdateAudio({
                          ...audioSettings,
                          loudnessLevel: item.val,
                          youtubeDspMix:
                            item.val > 0
                              ? 'loudness'
                              : audioSettings.youtubeDspMix === 'loudness'
                                ? 'original'
                                : audioSettings.youtubeDspMix,
                        })
                      }
                      className={`h-9 rounded-full text-xs font-medium transition-all ${
                        (audioSettings.loudnessLevel || 0) === item.val
                          ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                          : 'bg-white/[0.07] text-white/75 hover:text-white'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="glass-surface rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-white">
                      <Layers size={17} style={{ color: 'var(--vw-primary)' }} />
                      Dual-Deck Overlapping Crossfade
                    </div>
                    <p className="text-[10px] text-white/55 mt-0.5">
                      Preloads &amp; blends the next song live over the ending of the current song
                    </p>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-white/75">
                    {audioSettings.crossfadeSeconds === 0 ? 'Off' : `${audioSettings.crossfadeSeconds}s`}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-2">
                  {([0, 3, 5, 8, 12] as const).map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => onUpdateAudio({ ...audioSettings, crossfadeSeconds: sec })}
                      className={`h-9 rounded-full text-xs font-medium tabular-nums ${
                        audioSettings.crossfadeSeconds === sec
                          ? 'bg-pulse-gradient text-white'
                          : 'bg-white/[0.07] text-white/75 hover:text-white'
                      }`}
                    >
                      {sec === 0 ? 'Off' : `${sec}s`}
                    </button>
                  ))}
                </div>
              </div>

              {/* Smart Queue + Speed + Sleep Timer */}
              <div className="grid sm:grid-cols-2 gap-3.5">
                <div className="glass-surface rounded-2xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-white flex items-center gap-2">
                      <Radio size={15} style={{ color: 'var(--vw-tertiary)' }} />
                      Large Diverse Queue
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={audioSettings.autoMatchQueue}
                      onClick={() =>
                        onUpdateAudio({ ...audioSettings, autoMatchQueue: !audioSettings.autoMatchQueue })
                      }
                      className={`w-11 h-6 rounded-full p-0.5 ${
                        audioSettings.autoMatchQueue ? 'bg-pulse-gradient' : 'bg-white/15'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                          audioSettings.autoMatchQueue ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                  <p className="text-[11px] text-white/55">
                    Auto-adds 22+ different same-language &amp; same-mood songs without repeating the current song.
                  </p>
                </div>

                <div className="glass-surface rounded-2xl p-4 space-y-2.5">
                  <span className="text-sm font-semibold text-white flex items-center gap-2">
                    <Gauge size={15} style={{ color: 'var(--vw-primary)' }} />
                    Playback Speed
                  </span>
                  <div className="grid grid-cols-4 gap-1.5">
                    {([0.85, 1, 1.15, 1.25] as const).map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        onClick={() => onUpdateAudio({ ...audioSettings, playbackSpeed: spd })}
                        className={`h-9 rounded-full text-xs font-mono tabular-nums ${
                          audioSettings.playbackSpeed === spd
                            ? 'bg-pulse-gradient text-white'
                            : 'bg-white/[0.07] text-white/75'
                        }`}
                      >
                        {spd}x
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="glass-surface rounded-2xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-white flex items-center gap-2">
                    <Clock size={15} style={{ color: 'var(--vw-secondary)' }} />
                    Sleep Timer
                  </span>
                  <span className="text-xs font-mono tabular-nums text-white/70">
                    {sleepTimerRemainingSec !== null ? formatCountdown(sleepTimerRemainingSec) : 'Off'}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-2">
                  {[0, 15, 30, 45, 60].map((min) => (
                    <button
                      key={min}
                      type="button"
                      onClick={() => onSetSleepTimer(min)}
                      className={`h-9 rounded-full text-xs font-medium tabular-nums ${
                        (min === 0 && sleepTimerRemainingSec === null) ||
                        (min > 0 && sleepTimerRemainingSec !== null && Math.ceil(sleepTimerRemainingSec / 60) === min)
                          ? 'bg-pulse-gradient text-white'
                          : 'bg-white/[0.07] text-white/75'
                      }`}
                    >
                      {min === 0 ? 'Off' : `${min}m`}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {tab === 'look' && (
            <>
              {/* CHANGE SCREEN LOOK TO ANY COLOR */}
              <div className="glass-surface rounded-2xl p-4 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <Palette size={17} style={{ color: 'var(--vw-primary)' }} />
                    Screen Color &amp; Dynamic Song Sync
                  </div>
                  <span className="text-xs text-white/60">Pick ANY color</span>
                </div>

                {/* Preset Color Grades */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {colorGrades.map((grade) => (
                    <button
                      key={grade.id}
                      type="button"
                      onClick={() =>
                        onUpdateCustomization({ ...customization, colorGrade: grade.id })
                      }
                      className={`flex items-center gap-2.5 p-2.5 rounded-2xl border text-left transition-all ${
                        customization.colorGrade === grade.id
                          ? 'bg-white/[0.16] border-white/50'
                          : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.08]'
                      }`}
                    >
                      <span
                        className="w-7 h-7 rounded-full shrink-0 ring-1 ring-white/30"
                        style={{ background: grade.swatch }}
                      />
                      <span className="text-xs font-semibold text-white truncate">{grade.label}</span>
                    </button>
                  ))}
                </div>

                {/* Any-Color Custom Hex Pickers + Swatches */}
                <div className="pt-3 border-t border-white/10 space-y-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-2.5 glass-button px-3.5 py-2 rounded-full cursor-pointer">
                      <input
                        type="color"
                        value={customization.customColorHex}
                        onChange={(e) =>
                          onUpdateCustomization({
                            ...customization,
                            colorGrade: 'custom_color',
                            customColorHex: e.target.value,
                          })
                        }
                        className="w-6 h-6 rounded-full border-0 bg-transparent cursor-pointer"
                      />
                      <span className="text-xs font-semibold text-white">Primary Color</span>
                    </label>

                    <label className="flex items-center gap-2.5 glass-button px-3.5 py-2 rounded-full cursor-pointer">
                      <input
                        type="color"
                        value={customization.customSecondaryHex}
                        onChange={(e) =>
                          onUpdateCustomization({
                            ...customization,
                            colorGrade: 'custom_color',
                            customSecondaryHex: e.target.value,
                          })
                        }
                        className="w-6 h-6 rounded-full border-0 bg-transparent cursor-pointer"
                      />
                      <span className="text-xs font-semibold text-white">Glow Accent</span>
                    </label>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {ANY_COLOR_SWATCHES.map((sw) => (
                      <button
                        key={sw.name}
                        type="button"
                        title={sw.name}
                        onClick={() =>
                          onUpdateCustomization({
                            ...customization,
                            colorGrade: 'custom_color',
                            customColorHex: sw.primary,
                            customSecondaryHex: sw.secondary,
                          })
                        }
                        className="w-8 h-8 rounded-full ring-2 ring-white/25 hover:scale-110 transition-transform"
                        style={{
                          background: `linear-gradient(135deg, ${sw.primary}, ${sw.secondary})`,
                        }}
                      />
                    ))}
                  </div>
                </div>
              </div>

              {/* Liquid Glass Surface Material & Frost Intensity */}
              <div className="glass-surface rounded-2xl p-4 space-y-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-white flex items-center gap-2">
                    <Sparkles size={16} style={{ color: 'var(--vw-tertiary)' }} />
                    Liquid Glass Surface Style
                  </span>
                  <span className="text-xs font-mono tabular-nums text-white/65">
                    Blur {customization.glassBlurPx}px
                  </span>
                </div>

                <div className="grid sm:grid-cols-3 gap-2.5">
                  {visualStyles.map((style) => (
                    <button
                      key={style.id}
                      type="button"
                      onClick={() =>
                        onUpdateCustomization({ ...customization, visualStyle: style.id })
                      }
                      className={`p-3 rounded-2xl text-left border transition-all ${
                        customization.visualStyle === style.id
                          ? 'bg-white/[0.16] border-white/50'
                          : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.08]'
                      }`}
                    >
                      <p className="text-xs font-semibold text-white">{style.title}</p>
                      <p className="text-[11px] text-white/60 mt-0.5">{style.desc}</p>
                    </button>
                  ))}
                </div>

                <div className="space-y-1.5 pt-1">
                  <span className="text-xs text-white/65">Liquid Glass Frost Strength</span>
                  <input
                    type="range"
                    min={6}
                    max={22}
                    value={Math.min(22, Math.max(6, customization.glassBlurPx))}
                    onChange={(e) =>
                      onUpdateCustomization({
                        ...customization,
                        glassBlurPx: Number(e.target.value),
                      })
                    }
                    className="pulse-slider w-full"
                    style={{
                      background: `linear-gradient(90deg, var(--vw-primary), var(--vw-tertiary))`,
                    }}
                  />
                </div>
              </div>

              {/* Home Screen Look */}
              <div className="glass-surface rounded-2xl p-4 space-y-3">
                <span className="text-sm font-semibold text-white flex items-center gap-2">
                  <LayoutGrid size={16} style={{ color: 'var(--vw-secondary)' }} />
                  Home Screen Look
                </span>
                <div className="grid sm:grid-cols-3 gap-2.5">
                  {homeLayouts.map((layout) => (
                    <button
                      key={layout.id}
                      type="button"
                      onClick={() =>
                        onUpdateCustomization({ ...customization, homeLayout: layout.id })
                      }
                      className={`p-3 rounded-2xl text-left border transition-all ${
                        customization.homeLayout === layout.id
                          ? 'bg-white/[0.16] border-white/50'
                          : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.08]'
                      }`}
                    >
                      <p className="text-xs font-semibold text-white">{layout.title}</p>
                      <p className="text-[11px] text-white/60 mt-0.5">{layout.desc}</p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Player Style + Animations + Display Name */}
              <div className="grid sm:grid-cols-2 gap-3.5">
                <div className="glass-surface rounded-2xl p-4 space-y-3">
                  <span className="text-sm font-semibold text-white flex items-center gap-2">
                    <Disc3 size={16} style={{ color: 'var(--vw-tertiary)' }} />
                    Player Canvas
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {playerStyles.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          onUpdateCustomization({ ...customization, playerArtStyle: p.id })
                        }
                        className={`p-3 rounded-xl text-left border transition-all ${
                          customization.playerArtStyle === p.id
                            ? 'bg-white/[0.16] border-white/50'
                            : 'bg-white/[0.04] border-white/10'
                        }`}
                      >
                        <p className="text-xs font-semibold text-white">{p.title}</p>
                        <p className="text-[10px] text-white/55 mt-0.5">{p.desc}</p>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="glass-surface rounded-2xl p-4 flex flex-col justify-between gap-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-white">Motion Animations</p>
                      <p className="text-[11px] text-white/55">Smooth transitions &amp; zoom</p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={customization.animationsEnabled}
                      onClick={() =>
                        onUpdateCustomization({
                          ...customization,
                          animationsEnabled: !customization.animationsEnabled,
                        })
                      }
                      className={`w-11 h-6 rounded-full p-0.5 ${
                        customization.animationsEnabled ? 'bg-pulse-gradient' : 'bg-white/15'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                          customization.animationsEnabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-white/10">
                    <input
                      type="text"
                      value={nameDraft}
                      onChange={(e) => setNameDraft(e.target.value)}
                      maxLength={28}
                      placeholder="Your name"
                      aria-label="Listener display name"
                      className="flex-1 h-9 px-3 rounded-full bg-white/[0.08] border border-white/15 text-xs text-white focus:outline-none focus:border-white/45"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateProfileName(nameDraft);
                        setNameSaved(true);
                        window.setTimeout(() => setNameSaved(false), 1500);
                      }}
                      className="h-9 px-3.5 rounded-full bg-pulse-gradient text-xs font-semibold text-white inline-flex items-center gap-1"
                    >
                      {nameSaved ? <Check size={13} /> : null}
                      {nameSaved ? 'Saved' : 'Save'}
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}

          {tab === 'lyrics' && (
            <>
              {/* Default Lyrics Mode & Smart Fallback */}
              <div className="glass-surface rounded-2xl p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-white flex items-center gap-2">
                    <Quote size={16} style={{ color: 'var(--vw-primary)' }} />
                    Lyrics Presentation &amp; Vocal Sync
                  </span>
                  <span className="text-[11px] text-white/60">15-Provider Engine</span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {(
                    [
                      {
                        id: 'kinetic_3d',
                        title: '3D Kinetic Typography',
                        desc: 'Bold black-canvas 3D vocal animation',
                      },
                      {
                        id: 'synced_lines',
                        title: 'Synced Karaoke Sheet',
                        desc: 'Scrollable tap-to-seek lines',
                      },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() =>
                        onUpdateLyricsSettings({ ...lyricsSettings, displayMode: m.id })
                      }
                      className={`p-3 rounded-2xl text-left border transition-all ${
                        lyricsSettings.displayMode === m.id
                          ? 'bg-white/[0.16] border-white/50'
                          : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.08]'
                      }`}
                    >
                      <p className="text-xs font-semibold text-white">{m.title}</p>
                      <p className="text-[11px] text-white/55 mt-0.5">{m.desc}</p>
                    </button>
                  ))}
                </div>

                <div className="grid sm:grid-cols-2 gap-3 pt-1">
                  <div className="flex items-center justify-between gap-3 bg-white/[0.04] border border-white/10 rounded-xl p-3">
                    <div>
                      <p className="text-xs font-semibold text-white">Smart Auto-Fallback</p>
                      <p className="text-[10px] text-white/55">
                        Auto-try next available source if missing
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={lyricsSettings.autoFallback}
                      onClick={() =>
                        onUpdateLyricsSettings({
                          ...lyricsSettings,
                          autoFallback: !lyricsSettings.autoFallback,
                        })
                      }
                      className={`w-11 h-6 rounded-full p-0.5 shrink-0 ${
                        lyricsSettings.autoFallback ? 'bg-pulse-gradient' : 'bg-white/15'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                          lyricsSettings.autoFallback ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-3 bg-white/[0.04] border border-white/10 rounded-xl p-3">
                    <div>
                      <p className="text-xs font-semibold text-white">Vocal Forced Alignment</p>
                      <p className="text-[10px] text-white/55">
                        Phonetic + audio onset word timing for LRC
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={lyricsSettings.enableForcedAlignment}
                      onClick={() =>
                        onUpdateLyricsSettings({
                          ...lyricsSettings,
                          enableForcedAlignment: !lyricsSettings.enableForcedAlignment,
                        })
                      }
                      className={`w-11 h-6 rounded-full p-0.5 shrink-0 ${
                        lyricsSettings.enableForcedAlignment ? 'bg-pulse-gradient' : 'bg-white/15'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                          lyricsSettings.enableForcedAlignment ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>

              {/* Vocal Timing Offset Calibration */}
              <div className="glass-surface rounded-2xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-white">
                    Vocal Sync Offset (Bluetooth / Audio Calibration)
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono tabular-nums text-white/80">
                      {lyricsSettings.syncOffsetMs >= 0 ? '+' : ''}
                      {lyricsSettings.syncOffsetMs} ms
                    </span>
                    {lyricsSettings.syncOffsetMs !== 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateLyricsSettings({ ...lyricsSettings, syncOffsetMs: 0 })
                        }
                        className="text-[11px] text-white/65 hover:text-white underline"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="range"
                  min={-1500}
                  max={1500}
                  step={50}
                  value={lyricsSettings.syncOffsetMs}
                  onChange={(e) =>
                    onUpdateLyricsSettings({
                      ...lyricsSettings,
                      syncOffsetMs: Number(e.target.value),
                    })
                  }
                  aria-label="Vocal sync timing offset in milliseconds"
                  className="pulse-slider w-full"
                  style={{
                    background: `linear-gradient(90deg, var(--vw-primary), var(--vw-tertiary))`,
                  }}
                />
                <div className="flex justify-between text-[10px] text-white/45">
                  <span>-1.5s (Later)</span>
                  <span>0ms Exact</span>
                  <span>+1.5s (Earlier)</span>
                </div>
              </div>

              {/* 3D Kinetic Typography Customization */}
              <div className="glass-surface rounded-2xl p-4 space-y-3.5">
                <span className="text-sm font-semibold text-white flex items-center gap-2">
                  <Sparkles size={16} style={{ color: 'var(--vw-tertiary)' }} />
                  3D Kinetic Typography Style
                </span>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {(
                    [
                      { id: 'neon_video', label: 'Neon Video' },
                      { id: 'rgb_chromatic', label: 'RGB Neon' },
                      { id: 'cyber_vivid', label: 'Cyber Vivid' },
                      { id: 'high_contrast', label: 'High Contrast' },
                      { id: 'song_sync', label: 'Song Sync' },
                    ] as Array<{ id: KineticColorTheme; label: string }>
                  ).map((theme) => (
                    <button
                      key={theme.id}
                      type="button"
                      onClick={() =>
                        onUpdateLyricsSettings({
                          ...lyricsSettings,
                          kineticColorTheme: theme.id,
                        })
                      }
                      className={`h-9 rounded-full text-xs font-semibold transition-all ${
                        lyricsSettings.kineticColorTheme === theme.id
                          ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                          : 'bg-white/[0.07] text-white/75 hover:text-white'
                      }`}
                    >
                      {theme.label}
                    </button>
                  ))}
                </div>

                {/* RGB Split & Neon Text Glow Effects */}
                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <span className="text-xs text-white/65">RGB Chromatic Split</span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'off', label: 'Off' },
                          { id: 'subtle', label: 'Subtle' },
                          { id: 'intense', label: 'Intense RGB' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            onUpdateLyricsSettings({ ...lyricsSettings, rgbEffect: opt.id })
                          }
                          className={`h-8 rounded-full text-[11px] font-medium ${
                            (lyricsSettings.rgbEffect ?? 'subtle') === opt.id
                              ? 'bg-pulse-gradient text-white'
                              : 'bg-white/[0.08] text-white/75'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="text-xs text-white/65">Neon Text Glow</span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'off', label: 'Clean' },
                          { id: 'soft', label: 'Soft Neon' },
                          { id: 'max', label: 'Max Neon' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            onUpdateLyricsSettings({ ...lyricsSettings, neonGlow: opt.id })
                          }
                          className={`h-8 rounded-full text-[11px] font-medium ${
                            (lyricsSettings.neonGlow ?? 'soft') === opt.id
                              ? 'bg-pulse-gradient text-white'
                              : 'bg-white/[0.08] text-white/75'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="grid sm:grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <span className="text-xs text-white/65">3D Camera Motion</span>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: 'smooth', label: 'Smooth' },
                          { id: 'whip_90', label: 'Whip' },
                          { id: 'extreme', label: '90° Pro' },
                        ] as const
                      ).map((cm) => (
                        <button
                          key={cm.id}
                          type="button"
                          onClick={() =>
                            onUpdateLyricsSettings({ ...lyricsSettings, cameraMode: cm.id })
                          }
                          className={`h-8 rounded-full text-[10px] font-medium ${
                            (lyricsSettings.cameraMode ?? 'whip_90') === cm.id
                              ? 'bg-pulse-gradient text-white'
                              : 'bg-white/[0.08] text-white/75'
                          }`}
                        >
                          {cm.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="text-xs text-white/65">3D Depth Intensity</span>
                    <div className="grid grid-cols-3 gap-1">
                      {(['subtle', 'cinematic', 'extreme'] as const).map((lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() =>
                            onUpdateLyricsSettings({ ...lyricsSettings, kineticIntensity: lvl })
                          }
                          className={`h-8 rounded-full text-[10px] font-medium capitalize ${
                            lyricsSettings.kineticIntensity === lvl
                              ? 'bg-pulse-gradient text-white'
                              : 'bg-white/[0.08] text-white/75'
                          }`}
                        >
                          {lvl}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="text-xs text-white/65">Typography Size</span>
                    <div className="grid grid-cols-3 gap-1">
                      {(['normal', 'large', 'huge'] as const).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() =>
                            onUpdateLyricsSettings({ ...lyricsSettings, fontScale: sz })
                          }
                          className={`h-8 rounded-full text-[10px] font-medium capitalize ${
                            lyricsSettings.fontScale === sz
                              ? 'bg-pulse-gradient text-white'
                              : 'bg-white/[0.08] text-white/75'
                          }`}
                        >
                          {sz}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Background Album Art Blur Slider */}
                <div className="space-y-1.5 bg-white/[0.04] border border-white/10 rounded-xl p-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">Lyrics Background Blur</span>
                    <span className="font-mono tabular-nums text-white/75">
                      {lyricsSettings.bgBlurPx ?? 10}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={28}
                    step={1}
                    value={lyricsSettings.bgBlurPx ?? 10}
                    onChange={(e) =>
                      onUpdateLyricsSettings({
                        ...lyricsSettings,
                        bgBlurPx: Number(e.target.value),
                      })
                    }
                    aria-label="Lyrics background blur amount"
                    className="pulse-slider w-full"
                    style={{
                      background: `linear-gradient(90deg, var(--vw-primary), var(--vw-tertiary))`,
                    }}
                  />
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="flex items-center justify-between gap-2 bg-white/[0.04] border border-white/10 rounded-xl p-3">
                    <div>
                      <p className="text-xs font-semibold text-white">Kinetic Motion Blur</p>
                      <p className="text-[10px] text-white/55">Smooth blur on fast word hits</p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={lyricsSettings.motionBlurEnabled}
                      onClick={() =>
                        onUpdateLyricsSettings({
                          ...lyricsSettings,
                          motionBlurEnabled: !lyricsSettings.motionBlurEnabled,
                        })
                      }
                      className={`w-11 h-6 rounded-full p-0.5 shrink-0 ${
                        lyricsSettings.motionBlurEnabled ? 'bg-pulse-gradient' : 'bg-white/15'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                          lyricsSettings.motionBlurEnabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 bg-white/[0.04] border border-white/10 rounded-xl p-3">
                    <div>
                      <p className="text-xs font-semibold text-white">Show Provider Status Bar</p>
                      <p className="text-[10px] text-white/55">Active source &amp; sync accuracy</p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={lyricsSettings.showStatusBadge}
                      onClick={() =>
                        onUpdateLyricsSettings({
                          ...lyricsSettings,
                          showStatusBadge: !lyricsSettings.showStatusBadge,
                        })
                      }
                      className={`w-11 h-6 rounded-full p-0.5 shrink-0 ${
                        lyricsSettings.showStatusBadge ? 'bg-pulse-gradient' : 'bg-white/15'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                          lyricsSettings.showStatusBadge ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>

              {/* 15 Modular Lyrics Providers Priority & Status Matrix */}
              <div className="glass-surface rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-white">
                      Preferred Lyrics Provider (15 Sources)
                    </p>
                    <p className="text-[11px] text-white/55">
                      Green = live accessible · Red = requires server token/endpoint
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClearLyricsCache();
                      setCacheCleared(true);
                      window.setTimeout(() => setCacheCleared(false), 1800);
                    }}
                    className="h-8 px-3 rounded-full glass-button text-[11px] font-semibold text-white inline-flex items-center gap-1.5 shrink-0"
                  >
                    {cacheCleared ? <Check size={12} /> : <RefreshCw size={12} />}
                    {cacheCleared ? 'Cache Cleared' : 'Clear Cache'}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onUpdateLyricsSettings({ ...lyricsSettings, preferredProvider: 'auto' })
                  }
                  className={`w-full p-3 rounded-xl border text-left flex items-center justify-between transition-all ${
                    lyricsSettings.preferredProvider === 'auto'
                      ? 'bg-white/[0.16] border-white/50'
                      : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.08]'
                  }`}
                >
                  <div>
                    <p className="text-xs font-semibold text-white">
                      Auto Smart Priority (Recommended)
                    </p>
                    <p className="text-[11px] text-white/55">
                      Prioritizes verified Word Sync (Apple Music, BetterLyrics, Kugou KRC, NetEase) then LRCLIB &amp; YouTube
                    </p>
                  </div>
                  {lyricsSettings.preferredProvider === 'auto' && (
                    <Check size={15} className="text-white shrink-0" />
                  )}
                </button>

                <div className="grid sm:grid-cols-2 gap-2">
                  {[...lyricsProviders]
                    .sort((a, b) => Number(b.available) - Number(a.available))
                    .map((prov) => {
                    const selected = lyricsSettings.preferredProvider === prov.id;
                    return (
                      <button
                        key={prov.id}
                        type="button"
                        onClick={() =>
                          onUpdateLyricsSettings({
                            ...lyricsSettings,
                            preferredProvider: prov.id as LyricsProviderId,
                          })
                        }
                        className={`p-2.5 rounded-xl border text-left transition-all ${
                          selected
                            ? 'bg-white/[0.16] border-white/50'
                            : 'bg-white/[0.03] border-white/10 hover:bg-white/[0.07]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white inline-flex items-center gap-1.5 truncate">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                prov.available ? 'bg-emerald-400' : 'bg-rose-400/80'
                              }`}
                            />
                            {prov.name}
                          </span>
                          <span
                            className={`text-[9px] px-1.5 py-0.5 rounded-full shrink-0 ${
                              !prov.available
                                ? 'bg-rose-500/20 text-rose-200'
                                : prov.supportsWordSync
                                  ? 'bg-emerald-500/20 text-emerald-200'
                                  : prov.supportsLineSync
                                    ? 'bg-cyan-500/20 text-cyan-200'
                                    : 'bg-amber-500/20 text-amber-200'
                            }`}
                          >
                            {!prov.available
                              ? 'Unavailable'
                              : prov.supportsWordSync
                                ? 'Word Sync'
                                : prov.supportsLineSync
                                  ? 'Line Sync'
                                  : 'Plain'}
                          </span>
                        </div>
                        <p className="text-[10px] text-white/50 truncate mt-1">
                          {prov.statusNote}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {tab === 'spotify' && (
            <SpotifySyncTab
              onImportSyncedLibrary={onImportSpotifyLibrary}
              onPlayTrack={onPlayTrack}
              onDownloadOffline={onDownloadOffline}
              offlineIds={offlineIds}
              isOnline={isOnline}
            />
          )}

          {tab === 'export' && (
            <ExportApkPanel onBackupRestored={onBackupRestored} />
          )}

          {tab === 'extensions' && (
            <ExtensionsAndPublishTab
              onPlayTrack={onPlayTrack}
              onDownloadOffline={onDownloadOffline}
              onAddTrackToQueue={onAddTrackToQueue}
              onAddTracksToQueue={onAddTracksToQueue}
              queueTracks={queueTracks}
              recentlyPlayed={recentlyPlayed}
              defaultLanguage={defaultLanguage}
              defaultMood={defaultMood}
              offlineIds={offlineIds}
            />
          )}

          {tab === 'developer' && (
            <DeveloperOptionsTab
              devOptions={devOptions}
              onUpdateDevOptions={onUpdateDevOptions}
              audioSettings={audioSettings}
              onUpdateAudio={onUpdateAudio}
              onBackupRestored={onBackupRestored}
              onClearLyricsCache={onClearLyricsCache}
            />
          )}
        </div>
      </div>
    </div>
  );
}
