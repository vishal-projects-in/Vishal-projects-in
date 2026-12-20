import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchJsonWithTimeout, NetworkRequestError } from '../lib/network';
import { getOfflinePlaybackUrls } from '../lib/offlineDb';
import { fetchDirectLrcLib } from '../lib/staticApiFallback';
import {
  prepareLyricsDocumentForPlayback,
  refineLyricsWithAudioOnsets,
} from '../lib/vocalAlignment';
import {
  ALL_LYRICS_PROVIDERS,
  LyricsDocument,
  LyricsProviderId,
  LyricsProviderMeta,
  LyricsSettings,
} from '../types/lyrics';
import { Track } from '../types/music';

const LYRICS_STORAGE_CACHE_KEY = 'vishalwave_lyrics_cache_v1';
const MAX_CACHED_SONGS = 45;

interface CachedEntry {
  key: string;
  trackId?: string;
  normalizedLabel?: string;
  durationSeconds?: number;
  doc: LyricsDocument;
  savedAt: number;
}

function normalizeLabel(title: string, artist: string): string {
  return `${title}::${artist}`
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function readPersistentCache(): CachedEntry[] {
  try {
    const raw = localStorage.getItem(LYRICS_STORAGE_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CachedEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function isCacheDurationCompatible(
  entry: CachedEntry,
  track: Track,
  maxDiffSec: number
): boolean {
  if (!track.durationSeconds || track.durationSeconds <= 20) return true;
  if (!entry.durationSeconds || entry.durationSeconds <= 20) return true;
  return Math.abs(entry.durationSeconds - track.durationSeconds) <= maxDiffSec;
}

function findCachedLyrics(
  entries: CachedEntry[],
  exactKey: string,
  track: Track
): CachedEntry | undefined {
  const exact = entries.find((e) => e.key === exactKey && isCacheDurationCompatible(e, track, 12));
  if (exact) return exact;
  const trackKey = track.originalVideoId || track.videoId || track.id;
  const byTrackId = entries.find(
    (e) =>
      ((e.trackId && e.trackId === trackKey) || e.key.startsWith(`${trackKey}::`)) &&
      isCacheDurationCompatible(e, track, 12)
  );
  if (byTrackId) return byTrackId;
  const norm = normalizeLabel(track.title, track.artist);
  if (norm.length >= 4) {
    return entries.find(
      (e) => e.normalizedLabel === norm && isCacheDurationCompatible(e, track, 8)
    );
  }
  return undefined;
}

function writePersistentCache(entries: CachedEntry[]): void {
  try {
    localStorage.setItem(
      LYRICS_STORAGE_CACHE_KEY,
      JSON.stringify(entries.slice(0, MAX_CACHED_SONGS))
    );
  } catch {
    // Evict older entries if localStorage is near quota
    try {
      localStorage.setItem(
        LYRICS_STORAGE_CACHE_KEY,
        JSON.stringify(entries.slice(0, 15))
      );
    } catch {
      // Ignore storage quota issues cleanly
    }
  }
}

export function clearCachedLyrics(): void {
  try {
    localStorage.removeItem(LYRICS_STORAGE_CACHE_KEY);
  } catch {
    // Ignore
  }
}

export function useLyricsEngine(
  currentTrack: Track | null,
  lyricsSettings: LyricsSettings,
  isOnline = true,
  reconnectEpoch = 0
) {
  const [providers, setProviders] = useState<LyricsProviderMeta[]>(() =>
    ALL_LYRICS_PROVIDERS.map((p) => ({
      id: p.id,
      name: p.name,
      shortName: p.shortName,
      available: isOnline,
      supportsWordSync: ['apple_music', 'betterlyrics', 'kugou', 'netease', 'youtube_captions'].includes(p.id),
      supportsLineSync: p.id !== 'genius',
      supportsPlain: ['lrclib', 'youtube_music', 'genius'].includes(p.id),
      statusNote: isOnline ? 'Checking provider...' : 'Requires internet',
      priority: p.defaultPriority,
    }))
  );

  const [rawDoc, setRawDoc] = useState<LyricsDocument | null>(null);
  const [lyricsDoc, setLyricsDoc] = useState<LyricsDocument | null>(null);
  const [loading, setLoading] = useState(false);
  const [excludedProviders, setExcludedProviders] = useState<LyricsProviderId[]>([]);
  const [manualProviderOverride, setManualProviderOverride] = useState<LyricsProviderId | null>(null);

  const memoryCacheRef = useRef<Map<string, LyricsDocument>>(new Map());
  const abortRef = useRef<AbortController | null>(null);
  const lastFetchedOfflineRef = useRef<boolean>(false);

  // Fetch live provider availability matrix when online (and refresh cleanly on reconnect)
  useEffect(() => {
    if (!isOnline) {
      setProviders((prev) =>
        prev.map((p) => ({
          ...p,
          available: false,
          statusNote: 'Offline — cached lyrics only',
        }))
      );
      return;
    }

    let active = true;
    fetchJsonWithTimeout<{ providers?: LyricsProviderMeta[] }>('/api/lyrics/providers', {}, 7000)
      .then((data) => {
        if (active && Array.isArray(data?.providers) && data.providers.length > 0) {
          setProviders(data.providers);
        }
      })
      .catch(() => {
        // Keep defaults cleanly
      });
    return () => {
      active = false;
    };
  }, [isOnline, reconnectEpoch]);

  // Reset per-track provider override/exclusions whenever song changes
  useEffect(() => {
    setExcludedProviders((prev) => (prev.length === 0 ? prev : []));
    setManualProviderOverride(null);
    lastFetchedOfflineRef.current = false;
  }, [currentTrack?.id]);

  // Apply/re-apply forced alignment whenever rawDoc or enableForcedAlignment changes
  useEffect(() => {
    if (!rawDoc) {
      setLyricsDoc(null);
      return;
    }
    const prepared = prepareLyricsDocumentForPlayback(
      rawDoc,
      lyricsSettings.enableForcedAlignment
    );
    setLyricsDoc(prepared);

    // If track has a cached offline/local audio blob and only line-sync, run real Web Audio vocal-onset refinement!
    if (
      currentTrack &&
      lyricsSettings.enableForcedAlignment &&
      !prepared.hasNativeWordSync &&
      prepared.lines.length > 0 &&
      !prepared.audioAligned
    ) {
      let cancelled = false;
      getOfflinePlaybackUrls(currentTrack.id)
        .then(async (urls) => {
          if (cancelled || !urls.audioUrl) {
            if (urls.audioUrl) URL.revokeObjectURL(urls.audioUrl);
            if (urls.coverUrl) URL.revokeObjectURL(urls.coverUrl);
            return;
          }
          try {
            const resp = await fetch(urls.audioUrl);
            const blob = await resp.blob();
            const refined = await refineLyricsWithAudioOnsets(prepared, blob);
            if (!cancelled && refined.audioAligned) {
              setLyricsDoc(refined);
            }
          } finally {
            if (urls.audioUrl) URL.revokeObjectURL(urls.audioUrl);
            if (urls.coverUrl) URL.revokeObjectURL(urls.coverUrl);
          }
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }
  }, [rawDoc, lyricsSettings.enableForcedAlignment, currentTrack]);

  const fetchLyrics = useCallback(
    async (
      track: Track,
      options?: {
        manualProvider?: LyricsProviderId | null;
        exclude?: LyricsProviderId[];
        bypassCache?: boolean;
      }
    ) => {
      const manual = options?.manualProvider ?? null;
      const exclude = options?.exclude ?? [];
      const preferred = lyricsSettings.preferredProvider;
      const autoFallback = lyricsSettings.autoFallback;

      const trackKey = track.originalVideoId || track.videoId || track.id;
      const cacheKey = `${trackKey}::${manual || preferred}::${[...exclude].sort().join(',')}`;

      if (!options?.bypassCache) {
        const memHit = memoryCacheRef.current.get(cacheKey);
        if (memHit) {
          lastFetchedOfflineRef.current = false;
          setRawDoc({ ...memHit, cached: true });
          setLoading(false);
          return;
        }
        const stored = findCachedLyrics(readPersistentCache(), cacheKey, track);
        if (stored) {
          lastFetchedOfflineRef.current = false;
          memoryCacheRef.current.set(cacheKey, stored.doc);
          setRawDoc({ ...stored.doc, cached: true });
          setLoading(false);
          return;
        }
      }

      // Stop failing network requests when offline and show honest offline lyrics message
      if (!isOnline) {
        abortRef.current?.abort();
        lastFetchedOfflineRef.current = true;
        setLoading(false);
        setRawDoc({
          trackKey: track.id,
          providerId: null,
          providerName: 'Offline Cache',
          status: 'provider_unavailable',
          rawProviderStatus: 'provider_unavailable',
          sourceFormat: 'none',
          hasNativeWordSync: false,
          hasEstimatedWordSync: false,
          message:
            'You are offline and no cached lyrics are saved for this song yet. Connect to the internet to load lyrics.',
          attemptedProviders: [],
          lines: [],
          fetchedAt: Date.now(),
        });
        return;
      }

      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setLoading(true);

      try {
        const params = new URLSearchParams({
          title: track.title,
          artist: track.artist,
          preferred,
          autoFallback: String(autoFallback),
        });
        if (track.originalVideoId || track.videoId) {
          params.set('videoId', track.originalVideoId || track.videoId);
        }
        if (track.album) params.set('album', track.album);
        if (track.durationSeconds > 0) {
          params.set('duration', String(Math.round(track.durationSeconds)));
        }
        if (manual) params.set('provider', manual);
        if (exclude.length > 0) params.set('exclude', exclude.join(','));

        let doc = await fetchJsonWithTimeout<LyricsDocument>(
          `/api/lyrics?${params.toString()}`,
          { signal: ctrl.signal },
          15_000
        );
        if (ctrl.signal.aborted) return;

        // If server returned provider_unavailable (or empty while autoFallback is on), rescue directly via CORS LRCLIB!
        if (
          (doc.status === 'provider_unavailable' || doc.status === 'no_lyrics_found') &&
          autoFallback
        ) {
          const directRescue = await fetchDirectLrcLib(
            track.title,
            track.artist,
            track.durationSeconds || undefined
          );
          if (ctrl.signal.aborted) return;
          if (directRescue.lines.length > 0 || directRescue.plainLyrics) {
            doc = directRescue;
          }
        }

        lastFetchedOfflineRef.current = false;
        setRawDoc(doc);

        if (doc.status !== 'provider_unavailable') {
          memoryCacheRef.current.set(cacheKey, doc);
          const existing = readPersistentCache().filter((e) => e.key !== cacheKey);
          writePersistentCache([
            {
              key: cacheKey,
              trackId: trackKey,
              normalizedLabel: normalizeLabel(track.title, track.artist),
              durationSeconds: track.durationSeconds > 20 ? Math.round(track.durationSeconds) : undefined,
              doc,
              savedAt: Date.now(),
            },
            ...existing,
          ]);
        }
      } catch (err) {
        if (err instanceof NetworkRequestError && err.kind === 'aborted') return;
        if ((err as Error).name === 'AbortError') return;

        // Network/timeout rescue directly from browser via LRCLIB before showing Provider Unavailable!
        try {
          const directRescue = await fetchDirectLrcLib(
            track.title,
            track.artist,
            track.durationSeconds || undefined
          );
          if (ctrl.signal.aborted) return;
          if (directRescue.lines.length > 0 || directRescue.plainLyrics) {
            lastFetchedOfflineRef.current = false;
            setRawDoc(directRescue);
            memoryCacheRef.current.set(cacheKey, directRescue);
            return;
          }
        } catch {
          // Fall through cleanly
        }

        lastFetchedOfflineRef.current = true;
        setRawDoc({
          trackKey: track.id,
          providerId: manual || null,
          providerName: manual || 'None',
          status: 'provider_unavailable',
          rawProviderStatus: 'provider_unavailable',
          sourceFormat: 'none',
          hasNativeWordSync: false,
          hasEstimatedWordSync: false,
          message:
            err instanceof NetworkRequestError
              ? err.message
              : 'Unable to reach lyrics providers right now. Try again in a moment.',
          attemptedProviders: [],
          lines: [],
          fetchedAt: Date.now(),
        });
      } finally {
        if (!ctrl.signal.aborted) {
          setLoading(false);
        }
      }
    },
    [isOnline, lyricsSettings.autoFallback, lyricsSettings.preferredProvider]
  );

  // Auto-fetch verified lyrics whenever track, preferred provider, or manual selection changes
  useEffect(() => {
    if (!currentTrack) {
      setRawDoc(null);
      setLyricsDoc(null);
      setLoading(false);
      return;
    }
    void fetchLyrics(currentTrack, {
      manualProvider: manualProviderOverride,
      exclude: excludedProviders,
    });
  }, [currentTrack, manualProviderOverride, excludedProviders, fetchLyrics]);

  // Automatically retry lyrics once when internet reconnects after an offline miss
  useEffect(() => {
    if (reconnectEpoch > 0 && isOnline && currentTrack && lastFetchedOfflineRef.current) {
      void fetchLyrics(currentTrack, {
        manualProvider: manualProviderOverride,
        exclude: excludedProviders,
        bypassCache: true,
      });
    }
  }, [reconnectEpoch, isOnline, currentTrack, manualProviderOverride, excludedProviders, fetchLyrics]);

  const selectProviderManually = useCallback((providerId: LyricsProviderId | 'auto') => {
    if (providerId === 'auto') {
      setManualProviderOverride(null);
      setExcludedProviders([]);
    } else {
      setManualProviderOverride(providerId);
    }
  }, []);

  const tryAnotherSource = useCallback(() => {
    if (!currentTrack) return;
    const currentProv = lyricsDoc?.providerId || manualProviderOverride;
    setManualProviderOverride(null);
    setExcludedProviders((prev) => {
      const next = currentProv && !prev.includes(currentProv) ? [...prev, currentProv] : prev;
      const availableCount = providers.filter((p) => p.available).length;
      if (next.length >= Math.max(1, availableCount)) {
        return [];
      }
      return next;
    });
  }, [currentTrack, lyricsDoc?.providerId, manualProviderOverride, providers]);

  const clearCacheAndRefetch = useCallback(() => {
    memoryCacheRef.current.clear();
    clearCachedLyrics();
    if (currentTrack) {
      void fetchLyrics(currentTrack, {
        manualProvider: manualProviderOverride,
        exclude: excludedProviders,
        bypassCache: true,
      });
    }
  }, [currentTrack, excludedProviders, fetchLyrics, manualProviderOverride]);

  return {
    providers,
    lyricsDoc,
    loading,
    manualProviderOverride,
    selectProviderManually,
    tryAnotherSource,
    clearCacheAndRefetch,
  };
}
