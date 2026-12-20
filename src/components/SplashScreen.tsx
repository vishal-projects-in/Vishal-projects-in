import React, { useEffect, useState } from 'react';

export const VISHAL_WAVE_CUSTOM_LOGO =
  '/assets/aistudio/file_0000000000408211af48af6f7ec0d214_22bc1bc2.png';

interface SplashScreenProps {
  onFinish: () => void;
}

/**
 * Pure-white animated startup splash featuring the official Vishal Wave logo.
 * Runs ONLY once on app launch and completely unmounts after ~1.85s (0 ongoing GPU cost).
 */
export const SplashScreen: React.FC<SplashScreenProps> = ({ onFinish }) => {
  const [fadingOut, setFadingOut] = useState(false);

  useEffect(() => {
    const fadeTimer = window.setTimeout(() => setFadingOut(true), 1550);
    const doneTimer = window.setTimeout(() => onFinish(), 1950);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
    };
  }, [onFinish]);

  return (
    <div
      className={`fixed inset-0 z-[120] bg-white flex flex-col items-center justify-center select-none transition-opacity duration-400 ${
        fadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      aria-label="Vishal Wave loading"
    >
      <div className="relative flex flex-col items-center">
        {/* Animated Logo Container (pure GPU transform + opacity) */}
        <div className="relative w-44 h-44 sm:w-52 sm:h-52 flex items-center justify-center vw-splash-logo-pop">
          <img
            src={VISHAL_WAVE_CUSTOM_LOGO}
            alt="Vishal Wave Logo"
            className="w-full h-full object-contain drop-shadow-[0_14px_28px_rgba(0,0,0,0.14)]"
          />
          <div className="absolute inset-0 overflow-hidden rounded-full pointer-events-none">
            <div className="absolute inset-0 vw-splash-glint" />
          </div>
        </div>

        {/* Crisp Brand Wordmark */}
        <div className="mt-4 text-center vw-splash-text-rise">
          <h1 className="font-display text-3xl sm:text-4xl font-black tracking-tight text-[#0d0d14]">
            VISHAL WAVE
          </h1>
          <p className="text-[11px] font-semibold tracking-[0.28em] uppercase text-neutral-500 mt-1.5">
            Hi-Res Music Studio
          </p>
        </div>
      </div>
    </div>
  );
};
