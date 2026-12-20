import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FolderArchive,
  ListPlus,
  Loader2,
  Package,
  Play,
  Puzzle,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { dedupeTrackList } from '../hooks/useMusicEngine';
import {
  DEFAULT_PUBLIC_DEPLOY_URL,
  downloadAndroidProjectZip,
  fetchApkBuildStatus,
  generateAndDownloadAndroidApk,
} from '../lib/androidApkExport';
import { fetchJsonWithTimeout, getFriendlyNetworkError } from '../lib/network';
import {
  DOWNLOAD_DISABLED_TOOLTIP,
  isTrackDownloadable,
  LANGUAGE_MOOD_CARDS,
  RADIO_LANGUAGES,
  RadioLanguageKey,
  RadioMoodKey,
  Track,
} from '../types/music';
import { ArtworkImage } from './ArtworkImage';
import { PWAInstallButton } from './PWAInstallButton';

interface MornyeExtensionEntry {
  id: string;
  name: string;
  displayName: string;
  version: string;
  description: string;
  category: string;
  tags: string[];
  updatedAt: string;
  minAppVersion?: string;
  sha256: string;
  packageFormat: 'sflx';
  webNativeSupported: boolean;
  runtimeNote: string;
}

interface ExtensionRegistryResponse {
  repositoryUrl: string;
  version: number;
  updatedAt: string;
  fetchedAt: number;
  cached: boolean;
  fallbackUsed?: boolean;
  extensions: MornyeExtensionEntry[];
}

interface ExtensionsAndPublishTabProps {
  onPlayTrack: (track: Track, list: Track[], label?: string) => void;
  onDownloadOffline: (track: Track) => void;
  onAddTrackToQueue?: (track: Track) => void;
  onAddTracksToQueue?: (tracks: Track[], label?: string) => void;
  queueTracks?: Track[];
  recentlyPlayed?: Track[];
  defaultLanguage?: RadioLanguageKey;
  defaultMood?: RadioMoodKey;
  offlineIds: Set<string>;
}

const ENABLED_EXT_STORAGE_KEY = 'vishalwave_mornye_enabled_v1';
const CUSTOM_REPO_STORAGE_KEY = 'vishalwave_mornye_repo_url_v1';
const DEFAULT_MORNYE_URL =
  'https://raw.githubusercontent.com/mornyeapp/Mornye-Extension/main/registry.json';

function loadEnabledExtensionIds(): string[] | null {
  try {
    const raw = localStorage.getItem(ENABLED_EXT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : null;
  } catch {
    return null;
  }
}

function saveEnabledExtensionIds(ids: string[]) {
  try {
    localStorage.setItem(ENABLED_EXT_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage quota errors
  }
}

export function ExtensionsAndPublishTab({
  onPlayTrack,
  onDownloadOffline,
  onAddTrackToQueue,
  onAddTracksToQueue,
  queueTracks = [],
  recentlyPlayed = [],
  defaultLanguage = 'sandalwood',
  defaultMood = 'romantic',
  offlineIds,
}: ExtensionsAndPublishTabProps) {
  const [registry, setRegistry] = useState<ExtensionRegistryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [repoUrlInput, setRepoUrlInput] = useState<string>(() => {
    try {
      return localStorage.getItem(CUSTOM_REPO_STORAGE_KEY) || DEFAULT_MORNYE_URL;
    } catch {
      return DEFAULT_MORNYE_URL;
    }
  });
  const [enabledIds, setEnabledIds] = useState<string[]>(() => loadEnabledExtensionIds() ?? []);
  const [hasStoredPrefs, setHasStoredPrefs] = useState<boolean>(
    () => loadEnabledExtensionIds() !== null
  );

  // Live Interactive Extension Search Tester
  const [activeSearchExt, setActiveSearchExt] = useState<string>('jiosaavn');
  const [extQuery, setExtQuery] = useState('');
  const [extSearching, setExtSearching] = useState(false);
  const [extResults, setExtResults] = useState<Track[]>([]);
  const [extSearchNote, setExtSearchNote] = useState<string | null>(null);

  // Anti-Repeat Extension Smart Suggestions & Recommendations
  const [sugExt, setSugExt] = useState<string>('all');
  const [sugLang, setSugLang] = useState<RadioLanguageKey>(defaultLanguage);
  const [sugMood, setSugMood] = useState<RadioMoodKey>(defaultMood);
  const [sugTracks, setSugTracks] = useState<Track[]>([]);
  const [sugLoading, setSugLoading] = useState(false);
  const [sugError, setSugError] = useState<string | null>(null);
  const seenSugIdsRef = useRef<Set<string>>(new Set());
  const seenSugTitlesRef = useRef<Set<string>>(new Set());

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
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [downloadedTwa, setDownloadedTwa] = useState(false);
  const [apkBuilding, setApkBuilding] = useState(false);
  const [apkReadyOnServer, setApkReadyOnServer] = useState(false);
  const [apkStatusMessage, setApkStatusMessage] = useState<{
    tone: 'success' | 'info';
    text: string;
  } | null>(null);

  useEffect(() => {
    void fetchApkBuildStatus().then((st) => {
      if (st?.apkReady) setApkReadyOnServer(true);
    });
  }, []);

  const fetchRegistry = useCallback(
    async (forceRefresh = false, repoOverride?: string) => {
      if (forceRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      const targetRepo = (repoOverride ?? repoUrlInput).trim() || DEFAULT_MORNYE_URL;
      try {
        const params = new URLSearchParams();
        if (forceRefresh) params.set('refresh', '1');
        if (targetRepo !== DEFAULT_MORNYE_URL) params.set('repo', targetRepo);

        const data = await fetchJsonWithTimeout<ExtensionRegistryResponse>(
          `/api/extensions/registry?${params.toString()}`,
          {},
          9000
        );
        setRegistry(data);

        if (!hasStoredPrefs) {
          const defaultIds = data.extensions
            .filter((ext) => ext.webNativeSupported)
            .map((ext) => ext.id);
          setEnabledIds(defaultIds);
          saveEnabledExtensionIds(defaultIds);
          setHasStoredPrefs(true);
        }
      } catch {
        setError('Could not load extension registry. Click Retry to reconnect.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [hasStoredPrefs, repoUrlInput]
  );

  useEffect(() => {
    void fetchRegistry(false);
  }, [fetchRegistry]);

  const handleSaveRepo = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = repoUrlInput.trim() || DEFAULT_MORNYE_URL;
    try {
      localStorage.setItem(CUSTOM_REPO_STORAGE_KEY, cleaned);
    } catch {
      // Ignore
    }
    void fetchRegistry(true, cleaned);
  };

  const toggleExtension = (id: string) => {
    setEnabledIds((prev) => {
      const next = prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id];
      saveEnabledExtensionIds(next);
      return next;
    });
  };

  const loadExtensionSuggestions = useCallback(
    async (
      extOverride?: string,
      langOverride?: RadioLanguageKey,
      moodOverride?: RadioMoodKey,
      avoidPreviouslySuggested = false
    ) => {
      const targetExt = extOverride ?? sugExt;
      const targetLang = langOverride ?? sugLang;
      const targetMood = moodOverride ?? sugMood;
      setSugLoading(true);
      setSugError(null);

      try {
        const excludeIds = new Set<string>([
          ...queueTracks.flatMap((t) => [t.id, t.videoId, t.originalVideoId || '']).filter(Boolean),
          ...recentlyPlayed.flatMap((t) => [t.id, t.videoId, t.originalVideoId || '']).filter(Boolean),
          ...(avoidPreviouslySuggested ? Array.from(seenSugIdsRef.current) : []),
        ]);
        const excludeTitles = new Set<string>([
          ...queueTracks.map((t) => t.title).filter(Boolean),
          ...recentlyPlayed.map((t) => t.title).filter(Boolean),
          ...(avoidPreviouslySuggested ? Array.from(seenSugTitlesRef.current) : []),
        ]);

        const params = new URLSearchParams({
          ext: targetExt,
          language: targetLang,
          mood: targetMood,
          exclude: Array.from(excludeIds).slice(-90).join(','),
          excludeTitles: Array.from(excludeTitles).slice(-70).join('||'),
        });

        const data = await fetchJsonWithTimeout<{ tracks?: Track[]; error?: string }>(
          `/api/extensions/suggestions?${params.toString()}`,
          {},
          9000
        );

        const fresh = dedupeTrackList(data.tracks || []);
        for (const t of fresh) {
          seenSugIdsRef.current.add(t.id);
          if (t.videoId) seenSugIdsRef.current.add(t.videoId);
          if (t.title) seenSugTitlesRef.current.add(t.title);
        }
        setSugTracks(fresh);
      } catch (err) {
        setSugError(getFriendlyNetworkError(err, 'Unable to fetch suggestions right now.'));
      } finally {
        setSugLoading(false);
      }
    },
    [queueTracks, recentlyPlayed, sugExt, sugLang, sugMood]
  );

  useEffect(() => {
    void loadExtensionSuggestions(sugExt, sugLang, sugMood, false);
    // Only re-fetch when user changes source/language/mood filter
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sugExt, sugLang, sugMood]);

  const handleExtensionSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = extQuery.trim();
    if (!q) return;
    setExtSearching(true);
    setExtSearchNote(null);
    try {
      const data = await fetchJsonWithTimeout<{ tracks?: Track[]; error?: string }>(
        `/api/extensions/search?ext=${encodeURIComponent(activeSearchExt)}&q=${encodeURIComponent(q)}`,
        {},
        9000
      );
      const list = dedupeTrackList(data.tracks || []);
      setExtResults(list);
      if (list.length === 0) {
        setExtSearchNote('No matching songs found via this extension. Try another query.');
      }
    } catch (err) {
      setExtSearchNote(getFriendlyNetworkError(err, 'Extension search unavailable'));
    } finally {
      setExtSearching(false);
    }
  };

  const handleDownloadTwaManifest = () => {
    let cleanOrigin = deployUrl.trim().replace(/\/+$/, '');
    let host = 'your-vishal-wave-url.run.app';
    try {
      const parsed = new URL(cleanOrigin.startsWith('http') ? cleanOrigin : `https://${cleanOrigin}`);
      cleanOrigin = parsed.origin;
      host = parsed.host;
    } catch {
      cleanOrigin = 'https://your-vishal-wave-url.run.app';
    }

    const twaConfig = {
      packageId: 'com.vishalwave.music',
      host,
      name: 'Vishal Wave',
      launcherName: 'Vishal Wave',
      display: 'standalone',
      themeColor: '#0B0A14',
      themeColorDark: '#0B0A14',
      navigationColor: '#0B0A14',
      navigationColorDark: '#0B0A14',
      navigationDividerColor: '#0B0A14',
      navigationDividerColorDark: '#0B0A14',
      backgroundColor: '#FFFFFF',
      enableNotifications: true,
      startUrl: '/',
      iconUrl: `${cleanOrigin}/assets/aistudio/file_0000000000408211af48af6f7ec0d214_22bc1bc2.png`,
      maskableIconUrl: `${cleanOrigin}/pwa-maskable-512x512.png`,
      monochromeIconUrl: `${cleanOrigin}/pwa-maskable-512x512.png`,
      splashScreenFadeOutDuration: 350,
      signingKey: { path: './vishal-wave-release.keystore', alias: 'vishalwave' },
      appVersionName: '3.0.0',
      appVersionCode: 3,
      shortcuts: [],
      generatorApp: 'bubblewrap-cli',
      webManifestUrl: `${cleanOrigin}/manifest.json`,
      fallbackType: 'customtabs',
      features: {},
      alphaDependencies: { enabled: false },
      enableSiteSettingsShortcut: true,
      isChromeOSOnly: false,
      isMetaQuest: false,
      fullScopeUrl: `${cleanOrigin}/`,
      minSdkVersion: 23,
      orientation: 'portrait',
    };

    const blob = new Blob([JSON.stringify(twaConfig, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'twa-manifest.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setDownloadedTwa(true);
    window.setTimeout(() => setDownloadedTwa(false), 2000);
  };

  const handleBuildAndDownloadApk = async () => {
    setApkBuilding(true);
    setApkStatusMessage({
      tone: 'info',
      text: 'Checking public PWA manifest & packaging Android APK...',
    });
    const res = await generateAndDownloadAndroidApk(deployUrl);
    setApkBuilding(false);
    if (res.ok) {
      setApkReadyOnServer(true);
      setApkStatusMessage({
        tone: 'success',
        text: `Generated & downloaded ${res.filename} (${(res.sizeBytes / (1024 * 1024)).toFixed(2)} MB) — saved in public/downloads/.`,
      });
    } else {
      setApkStatusMessage({
        tone: 'info',
        text: res.message,
      });
    }
  };

  const handleCopyBubblewrapCommand = async () => {
    const cmd = `npx @bubblewrap/cli init --manifest="${deployUrl.trim().replace(/\/+$/, '')}/manifest.json" && npx @bubblewrap/cli build`;
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 2000);
    } catch {
      // Clipboard blocked in some iframes
    }
  };

  return (
    <div className="space-y-5">
      {/* INSTALL APP & EXPORT ANDROID APK (.apk) — PROMINENT TOP CARD */}
      <div className="vw-liquid-glass-hero rounded-2xl p-4 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-white flex items-center gap-2">
              <Smartphone size={16} style={{ color: 'var(--vw-tertiary)' }} />
              Download Android APK (.apk) &amp; Publish to Uptodown
            </p>
            <p className="text-[11px] text-white/70 mt-0.5">
              Download the compiled <code className="text-white/90">Vishal-Wave-v3.0.0.apk</code> directly or export the ready-to-compile Android Studio Gradle project (.zip).
            </p>
          </div>
          <span className="text-[10px] font-semibold px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-400/25 shrink-0">
            {apkReadyOnServer ? 'APK Ready' : 'Uptodown Ready'}
          </span>
        </div>

        <PWAInstallButton showFallbackInSettings />

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {[
            { label: 'Web Manifest', sub: '/manifest.json' },
            { label: 'Offline Engine', sub: 'SW + IndexedDB Vault' },
            { label: '192 & 512 Icons', sub: 'Any + Maskable PNG' },
            { label: 'Android Package', sub: 'com.vishalwave.music' },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-xl border border-white/15 bg-white/[0.05] p-2.5 flex items-start gap-2"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-white truncate">{item.label}</p>
                <p className="text-[10px] text-white/55 truncate">{item.sub}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="rounded-xl border border-white/15 bg-black/25 p-3.5 space-y-3">
          <div className="space-y-1">
            <label htmlFor="vw-deploy-url" className="text-xs font-semibold text-white block">
              Published Shared App URL (embedded in Android APK)
            </label>
            <input
              id="vw-deploy-url"
              type="url"
              value={deployUrl}
              onChange={(e) => setDeployUrl(e.target.value)}
              placeholder="https://your-deployed-vishal-wave-url.run.app"
              className="w-full h-9 px-3 rounded-xl bg-white/[0.08] border border-white/20 text-xs text-white focus:outline-none focus:border-white/50"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleBuildAndDownloadApk}
              disabled={apkBuilding}
              className="h-10 px-4 rounded-full bg-pulse-gradient text-xs font-bold text-white inline-flex items-center gap-1.5 shadow-pulse-glow whitespace-nowrap disabled:opacity-60"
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
              className="h-10 px-3.5 rounded-full glass-button text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <FolderArchive size={14} />
              Android APK Project (.zip)
            </button>

            <button
              type="button"
              onClick={handleDownloadTwaManifest}
              className="h-10 px-3.5 rounded-full glass-button text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {downloadedTwa ? <Check size={13} /> : <Download size={13} />}
              {downloadedTwa ? 'Downloaded twa-manifest.json' : 'Download twa-manifest.json'}
            </button>

            <a
              href="/uptodown/uptodown-listing.txt"
              download="vishal-wave-uptodown-listing.txt"
              className="h-10 px-3.5 rounded-full glass-button text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download size={13} />
              Uptodown Listing Sheet
            </a>

            <a
              href="/uptodown/build-uptodown-apk.sh"
              download="build-uptodown-apk.sh"
              className="h-10 px-3.5 rounded-full glass-button text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download size={13} />
              APK Build Script (.sh)
            </a>

            <a
              href="/uptodown/AndroidManifest-background-patch.xml"
              download="AndroidManifest-background-patch.xml"
              className="h-10 px-3.5 rounded-full glass-button text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download size={13} />
              Background Audio Patch (.xml)
            </a>

            <button
              type="button"
              onClick={handleCopyBubblewrapCommand}
              className="h-10 px-3.5 rounded-full glass-button text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {copiedCmd ? <Check size={13} /> : <Copy size={13} />}
              {copiedCmd ? 'Copied CLI Command' : 'Copy Bubblewrap APK Command'}
            </button>
          </div>

          {apkStatusMessage && (
            <p
              className={`text-xs leading-relaxed rounded-xl px-3 py-2 border ${
                apkStatusMessage.tone === 'success'
                  ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-200'
                  : 'bg-amber-500/15 border-amber-400/30 text-amber-200'
              }`}
            >
              {apkStatusMessage.text}
            </p>
          )}
        </div>
      </div>

      {/* LIVE MORNYE-EXTENSION REPOSITORY + WORKING SEARCH */}
      <div className="glass-surface rounded-2xl p-4 space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white flex items-center gap-2">
              <Puzzle size={16} style={{ color: 'var(--vw-primary)' }} />
              Mornye-Extension Repository
            </p>
            <p className="text-[11px] text-white/60 truncate mt-0.5">
              {registry?.extensions.length ?? 0} verified extensions ·{' '}
              {registry?.fallbackUsed ? 'Offline snapshot ready' : 'Live GitHub synced'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void fetchRegistry(true)}
            disabled={refreshing}
            className="h-8 px-3 rounded-full glass-button text-[11px] font-semibold text-white inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60"
          >
            <RefreshCw size={12} className={refreshing ? 'animate-spin' : ''} />
            {refreshing ? 'Syncing...' : 'Refresh Repo'}
          </button>
        </div>

        {/* Repository URL Bar */}
        <form onSubmit={handleSaveRepo} className="flex flex-col sm:flex-row gap-2">
          <input
            type="url"
            value={repoUrlInput}
            onChange={(e) => setRepoUrlInput(e.target.value)}
            aria-label="Mornye Extension Repository JSON URL"
            className="flex-1 h-9 px-3 rounded-xl bg-white/[0.08] border border-white/20 text-[11px] text-white font-mono focus:outline-none focus:border-white/50"
          />
          <button
            type="submit"
            className="h-9 px-4 rounded-full bg-pulse-gradient text-xs font-semibold text-white shrink-0"
          >
            Load Repo
          </button>
        </form>

        {/* Live Extension Catalog Search (actually plays & downloads from JioSaavn, Deezer, Apple Music, YT Music!) */}
        <div className="rounded-xl border border-white/15 bg-white/[0.05] p-3 space-y-2.5">
          <p className="text-xs font-semibold text-white flex items-center gap-1.5">
            <Search size={13} style={{ color: 'var(--vw-tertiary)' }} />
            Search &amp; Stream Live via Enabled Extensions
          </p>
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'jiosaavn', label: 'JioSaavn' },
              { id: 'apple-music', label: 'Apple Music' },
              { id: 'deezer', label: 'Deezer' },
              { id: 'ytmusic-spotiflac', label: 'YouTube Music' },
            ].map((adapter) => (
              <button
                key={adapter.id}
                type="button"
                onClick={() => setActiveSearchExt(adapter.id)}
                className={`h-7 px-3 rounded-full text-[11px] font-semibold transition-all ${
                  activeSearchExt === adapter.id
                    ? 'bg-pulse-gradient text-white shadow-pulse-glow'
                    : 'bg-white/[0.08] text-white/75 hover:text-white'
                }`}
              >
                {adapter.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleExtensionSearch} className="flex gap-2">
            <input
              type="text"
              value={extQuery}
              onChange={(e) => setExtQuery(e.target.value)}
              placeholder="Search any song (e.g. Sariyaagi, Kesariya, Blinding Lights)..."
              className="flex-1 h-9 px-3.5 rounded-full bg-white/[0.08] border border-white/20 text-xs text-white placeholder:text-white/45 focus:outline-none focus:border-white/50"
            />
            <button
              type="submit"
              disabled={extSearching || !extQuery.trim()}
              className="h-9 px-4 rounded-full bg-pulse-gradient text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-50 shrink-0"
            >
              {extSearching ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
              Search
            </button>
          </form>

          {extSearchNote && <p className="text-[11px] text-amber-200">{extSearchNote}</p>}

          {extResults.length > 0 && (
            <div className="space-y-1.5 pt-1 max-h-52 overflow-y-auto pr-1">
              {extResults.map((track) => {
                const saved = offlineIds.has(track.id);
                return (
                  <div
                    key={track.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.06] border border-white/15 p-2"
                  >
                    <button
                      type="button"
                      onClick={() => onPlayTrack(track, extResults, `Extension · ${activeSearchExt}`)}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                    >
                      <div className="w-9 h-9 rounded-lg overflow-hidden shrink-0">
                        <ArtworkImage src={track.thumbnail} alt={track.title} className="w-full h-full" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">{track.title}</p>
                        <p className="text-[10px] text-white/60 truncate">{track.artist}</p>
                      </div>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onPlayTrack(track, extResults, `Extension · ${activeSearchExt}`)}
                        aria-label={`Play ${track.title}`}
                        className="w-8 h-8 rounded-full glass-button flex items-center justify-center text-white"
                      >
                        <Play size={12} className="fill-white ml-0.5" />
                      </button>
                      {onAddTrackToQueue && (
                        <button
                          type="button"
                          onClick={() => onAddTrackToQueue(track)}
                          aria-label={`Add ${track.title} to queue`}
                          title="Add to Queue (No Repeats)"
                          className="w-8 h-8 rounded-full glass-button flex items-center justify-center text-white"
                        >
                          <ListPlus size={13} />
                        </button>
                      )}
                      {(() => {
                        const canDownload = isTrackDownloadable(track);
                        const tip = !canDownload
                          ? DOWNLOAD_DISABLED_TOOLTIP
                          : saved
                            ? 'Download / Render offline EQ'
                            : `Download ${track.title}`;
                        return (
                          <button
                            type="button"
                            onClick={() => canDownload && onDownloadOffline(track)}
                            disabled={!canDownload}
                            title={tip}
                            aria-label={tip}
                            className="w-8 h-8 rounded-full glass-button flex items-center justify-center text-white disabled:opacity-35 disabled:cursor-not-allowed"
                          >
                            {saved && canDownload ? (
                              <CheckCircle2 size={13} className="text-emerald-300" />
                            ) : (
                              <Download size={13} />
                            )}
                          </button>
                        );
                      })()}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* EXTENSION SMART SUGGESTIONS & ANTI-REPEAT QUEUE RECOMMENDATIONS */}
        <div className="rounded-xl border border-white/15 bg-white/[0.05] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-white flex items-center gap-1.5">
                <Sparkles size={13} style={{ color: 'var(--vw-primary)' }} />
                Extension Suggestions &amp; Anti-Repeat Queue
              </p>
              <p className="text-[10px] text-white/60">
                Fresh recommendations excluding your current queue &amp; played songs — zero repeats
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {onAddTracksToQueue && sugTracks.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onAddTracksToQueue(
                      sugTracks,
                      `Extension Mix · ${RADIO_LANGUAGES.find((l) => l.key === sugLang)?.label || sugLang}`
                    )
                  }
                  className="h-7 px-3 rounded-full bg-pulse-gradient text-[11px] font-semibold text-white inline-flex items-center gap-1 shadow-pulse-glow"
                >
                  <ListPlus size={12} />
                  Queue All ({sugTracks.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => void loadExtensionSuggestions(sugExt, sugLang, sugMood, true)}
                disabled={sugLoading}
                className="h-7 px-3 rounded-full glass-button text-[11px] font-semibold text-white inline-flex items-center gap-1 disabled:opacity-60"
              >
                <RefreshCw size={11} className={sugLoading ? 'animate-spin' : ''} />
                Fresh Picks
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'all', label: 'All Extensions Mix' },
              { id: 'jiosaavn', label: 'JioSaavn' },
              { id: 'apple-music', label: 'Apple Music' },
              { id: 'deezer', label: 'Deezer' },
              { id: 'ytmusic-spotiflac', label: 'YouTube Music' },
            ].map((src) => (
              <button
                key={src.id}
                type="button"
                onClick={() => setSugExt(src.id)}
                className={`h-7 px-2.5 rounded-full text-[10px] font-semibold transition-all ${
                  sugExt === src.id
                    ? 'bg-pulse-gradient text-white'
                    : 'bg-white/[0.08] text-white/75 hover:text-white'
                }`}
              >
                {src.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {RADIO_LANGUAGES.map((l) => (
              <button
                key={l.key}
                type="button"
                onClick={() => setSugLang(l.key)}
                className={`h-6 px-2.5 rounded-full text-[10px] font-medium transition-all ${
                  sugLang === l.key
                    ? 'bg-white/25 text-white border border-white/35'
                    : 'bg-white/[0.06] text-white/65 hover:text-white'
                }`}
              >
                {l.label}
              </button>
            ))}
            <span className="text-white/25 text-xs self-center">·</span>
            {LANGUAGE_MOOD_CARDS.slice(0, 5).map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={() => setSugMood(m.key)}
                className={`h-6 px-2.5 rounded-full text-[10px] font-medium transition-all ${
                  sugMood === m.key
                    ? 'bg-white/25 text-white border border-white/35'
                    : 'bg-white/[0.06] text-white/65 hover:text-white'
                }`}
              >
                {m.title}
              </button>
            ))}
          </div>

          {sugError && <p className="text-[11px] text-amber-200">{sugError}</p>}

          {sugLoading ? (
            <div className="py-5 flex items-center justify-center gap-2 text-xs text-white/70">
              <Loader2 size={15} className="animate-spin" />
              <span>Building fresh non-repeating recommendations...</span>
            </div>
          ) : sugTracks.length > 0 ? (
            <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
              {sugTracks.map((track) => {
                const saved = offlineIds.has(track.id);
                return (
                  <div
                    key={`ext_sug_${track.id}`}
                    className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.06] border border-white/12 p-2 hover:bg-white/[0.11] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onPlayTrack(track, sugTracks, `Extension Suggestions · ${sugExt}`)
                      }
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                    >
                      <div className="w-9 h-9 rounded-lg overflow-hidden shrink-0">
                        <ArtworkImage src={track.thumbnail} alt={track.title} className="w-full h-full" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">{track.title}</p>
                        <p className="text-[10px] text-white/60 truncate">{track.artist}</p>
                      </div>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          onPlayTrack(track, sugTracks, `Extension Suggestions · ${sugExt}`)
                        }
                        aria-label={`Play ${track.title}`}
                        className="w-8 h-8 rounded-full glass-button flex items-center justify-center text-white"
                      >
                        <Play size={12} className="fill-white ml-0.5" />
                      </button>
                      {onAddTrackToQueue && (
                        <button
                          type="button"
                          onClick={() => onAddTrackToQueue(track)}
                          aria-label={`Queue ${track.title}`}
                          title="Add to Queue (No Repeats)"
                          className="w-8 h-8 rounded-full glass-button flex items-center justify-center text-white"
                        >
                          <ListPlus size={13} />
                        </button>
                      )}
                      {(() => {
                        const canDownload = isTrackDownloadable(track);
                        const tip = !canDownload
                          ? DOWNLOAD_DISABLED_TOOLTIP
                          : saved
                            ? 'Download / Render offline EQ'
                            : `Download ${track.title}`;
                        return (
                          <button
                            type="button"
                            onClick={() => canDownload && onDownloadOffline(track)}
                            disabled={!canDownload}
                            title={tip}
                            aria-label={tip}
                            className="w-8 h-8 rounded-full glass-button flex items-center justify-center text-white disabled:opacity-35 disabled:cursor-not-allowed"
                          >
                            {saved && canDownload ? (
                              <CheckCircle2 size={13} className="text-emerald-300" />
                            ) : (
                              <Download size={13} />
                            )}
                          </button>
                        );
                      })()}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-[11px] text-white/55 text-center py-3">
              Tap Fresh Picks to fetch new songs from your enabled extensions.
            </p>
          )}
        </div>

        <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 flex items-center gap-2 text-[11px] text-white/70">
          <ShieldCheck size={14} className="text-emerald-400 shrink-0" />
          <span>
            SHA-256 verified JSON registry. <strong className="text-emerald-200">Web Active</strong> extensions stream &amp; search directly via Vishal Wave&apos;s safe APIs.
          </span>
        </div>

        {loading && !registry ? (
          <div className="py-6 flex items-center justify-center gap-2 text-xs text-white/70">
            <Loader2 size={16} className="animate-spin" />
            <span>Loading Mornye-Extension registry...</span>
          </div>
        ) : error ? (
          <div className="rounded-xl border border-rose-400/25 bg-rose-500/10 p-3 text-xs text-rose-200 flex items-center justify-between gap-3">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void fetchRegistry(true)}
              className="px-3 py-1 rounded-full bg-white/10 text-white hover:bg-white/20 shrink-0"
            >
              Retry
            </button>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 gap-2.5">
            {registry?.extensions.map((ext) => {
              const isEnabled = enabledIds.includes(ext.id);
              return (
                <div
                  key={ext.id}
                  className={`rounded-xl border p-3 space-y-2 transition-colors ${
                    isEnabled
                      ? 'bg-white/[0.10] border-white/35'
                      : 'bg-white/[0.04] border-white/12'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Package size={13} className="text-white/75 shrink-0" />
                        <p className="text-xs font-bold text-white truncate">{ext.displayName}</p>
                        <span className="text-[10px] font-mono text-white/55">v{ext.version}</span>
                      </div>
                      <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                        <span
                          className={`text-[9px] font-semibold px-2 py-0.5 rounded-full ${
                            ext.webNativeSupported
                              ? 'bg-emerald-500/20 text-emerald-200'
                              : 'bg-white/10 text-white/70'
                          }`}
                        >
                          {ext.webNativeSupported ? 'Web Active' : 'Native .sflx Catalog'}
                        </span>
                        <span className="text-[9px] uppercase tracking-wide text-white/45">
                          {ext.category}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={isEnabled}
                      aria-label={`Toggle ${ext.displayName} extension`}
                      onClick={() => toggleExtension(ext.id)}
                      className={`w-10 h-5 rounded-full p-0.5 transition-colors shrink-0 ${
                        isEnabled ? 'bg-pulse-gradient' : 'bg-white/15'
                      }`}
                    >
                      <span
                        className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                          isEnabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {ext.description && (
                    <p className="text-[11px] text-white/75 leading-snug line-clamp-2">
                      {ext.description}
                    </p>
                  )}

                  <p className="text-[10px] text-white/55 leading-snug">{ext.runtimeNote}</p>

                  {ext.sha256 && (
                    <p className="text-[9px] font-mono text-white/40 truncate" title={ext.sha256}>
                      SHA-256: {ext.sha256.slice(0, 16)}…{ext.sha256.slice(-8)}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
