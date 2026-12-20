import React from 'react';

interface VishalWaveLogoProps {
  variant?: 'hero' | 'sidebar' | 'compact';
  isPlaying?: boolean;
  onClick?: () => void;
  className?: string;
}

export const VishalWaveLogo: React.FC<VishalWaveLogoProps> = ({
  variant = 'hero',
  isPlaying = false,
  onClick,
  className = '',
}) => {
  if (variant === 'sidebar') {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`group flex items-center gap-3 text-left focus-visible:outline-none ${className}`}
      >
        <div className="relative w-11 h-11 rounded-2xl p-[1.5px] bg-pulse-gradient shadow-pulse-glow shrink-0 overflow-hidden">
          <div className="absolute inset-0 vw-shine-sweep pointer-events-none" />
          <div className="relative w-full h-full rounded-[14px] bg-[#121024]/85 flex items-end justify-center gap-[2.5px] py-2.5">
            {[0, 1, 2, 3, 4].map((bar) => (
              <span
                key={bar}
                className={`w-[3px] rounded-full bg-gradient-to-t from-white via-[#a5f3fc] to-white vw-wave-bar ${
                  isPlaying ? 'vw-wave-bar-fast' : ''
                }`}
                style={{ animationDelay: `${bar * 110}ms` }}
              />
            ))}
          </div>
        </div>
        <div className="min-w-0">
          <span className="block font-display text-lg font-extrabold tracking-tight vw-shining-text whitespace-nowrap">
            VISHAL WAVE
          </span>
          <span className="block text-[10px] tracking-[0.22em] uppercase text-white/60 font-semibold">
            Liquid Hi-Res Studio
          </span>
        </div>
      </button>
    );
  }

  if (variant === 'compact') {
    return (
      <div className={`inline-flex items-center gap-2 ${className}`}>
        <div className="relative w-8 h-8 rounded-xl p-[1.5px] bg-pulse-gradient shadow-pulse-glow overflow-hidden shrink-0">
          <div className="relative w-full h-full rounded-[10px] bg-[#121024]/80 flex items-end justify-center gap-[2px] py-1.5">
            {[0, 1, 2, 3].map((bar) => (
              <span
                key={bar}
                className="w-[2.5px] rounded-full bg-white vw-wave-bar"
                style={{ animationDelay: `${bar * 120}ms` }}
              />
            ))}
          </div>
        </div>
        <span className="font-display text-sm font-extrabold tracking-wide vw-shining-text">
          VISHAL WAVE
        </span>
      </div>
    );
  }

  // Big Shining & Animating Hero Logo Banner (100% GPU-composited 60fps — zero blur-3xl lag!)
  return (
    <div
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      className={`relative overflow-hidden rounded-[30px] vw-liquid-glass-hero px-5 py-5 sm:px-7 sm:py-6 flex flex-col sm:flex-row items-center justify-between gap-4 select-none ${
        onClick ? 'cursor-pointer active:scale-[0.995] transition-transform' : ''
      } ${className}`}
    >
      {/* Pure radial aurora glow — 0ms GPU filter cost! */}
      <div
        className="absolute inset-0 pointer-events-none opacity-75"
        style={{
          background:
            'radial-gradient(45% 90% at 8% 15%, var(--vw-glow) 0%, transparent 72%), radial-gradient(45% 90% at 92% 85%, var(--vw-glow-secondary) 0%, transparent 72%)',
        }}
      />

      <div className="relative z-10 flex items-center gap-4 sm:gap-5">
        {/* Big Shining Orbital Emblem (isolated 64-80px GPU shine layer) */}
        <div className="relative w-16 h-16 sm:w-20 sm:h-20 shrink-0">
          <div
            className="absolute -inset-2 rounded-[26px] opacity-70 vw-logo-halo pointer-events-none"
            style={{
              background:
                'radial-gradient(circle, var(--vw-primary) 0%, var(--vw-tertiary) 52%, transparent 74%)',
            }}
          />
          <div className="relative w-full h-full rounded-[22px] p-[2px] bg-pulse-gradient shadow-xl overflow-hidden">
            <div className="absolute inset-0 vw-shine-sweep pointer-events-none" />
            <div className="relative w-full h-full rounded-[20px] bg-gradient-to-br from-white/25 via-[#181533]/80 to-[#0d0c1d]/90 flex items-center justify-center">
              <svg
                viewBox="0 0 64 64"
                className="w-11 h-11 sm:w-13 sm:h-13"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="vwEmblemGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#ffffff" />
                    <stop offset="50%" stopColor="#67e8f9" />
                    <stop offset="100%" stopColor="#f472b6" />
                  </linearGradient>
                </defs>
                {/* Stylized glowing "V" + wave peaks */}
                <path
                  d="M11 18 L24 47 L32 30 L40 47 L53 18"
                  fill="none"
                  stroke="url(#vwEmblemGrad)"
                  strokeWidth="5.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="32" cy="16" r="3.5" fill="#ffffff" />
              </svg>
            </div>
          </div>
        </div>

        {/* Big Luminous Wordmark */}
        <div className="text-center sm:text-left">
          <div className="flex items-center justify-center sm:justify-start gap-2.5 flex-wrap">
            <h2 className="font-display text-3xl sm:text-4xl font-black tracking-tight leading-none vw-shining-text">
              VISHAL WAVE
            </h2>
          </div>
        </div>
      </div>

      {/* Smooth 60fps GPU-composited Audio Wave Bars */}
      <div className="relative z-10 flex items-end gap-1.5 h-10 px-4 py-2 rounded-2xl bg-white/[0.10] border border-white/25">
        {[0, 1, 2, 3, 4, 5, 6].map((idx) => (
          <span
            key={idx}
            className={`w-1.5 rounded-full bg-pulse-gradient vw-wave-bar-lg ${
              isPlaying ? 'vw-wave-bar-fast' : ''
            }`}
            style={{ animationDelay: `${idx * 95}ms` }}
          />
        ))}
      </div>
    </div>
  );
};
