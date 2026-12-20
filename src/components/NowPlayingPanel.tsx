import {
  AudioLines,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Heart,
  ListMusic,
  ListPlus,
  Loader2,
  Maximize2,
  Minimize2,
  MoreVertical,
  Pause,
  Play,
  Quote,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Tv,
  Volume2,
  VolumeX,
} from 'lucide-react';
import React, { useState } from 'react';
import { PlaybackSourceMode, RepeatMode } from '../hooks/useMusicEngine';
import {
  AppCustomizationSettings,
  AudioEngineSettings,
  DOWNLOAD_DISABLED_TOOLTIP,
  isTrackDownloadable,
  Track,
  YouTubeDspMixMode,
} from '../types/music';
import { ArtworkImage } from './ArtworkImage';
import { MarqueeTitle } from './MarqueeTitle';

interface NowPlayingPanelProps {
  track: Track | null;
  queueLabel: string;
  queueCount: number;
  coverOverride: string | null;
  isPlaying: boolean;
  isBuffering: boolean;
  isCrossfading: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  audioSettings: AudioEngineSettings;
  customization: AppCustomizationSettings;
  playbackMode: PlaybackSourceMode;
  dspStatus?: 'active' | 'suspended' | 'standby' | 'iframe';
  isLiked: boolean;
  isOfflineSaved: boolean;
  isDownloading: boolean;
  playerNotice: string | null;
  videoMode: boolean;
  videoFit: 'fill' | 'fit';
  fullScreenVideo: boolean;
  adaptiveQualityLabel?: string;
  isModal?: boolean;
  onClose?: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (seconds: number) => void;
  onVolumeChange: (val: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleLike: () => void;
  onDownloadOffline: () => void;
  onAddToPlaylist: () => void;
  onOpenSettings: () => void;
  onOpenQueue: () => void;
  onToggleVideoMode: (next: boolean) => void;
  onToggleVideoFit: () => void;
  onToggleFullScreenVideo: () => void;
  onSwitchLiveDspMix: (mode: YouTubeDspMixMode) => void;
  lyricsAvailable?: boolean;
  showSpectrumVisualizer?: boolean;
  onOpenLyrics: () => void;
  onOpenLyricsSettings: () => void;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export const NowPlayingPanel = React.memo(function NowPlayingPanel({
  track,
  queueLabel,
  queueCount,
  coverOverride,
  isPlaying,
  isBuffering,
  isCrossfading,
  currentTime,
  duration,
  volume,
  isMuted,
  shuffle,
  repeat,
  audioSettings,
  customization,
  playbackMode,
  dspStatus = 'standby',
  isLiked,
  isOfflineSaved,
  isDownloading,
  playerNotice,
  videoMode,
  videoFit,
  fullScreenVideo,
  adaptiveQualityLabel,
  isModal = false,
  onClose,
  onTogglePlay,
  onNext,
  onPrev,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onToggleLike,
  onDownloadOffline,
  onAddToPlaylist,
  onOpenSettings,
  onOpenQueue,
  onToggleVideoMode,
  onToggleVideoFit,
  onToggleFullScreenVideo,
  onSwitchLiveDspMix,
  lyricsAvailable = false,
  showSpectrumVisualizer = true,
  onOpenLyrics,
  onOpenLyricsSettings,
}: NowPlayingPanelProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [quickDspOpen, setQuickDspOpen] = useState(false);

  const safeDuration = Math.max(duration || track?.durationSeconds || 1, 1);
  const progressPct = Math.min(100, Math.max(0, (currentTime / safeDuration) * 100));
  const effectiveVolume = isMuted ? 0 : volume;

  // Direct high-res YouTube Music album art (loads instantaneously with zero black box!)
  const hdCover = coverOverride || track?.highResThumbnail || track?.thumbnail;
  const fallbackCover =
    track?.videoId && !track.isLocalFile
      ? `https://i.ytimg.com/vi/${encodeURIComponent(track.originalVideoId || track.videoId)}/hqdefault.jpg`
      : undefined;

  const isPortraitCanvas = customization.playerArtStyle === 'portrait_9_16';
  const canShowVideo = Boolean(
    track && !track.isLocalFile && (playbackMode === 'youtube' || playbackMode === 'native_stream')
  );
  const activeVideoView = videoMode && canShowVideo;

  const activeDspParts = [
    audioSettings.dolbyMode === 'atmos_3d' || audioSettings.youtubeDspMix === 'dolby'
      ? '3D Atmos'
      : audioSettings.dolbyMode === 'normal' || audioSettings.youtubeDspMix === 'normal_dolby'
        ? 'Normal Dolby'
        : null,
    audioSettings.bassBoostLevel > 0 || audioSettings.youtubeDspMix === 'bass'
      ? `Deep Bass +${audioSettings.bassBoostLevel || 12}`
      : null,
    (audioSettings.loudnessLevel || 0) > 0 || audioSettings.youtubeDspMix === 'loudness'
      ? `Loud +${audioSettings.loudnessLevel || 6}dB`
      : null,
    audioSettings.effect8D || audioSettings.youtubeDspMix === '8d' ? '8D' : null,
    audioSettings.youtubeDspMix === 'slowed' ? 'Slowed+Reverb' : null,
  ].filter(Boolean);

  const dspChipLabel =
    activeDspParts.length > 0
      ? activeDspParts.slice(0, 2).join(' · ')
      : playbackMode === 'offline_blob'
        ? 'Offline Audio'
        : playbackMode === 'native_stream'
          ? 'Studio AAC'
          : 'Audio · Hi-Res';

  return (
    <div
      className={`relative flex flex-col justify-between h-full overflow-hidden select-none ${
        !activeVideoView ? 'vw-player-liquid-shell' : ''
      } ${
        fullScreenVideo ? 'min-h-screen w-full max-w-2xl mx-auto' : 'min-h-screen w-full'
      }`}
    >
      {/* FULL-BLEED 9:16 LIQUID GLASS SONG CANVAS (zero solid black, zero shine-hang behind dock!) */}
      {isPortraitCanvas && !activeVideoView && (
        <div className="absolute inset-0 z-0 overflow-hidden">
          {track ? (
            <ArtworkImage
              src={hdCover}
              fallbackSrc={fallbackCover}
              alt={`${track.title} 9:16 portrait canvas`}
              eager
              className="w-full h-full object-cover object-center scale-[1.03]"
              iconSize={64}
            />
          ) : (
            <div className="w-full h-full pulse-ambient-bg" />
          )}

          {/* Luminous chromatic glass mist + static specular sheen (0ms per frame — never stalls dock!) */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'linear-gradient(155deg, rgba(255,255,255,0.16) 0%, color-mix(in srgb, var(--vw-primary) 20%, rgba(25,22,48,0.28)) 22%, rgba(255,255,255,0.03) 44%, color-mix(in srgb, var(--vw-secondary) 28%, rgba(26,28,58,0.46)) 74%, color-mix(in srgb, var(--vw-tertiary) 24%, rgba(20,24,48,0.68)) 100%)',
            }}
          />
        </div>
      )}

      {/* Luminous liquid-glass aurora behind Circular Vinyl mode (pure radial gradients — zero blur-3xl stall!) */}
      {!isPortraitCanvas && !activeVideoView && (
        <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none">
          {track && (
            <ArtworkImage
              src={hdCover}
              fallbackSrc={fallbackCover}
              alt=""
              className="w-full h-full object-cover scale-110 opacity-35"
            />
          )}
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(65% 50% at 85% 15%, var(--vw-glow) 0%, transparent 72%), radial-gradient(65% 50% at 15% 85%, var(--vw-glow-secondary) 0%, transparent 72%)',
            }}
          />
        </div>
      )}

      {/* Subtle legibility mist over full-screen zoomed 9:16 HD Video */}
      {activeVideoView && (
        <div className="absolute inset-0 z-10 pointer-events-none bg-gradient-to-b from-black/45 via-transparent via-55% to-black/65" />
      )}

      {/* TOP BAR matching attached screenshot */}
      <div className="relative z-20 px-5 pt-5 pb-2 flex items-center justify-between gap-3">
        {isModal && onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Minimize player"
            className="w-11 h-11 rounded-full glass-button flex items-center justify-center text-white hover:bg-white/20 transition-colors"
          >
            <ChevronDown size={21} />
          </button>
        ) : fullScreenVideo ? (
          <button
            type="button"
            onClick={onToggleFullScreenVideo}
            aria-label="Exit full-screen video"
            className="w-11 h-11 rounded-full glass-button flex items-center justify-center text-white hover:bg-white/20 transition-colors"
          >
            <Minimize2 size={18} />
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenQueue}
            aria-label="Open queue"
            className="w-11 h-11 rounded-full glass-button flex items-center justify-center text-white/90 hover:text-white hover:bg-white/20 transition-colors relative"
          >
            <ListMusic size={18} />
            {queueCount > 1 && (
              <span className="absolute -bottom-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-pulse-gradient text-[9px] font-bold text-white flex items-center justify-center tabular-nums">
                {queueCount}
              </span>
            )}
          </button>
        )}

        <div className="text-center min-w-0 flex-1">
          <p className="text-[11px] font-bold tracking-[0.2em] text-white uppercase drop-shadow">
            Now Playing
          </p>
          <p className="text-xs text-white/80 truncate mt-0.5 drop-shadow">{queueLabel}</p>
        </div>

        <div className="flex items-center gap-1.5 relative">
          {activeVideoView && !fullScreenVideo && (
            <button
              type="button"
              onClick={onToggleFullScreenVideo}
              title="Expand Full-Screen Zoom Video"
              aria-label="Expand full-screen zoomed video"
              className="w-11 h-11 rounded-full glass-button flex items-center justify-center text-white hover:bg-white/20 transition-colors"
            >
              <Maximize2 size={17} />
            </button>
          )}

          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label="Player options"
            aria-expanded={menuOpen}
            className="w-11 h-11 rounded-full glass-button flex items-center justify-center text-white hover:bg-white/20 transition-colors"
          >
            <MoreVertical size={18} />
          </button>

          {menuOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} />
              <div className="absolute right-0 top-12 w-56 rounded-2xl glass-surface-strong p-2 shadow-2xl z-40 space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    onOpenSettings();
                    setMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-white hover:bg-white/10"
                >
                  <Sliders size={14} />
                  DSP, Equalizer &amp; Colors
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onOpenLyrics();
                    setMenuOpen(false);
                  }}
                  disabled={!track}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-white hover:bg-white/10 disabled:opacity-40"
                >
                  <Quote size={14} />
                  3D Kinetic Sync Lyrics
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onOpenLyricsSettings();
                    setMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-white hover:bg-white/10"
                >
                  <AudioLines size={14} />
                  Lyrics Providers &amp; Sync Settings
                </button>

                {activeVideoView && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onToggleVideoFit();
                        setMenuOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-medium text-white hover:bg-white/10"
                    >
                      <span className="flex items-center gap-2">
                        <Tv size={14} />
                        Zoom Mode
                      </span>
                      <span className="text-white/65">
                        {videoFit === 'fill' ? 'Full Zoom' : 'Original 16:9'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onToggleFullScreenVideo();
                        setMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-white hover:bg-white/10"
                    >
                      {fullScreenVideo ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                      {fullScreenVideo ? 'Exit Full Screen' : 'Full Screen Video'}
                    </button>
                  </>
                )}

                {track && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onAddToPlaylist();
                        setMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-white hover:bg-white/10"
                    >
                      <ListPlus size={14} />
                      Add to Playlist
                    </button>
                    {(() => {
                      const canDownload = isTrackDownloadable(track);
                      const downloadTip = !canDownload
                        ? DOWNLOAD_DISABLED_TOOLTIP
                        : isOfflineSaved
                          ? 'Download / Render Offline EQ'
                          : 'Download Audio (Normal / Bass / Dolby)';
                      return (
                        <button
                          type="button"
                          onClick={() => {
                            if (!canDownload) return;
                            onDownloadOffline();
                            setMenuOpen(false);
                          }}
                          disabled={isDownloading || !canDownload}
                          title={downloadTip}
                          className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-white hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          {isOfflineSaved && canDownload ? (
                            <CheckCircle2 size={14} className="text-[#2ecbff]" />
                          ) : (
                            <Download size={14} />
                          )}
                          {isOfflineSaved
                            ? 'Download / Offline EQ'
                            : 'Download Audio'}
                        </button>
                      );
                    })()}
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* MIDDLE SHOWCASE SPACE (Shows full 9:16 portrait or Circular Vinyl) */}
      <div className="relative z-20 flex-1 flex flex-col items-center justify-center px-5 min-h-[210px]">
        {!isPortraitCanvas && !activeVideoView && (
          <div className="relative my-4">
            <div
              className={`absolute -inset-6 rounded-full blur-2xl pointer-events-none ${
                isPlaying && audioSettings.bassBoostLevel > 0 && customization.animationsEnabled
                  ? 'animate-bass-pulse'
                  : isPlaying
                    ? 'opacity-65'
                    : 'opacity-30'
              }`}
              style={{
                background:
                  'radial-gradient(circle, var(--vw-glow) 0%, var(--vw-glow-secondary) 70%, transparent 100%)',
              }}
            />
            <div className="relative w-52 h-52 sm:w-56 sm:h-56 rounded-full p-1.5 bg-pulse-gradient shadow-2xl">
              <div className="w-full h-full rounded-full overflow-hidden bg-[#131122] relative">
                <ArtworkImage
                  src={hdCover}
                  fallbackSrc={fallbackCover}
                  alt={track ? `${track.title} album art` : 'Select a song'}
                  eager
                  className={`w-full h-full ${
                    isPlaying && customization.animationsEnabled ? 'animate-vinyl-spin' : ''
                  }`}
                  iconSize={48}
                />
              </div>
            </div>
          </div>
        )}

        {isBuffering && (
          <div className="w-14 h-14 rounded-full glass-surface-strong flex items-center justify-center">
            <Loader2 size={26} className="text-white animate-spin" />
          </div>
        )}
      </div>

      {/* BOTTOM LUMINOUS LIQUID GLASS CONTROL DOCK */}
      <div className="relative z-20 px-3.5 pb-4">
        <div className="vw-player-glass-dock rounded-[30px] px-4 py-4 space-y-3.5 relative overflow-hidden">
          {/* GPU-composited reactive audio spectrum bars (transform: scaleY — zero layout lag!) */}
          {showSpectrumVisualizer && track && (
            <div className="flex items-end justify-center gap-1.5 h-4 pointer-events-none opacity-85">
              {Array.from({ length: 12 }).map((_, idx) => (
                <span
                  key={idx}
                  className={`w-1 rounded-full bg-pulse-gradient ${
                    isPlaying && customization.animationsEnabled
                      ? 'vw-wave-bar vw-wave-bar-fast'
                      : 'h-1.5 opacity-40'
                  }`}
                  style={{
                    animationDelay: `${(idx % 6) * 95}ms`,
                  }}
                />
              ))}
            </div>
          )}

          <div className="flex items-center justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <MarqueeTitle
                as="h3"
                text={track ? track.title : 'Vishal Wave'}
                animate={Boolean(track)}
                isPlaying={isPlaying}
                pauseOnTap={true}
                className="font-display text-xl sm:text-2xl font-bold text-white leading-tight drop-shadow-sm"
              />
              <p className="text-xs sm:text-sm text-white/85 truncate mt-0.5">
                {track ? track.artist : 'Choose a Language Mood or search any song'}
              </p>
              {playerNotice && (
                <p className="text-xs text-[#ffd166] mt-1 leading-snug">{playerNotice}</p>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {(() => {
                const canDownload = isTrackDownloadable(track);
                const downloadTip =
                  track && !canDownload
                    ? DOWNLOAD_DISABLED_TOOLTIP
                    : isOfflineSaved
                      ? 'Download / Offline EQ'
                      : 'Download Audio (Normal / Bass / Dolby)';
                return (
                  <button
                    type="button"
                    onClick={canDownload ? onDownloadOffline : undefined}
                    disabled={!track || isDownloading || !canDownload}
                    aria-label={downloadTip}
                    title={downloadTip}
                    className="w-10 h-10 rounded-full glass-button flex items-center justify-center text-white hover:bg-white/25 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {isDownloading ? (
                      <Loader2 size={16} className="animate-spin text-cyan-300" />
                    ) : isOfflineSaved && canDownload ? (
                      <CheckCircle2 size={17} className="text-emerald-300" />
                    ) : (
                      <Download size={17} />
                    )}
                  </button>
                );
              })()}

              <button
                type="button"
                onClick={onToggleLike}
                disabled={!track}
                aria-label={isLiked ? 'Unlike song' : 'Like song'}
                className="w-10 h-10 rounded-full glass-button flex items-center justify-center hover:bg-white/25 active:scale-95 transition-all disabled:opacity-40"
              >
                <Heart
                  size={18}
                  className={isLiked ? 'text-[#ff3b6b] fill-[#ff3b6b]' : 'text-white'}
                />
              </button>

              <button
                type="button"
                onClick={onOpenLyrics}
                disabled={!track}
                aria-label="Open 3D vocal-synced lyrics"
                title="Switch to 3D Kinetic & Synced Lyrics"
                className="relative w-10 h-10 rounded-full glass-button flex items-center justify-center text-white hover:bg-white/25 active:scale-95 transition-all disabled:opacity-40"
              >
                <Quote size={17} className="fill-white/90" />
                {lyricsAvailable && (
                  <span
                    className="absolute top-2 right-2 w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]"
                    aria-hidden="true"
                  />
                )}
              </button>
            </div>
          </div>

        {/* Sleek Orb Progress Scrubber */}
        <div className="space-y-1.5">
          <input
            type="range"
            min={0}
            max={Math.floor(safeDuration)}
            value={Math.floor(Math.min(currentTime, safeDuration))}
            onChange={(e) => onSeek(Number(e.target.value))}
            disabled={!track}
            aria-label="Seek track position"
            className="pulse-slider w-full h-1.5 rounded-full"
            style={{
              background: `linear-gradient(90deg, var(--vw-primary) 0%, var(--vw-tertiary) ${progressPct}%, rgba(255,255,255,0.28) ${progressPct}%)`,
            }}
          />
          <div className="flex items-center justify-between text-xs font-mono tabular-nums text-white/80">
            <span>{formatTime(currentTime)}</span>
            {isCrossfading && (
              <span className="text-[11px] font-sans text-white/90">Crossfading…</span>
            )}
            <span>{track ? formatTime(safeDuration) : '--:--'}</span>
          </div>
        </div>

        {/* Centered Audio DSP + Dedicated Lyrics Switch Chips */}
        <div className="flex flex-col items-center gap-2">
          <div className="flex items-center justify-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setQuickDspOpen((v) => !v)}
              className="h-8 px-4 rounded-full glass-button inline-flex items-center gap-1.5 text-xs font-medium text-white/95 hover:bg-white/20 transition-all"
            >
              <AudioLines size={13} style={{ color: 'var(--vw-tertiary)' }} />
              <span>{dspChipLabel}</span>
              <ChevronRight
                size={13}
                className={`transition-transform ${quickDspOpen ? 'rotate-90' : ''}`}
              />
            </button>

            <button
              type="button"
              onClick={onOpenLyrics}
              disabled={!track}
              className="h-8 px-4 rounded-full glass-button inline-flex items-center gap-1.5 text-xs font-medium text-white/95 hover:bg-white/20 transition-all disabled:opacity-40"
            >
              <Quote size={12} style={{ color: 'var(--vw-primary)' }} />
              <span>Lyrics</span>
              {lyricsAvailable && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
              )}
            </button>

            {activeVideoView && adaptiveQualityLabel && (
              <span
                className="h-8 px-3 rounded-full bg-black/55 border border-white/20 inline-flex items-center gap-1.5 text-[11px] font-semibold text-cyan-200"
                title="Automatically adapts between 480p on slow networks, 720p on medium, and Highest HD on fast networks"
              >
                <Tv size={11} />
                {adaptiveQualityLabel}
              </span>
            )}
          </div>

          {/* Instant Live Workable DSP Strip (Topic Original · Bass+ · 8D · Dolby 3D · Slowed · Volume) */}
          {quickDspOpen && (
            <div className="w-full glass-surface-strong rounded-2xl p-3 space-y-2.5">
              <div className="flex items-center justify-between text-[11px] text-white/70 gap-2">
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      dspStatus === 'active'
                        ? 'bg-emerald-400 shadow-[0_0_6px_#34d399]'
                        : dspStatus === 'suspended'
                          ? 'bg-amber-400'
                          : dspStatus === 'iframe'
                            ? 'bg-cyan-400'
                            : 'bg-white/40'
                    }`}
                  />
                  <span className="truncate">
                    {dspStatus === 'active'
                      ? 'Live DSP Active'
                      : dspStatus === 'suspended'
                        ? 'DSP Ready · Tap to activate'
                        : dspStatus === 'iframe'
                          ? 'Video Mode · Tap effect for DSP'
                          : 'Studio Audio DSP'}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="text-white font-semibold hover:underline shrink-0"
                >
                  EQ &amp; Settings →
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'original', label: 'Original' },
                    { id: 'normal_dolby', label: 'Normal Dolby' },
                    { id: 'dolby', label: '3D Atmos' },
                    { id: 'bass', label: audioSettings.bassBoostLevel > 0 ? `Bass +${audioSettings.bassBoostLevel}` : 'Deep Bass+' },
                    { id: 'loudness', label: (audioSettings.loudnessLevel || 0) > 0 ? `Loud +${audioSettings.loudnessLevel}dB` : 'Loudness+' },
                    { id: '8d', label: '8D Orbit' },
                  ] as const
                ).map((m) => {
                  const active =
                    m.id === 'normal_dolby'
                      ? audioSettings.dolbyMode === 'normal'
                      : m.id === 'dolby'
                        ? audioSettings.dolbyMode === 'atmos_3d'
                        : m.id === 'bass'
                          ? audioSettings.bassBoostLevel > 0
                          : m.id === 'loudness'
                            ? (audioSettings.loudnessLevel || 0) > 0
                            : m.id === '8d'
                              ? audioSettings.effect8D
                              : audioSettings.dolbyMode === 'off' &&
                                audioSettings.bassBoostLevel === 0 &&
                                (audioSettings.loudnessLevel || 0) === 0 &&
                                !audioSettings.effect8D &&
                                audioSettings.youtubeDspMix === 'original';
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onSwitchLiveDspMix(m.id)}
                      className={`h-8 rounded-full text-[11px] font-semibold transition-all ${
                        active
                          ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                          : 'bg-white/[0.08] text-white/80 hover:bg-white/[0.15]'
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => onSwitchLiveDspMix('slowed')}
                className={`w-full h-7 rounded-full text-[10px] font-semibold transition-all ${
                  audioSettings.youtubeDspMix === 'slowed'
                    ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                    : 'bg-white/[0.06] text-white/70 hover:text-white hover:bg-white/[0.12]'
                }`}
              >
                Slowed + Reverb Mix
              </button>

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={onToggleMute}
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                  className="text-white/80 hover:text-white"
                >
                  {isMuted || volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={effectiveVolume}
                  onChange={(e) => onVolumeChange(Number(e.target.value))}
                  aria-label="Volume"
                  className="pulse-slider flex-1 h-1 rounded-full"
                  style={{
                    background: `linear-gradient(90deg, var(--vw-primary) 0%, var(--vw-tertiary) ${effectiveVolume}%, rgba(255,255,255,0.25) ${effectiveVolume}%)`,
                  }}
                />
                <span className="text-[10px] font-mono tabular-nums text-white/65 w-7 text-right">
                  {effectiveVolume}%
                </span>
              </div>
            </div>
          )}
        </div>

        {/* MAIN TRANSPORT ROW */}
        <div className="flex items-center justify-center gap-4">
          <button
            type="button"
            onClick={onPrev}
            disabled={!track}
            aria-label="Previous song"
            className="w-14 h-14 rounded-full glass-surface-strong flex items-center justify-center text-white hover:bg-white/20 active:scale-95 disabled:opacity-40 transition-all"
          >
            <SkipBack size={22} className="fill-white" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            disabled={!track}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="flex-1 max-w-[200px] h-14 rounded-full glass-surface-strong hover:bg-white/20 active:scale-[0.98] disabled:opacity-45 flex items-center justify-center gap-2.5 text-white font-display font-semibold text-base transition-all border border-white/25"
          >
            {isBuffering ? (
              <Loader2 size={21} className="animate-spin" />
            ) : isPlaying ? (
              <>
                <Pause size={20} className="fill-white" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play size={20} className="fill-white ml-0.5" />
                <span>Play</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onNext}
            disabled={!track}
            aria-label="Next song"
            className="w-14 h-14 rounded-full glass-surface-strong flex items-center justify-center text-white hover:bg-white/20 active:scale-95 disabled:opacity-40 transition-all"
          >
            <SkipForward size={22} className="fill-white" />
          </button>
        </div>

        {/* BOTTOM 3-SECTION LIQUID GLASS DOCK */}
        <div className="grid grid-cols-3 gap-2.5 pt-1">
          <button
            type="button"
            onClick={onToggleShuffle}
            aria-label={shuffle ? 'Disable shuffle' : 'Enable shuffle'}
            className={`h-12 rounded-2xl glass-surface-strong flex items-center justify-center transition-all ${
              shuffle
                ? 'bg-pulse-gradient text-white shadow-pulse-glow border-transparent'
                : 'text-white/85 hover:bg-white/15'
            }`}
          >
            <Shuffle size={18} />
          </button>

          <div className="h-12 rounded-2xl glass-surface-strong p-1 grid grid-cols-2 items-center">
            <button
              type="button"
              onClick={() => onToggleVideoMode(false)}
              aria-label="Topic Studio Audio mode"
              title="YouTube Music Topic Audio"
              className={`h-full rounded-xl flex items-center justify-center gap-1 text-[10px] font-semibold transition-all ${
                !activeVideoView
                  ? 'bg-pulse-gradient text-white shadow-sm'
                  : 'text-white/75 hover:text-white'
              }`}
            >
              <Volume2 size={13} />
              <span>YT Topic</span>
            </button>

            <button
              type="button"
              disabled={!canShowVideo}
              onClick={() => onToggleVideoMode(true)}
              aria-label="Official HD Music Video mode"
              title="Official HD Music Video"
              className={`h-full rounded-xl flex items-center justify-center gap-1 text-[10px] font-semibold transition-all disabled:opacity-35 ${
                activeVideoView
                  ? 'bg-pulse-gradient text-white shadow-sm'
                  : 'text-white/75 hover:text-white'
              }`}
            >
              <Tv size={14} />
              <span>Video</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onCycleRepeat}
            aria-label={`Repeat mode: ${repeat}`}
            className={`h-12 rounded-2xl glass-surface-strong flex items-center justify-center transition-all ${
              repeat !== 'off'
                ? 'bg-pulse-gradient text-white shadow-pulse-glow border-transparent'
                : 'text-white/85 hover:bg-white/15'
            }`}
          >
            {repeat === 'one' ? <Repeat1 size={18} /> : <Repeat size={18} />}
          </button>
        </div>
        </div>
      </div>
    </div>
  );
});
