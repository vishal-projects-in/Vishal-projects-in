import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  FolderArchive,
  Loader2,
  Package,
  Smartphone,
  Upload,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import {
  ApkBuildStatusResponse,
  DEFAULT_PUBLIC_DEPLOY_URL,
  downloadAndroidProjectZip,
  fetchApkBuildStatus,
  generateAndDownloadAndroidApk,
  triggerFileDownload,
} from '../lib/androidApkExport';
import { exportAppBackupJson, importAppBackupJson } from '../lib/libraryStorage';
import { PWAInstallButton } from './PWAInstallButton';

interface ExportApkPanelProps {
  onBackupRestored?: () => void;
}

export function ExportApkPanel({ onBackupRestored }: ExportApkPanelProps) {
  const [status, setStatus] = useState<ApkBuildStatusResponse | null>(null);
  const [apkBuilding, setApkBuilding] = useState(false);
  const [deployUrl, setDeployUrl] = useState<string>(() => {
    if (
      typeof window !== 'undefined' &&
      window.location.origin.startsWith('https://') &&
      !window.location.origin.includes('ais-dev-')
    ) {
      return window.location.origin;
    }
    return DEFAULT_PUBLIC_DEPLOY_URL;
  });
  const [notice, setNotice] = useState<{ tone: 'success' | 'info'; text: string } | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [downloadedTwa, setDownloadedTwa] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void fetchApkBuildStatus().then((st) => {
      if (st) setStatus(st);
    });
  }, []);

  const handleDownloadApk = async (forceRebuild = false) => {
    if (status?.apkReady && !forceRebuild) {
      triggerFileDownload('/api/export/android-apk', status.apkFilename || 'Vishal-Wave-v3.0.0.apk');
      setNotice({
        tone: 'success',
        text: `Downloading ${status.apkFilename} (${(status.apkSizeBytes / (1024 * 1024)).toFixed(2)} MB)...`,
      });
      return;
    }

    setApkBuilding(true);
    setNotice({
      tone: 'info',
      text: forceRebuild
        ? 'Rebuilding Android APK for your custom HTTPS URL...'
        : 'Preparing Vishal-Wave-v3.0.0.apk package...',
    });
    const res = await generateAndDownloadAndroidApk(deployUrl, forceRebuild);
    setApkBuilding(false);
    if (res.ok) {
      const refreshed = await fetchApkBuildStatus();
      if (refreshed) setStatus(refreshed);
      setNotice({
        tone: 'success',
        text: `Downloaded ${res.filename} (${(res.sizeBytes / (1024 * 1024)).toFixed(2)} MB)! Ready to install on Android.`,
      });
    } else {
      setNotice({
        tone: 'info',
        text: res.message,
      });
    }
  };

  const handleExportBackup = () => {
    const json = exportAppBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    triggerFileDownload(url, `vishal-wave-backup-${new Date().toISOString().slice(0, 10)}.json`);
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    setNotice({
      tone: 'success',
      text: 'Library backup (.json) exported! Restore it anytime on any device or Android APK.',
    });
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      if (importAppBackupJson(text)) {
        onBackupRestored?.();
        setNotice({
          tone: 'success',
          text: 'Backup restored! Liked songs, playlists & preferences synced.',
        });
      } else {
        setNotice({ tone: 'info', text: 'Invalid backup JSON file.' });
      }
    } catch {
      setNotice({ tone: 'info', text: 'Could not read backup file.' });
    }
    e.target.value = '';
  };

  const handleDownloadTwaManifest = async () => {
    try {
      const res = await fetch('/twa-manifest.json');
      const manifest = await res.json();
      let cleanHost = DEFAULT_PUBLIC_DEPLOY_URL.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
      try {
        cleanHost = new URL(deployUrl.trim()).host;
      } catch {
        // Fallback to default host
      }
      const updated = { ...manifest, host: cleanHost };
      const blob = new Blob([JSON.stringify(updated, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      triggerFileDownload(url, 'twa-manifest.json');
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      setDownloadedTwa(true);
      window.setTimeout(() => setDownloadedTwa(false), 3000);
    } catch {
      triggerFileDownload('/twa-manifest.json', 'twa-manifest.json');
    }
  };

  const handleCopyBubblewrapCommand = async () => {
    const cleanUrl = deployUrl.trim().replace(/\/+$/, '');
    const cmd = `npx @bubblewrap/cli init --manifest="${cleanUrl}/manifest.json" && npx @bubblewrap/cli build`;
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 2500);
    } catch {
      // Ignore clipboard error
    }
  };

  const apkSizeLabel =
    status?.apkReady && status.apkSizeBytes > 0
      ? `${(status.apkSizeBytes / (1024 * 1024)).toFixed(2)} MB`
      : null;

  return (
    <div className="space-y-4">
      {/* PRIMARY ANDROID APK EXPORT CARD */}
      <div className="vw-liquid-glass-hero rounded-2xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] uppercase tracking-[0.18em] text-cyan-200 font-semibold">
              Android Package &amp; Export Menu
            </p>
            <h3 className="font-display text-xl font-extrabold text-white mt-0.5 flex items-center gap-2">
              <Smartphone size={20} style={{ color: 'var(--vw-tertiary)' }} />
              Download Vishal Wave Android APK
            </h3>
            <p className="text-xs text-white/75 mt-1">
              Signed release Android APK (<span className="font-mono text-white/90">com.vishalwave.music</span> · v3.0.0) with background playback, lock-screen media controls, and offline vault.
            </p>
          </div>

          <span
            className={`text-[10px] font-semibold px-2.5 py-1 rounded-full shrink-0 border ${
              status?.apkReady
                ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/30'
                : 'bg-cyan-500/20 text-cyan-200 border-cyan-400/30'
            }`}
          >
            {status?.apkReady ? `APK Ready · ${apkSizeLabel}` : 'APK Builder'}
          </span>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => void handleDownloadApk(false)}
            disabled={apkBuilding}
            className="h-11 px-5 rounded-full bg-pulse-gradient text-xs sm:text-sm font-bold text-white inline-flex items-center gap-2 shadow-pulse-glow hover:brightness-110 active:scale-[0.99] transition-all whitespace-nowrap disabled:opacity-60"
          >
            {apkBuilding ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
            {apkBuilding
              ? 'Generating APK...'
              : status?.apkReady
                ? `Download Android APK (.apk · ${apkSizeLabel})`
                : 'Generate & Download APK (.apk)'}
          </button>

          <button
            type="button"
            onClick={downloadAndroidProjectZip}
            className="h-11 px-4 rounded-full glass-button text-xs sm:text-sm font-semibold text-white inline-flex items-center gap-2 whitespace-nowrap"
          >
            <FolderArchive size={16} />
            Export Android Project (.zip)
          </button>

          <PWAInstallButton compact className="h-11 px-4" />
        </div>

        {notice && (
          <p
            className={`text-xs leading-relaxed flex items-start gap-1.5 ${
              notice.tone === 'success' ? 'text-emerald-200' : 'text-amber-200'
            }`}
          >
            <CheckCircle2 size={14} className="shrink-0 mt-0.5" />
            <span>{notice.text}</span>
          </p>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
          {[
            { label: 'APK File', sub: status?.apkReady ? '/downloads/Vishal-Wave-v3.0.0.apk' : 'Generated in /downloads' },
            { label: 'Package ID', sub: 'com.vishalwave.music' },
            { label: 'Background Audio', sub: 'MediaSession + WakeLock' },
            { label: 'Offline Engine', sub: 'SW + IndexedDB Vault' },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-xl border border-white/15 bg-black/25 p-2.5 flex items-start gap-2"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-white truncate">{item.label}</p>
                <p className="text-[10px] text-white/60 truncate">{item.sub}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* LIBRARY BACKUP & RESTORE EXPORT */}
      <div className="glass-surface rounded-2xl p-4 space-y-3">
        <p className="text-sm font-semibold text-white">Library Backup &amp; Sync Export</p>
        <p className="text-[11px] text-white/65">
          Export your liked songs, custom playlists, EQ presets &amp; Visual Glass preferences to restore inside the Android APK.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleExportBackup}
            className="h-9 px-4 rounded-full glass-button text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download size={13} />
            Export Library Backup (.json)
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
            className="h-9 px-4 rounded-full glass-button text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Upload size={13} />
            Restore Backup (.json)
          </button>
        </div>
      </div>

      {/* MEDIAN.CO WEB-TO-APP SETUP GUIDE */}
      <div className="glass-surface rounded-2xl p-4 space-y-2.5 border border-cyan-400/20">
        <p className="text-sm font-semibold text-white flex items-center gap-2">
          <Smartphone size={15} className="text-cyan-300" />
          Wrapping with Median.co (Background Play &amp; Notification)
        </p>
        <p className="text-[11px] text-white/70 leading-relaxed">
          Vishal Wave already serves lock-screen MediaSession controls, silent background keepalive, and HTTP 206 streaming. When converting via <strong>median.co</strong>, enable these 2 dashboard options before downloading your APK:
        </p>
        <ul className="space-y-1.5 text-[11px] text-white/80 pl-1">
          <li className="flex items-start gap-2">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />
            <span>
              <strong>Background Audio / Media Notification:</strong> Enable under <em>Permissions / Native Audio</em> so playback keeps running with the screen locked and shows album art controls.
            </span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />
            <span>
              <strong>External Links / Chrome Custom Tabs:</strong> Route <code className="text-cyan-200">accounts.spotify.com</code> &amp; <code className="text-cyan-200">accounts.google.com</code> to external browser (Google blocks OAuth inside embedded WebViews).
            </span>
          </li>
        </ul>
      </div>

      {/* UPTODOWN STORE & CUSTOM DOMAIN REBUILD */}
      <div className="glass-surface rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold text-white flex items-center gap-2">
            <Package size={15} style={{ color: 'var(--vw-primary)' }} />
            Custom URL Rebuild &amp; Uptodown Publishing Files
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="url"
            value={deployUrl}
            onChange={(e) => setDeployUrl(e.target.value)}
            placeholder="https://your-published-vishal-wave-url.run.app"
            aria-label="Published HTTPS App URL"
            className="flex-1 h-9 px-3 rounded-xl bg-white/[0.08] border border-white/20 text-xs text-white focus:outline-none focus:border-white/50"
          />
          <button
            type="button"
            onClick={() => void handleDownloadApk(true)}
            disabled={apkBuilding}
            className="h-9 px-4 rounded-full glass-button text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-60"
          >
            {apkBuilding ? <Loader2 size={13} className="animate-spin" /> : <Smartphone size={13} />}
            Rebuild APK for URL
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleDownloadTwaManifest}
            className="h-8 px-3 rounded-full glass-button text-[11px] font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            {downloadedTwa ? <Check size={12} /> : <Download size={12} />}
            {downloadedTwa ? 'Downloaded twa-manifest.json' : 'twa-manifest.json'}
          </button>

          <a
            href="/uptodown/uptodown-listing.txt"
            download="vishal-wave-uptodown-listing.txt"
            className="h-8 px-3 rounded-full glass-button text-[11px] font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download size={12} />
            Uptodown Listing
          </a>

          <a
            href="/uptodown/build-uptodown-apk.sh"
            download="build-uptodown-apk.sh"
            className="h-8 px-3 rounded-full glass-button text-[11px] font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download size={12} />
            Build Script (.sh)
          </a>

          <a
            href="/uptodown/AndroidManifest-background-patch.xml"
            download="AndroidManifest-background-patch.xml"
            className="h-8 px-3 rounded-full glass-button text-[11px] font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download size={12} />
            Background Patch (.xml)
          </a>

          <button
            type="button"
            onClick={handleCopyBubblewrapCommand}
            className="h-8 px-3 rounded-full glass-button text-[11px] font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            {copiedCmd ? <Check size={12} /> : <Copy size={12} />}
            {copiedCmd ? 'Copied CLI' : 'Bubblewrap CLI'}
          </button>
        </div>
      </div>
    </div>
  );
}
