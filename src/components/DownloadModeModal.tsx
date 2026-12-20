import { Check, Disc3, Download, Headphones, Loader2, Radio, Waves, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { AudioQuality, DownloadSoundProfile, Track } from '../types/music';
import { ArtworkImage } from './ArtworkImage';

interface DownloadModeModalProps {
  track: Track | null;
  defaultProfile: DownloadSoundProfile;
  defaultQuality?: AudioQuality;
  isAlreadySaved: boolean;
  isBusy: boolean;
  statusMessage?: string | null;
  onClose: () => void;
  onConfirmDownload: (options: {
    track: Track;
    profile: DownloadSoundProfile;
    quality: AudioQuality;
    saveToDevice: boolean;
  }) => void;
}

const PROFILE_OPTIONS: Array<{
  id: DownloadSoundProfile;
  title: string;
  subtitle: string;
  badge: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}> = [
  {
    id: 'normal',
    title: 'Normal',
    subtitle: 'Clean full-length studio AAC master',
    badge: 'Original Mix',
    icon: Disc3,
  },
  {
    id: 'normal_dolby',
    title: 'Normal Dolby',
    subtitle: 'Warm studio loudness, vocal clarity & crisp air',
    badge: 'Dolby EQ',
    icon: Headphones,
  },
  {
    id: 'bass',
    title: 'Bass Boosted',
    subtitle: 'Deep 68Hz sub-bass & 125Hz chest punch rendered offline',
    badge: 'Offline EQ',
    icon: Waves,
  },
  {
    id: 'dolby',
    title: '3D Dolby Atmos',
    subtitle: 'Wide spatial hall convolver & 3D vocal air rendered offline',
    badge: '3D Spatial',
    icon: Headphones,
  },
  {
    id: '8d',
    title: '8D Spatial',
    subtitle: '360° orbital headphone panning baked directly into file',
    badge: '360° Motion',
    icon: Radio,
  },
];

const QUALITY_OPTIONS: Array<{ id: AudioQuality; label: string; sub: string }> = [
  { id: 'standard', label: 'Standard', sub: '24kHz compact' },
  { id: 'high', label: 'High', sub: '44.1kHz HD' },
  { id: 'original', label: 'Original', sub: 'Source / 48kHz' },
];

export function DownloadModeModal({
  track,
  defaultProfile,
  defaultQuality = 'original',
  isAlreadySaved,
  isBusy,
  statusMessage,
  onClose,
  onConfirmDownload,
}: DownloadModeModalProps) {
  const [selectedProfile, setSelectedProfile] = useState<DownloadSoundProfile>(defaultProfile);
  const [selectedQuality, setSelectedQuality] = useState<AudioQuality>(defaultQuality);
  const [saveToDevice, setSaveToDevice] = useState<boolean>(true);

  useEffect(() => {
    setSelectedProfile(defaultProfile);
  }, [defaultProfile, track?.id]);

  useEffect(() => {
    setSelectedQuality(defaultQuality);
  }, [defaultQuality, track?.id]);

  if (!track) return null;

  const fallbackCover =
    track.videoId && !track.isLocalFile
      ? `https://i.ytimg.com/vi/${encodeURIComponent(track.originalVideoId || track.videoId)}/hqdefault.jpg`
      : undefined;

  return (
    <div
      className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center p-3 sm:p-4"
      onClick={() => !isBusy && onClose()}
    >
      <div
        className="w-full max-w-md rounded-[28px] glass-surface-strong border border-white/20 p-5 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 rounded-2xl overflow-hidden shrink-0 ring-1 ring-white/20">
              <ArtworkImage
                src={track.highResThumbnail || track.thumbnail}
                fallbackSrc={fallbackCover}
                alt={track.title}
                className="w-full h-full"
                iconSize={20}
              />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-cyan-300">
                Download Audio &amp; Offline EQ
              </p>
              <h3 className="text-base font-bold text-white truncate">{track.title}</h3>
              <p className="text-xs text-white/65 truncate">{track.artist}</p>
            </div>
          </div>

          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            aria-label="Close download options"
            className="w-9 h-9 rounded-full glass-button flex items-center justify-center text-white/75 hover:text-white disabled:opacity-40"
          >
            <X size={16} />
          </button>
        </div>

        {/* Download Quality Selector (Standard / High / Original) */}
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-white/65">
            Download Quality
          </p>
          <div className="grid grid-cols-3 gap-2">
            {QUALITY_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={isBusy}
                onClick={() => setSelectedQuality(opt.id)}
                className={`p-2 rounded-xl border text-center transition-all ${
                  selectedQuality === opt.id
                    ? 'bg-white/[0.16] border-[#2ecbff]/70 text-white'
                    : 'bg-white/[0.04] border-white/10 text-white/70 hover:bg-white/[0.08]'
                }`}
              >
                <p className="text-xs font-semibold">{opt.label}</p>
                <p className="text-[10px] text-white/55">{opt.sub}</p>
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          {PROFILE_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = selectedProfile === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={isBusy}
                onClick={() => setSelectedProfile(opt.id)}
                className={`w-full text-left rounded-2xl p-3 border transition-all flex items-center gap-3 ${
                  active
                    ? 'bg-white/[0.14] border-[#2ecbff]/70 shadow-pulse-glow'
                    : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.08]'
                }`}
              >
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    active ? 'bg-pulse-gradient text-white' : 'bg-white/10 text-white/75'
                  }`}
                >
                  <Icon size={18} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-white">{opt.title}</span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white/10 text-cyan-200 shrink-0">
                      {opt.badge}
                    </span>
                  </div>
                  <p className="text-[11px] text-white/65 mt-0.5 leading-snug">{opt.subtitle}</p>
                </div>
                {active && <Check size={16} className="text-cyan-300 shrink-0" />}
              </button>
            );
          })}
        </div>

        <label className="flex items-center justify-between gap-3 rounded-2xl bg-white/[0.05] border border-white/10 px-3.5 py-2.5 cursor-pointer">
          <div>
            <p className="text-xs font-semibold text-white">Save copy to device Downloads</p>
            <p className="text-[11px] text-white/60">
              Exports the audio file directly in addition to Offline Vault
            </p>
          </div>
          <input
            type="checkbox"
            checked={saveToDevice}
            disabled={isBusy}
            onChange={(e) => setSaveToDevice(e.target.checked)}
            className="w-4 h-4 accent-[#2ecbff] rounded cursor-pointer"
          />
        </label>

        {statusMessage && (
          <p className="text-xs text-cyan-200 flex items-center gap-2 px-1">
            <Loader2 size={14} className="animate-spin shrink-0" />
            <span>{statusMessage}</span>
          </p>
        )}

        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="h-11 px-4 rounded-full glass-button text-xs font-semibold text-white/80 hover:text-white disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() =>
              onConfirmDownload({
                track,
                profile: selectedProfile,
                quality: selectedQuality,
                saveToDevice,
              })
            }
            className="flex-1 h-11 rounded-full bg-pulse-gradient text-white text-sm font-semibold shadow-pulse-glow hover:brightness-110 active:scale-[0.99] transition-all inline-flex items-center justify-center gap-2 disabled:opacity-55"
          >
            {isBusy ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
            <span>
              {isBusy
                ? 'Preparing...'
                : isAlreadySaved
                  ? `Download (${PROFILE_OPTIONS.find((o) => o.id === selectedProfile)?.title})`
                  : `Download (${PROFILE_OPTIONS.find((o) => o.id === selectedProfile)?.title})`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
