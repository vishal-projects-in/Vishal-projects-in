import React, { useState } from 'react';
import { CheckCircle2, Download, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  showFallbackInSettings?: boolean;
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  showFallbackInSettings = false,
  className = '',
}) => {
  const { canInstall, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [busy, setBusy] = useState(false);

  if (isInstalled) {
    if (!showFallbackInSettings) return null;
    return (
      <div
        className={`flex items-center gap-2 rounded-2xl border border-emerald-400/25 bg-emerald-500/10 px-4 py-2.5 text-xs font-semibold text-emerald-200 ${className}`}
      >
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
        <span>Vishal Wave is installed in standalone app mode</span>
      </div>
    );
  }

  const handleInstallClick = async () => {
    if (isIOS) {
      setShowIOSGuide(true);
      return;
    }
    if (!canInstall) return;
    setBusy(true);
    try {
      await promptInstall();
    } finally {
      setBusy(false);
    }
  };

  if (!canInstall && !isIOS) {
    if (!showFallbackInSettings) return null;
    return (
      <div
        className={`flex items-center gap-2.5 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-xs text-white/75 ${className}`}
      >
        <Smartphone className="h-4 w-4 shrink-0 text-[var(--vw-primary)]" />
        <span>
          Open your Shared App URL in Chrome or Edge on Android and tap the browser menu →{' '}
          <strong className="text-white">Install App</strong>, or build a signed Android APK below
          for Uptodown.
        </span>
      </div>
    );
  }

  return (
    <>
      {compact ? (
        <button
          type="button"
          onClick={handleInstallClick}
          disabled={busy}
          title="Install Vishal Wave App"
          className={`inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/12 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-white/20 disabled:opacity-60 ${className}`}
        >
          <Download className="h-3.5 w-3.5 text-[var(--vw-primary)]" />
          <span>Install App</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleInstallClick}
          disabled={busy}
          className={`inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-fuchsia-500 via-violet-500 to-cyan-500 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-fuchsia-500/20 transition hover:brightness-110 active:scale-[0.99] disabled:opacity-60 ${className}`}
        >
          <Download className="h-4 w-4" />
          <span>{busy ? 'Opening Install Prompt...' : 'Install Vishal Wave on Device'}</span>
        </button>
      )}

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl border border-white/15 bg-[#12101f]/95 p-5 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-fuchsia-500 to-cyan-400">
                  <Smartphone className="h-4 w-4 text-white" />
                </div>
                <div>
                  <h3 className="text-sm font-bold">Install Vishal Wave</h3>
                  <p className="text-[11px] text-white/60">iPhone & iPad (Safari)</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="Close install instructions"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white/75 hover:bg-white/20 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <ol className="space-y-3 text-xs text-white/85">
              <li className="flex items-start gap-2.5 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
                <Share className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
                <span>
                  1. Tap the <strong className="text-white">Share</strong> button in Safari&apos;s
                  bottom toolbar.
                </span>
              </li>
              <li className="flex items-start gap-2.5 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
                <PlusSquare className="mt-0.5 h-4 w-4 shrink-0 text-fuchsia-300" />
                <span>
                  2. Scroll down and tap <strong className="text-white">Add to Home Screen</strong>.
                </span>
              </li>
              <li className="flex items-start gap-2.5 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                <span>
                  3. Tap <strong className="text-white">Add</strong> to launch Vishal Wave full
                  screen like a native app.
                </span>
              </li>
            </ol>
          </div>
        </div>
      )}
    </>
  );
};
