import {
  Check,
  Code2,
  Download,
  ExternalLink,
  FolderArchive,
  Gauge,
  HardDrive,
  Instagram,
  Loader2,
  Lock,
  Smartphone,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  Waves,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_PUBLIC_DEPLOY_URL,
  downloadAndroidProjectZip,
  fetchApkBuildStatus,
  generateAndDownloadAndroidApk,
} from '../lib/androidApkExport';
import { exportAppBackupJson, importAppBackupJson } from '../lib/libraryStorage';
import { AudioEngineSettings, DeveloperOptionsSettings } from '../types/music';
import { VishalWaveLogo } from './VishalWaveLogo';

interface DeveloperOptionsTabProps {
  devOptions: DeveloperOptionsSettings;
  onUpdateDevOptions: (next: DeveloperOptionsSettings) => void;
  audioSettings: AudioEngineSettings;
  onUpdateAudio: (next: AudioEngineSettings) => void;
  onBackupRestored: () => void;
  onClearLyricsCache: () => void;
}

const INSTAGRAM_URL = 'https://www.instagram.com/vishall.nyk___?hvrq=OW5xajUzb29heTZk';

export function DeveloperOptionsTab({
  devOptions,
  onUpdateDevOptions,
  audioSettings,
  onUpdateAudio,
  onBackupRestored,
  onClearLyricsCache,
}: DeveloperOptionsTabProps) {
  const [tapCount, setTapCount] = useState(0);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [apkBuilding, setApkBuilding] = useState(false);
  const [apkReadyOnServer, setApkReadyOnServer] = useState(false);
  const [apkNotice, setApkNotice] = useState<{ tone: 'success' | 'info'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void fetchApkBuildStatus().then((st) => {
      if (st?.apkReady) setApkReadyOnServer(true);
    });
  }, []);

  const handleDownloadApk = async () => {
    setApkBuilding(true);
    setApkNotice({ tone: 'info', text: 'Preparing Vishal-Wave-v3.0.0.apk package...' });
    const targetUrl =
      typeof window !== 'undefined' &&
      window.location.origin.startsWith('https://') &&
      !window.location.origin.includes('ais-dev-')
        ? window.location.origin
        : DEFAULT_PUBLIC_DEPLOY_URL;

    const result = await generateAndDownloadAndroidApk(targetUrl);
    setApkBuilding(false);
    if (result.ok) {
      setApkReadyOnServer(true);
      setApkNotice({
        tone: 'success',
        text: `Downloaded ${result.filename} (${(result.sizeBytes / (1024 * 1024)).toFixed(2)} MB)!`,
      });
    } else {
      setApkNotice({
        tone: 'info',
        text: result.message,
      });
    }
  };

  const handleVersionTap = () => {
    if (devOptions.unlocked) return;
    const next = tapCount + 1;
    setTapCount(next);
    if (next >= 3) {
      onUpdateDevOptions({ ...devOptions, unlocked: true });
      setTapCount(0);
    }
  };

  const handleExportBackup = () => {
    const json = exportAppBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vishal-wave-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setBackupNotice('Backup exported! Use it to restore your library on any device or Uptodown APK.');
    window.setTimeout(() => setBackupNotice(null), 3500);
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const ok = importAppBackupJson(text);
      if (ok) {
        onBackupRestored();
        setBackupNotice('Backup restored! Liked songs, playlists & settings updated.');
      } else {
        setBackupNotice('Invalid backup JSON file.');
      }
    } catch {
      setBackupNotice('Could not read backup file.');
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-5">
      {/* OFFICIAL DEVELOPER CREDIT CARD — VISHAL NYK + INSTAGRAM */}
      <div className="vw-liquid-glass-hero rounded-2xl p-5 space-y-4 relative overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative z-10">
          <div className="space-y-2">
            <VishalWaveLogo variant="compact" isPlaying />
            <div>
              <p className="text-[11px] uppercase tracking-[0.2em] text-white/65 font-semibold">
                App Creator &amp; Developer Credit
              </p>
              <h3 className="font-display text-2xl font-extrabold text-white mt-0.5">
                Vishal Nyk
              </h3>
              <p className="text-xs text-white/75 mt-1">
                Designed &amp; crafted for Vishal Wave · Liquid Glass Hi-Res Music Experience
              </p>
            </div>
          </div>

          <a
            href={INSTAGRAM_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="h-11 px-5 rounded-full bg-gradient-to-r from-[#f09433] via-[#dc2743] to-[#bc1888] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-lg hover:brightness-110 active:scale-95 transition-all shrink-0"
          >
            <Instagram size={17} />
            <span>@vishall.nyk___</span>
            <ExternalLink size={13} />
          </a>
        </div>

        <div className="flex items-center justify-between gap-3 pt-3 border-t border-white/15 relative z-10">
          <button
            type="button"
            onClick={handleVersionTap}
            className="text-left text-[11px] text-white/70 hover:text-white transition-colors"
          >
            Vishal Wave Build v3.0.0 ·{' '}
            {devOptions.unlocked
              ? 'Developer Options Active'
              : `Tap ${3 - tapCount}× to unlock Hidden Developer Settings`}
          </button>

          <button
            type="button"
            onClick={() =>
              onUpdateDevOptions({ ...devOptions, unlocked: !devOptions.unlocked })
            }
            className={`h-8 px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-all ${
              devOptions.unlocked
                ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                : 'glass-button text-white/85'
            }`}
          >
            {devOptions.unlocked ? <Unlock size={13} /> : <Lock size={13} />}
            {devOptions.unlocked ? 'Unlocked' : 'Unlock Dev Mode'}
          </button>
        </div>
      </div>

      {/* ALWAYS-VISIBLE: EXPORT ANDROID APK, ANDROID PROJECT ZIP & BACKUP */}
      <div className="glass-surface rounded-2xl p-4 space-y-3">
        <p className="text-sm font-semibold text-white flex items-center gap-2">
          <Smartphone size={16} style={{ color: 'var(--vw-tertiary)' }} />
          Export Android APK &amp; Library Backup
        </p>
        <p className="text-[11px] text-white/65">
          Download the installable Android APK (<code className="text-white/85">Vishal-Wave-v3.0.0.apk</code>), export the ready-to-compile Android Studio project (.zip), or back up your library (.json).
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleDownloadApk}
            disabled={apkBuilding}
            className="h-10 px-4 rounded-full bg-pulse-gradient text-xs font-semibold text-white inline-flex items-center gap-1.5 shadow-pulse-glow whitespace-nowrap disabled:opacity-60"
          >
            {apkBuilding ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Smartphone size={14} />
            )}
            {apkBuilding
              ? 'Preparing APK...'
              : apkReadyOnServer
                ? 'Download Android APK (.apk)'
                : 'Generate & Download APK (.apk)'}
          </button>

          <button
            type="button"
            onClick={downloadAndroidProjectZip}
            className="h-10 px-4 rounded-full glass-button text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <FolderArchive size={14} />
            Export Android Project (.zip)
          </button>

          <button
            type="button"
            onClick={handleExportBackup}
            className="h-10 px-4 rounded-full glass-button text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download size={14} />
            Export Backup (.json)
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportBackup}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="h-10 px-4 rounded-full glass-button text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Upload size={14} />
            Restore Backup
          </button>

          <button
            type="button"
            onClick={() => {
              onClearLyricsCache();
              setBackupNotice('Lyrics & metadata caches cleared cleanly.');
              window.setTimeout(() => setBackupNotice(null), 2500);
            }}
            className="h-10 px-4 rounded-full glass-button text-xs font-semibold text-white/85 hover:text-rose-200 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Trash2 size={14} />
            Clear Caches
          </button>
        </div>

        {apkNotice && (
          <p
            className={`text-xs leading-relaxed ${
              apkNotice.tone === 'success' ? 'text-emerald-200' : 'text-amber-200'
            }`}
          >
            {apkNotice.text}
          </p>
        )}

        {backupNotice && (
          <p className="text-xs text-emerald-200 flex items-center gap-1.5">
            <Check size={13} />
            <span>{backupNotice}</span>
          </p>
        )}
      </div>

      {/* HIDDEN & EXTRA DEVELOPER CUSTOMIZATION SETTINGS */}
      {devOptions.unlocked ? (
        <div className="space-y-4">
          <div className="glass-surface rounded-2xl p-4 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-white flex items-center gap-2">
                <Code2 size={16} style={{ color: 'var(--vw-tertiary)' }} />
                Hidden Glass, Aurora &amp; Motion Controls
              </span>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200">
                Developer Mode
              </span>
            </div>

            {/* Glass Specular Sheen */}
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-white/80">Liquid Glass Specular Sheen</span>
                <span className="font-mono text-white/70">{devOptions.glassSheenPct}%</span>
              </div>
              <input
                type="range"
                min={20}
                max={100}
                step={5}
                value={devOptions.glassSheenPct}
                onChange={(e) =>
                  onUpdateDevOptions({ ...devOptions, glassSheenPct: Number(e.target.value) })
                }
                className="pulse-slider w-full"
                style={{
                  background: `linear-gradient(90deg, var(--vw-primary), var(--vw-tertiary))`,
                }}
              />
            </div>

            {/* Ambient Aurora Glow */}
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-white/80">Song-Synced Aurora Intensity</span>
                <span className="font-mono text-white/70">{devOptions.auroraGlowPct}%</span>
              </div>
              <input
                type="range"
                min={20}
                max={100}
                step={5}
                value={devOptions.auroraGlowPct}
                onChange={(e) =>
                  onUpdateDevOptions({ ...devOptions, auroraGlowPct: Number(e.target.value) })
                }
                className="pulse-slider w-full"
                style={{
                  background: `linear-gradient(90deg, var(--vw-secondary), var(--vw-primary))`,
                }}
              />
            </div>

            {/* Global Animation Speed Multiplier */}
            <div className="space-y-2">
              <span className="text-xs text-white/80 flex items-center gap-1.5">
                <Sparkles size={13} style={{ color: 'var(--vw-primary)' }} />
                Global UI &amp; Logo Animation Speed
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { val: 0.75 as const, label: '0.75× Silky Slow' },
                    { val: 1 as const, label: '1.0× Smooth' },
                    { val: 1.35 as const, label: '1.35× Snappy' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.val}
                    type="button"
                    onClick={() =>
                      onUpdateDevOptions({ ...devOptions, animSpeedScale: item.val })
                    }
                    className={`h-9 rounded-full text-xs font-semibold transition-all ${
                      devOptions.animSpeedScale === item.val
                        ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                        : 'glass-button text-white/80'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* HIDDEN AUDIO LAB: FINE SPEED + SPECTRUM + OFFLINE ENGINE */}
          <div className="glass-surface rounded-2xl p-4 space-y-4">
            <span className="text-sm font-semibold text-white flex items-center gap-2">
              <Gauge size={16} style={{ color: 'var(--vw-primary)' }} />
              Hidden Audio Lab (Nightcore / Slowed &amp; Visualizer)
            </span>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-white/80">Fine Playback Speed (Slowed ↔ Nightcore)</span>
                <span className="font-mono text-white font-semibold">
                  {audioSettings.playbackSpeed.toFixed(2)}×
                </span>
              </div>
              <input
                type="range"
                min={0.7}
                max={1.5}
                step={0.05}
                value={audioSettings.playbackSpeed}
                onChange={(e) =>
                  onUpdateAudio({ ...audioSettings, playbackSpeed: Number(e.target.value) })
                }
                className="pulse-slider w-full"
                style={{
                  background: `linear-gradient(90deg, var(--vw-tertiary), var(--vw-primary))`,
                }}
              />
              <div className="flex justify-between text-[10px] text-white/50">
                <span>0.70× Deep Slowed</span>
                <button
                  type="button"
                  onClick={() => onUpdateAudio({ ...audioSettings, playbackSpeed: 1 })}
                  className="text-white/80 underline"
                >
                  Reset 1.00×
                </button>
                <span>1.50× Nightcore</span>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.05] border border-white/15 p-3">
                <div>
                  <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Waves size={13} />
                    Player Spectrum Bars
                  </p>
                  <p className="text-[10px] text-white/55">Live glowing wave bars on player</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={devOptions.playerSpectrumVisualizer}
                  onClick={() =>
                    onUpdateDevOptions({
                      ...devOptions,
                      playerSpectrumVisualizer: !devOptions.playerSpectrumVisualizer,
                    })
                  }
                  className={`w-11 h-6 rounded-full p-0.5 shrink-0 ${
                    devOptions.playerSpectrumVisualizer ? 'bg-pulse-gradient' : 'bg-white/15'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                      devOptions.playerSpectrumVisualizer ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.05] border border-white/15 p-3">
                <div>
                  <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <HardDrive size={13} />
                    Prefer Offline Saved Copy
                  </p>
                  <p className="text-[10px] text-white/55">Zero buffering for downloaded songs</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={devOptions.preferOfflineDownloadedCopy}
                  onClick={() =>
                    onUpdateDevOptions({
                      ...devOptions,
                      preferOfflineDownloadedCopy: !devOptions.preferOfflineDownloadedCopy,
                    })
                  }
                  className={`w-11 h-6 rounded-full p-0.5 shrink-0 ${
                    devOptions.preferOfflineDownloadedCopy ? 'bg-pulse-gradient' : 'bg-white/15'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                      devOptions.preferOfflineDownloadedCopy ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="glass-surface rounded-2xl p-5 text-center space-y-2">
          <Lock size={22} className="mx-auto text-white/55" />
          <p className="text-sm font-semibold text-white">Hidden Developer Settings Locked</p>
          <p className="text-xs text-white/65 max-w-md mx-auto">
            Click <strong className="text-white">Unlock Dev Mode</strong> above (or tap the Vishal Wave logo 5 times on Home) to access Nightcore/Slowed fine speed, Glass Sheen sliders, Spectrum Visualizer, and Library Backup tools.
          </p>
        </div>
      )}
    </div>
  );
}
