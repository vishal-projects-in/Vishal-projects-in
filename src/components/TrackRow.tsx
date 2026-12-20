import {
  CheckCircle2,
  Download,
  Heart,
  ListEnd,
  ListPlus,
  ListStart,
  Loader2,
  MoreVertical,
  Pause,
  Play,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { DOWNLOAD_DISABLED_TOOLTIP, isTrackDownloadable, Track } from '../types/music';
import { ArtworkImage } from './ArtworkImage';

interface TrackRowProps {
  track: Track;
  isCurrent: boolean;
  isPlaying: boolean;
  isLiked: boolean;
  isOfflineSaved: boolean;
  isDownloading: boolean;
  onPlay: () => void;
  onToggleLike: () => void;
  onDownloadOffline: () => void;
  onAddToPlaylist: () => void;
  onPlayNext?: () => void;
  onAddToQueue?: () => void;
  extraAction?: React.ReactNode;
}

export const TrackRow = React.memo(function TrackRow({
  track,
  isCurrent,
  isPlaying,
  isLiked,
  isOfflineSaved,
  isDownloading,
  onPlay,
  onToggleLike,
  onDownloadOffline,
  onAddToPlaylist,
  onPlayNext,
  onAddToQueue,
  extraAction,
}: TrackRowProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [menuOpen]);

  const thumbSrc = track.thumbnail || track.highResThumbnail;
  const fallbackSrc =
    track.videoId && !track.isLocalFile
      ? `https://i.ytimg.com/vi/${encodeURIComponent(track.originalVideoId || track.videoId)}/hqdefault.jpg`
      : undefined;

  const canDownload = isTrackDownloadable(track);
  const downloadTitle = !canDownload
    ? DOWNLOAD_DISABLED_TOOLTIP
    : isOfflineSaved
      ? 'Download / Render offline EQ copy'
      : 'Download audio';

  const hasQueueActions = Boolean(onPlayNext || onAddToQueue);

  return (
    <div
      className={`group relative flex items-center gap-3 px-3 py-2.5 rounded-[24px] transition-colors ${
        isCurrent
          ? 'bg-white/[0.13] border border-[#ff2a9d]/45'
          : 'glass-card-fast hover:bg-white/[0.09]'
      } ${menuOpen ? 'z-30' : ''}`}
    >
      <button
        type="button"
        onClick={onPlay}
        className="flex items-center gap-3 flex-1 min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2ecbff] rounded-2xl"
        aria-label={`${isCurrent && isPlaying ? 'Pause' : 'Play'} ${track.title} by ${track.artist}`}
      >
        <div className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0 ring-1 ring-white/15">
          <ArtworkImage
            src={thumbSrc}
            fallbackSrc={fallbackSrc}
            alt={track.title}
            className="w-full h-full"
            iconSize={20}
          />
          <div
            className={`absolute inset-0 flex items-center justify-center transition-opacity duration-150 ${
              isCurrent
                ? 'bg-black/45 opacity-100'
                : 'bg-black/50 opacity-0 group-hover:opacity-100'
            }`}
          >
            {isCurrent && isPlaying ? (
              <Pause size={18} className="text-white fill-white" />
            ) : (
              <Play size={18} className="text-white fill-white ml-0.5" />
            )}
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <p
            className={`text-[15px] font-semibold truncate leading-snug ${
              isCurrent ? 'text-[#ff7bc6]' : 'text-white'
            }`}
          >
            {track.title}
          </p>
          <div className="flex items-center gap-1.5 text-xs text-white/60 mt-0.5 min-w-0">
            <span className="truncate">{track.artist}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums shrink-0">{track.durationLabel}</span>
            {track.isTopicAudio && (
              <>
                <span aria-hidden="true" className="hidden sm:inline">·</span>
                <span className="hidden sm:inline text-white/75 shrink-0">Topic Audio</span>
              </>
            )}
            {isOfflineSaved && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#2ecbff] shrink-0">Offline</span>
              </>
            )}
          </div>
        </div>
      </button>

      <div className="flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          onClick={canDownload ? onDownloadOffline : undefined}
          disabled={isDownloading || !canDownload}
          title={downloadTitle}
          aria-label={downloadTitle}
          className={`min-w-[38px] min-h-[38px] rounded-full flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2ecbff] disabled:opacity-35 disabled:cursor-not-allowed ${
            isOfflineSaved && canDownload
              ? 'text-[#2ecbff] hover:bg-white/10'
              : 'text-white/70 hover:text-white hover:bg-white/10'
          }`}
        >
          {isDownloading ? (
            <Loader2 size={17} className="animate-spin text-[#ff2a9d]" />
          ) : isOfflineSaved && canDownload ? (
            <CheckCircle2 size={17} />
          ) : (
            <Download size={17} />
          )}
        </button>

        {hasQueueActions ? (
          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              title="Play Next, Queue & More"
              aria-label={`More options for ${track.title}`}
              aria-expanded={menuOpen}
              className="min-w-[38px] min-h-[38px] rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2ecbff]"
            >
              <MoreVertical size={17} />
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full mt-1.5 w-48 rounded-2xl bg-[#121628]/95 backdrop-blur-xl border border-white/20 shadow-2xl p-1.5 z-50 space-y-0.5"
              >
                {onPlayNext && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onPlayNext();
                    }}
                    className="w-full h-9 px-3 rounded-xl flex items-center gap-2.5 text-xs font-medium text-white hover:bg-white/12 transition-colors text-left"
                  >
                    <ListStart size={15} className="text-[#2ecbff] shrink-0" />
                    <span>Play Next</span>
                  </button>
                )}

                {onAddToQueue && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onAddToQueue();
                    }}
                    className="w-full h-9 px-3 rounded-xl flex items-center gap-2.5 text-xs font-medium text-white hover:bg-white/12 transition-colors text-left"
                  >
                    <ListEnd size={15} className="text-[#ff7bc6] shrink-0" />
                    <span>Add to Queue</span>
                  </button>
                )}

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onAddToPlaylist();
                  }}
                  className="w-full h-9 px-3 rounded-xl flex items-center gap-2.5 text-xs font-medium text-white hover:bg-white/12 transition-colors text-left"
                >
                  <ListPlus size={15} className="text-emerald-300 shrink-0" />
                  <span>Add to Playlist</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={isDownloading || !canDownload}
                  onClick={() => {
                    setMenuOpen(false);
                    if (canDownload) onDownloadOffline();
                  }}
                  className="w-full h-9 px-3 rounded-xl flex items-center gap-2.5 text-xs font-medium text-white hover:bg-white/12 transition-colors text-left disabled:opacity-40"
                >
                  <Download size={15} className="text-cyan-300 shrink-0" />
                  <span>{isOfflineSaved ? 'Re-Download / EQ Copy' : 'Download Song'}</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={onAddToPlaylist}
            title="Add to playlist"
            aria-label={`Add ${track.title} to a playlist`}
            className="min-w-[38px] min-h-[38px] rounded-full flex items-center justify-center text-white/65 hover:text-white hover:bg-white/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2ecbff]"
          >
            <ListPlus size={17} />
          </button>
        )}

        {extraAction}

        <button
          type="button"
          onClick={onToggleLike}
          title={isLiked ? 'Remove from liked songs' : 'Like song'}
          aria-label={isLiked ? `Remove ${track.title} from liked songs` : `Like ${track.title}`}
          className="min-w-[42px] min-h-[42px] rounded-full flex items-center justify-center bg-white/[0.06] border border-white/[0.1] hover:bg-white/[0.12] transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff2a9d]"
        >
          <Heart
            size={17}
            className={isLiked ? 'text-[#ff4b5c] fill-[#ff4b5c]' : 'text-white/75'}
          />
        </button>
      </div>
    </div>
  );
});
