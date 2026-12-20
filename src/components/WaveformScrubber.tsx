import React, { useMemo, useRef } from 'react';

interface WaveformScrubberProps {
  trackId: string;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  onSeek: (seconds: number) => void;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function WaveformScrubber({
  trackId,
  currentTime,
  duration,
  isPlaying,
  onSeek,
}: WaveformScrubberProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const safeDuration = Math.max(duration, 1);
  const progress = Math.min(Math.max(currentTime / safeDuration, 0), 1);

  const bars = useMemo(() => {
    let seed = 0;
    for (let i = 0; i < trackId.length; i++) {
      seed = (seed * 31 + trackId.charCodeAt(i)) % 9973;
    }
    const count = 42;
    const heights: number[] = [];
    for (let i = 0; i < count; i++) {
      const wave = Math.sin(i * 0.45 + seed * 0.1) * 0.35 + Math.cos(i * 1.15 + seed) * 0.3;
      const envelope = Math.sin((i / (count - 1)) * Math.PI);
      const raw = 0.22 + Math.abs(wave) * 0.65 * (0.55 + envelope * 0.45);
      heights.push(Math.min(1, Math.max(0.18, raw)));
    }
    return heights;
  }, [trackId]);

  const seekFromClientX = (clientX: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1);
    onSeek(ratio * safeDuration);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    seekFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.buttons !== 1) return;
    seekFromClientX(e.clientX);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      onSeek(Math.min(safeDuration, currentTime + 5));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onSeek(Math.max(0, currentTime - 5));
    }
  };

  return (
    <div className="flex items-center gap-3 w-full select-none">
      <span className="font-mono text-[11px] text-white/85 tabular-nums shrink-0 w-10 text-left">
        {formatTime(currentTime)}
      </span>

      <div
        ref={containerRef}
        role="slider"
        tabIndex={0}
        aria-label="Seek track position"
        aria-valuemin={0}
        aria-valuemax={Math.floor(safeDuration)}
        aria-valuenow={Math.floor(currentTime)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onKeyDown={handleKeyDown}
        className="relative flex-1 h-11 flex items-center justify-between gap-[2.5px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 rounded-lg px-0.5"
      >
        {bars.map((height, idx) => {
          const barPosition = (idx + 0.5) / bars.length;
          const isPlayed = barPosition <= progress;
          const pct = Math.round(height * 100);
          const colorVar =
            barPosition < 0.38
              ? 'var(--vw-primary)'
              : barPosition < 0.72
                ? 'var(--vw-secondary)'
                : 'var(--vw-tertiary)';

          return (
            <div
              key={idx}
              className="flex-1 rounded-full transition-transform duration-150"
              style={{
                height: `${pct}%`,
                backgroundColor: isPlayed ? colorVar : 'rgba(255, 255, 255, 0.34)',
                transform:
                  isPlaying && Math.abs(barPosition - progress) < 0.06
                    ? 'scaleY(1.14)'
                    : 'scaleY(1)',
              }}
            />
          );
        })}
      </div>

      <span className="font-mono text-[11px] text-white/65 tabular-nums shrink-0 w-10 text-right">
        {formatTime(duration)}
      </span>
    </div>
  );
}
