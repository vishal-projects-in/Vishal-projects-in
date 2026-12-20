import { useCallback, useEffect, useRef, useState } from 'react';
import { hasActiveDspEffect, VishalWaveDspChain } from '../lib/audioDsp';
import { fetchJsonWithTimeout, resolveApiUrl } from '../lib/network';
import { getOfflinePlaybackUrls } from '../lib/offlineDb';
import {
  getAdaptiveQualityLabel,
  getBrowserConnection,
  loadYouTubeIframeApi,
  qualityToYouTubeSetting,
  YTPlayerInstance,
} from '../lib/youtubePlayer';
import { AudioEngineSettings, Track, YouTubeDspMixMode } from '../types/music';

export type RepeatMode = 'off' | 'all' | 'one';
export type PlaybackSourceMode = 'youtube' | 'offline_blob' | 'native_stream';

function isHtmlAudioMode(mode: PlaybackSourceMode): boolean {
  return mode === 'offline_blob' || mode === 'native_stream';
}

function applySafeAudioSeek(audio: HTMLAudioElement, targetSec: number): void {
  const safeSec = Math.max(0, Number.isFinite(targetSec) ? targetSec : 0);
  if (safeSec <= 0.1) return;
  const doSeek = () => {
    try {
      const maxPos =
        Number.isFinite(audio.duration) && audio.duration > 1 ? Math.max(0, audio.duration - 0.5) : safeSec;
      audio.currentTime = Math.min(safeSec, maxPos);
    } catch {
      // Ignore transient seek failure
    }
  };
  if (audio.readyState >= 1) {
    doSeek();
  } else {
    const onMeta = () => {
      audio.removeEventListener('loadedmetadata', onMeta);
      doSeek();
    };
    audio.addEventListener('loadedmetadata', onMeta);
  }
}

function canonicalSongKey(title: string): string {
  return (title || '')
    .toLowerCase()
    .replace(/[\(\[\{].*?[\)\]\}]/g, ' ')
    .replace(/\b(official|video|audio|lyric|lyrics|lyrical|full|song|hd|4k|8k|8d|16d|3d|360|dolby|atmos|bass|boosted|boost|spatial|surround|slowed|reverb|topic|remix|cover|from|feat|ft|with|by|the)\b/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const COMPILATION_RE = /\b(jukebox|mashup|medley|nonstop|non-stop|compilation|full album|best of|top \d+|1 hour|10 hours|playlist)\b/i;

export function dedupeTrackList(tracks: Track[], preserveTrackId?: string): Track[] {
  const seenIds = new Set<string>();
  const seenTitles = new Set<string>();
  const out: Track[] = [];
  const preserved = preserveTrackId ? tracks.find((t) => t && t.id === preserveTrackId) : undefined;
  const preservedKey = preserved ? canonicalSongKey(preserved.title) : '';

  for (const t of tracks) {
    if (!t || !t.id) continue;
    const isPreserved = Boolean(preserveTrackId && t.id === preserveTrackId);
    const baseVid = t.originalVideoId || t.videoId || t.id;
    const titleKey = canonicalSongKey(t.title);

    // If another track earlier in the list shares the clicked track's title, skip the earlier duplicate
    // so the exact song the user clicked is NEVER dropped!
    if (!isPreserved && preservedKey.length >= 4 && titleKey === preservedKey) {
      continue;
    }
    if (!isPreserved) {
      if (seenIds.has(t.id) || seenIds.has(t.videoId) || seenIds.has(baseVid)) continue;
      if (titleKey.length >= 4 && seenTitles.has(titleKey)) continue;
    }

    seenIds.add(t.id);
    if (t.videoId) seenIds.add(t.videoId);
    if (baseVid) seenIds.add(baseVid);
    if (titleKey.length >= 4) seenTitles.add(titleKey);
    out.push(t);
  }
  return out;
}

function isSameSongTitle(requestedTitle: string, candidateTitle: string, candidateRawTitle?: string): boolean {
  const reqRaw = (requestedTitle || '').trim();
  const candCombined = `${candidateTitle || ''} ${candidateRawTitle || ''}`.trim();
  if (!reqRaw || !candCombined) return false;
  if (COMPILATION_RE.test(candCombined) && !COMPILATION_RE.test(reqRaw)) return false;

  const reqKey = canonicalSongKey(reqRaw);
  const candKey = canonicalSongKey(candCombined);
  if (!candKey) return false;

  const rawTokens = reqKey.split(/\s+/).filter(Boolean);
  const longTokens = rawTokens.filter((t) => t.length >= 2);
  const reqTokens = longTokens.length > 0 ? longTokens : rawTokens;

  if (reqTokens.length === 0) {
    const fbA = reqRaw.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    const fbB = candCombined.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    return fbA.length >= 2 && fbB.includes(fbA);
  }

  const candTokenSet = new Set(candKey.split(/\s+/).filter(Boolean));
  let hits = 0;
  for (const tok of reqTokens) {
    if (candTokenSet.has(tok) || (tok.length >= 4 && candKey.includes(tok))) {
      hits += 1;
    }
  }
  if (reqTokens.length <= 2) return hits === reqTokens.length;
  return hits / reqTokens.length >= 0.75;
}

interface UseMusicEngineOptions {
  audioSettings: AudioEngineSettings;
  offlineMode: boolean;
  isOnline?: boolean;
  preferOfflineDownloadedCopy?: boolean;
  onTrackPlayed?: (track: Track) => void;
  onAutoQueueAdded?: (label: string, count: number) => void;
}

export function useMusicEngine({
  audioSettings,
  offlineMode,
  isOnline = true,
  preferOfflineDownloadedCopy = true,
  onTrackPlayed,
  onAutoQueueAdded,
}: UseMusicEngineOptions) {
  const [queue, setQueue] = useState<Track[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(-1);
  const [queueLabel, setQueueLabel] = useState<string>('Vishal Wave Radio');
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(88);
  const [isMuted, setIsMuted] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>('off');
  const [playbackMode, setPlaybackMode] = useState<PlaybackSourceMode>('youtube');
  const [activeCoverOverride, setActiveCoverOverride] = useState<string | null>(null);
  const [playerNotice, setPlayerNotice] = useState<string | null>(null);
  const [isCrossfading, setIsCrossfading] = useState(false);
  const [autoQueueLoading, setAutoQueueLoading] = useState(false);
  const [sleepTimerRemainingSec, setSleepTimerRemainingSec] = useState<number | null>(null);
  const [dspStatus, setDspStatus] = useState<'active' | 'suspended' | 'standby' | 'iframe'>('standby');

  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const ytReadyRef = useRef(false);
  const pendingVideoRef = useRef<{ videoId: string; startSeconds?: number; autoPlay?: boolean } | null>(null);
  const deckARef = useRef<HTMLAudioElement | null>(null);
  const deckBRef = useRef<HTMLAudioElement | null>(null);
  const activeDeckIdRef = useRef<'A' | 'B'>('A');
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const dspRef = useRef<VishalWaveDspChain | null>(null);
  const activeObjectUrlsRef = useRef<string[]>([]);
  const standbyObjectUrlsRef = useRef<string[]>([]);
  const crossfadeTriggeredForTrackRef = useRef<string | null>(null);
  const crossfadeTimerRef = useRef<number | null>(null);
  const crossfadeFadingOutRef = useRef<boolean>(false);
  const crossfadeActiveRef = useRef<{
    outgoing: HTMLAudioElement;
    incoming: HTMLAudioElement;
    startedAtMs: number;
    durationMs: number;
  } | null>(null);
  const standbyPreloadRef = useRef<{
    trackId: string;
    deck: HTMLAudioElement;
    srcUrl: string;
    coverUrl: string | null;
    mode: PlaybackSourceMode;
    ready: boolean;
  } | null>(null);
  const standbyPreloadInFlightRef = useRef<string | null>(null);
  const pendingFadeInSecRef = useRef<number>(0);
  const isVideoPresentationRef = useRef<boolean>(false);
  const recentStallCountRef = useRef<number>(0);
  const [adaptiveQualityLabel, setAdaptiveQualityLabel] = useState<string>(() =>
    getAdaptiveQualityLabel(audioSettings.quality, false, 0)
  );
  const recoveryAttemptsRef = useRef<Map<string, number>>(new Map());
  const triedVideoIdsRef = useRef<Map<string, Set<string>>>(new Map());
  const ytStallTimerRef = useRef<number | null>(null);
  const netRetryTimerRef = useRef<number | null>(null);
  const netRetryCountRef = useRef<number>(0);
  const wasPlayingBeforeNetDropRef = useRef<boolean>(false);
  const resumeAtOnReconnectRef = useRef<number>(0);
  const wasPlayingBeforeBackgroundRef = useRef<boolean>(false);
  const backgroundUserPausedRef = useRef<boolean>(false);
  const pausedByBgSuspensionRef = useRef<boolean>(false);
  const isTransitioningTrackRef = useRef<boolean>(false);
  const lastMediaPosSyncAtRef = useRef<number>(0);
  const handedOffFromYoutubeRef = useRef<boolean>(false);
  const preloadedBgAudioRef = useRef<{
    trackId: string;
    audioUrl: string;
    coverUrl: string | null;
    isRemoteStream?: boolean;
  } | null>(null);
  const prewarmAbortRef = useRef<AbortController | null>(null);
  const resolvedStreamCacheRef = useRef<Map<string, string>>(new Map());
  const prebufferAudioRef = useRef<HTMLAudioElement | null>(null);
  const localErrorRetryRef = useRef<Map<string, number>>(new Map());
  const autoFetchLockRef = useRef<string | null>(null);
  const dspCacheRef = useRef<Map<string, string>>(new Map());
  // Monotonic track load sequence counter: prevents stale async loads, onError recoveries, or stale ENDED events from hijacking the newly clicked song!
  const loadSeqRef = useRef<number>(0);
  const activeTrackIdRef = useRef<string | null>(null);
  const activeTrackRef = useRef<Track | null>(null);
  const activeTargetVideoIdRef = useRef<string | null>(null);
  const wasAutoAdvancedRef = useRef<boolean>(false);
  const lastTrackLoadAtRef = useRef<number>(0);
  // Anti-repeat session memory: ensures recommendations, queue & shuffle NEVER repeat already-heard songs
  const sessionPlayedIdsRef = useRef<Set<string>>(new Set());
  const sessionPlayedTitlesRef = useRef<Set<string>>(new Set());

  const recordTrackAsPlayed = useCallback((track: Track) => {
    if (!track) return;
    if (track.id) sessionPlayedIdsRef.current.add(track.id);
    if (track.videoId) sessionPlayedIdsRef.current.add(track.videoId);
    if (track.originalVideoId) sessionPlayedIdsRef.current.add(track.originalVideoId);
    const key = canonicalSongKey(track.title);
    if (key.length >= 4) sessionPlayedTitlesRef.current.add(key);
  }, []);

  const queueRef = useRef(queue);
  const currentIndexRef = useRef(currentIndex);
  const repeatRef = useRef(repeat);
  const shuffleRef = useRef(shuffle);
  const playbackModeRef = useRef(playbackMode);
  const volumeRef = useRef(volume);
  const mutedRef = useRef(isMuted);
  const settingsRef = useRef(audioSettings);
  const isPlayingRef = useRef(isPlaying);
  const isBufferingRef = useRef(isBuffering);
  const currentTimeRef = useRef(currentTime);
  const durationRef = useRef(duration);
  const isOnlineRef = useRef(isOnline);
  const lastReportedSecRef = useRef(-1);
  // High-precision single-source-of-truth playback clock anchor (zero drift across seek, speed, Bluetooth & background)
  const lastRawYtTimeSecRef = useRef(-1);
  const clockAnchorTrackTimeMsRef = useRef(0);
  const clockAnchorPerfMsRef = useRef(typeof performance !== 'undefined' ? performance.now() : 0);
  const lastAppliedYtQualityRef = useRef<string | null>(null);
  const lastAppliedYtSpeedRef = useRef<number>(audioSettings.playbackSpeed);

  const syncClockAnchor = useCallback((trackTimeSec: number, resetRaw = true) => {
    const safeSec = Math.max(0, Number.isFinite(trackTimeSec) ? trackTimeSec : 0);
    if (resetRaw) lastRawYtTimeSecRef.current = safeSec;
    clockAnchorTrackTimeMsRef.current = safeSec * 1000;
    clockAnchorPerfMsRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
  }, []);

  queueRef.current = queue;
  currentIndexRef.current = currentIndex;
  repeatRef.current = repeat;
  shuffleRef.current = shuffle;
  playbackModeRef.current = playbackMode;
  volumeRef.current = volume;
  mutedRef.current = isMuted;
  settingsRef.current = audioSettings;
  isPlayingRef.current = isPlaying;
  isBufferingRef.current = isBuffering;
  currentTimeRef.current = currentTime;
  durationRef.current = duration;
  isOnlineRef.current = isOnline;

  const currentTrack = currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null;

  const revokeObjectUrls = useCallback(() => {
    for (const url of activeObjectUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    activeObjectUrlsRef.current = [];
  }, []);

  const revokeStandbyObjectUrls = useCallback(() => {
    for (const url of standbyObjectUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    standbyObjectUrlsRef.current = [];
  }, []);

  const getStandbyDeck = useCallback((): HTMLAudioElement | null => {
    return activeDeckIdRef.current === 'A' ? deckBRef.current : deckARef.current;
  }, []);

  const cancelActiveCrossfade = useCallback((stopOutgoing = true) => {
    if (crossfadeTimerRef.current !== null) {
      window.clearInterval(crossfadeTimerRef.current);
      crossfadeTimerRef.current = null;
    }
    const activeCf = crossfadeActiveRef.current;
    if (activeCf) {
      if (stopOutgoing) {
        try {
          activeCf.outgoing.pause();
          activeCf.outgoing.currentTime = 0;
        } catch {
          // Ignore
        }
      }
      const targetGain = mutedRef.current ? 0 : volumeRef.current / 100;
      dspRef.current?.setDeckGain(activeCf.incoming, targetGain);
      dspRef.current?.setDeckGain(activeCf.outgoing, 0);
      crossfadeActiveRef.current = null;
    }
    crossfadeFadingOutRef.current = false;
    setIsCrossfading(false);
  }, []);

  const syncDspStatus = useCallback(() => {
    const mode = playbackModeRef.current;
    if (mode === 'youtube') {
      setDspStatus('iframe');
      return;
    }
    const dsp = dspRef.current;
    const activeEl = audioRef.current;
    if (!dsp || !activeEl) {
      setDspStatus('standby');
      return;
    }
    const diag = dsp.getDiagnostics(activeEl);
    if (!diag.attached || !hasActiveDspEffect(settingsRef.current)) {
      setDspStatus('standby');
    } else if (diag.state === 'running') {
      setDspStatus('active');
    } else {
      setDspStatus('suspended');
    }
  }, []);

  const ensureDspAttachedIfNeeded = useCallback((forceAttach = false) => {
    const dsp = dspRef.current;
    if (!dsp) return;
    if (!forceAttach && !hasActiveDspEffect(settingsRef.current)) {
      syncDspStatus();
      return;
    }
    const baseGain = mutedRef.current ? 0 : volumeRef.current / 100;
    const activeEl = audioRef.current;
    const standbyEl = activeEl === deckARef.current ? deckBRef.current : deckARef.current;
    if (activeEl && !dsp.isAttachedTo(activeEl)) {
      dsp.attach(activeEl, baseGain);
    }
    if (standbyEl && !dsp.isAttachedTo(standbyEl)) {
      dsp.attach(standbyEl, 0);
    }
    dsp.applySettings(settingsRef.current);
    dsp.resumeIfSuspended();
    syncDspStatus();
  }, [syncDspStatus]);

  // Call synchronously inside user click handlers so Android WebView / Median.co always unlocks AudioContext!
  const unlockAndApplyDsp = useCallback(
    (nextSettings: AudioEngineSettings) => {
      settingsRef.current = nextSettings;
      const dsp = dspRef.current;
      if (!dsp) return;
      if (isHtmlAudioMode(playbackModeRef.current) && hasActiveDspEffect(nextSettings)) {
        const baseGain = mutedRef.current ? 0 : volumeRef.current / 100;
        const activeEl = audioRef.current;
        const standbyEl = activeEl === deckARef.current ? deckBRef.current : deckARef.current;
        if (activeEl && !dsp.isAttachedTo(activeEl)) {
          dsp.attach(activeEl, baseGain);
        }
        if (standbyEl && !dsp.isAttachedTo(standbyEl)) {
          dsp.attach(standbyEl, 0);
        }
        dsp.setPlayingState(isPlayingRef.current);
        dsp.applySettings(nextSettings);
        dsp.resumeIfSuspended();
      } else {
        dsp.applySettings(nextSettings);
        dsp.resumeIfSuspended();
      }
      syncDspStatus();
    },
    [syncDspStatus]
  );

  const clearPreloadedBgAudio = useCallback(() => {
    if (prewarmAbortRef.current) {
      prewarmAbortRef.current.abort();
      prewarmAbortRef.current = null;
    }
    const prev = preloadedBgAudioRef.current;
    if (prev) {
      if (!prev.isRemoteStream) {
        if (!activeObjectUrlsRef.current.includes(prev.audioUrl)) {
          URL.revokeObjectURL(prev.audioUrl);
        }
        if (prev.coverUrl && !activeObjectUrlsRef.current.includes(prev.coverUrl)) {
          URL.revokeObjectURL(prev.coverUrl);
        }
      }
      preloadedBgAudioRef.current = null;
    }
  }, []);

  const stopBackgroundKeepaliveElement = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.loop = false;
    audio.dataset.keepalive = '0';
  }, []);

  const syncMediaSessionPosition = useCallback(
    (posSec?: number, durSec?: number, force = false) => {
      if (
        typeof navigator === 'undefined' ||
        !('mediaSession' in navigator) ||
        typeof navigator.mediaSession.setPositionState !== 'function'
      ) {
        return;
      }
      const d = Number.isFinite(durSec) && (durSec as number) > 0 ? (durSec as number) : durationRef.current;
      if (!Number.isFinite(d) || d <= 0) return;

      const now = Date.now();
      if (!force && now - lastMediaPosSyncAtRef.current < 1000) return;
      lastMediaPosSyncAtRef.current = now;

      const rawPos = Number.isFinite(posSec) ? (posSec as number) : currentTimeRef.current;
      const clampedPos = Math.max(0, Math.min(d, Number.isFinite(rawPos) ? rawPos : 0));
      const rate = settingsRef.current.playbackSpeed || 1;

      try {
        navigator.mediaSession.setPositionState({
          duration: d,
          playbackRate: isPlayingRef.current ? rate : 0,
          position: clampedPos,
        });
      } catch {
        // Fallback if browser disallows playbackRate: 0
        try {
          navigator.mediaSession.setPositionState({
            duration: d,
            playbackRate: rate,
            position: clampedPos,
          });
        } catch {
          // Ignore unsupported position state
        }
      }
    },
    []
  );

  const unlockAudioEngine = useCallback(() => {
    dspRef.current?.resumeIfSuspended();
    stopBackgroundKeepaliveElement();
  }, [stopBackgroundKeepaliveElement]);

  const resolveNativeAudioStreamUrl = useCallback(
    async (track: Track, quality: string): Promise<string | null> => {
      if (!track || track.isLocalFile) return null;
      if (!isOnlineRef.current || (typeof navigator !== 'undefined' && !navigator.onLine)) return null;

      const qKey = quality === 'standard' ? 'standard' : 'high';
      const cacheKey = `${track.id}::${qKey}`;
      const cached = resolvedStreamCacheRef.current.get(cacheKey);
      if (cached) return cached;

      try {
        const params = new URLSearchParams({
          title: track.title,
          artist: track.artist || '',
          quality: qKey,
        });
        const vid = track.originalVideoId || track.videoId;
        if (vid && /^[a-zA-Z0-9_-]{11}$/.test(vid)) {
          params.set('videoId', vid);
        }
        if (track.durationSeconds && track.durationSeconds > 20) {
          params.set('duration', String(Math.round(track.durationSeconds)));
        }

        const attemptResolve = async () =>
          fetchJsonWithTimeout<{
            found?: boolean;
            streamUrl?: string;
            durationSeconds?: number;
          }>(`/api/music/stream-resolve?${params.toString()}`, {}, 8000);

        let data = await attemptResolve().catch(() => null);
        if (!data?.found) {
          data = await attemptResolve().catch(() => null);
        }

        if (
          data?.found &&
          typeof data.streamUrl === 'string' &&
          data.streamUrl.startsWith('/api/music/audio-stream')
        ) {
          // Include title/artist/videoId fallback so expired tokens auto-re-resolve after long lock-screen pauses!
          const sep = data.streamUrl.includes('?') ? '&' : '?';
          const fallbackParams = new URLSearchParams({
            title: track.title.slice(0, 120),
            artist: (track.artist || '').slice(0, 100),
            quality: qKey,
          });
          if (vid && /^[a-zA-Z0-9_-]{11}$/.test(vid)) {
            fallbackParams.set('videoId', vid);
          }
          if (track.durationSeconds && track.durationSeconds > 20) {
            fallbackParams.set('duration', String(Math.round(track.durationSeconds)));
          }
          const resilientUrl = resolveApiUrl(`${data.streamUrl}${sep}${fallbackParams.toString()}`);
          if (resolvedStreamCacheRef.current.size >= 120) {
            const firstKey = resolvedStreamCacheRef.current.keys().next().value;
            if (firstKey) resolvedStreamCacheRef.current.delete(firstKey);
          }
          resolvedStreamCacheRef.current.set(cacheKey, resilientUrl);
          return resilientUrl;
        }
      } catch {
        // Fallback smoothly to YouTube stream
      }
      return null;
    },
    []
  );

  // Pre-buffer the next song in queue silently so lock-screen auto-advance has 0ms loading!
  const prebufferNextTrackAudio = useCallback(
    async (activeTrackId: string) => {
      if (!isOnlineRef.current || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
      const q = queueRef.current;
      const idx = currentIndexRef.current;
      if (q.length < 2 || idx < 0) return;
      const nextIdx = idx + 1 < q.length ? idx + 1 : repeatRef.current === 'all' ? 0 : -1;
      if (nextIdx < 0 || !q[nextIdx] || q[nextIdx].isLocalFile) return;

      const nextTrack = q[nextIdx];
      const streamUrl = await resolveNativeAudioStreamUrl(nextTrack, settingsRef.current.quality);
      if (!streamUrl || activeTrackIdRef.current !== activeTrackId) return;

      if (!prebufferAudioRef.current && typeof Audio !== 'undefined') {
        const pb = new Audio();
        pb.preload = 'metadata';
        pb.muted = true;
        pb.volume = 0;
        prebufferAudioRef.current = pb;
      }
      if (prebufferAudioRef.current) {
        const conn = (navigator as Navigator & { connection?: { effectiveType?: string; saveData?: boolean } }).connection;
        const isSlowOrSave = Boolean(
          conn?.saveData ||
            conn?.effectiveType === 'slow-2g' ||
            conn?.effectiveType === '2g' ||
            conn?.effectiveType === '3g'
        );
        // Never compete with the active song for bandwidth on slow/cellular networks!
        prebufferAudioRef.current.preload = isSlowOrSave ? 'metadata' : 'auto';
        if (isSlowOrSave) return;
      }
      if (prebufferAudioRef.current && prebufferAudioRef.current.src !== new URL(streamUrl, window.location.origin).href) {
        prebufferAudioRef.current.src = streamUrl;
        try {
          prebufferAudioRef.current.load();
        } catch {
          // Ignore browser preload hints
        }
      }
    },
    [resolveNativeAudioStreamUrl]
  );

  // Pre-cache either genuine full-length Offline Vault audio OR full-length native stream for seamless lock-screen handoff!
  const prewarmBackgroundAudio = useCallback(
    async (track: Track, loadSeq: number) => {
      if (!track || track.isLocalFile) return;
      clearPreloadedBgAudio();

      try {
        const offlineUrls = await getOfflinePlaybackUrls(track.id);
        if (loadSeq !== loadSeqRef.current || activeTrackIdRef.current !== track.id) {
          if (offlineUrls.audioUrl) URL.revokeObjectURL(offlineUrls.audioUrl);
          if (offlineUrls.coverUrl) URL.revokeObjectURL(offlineUrls.coverUrl);
          return;
        }
        if (offlineUrls.audioUrl) {
          preloadedBgAudioRef.current = {
            trackId: track.id,
            audioUrl: offlineUrls.audioUrl,
            coverUrl: offlineUrls.coverUrl,
            isRemoteStream: false,
          };
          return;
        }
        if (offlineUrls.coverUrl) URL.revokeObjectURL(offlineUrls.coverUrl);

        const streamUrl = await resolveNativeAudioStreamUrl(track, settingsRef.current.quality);
        if (
          streamUrl &&
          loadSeq === loadSeqRef.current &&
          activeTrackIdRef.current === track.id
        ) {
          preloadedBgAudioRef.current = {
            trackId: track.id,
            audioUrl: streamUrl,
            coverUrl: null,
            isRemoteStream: true,
          };
        }
      } catch {
        // Ignore prewarm lookup errors
      }
    },
    [clearPreloadedBgAudio, resolveNativeAudioStreamUrl]
  );

  useEffect(() => {
    loadYouTubeIframeApi().catch(() => undefined);
  }, []);

  useEffect(() => {
    const createDeck = (): HTMLAudioElement => {
      const el = new Audio();
      el.preload = 'auto';
      el.crossOrigin = 'anonymous';
      el.setAttribute('playsinline', 'true');
      el.setAttribute('webkit-playsinline', 'true');
      (el as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
      el.volume = volumeRef.current / 100;
      if ('preservesPitch' in el) {
        el.preservesPitch = true;
      }
      return el;
    };

    const deckA = createDeck();
    const deckB = createDeck();
    deckB.volume = 0;
    deckARef.current = deckA;
    deckBRef.current = deckB;
    activeDeckIdRef.current = 'A';
    audioRef.current = deckA;

    const dsp = new VishalWaveDspChain();
    dsp.setStateChangeListener(() => {
      syncDspStatus();
    });
    dspRef.current = dsp;

    let localStallTimer: number | null = null;
    const clearLocalStallTimer = () => {
      if (localStallTimer !== null) {
        window.clearTimeout(localStallTimer);
        localStallTimer = null;
      }
    };

    const bindDeckEvents = (el: HTMLAudioElement) => {
      const isPrimary = () => el === audioRef.current;

      const handleTimeUpdate = () => {
        if (!isPrimary() || !isHtmlAudioMode(playbackModeRef.current)) return;
        const t = el.currentTime || 0;
        currentTimeRef.current = t;
        const sec = Math.floor(t);
        if (sec !== lastReportedSecRef.current) {
          lastReportedSecRef.current = sec;
          setCurrentTime(t);
        }
        if (
          Number.isFinite(el.duration) &&
          el.duration > 0 &&
          Math.abs(el.duration - durationRef.current) > 0.5
        ) {
          durationRef.current = el.duration;
          setDuration(el.duration);
          syncMediaSessionPosition(t, el.duration, true);
        } else {
          syncMediaSessionPosition(t, durationRef.current, false);
        }
        // Keep DSP AudioContext awake on Android/Median.co while playing
        if (isPlayingRef.current && dsp.isAttachedTo(el)) {
          dsp.resumeIfSuspended();
        }
      };

      const handlePlay = () => {
        if (!isPrimary() || !isHtmlAudioMode(playbackModeRef.current)) return;
        clearLocalStallTimer();
        isTransitioningTrackRef.current = false;
        pausedByBgSuspensionRef.current = false;
        ensureDspAttachedIfNeeded(false);
        if (dsp.isAttachedTo(el)) {
          dsp.setPlayingState(true);
          dsp.applySettings(settingsRef.current);
        }
        setIsPlaying(true);
        setIsBuffering(false);
        syncMediaSessionPosition(el.currentTime || 0, el.duration || durationRef.current, true);
      };

      const handlePlaying = () => {
        if (!isPrimary() || !isHtmlAudioMode(playbackModeRef.current)) return;
        clearLocalStallTimer();
        isTransitioningTrackRef.current = false;
        pausedByBgSuspensionRef.current = false;
        if (dsp.isAttachedTo(el)) {
          dsp.setPlayingState(true);
        }
        setIsPlaying(true);
        setIsBuffering(false);
        syncMediaSessionPosition(el.currentTime || 0, el.duration || durationRef.current, true);
      };

      const handleCanPlay = () => {
        if (
          standbyPreloadRef.current &&
          standbyPreloadRef.current.deck === el
        ) {
          standbyPreloadRef.current.ready = true;
        }
        if (!isPrimary() || !isHtmlAudioMode(playbackModeRef.current)) return;
        clearLocalStallTimer();
        setIsBuffering(false);
      };

      const handleWaitingOrStalled = () => {
        if (!isPrimary() || !isHtmlAudioMode(playbackModeRef.current) || !isPlayingRef.current) return;
        setIsBuffering(true);
        clearLocalStallTimer();
        localStallTimer = window.setTimeout(() => {
          if (!isPrimary() || !isHtmlAudioMode(playbackModeRef.current) || !isPlayingRef.current) return;
          if (dsp.isAttachedTo(el)) dsp.resumeIfSuspended();
          if (el.paused) {
            el.play().catch(() => undefined);
          }
          // If still stalled after 5.5s, ONLY reset the stream if download actually stopped (networkState !== 2)
          // or has an error — never wipe an actively buffering stream back to zero bytes!
          localStallTimer = window.setTimeout(() => {
            if (
              !isPrimary() ||
              playbackModeRef.current !== 'native_stream' ||
              !isPlayingRef.current ||
              (el.readyState >= 3 && !el.paused)
            ) {
              return;
            }
            if (!el.error && (el.networkState === 2 || el.readyState >= 2)) {
              if (el.paused) el.play().catch(() => undefined);
              return;
            }
            const active = activeTrackRef.current || queueRef.current[currentIndexRef.current];
            if (!active || active.isLocalFile) return;
            const resumeAt = Math.max(0, el.currentTime || currentTimeRef.current || 0);
            const seq = loadSeqRef.current;
            void (async () => {
              const off = await getOfflinePlaybackUrls(active.id).catch(() => null);
              if (seq !== loadSeqRef.current || activeTrackIdRef.current !== active.id) {
                if (off?.audioUrl) URL.revokeObjectURL(off.audioUrl);
                if (off?.coverUrl) URL.revokeObjectURL(off.coverUrl);
                return;
              }
              if (off?.audioUrl) {
                revokeObjectUrls();
                activeObjectUrlsRef.current.push(off.audioUrl);
                if (off.coverUrl) {
                  activeObjectUrlsRef.current.push(off.coverUrl);
                  setActiveCoverOverride(off.coverUrl);
                }
                playbackModeRef.current = 'offline_blob';
                setPlaybackMode('offline_blob');
                el.src = off.audioUrl;
                el.playbackRate = settingsRef.current.playbackSpeed;
                applySafeAudioSeek(el, resumeAt);
                el.play().catch(() => undefined);
                setPlayerNotice('Switched to saved Offline Vault copy for smooth playback');
                return;
              }
              if (off?.coverUrl) URL.revokeObjectURL(off.coverUrl);
              if (!isOnlineRef.current) return;
              const freshUrl = await resolveNativeAudioStreamUrl(active, settingsRef.current.quality);
              if (freshUrl && seq === loadSeqRef.current && activeTrackIdRef.current === active.id) {
                el.crossOrigin = 'anonymous';
                el.src = freshUrl;
                el.playbackRate = settingsRef.current.playbackSpeed;
                applySafeAudioSeek(el, resumeAt);
                el.play().catch(() => undefined);
              }
            })();
          }, 5500);
        }, 2200);
      };

      const handlePause = () => {
        if (!isPrimary() || !isHtmlAudioMode(playbackModeRef.current)) return;
        clearLocalStallTimer();
        if (isTransitioningTrackRef.current || el.ended) return;
        if (crossfadeActiveRef.current?.outgoing === el) return;
        if (dsp.isAttachedTo(el)) dsp.setPlayingState(false);
        setIsPlaying(false);
        syncMediaSessionPosition(el.currentTime || 0, el.duration || durationRef.current, true);
      };

      const handleEnded = () => {
        if (crossfadeActiveRef.current?.outgoing === el) {
          return;
        }
        if (!isPrimary() || !isHtmlAudioMode(playbackModeRef.current)) return;
        clearLocalStallTimer();
        isTransitioningTrackRef.current = true;
        if (dsp.isAttachedTo(el)) dsp.setPlayingState(false);
        handleTrackEndedRef.current();
      };

      const handleError = () => {
        if (!isPrimary() || !isHtmlAudioMode(playbackModeRef.current)) return;
        clearLocalStallTimer();
        const active = activeTrackRef.current || queueRef.current[currentIndexRef.current];
        const retryKey = active?.id || 'local';
        const retries = localErrorRetryRef.current.get(retryKey) || 0;
        if (retries < 2 && el.src) {
          localErrorRetryRef.current.set(retryKey, retries + 1);
          const resumeAt = Math.max(0, currentTimeRef.current || el.currentTime || 0);
          // First retry: reload stream (or strip CORS if DSP isn't attached); second retry: re-resolve fresh stream token!
          if (retries === 1 && playbackModeRef.current === 'native_stream' && active && isOnlineRef.current) {
            const seq = loadSeqRef.current;
            void resolveNativeAudioStreamUrl(active, settingsRef.current.quality).then((freshUrl) => {
              if (!freshUrl || seq !== loadSeqRef.current || activeTrackIdRef.current !== active.id) return;
              el.crossOrigin = 'anonymous';
              el.src = freshUrl;
              el.playbackRate = settingsRef.current.playbackSpeed;
              applySafeAudioSeek(el, resumeAt);
              el.play().catch(() => undefined);
            });
            return;
          }
          try {
            if (el.src.startsWith('http') && el.crossOrigin && !dsp.isAttachedTo(el)) {
              el.removeAttribute('crossorigin');
            }
            el.load();
            applySafeAudioSeek(el, resumeAt);
            el.play().catch(() => undefined);
            return;
          } catch {
            // Fall through to fallback
          }
        }
        if (dsp.isAttachedTo(el)) dsp.setPlayingState(false);
        setIsBuffering(false);
        setIsPlaying(false);
        if (queueRef.current.length > 1) {
          setPlayerNotice('Stream error — continuing to next song...');
          window.setTimeout(() => playNextRef.current(), 650);
        } else {
          setPlayerNotice('Unable to play this audio stream.');
        }
      };

      el.addEventListener('timeupdate', handleTimeUpdate);
      el.addEventListener('play', handlePlay);
      el.addEventListener('playing', handlePlaying);
      el.addEventListener('canplay', handleCanPlay);
      el.addEventListener('waiting', handleWaitingOrStalled);
      el.addEventListener('stalled', handleWaitingOrStalled);
      el.addEventListener('pause', handlePause);
      el.addEventListener('ended', handleEnded);
      el.addEventListener('error', handleError);

      return () => {
        el.removeEventListener('timeupdate', handleTimeUpdate);
        el.removeEventListener('play', handlePlay);
        el.removeEventListener('playing', handlePlaying);
        el.removeEventListener('canplay', handleCanPlay);
        el.removeEventListener('waiting', handleWaitingOrStalled);
        el.removeEventListener('stalled', handleWaitingOrStalled);
        el.removeEventListener('pause', handlePause);
        el.removeEventListener('ended', handleEnded);
        el.removeEventListener('error', handleError);
      };
    };

    const unbindA = bindDeckEvents(deckA);
    const unbindB = bindDeckEvents(deckB);

    return () => {
      clearLocalStallTimer();
      if (ytStallTimerRef.current !== null) {
        window.clearTimeout(ytStallTimerRef.current);
        ytStallTimerRef.current = null;
      }
      if (netRetryTimerRef.current !== null) {
        window.clearTimeout(netRetryTimerRef.current);
        netRetryTimerRef.current = null;
      }
      if (crossfadeTimerRef.current !== null) {
        window.clearInterval(crossfadeTimerRef.current);
        crossfadeTimerRef.current = null;
      }
      deckA.pause();
      deckA.src = '';
      deckB.pause();
      deckB.src = '';
      if (prebufferAudioRef.current) {
        prebufferAudioRef.current.src = '';
      }
      unbindA();
      unbindB();
      dsp.destroy();
      clearPreloadedBgAudio();
      revokeStandbyObjectUrls();
      revokeObjectUrls();
    };
  }, [clearPreloadedBgAudio, ensureDspAttachedIfNeeded, revokeObjectUrls, revokeStandbyObjectUrls, syncDspStatus, syncMediaSessionPosition]);

  useEffect(() => {
    if (isHtmlAudioMode(playbackModeRef.current) && hasActiveDspEffect(audioSettings)) {
      ensureDspAttachedIfNeeded(true);
      if (isPlayingRef.current) {
        dspRef.current?.setPlayingState(true);
      }
    }
    dspRef.current?.applySettings(audioSettings);
    syncDspStatus();
    if (audioSettings.crossfadeSeconds === 0 && (crossfadeFadingOutRef.current || crossfadeActiveRef.current)) {
      cancelActiveCrossfade(true);
    }
    if (audioRef.current && audioRef.current.playbackRate !== audioSettings.playbackSpeed) {
      audioRef.current.playbackRate = audioSettings.playbackSpeed;
      if (isHtmlAudioMode(playbackModeRef.current)) {
        syncClockAnchor(audioRef.current.currentTime || 0);
      }
    }
    const nextQ = qualityToYouTubeSetting(
      audioSettings.quality,
      isVideoPresentationRef.current,
      recentStallCountRef.current
    );
    setAdaptiveQualityLabel(
      getAdaptiveQualityLabel(
        audioSettings.quality,
        isVideoPresentationRef.current,
        recentStallCountRef.current
      )
    );
    if (ytPlayerRef.current && ytReadyRef.current) {
      try {
        // Only update YouTube quality or playbackRate when those specific settings changed —
        // prevents re-buffering or UI hangs when toggling Dolby Atmos, Bass Boosted, 8D, or EQ!
        if (nextQ !== lastAppliedYtQualityRef.current) {
          lastAppliedYtQualityRef.current = nextQ;
          ytPlayerRef.current.setPlaybackQuality?.(nextQ);
        }
        if (audioSettings.playbackSpeed !== lastAppliedYtSpeedRef.current) {
          lastAppliedYtSpeedRef.current = audioSettings.playbackSpeed;
          ytPlayerRef.current.setPlaybackRate?.(audioSettings.playbackSpeed);
          if (playbackModeRef.current === 'youtube') {
            const ytT = ytPlayerRef.current.getCurrentTime();
            if (Number.isFinite(ytT)) syncClockAnchor(ytT);
          }
        }
      } catch {
        // Optional YT API controls
      }
    }
  }, [audioSettings, cancelActiveCrossfade, ensureDspAttachedIfNeeded, syncClockAnchor, syncDspStatus]);

  // Live Network Speed Adapter: steps video to 480p on slow networks, 720p on medium, and Highest on high-speed networks
  useEffect(() => {
    const conn = getBrowserConnection();
    if (!conn || typeof conn.addEventListener !== 'function') return;
    const handleConnChange = () => {
      const nextQ = qualityToYouTubeSetting(
        settingsRef.current.quality,
        isVideoPresentationRef.current,
        recentStallCountRef.current
      );
      setAdaptiveQualityLabel(
        getAdaptiveQualityLabel(
          settingsRef.current.quality,
          isVideoPresentationRef.current,
          recentStallCountRef.current
        )
      );
      if (ytPlayerRef.current && ytReadyRef.current) {
        try {
          ytPlayerRef.current.setPlaybackQuality?.(nextQ);
        } catch {
          // Ignore transient YT API error
        }
      }
    };
    conn.addEventListener('change', handleConnChange);
    return () => conn.removeEventListener?.('change', handleConnChange);
  }, []);

  // Network Drop & Auto-Reconnect Recovery:
  // If internet drops during YouTube playback, hand off to IndexedDB offline copy if saved,
  // or preserve exact timestamp and auto-resume seamlessly when connection returns!
  useEffect(() => {
    const clearNetRetry = () => {
      if (netRetryTimerRef.current !== null) {
        window.clearTimeout(netRetryTimerRef.current);
        netRetryTimerRef.current = null;
      }
    };

    if (!isOnline) {
      const mode = playbackModeRef.current;
      if ((mode === 'youtube' || mode === 'native_stream') && (isPlayingRef.current || isBufferingRef.current)) {
        const active = activeTrackRef.current || queueRef.current[currentIndexRef.current];
        let resumeSec = Math.max(0, currentTimeRef.current || 0);
        if (mode === 'native_stream' && audioRef.current) {
          resumeSec = Math.max(0, audioRef.current.currentTime || resumeSec);
        } else {
          try {
            const ytT = ytPlayerRef.current?.getCurrentTime();
            if (typeof ytT === 'number' && Number.isFinite(ytT) && ytT > 0) resumeSec = ytT;
          } catch {
            // Keep ref time
          }
        }
        wasPlayingBeforeNetDropRef.current = true;
        resumeAtOnReconnectRef.current = resumeSec;

        // Immediately check if this song exists in Offline Vault so playback NEVER stops!
        if (active && audioRef.current) {
          void getOfflinePlaybackUrls(active.id).then((offlineUrls) => {
            if (!offlineUrls?.audioUrl || !audioRef.current) {
              if (offlineUrls?.coverUrl) URL.revokeObjectURL(offlineUrls.coverUrl);
              return;
            }
            if (activeTrackIdRef.current !== active.id) {
              URL.revokeObjectURL(offlineUrls.audioUrl);
              if (offlineUrls.coverUrl) URL.revokeObjectURL(offlineUrls.coverUrl);
              return;
            }
            revokeObjectUrls();
            activeObjectUrlsRef.current.push(offlineUrls.audioUrl);
            if (offlineUrls.coverUrl) {
              activeObjectUrlsRef.current.push(offlineUrls.coverUrl);
              setActiveCoverOverride(offlineUrls.coverUrl);
            }
            const audio = audioRef.current;
            audio.dataset.keepalive = '0';
            audio.loop = false;
            audio.src = offlineUrls.audioUrl;
            audio.playbackRate = settingsRef.current.playbackSpeed;
            audio.volume = mutedRef.current ? 0 : volumeRef.current / 100;
            applySafeAudioSeek(audio, resumeSec);
            playbackModeRef.current = 'offline_blob';
            setPlaybackMode('offline_blob');
            try {
              ytPlayerRef.current?.pauseVideo();
            } catch {
              // Ignore
            }
            audio.play().then(() => {
              wasPlayingBeforeNetDropRef.current = false;
              setPlayerNotice('Network dropped — playing saved Offline Vault copy seamlessly');
            }).catch(() => undefined);
          });
        }
      }
      return clearNetRetry;
    }

    // Back online: automatically recover interrupted native_stream OR YouTube stream at the exact saved timestamp!
    if (wasPlayingBeforeNetDropRef.current && playbackModeRef.current === 'native_stream' && audioRef.current) {
      const attemptNativeRecover = () => {
        if (!isOnlineRef.current || !audioRef.current) return;
        const active = activeTrackRef.current || queueRef.current[currentIndexRef.current];
        if (!active || active.isLocalFile) return;
        const resumeAt = Math.max(0, resumeAtOnReconnectRef.current || currentTimeRef.current || 0);
        const seq = loadSeqRef.current;
        setIsBuffering(true);
        setPlayerNotice(`Reconnected — resuming "${active.title}"...`);
        void resolveNativeAudioStreamUrl(active, settingsRef.current.quality).then((freshUrl) => {
          if (!freshUrl || seq !== loadSeqRef.current || !audioRef.current) return;
          const audio = audioRef.current;
          audio.crossOrigin = 'anonymous';
          audio.src = freshUrl;
          audio.playbackRate = settingsRef.current.playbackSpeed;
          applySafeAudioSeek(audio, resumeAt);
          audio.play().then(() => {
            wasPlayingBeforeNetDropRef.current = false;
            netRetryCountRef.current = 0;
            setIsPlaying(true);
            setIsBuffering(false);
            syncClockAnchor(resumeAt);
          }).catch(() => {
            if (netRetryCountRef.current < 3) {
              const delay = 1800 * Math.pow(2, netRetryCountRef.current);
              netRetryCountRef.current += 1;
              netRetryTimerRef.current = window.setTimeout(attemptNativeRecover, delay);
            }
          });
        });
      };
      clearNetRetry();
      netRetryTimerRef.current = window.setTimeout(attemptNativeRecover, 350);
    } else if (
      wasPlayingBeforeNetDropRef.current &&
      playbackModeRef.current === 'youtube' &&
      ytPlayerRef.current &&
      ytReadyRef.current
    ) {
      const attemptRecover = () => {
        if (!isOnlineRef.current || !ytPlayerRef.current || !ytReadyRef.current) return;
        const active = activeTrackRef.current || queueRef.current[currentIndexRef.current];
        if (!active) return;
        const targetVid = activeTargetVideoIdRef.current || active.originalVideoId || active.videoId;
        const resumeAt = Math.max(0, resumeAtOnReconnectRef.current || currentTimeRef.current || 0);
        try {
          setIsBuffering(true);
          setPlayerNotice(`Reconnected — resuming "${active.title}"...`);
          ytPlayerRef.current.loadVideoById({
            videoId: targetVid,
            startSeconds: resumeAt,
            suggestedQuality: qualityToYouTubeSetting(
              settingsRef.current.quality,
              isVideoPresentationRef.current,
              recentStallCountRef.current
            ),
          });
          ytPlayerRef.current.playVideo();
          syncClockAnchor(resumeAt);
        } catch {
          if (netRetryCountRef.current < 3) {
            const delay = 1800 * Math.pow(2, netRetryCountRef.current);
            netRetryCountRef.current += 1;
            netRetryTimerRef.current = window.setTimeout(attemptRecover, delay);
          }
        }
      };
      clearNetRetry();
      netRetryTimerRef.current = window.setTimeout(attemptRecover, 350);
    }
    return clearNetRetry;
  }, [isOnline, resolveNativeAudioStreamUrl, revokeObjectUrls, syncClockAnchor]);

  // Background & Screen-Off Stability:
  // Never pause playback or reset the audio/video sync clock on visibilitychange or blur.
  // Hands off cleanly to genuine full-length Offline Vault audio when locked/backgrounded, and
  // resumes cleanly when returning without destructive loadVideoById loops.
  useEffect(() => {
    if (typeof document === 'undefined') return;

    const handoffToPreloadedFullAudio = (): boolean => {
      const activeTrack = activeTrackRef.current || queueRef.current[currentIndexRef.current];
      const bg = preloadedBgAudioRef.current;
      const audio = audioRef.current;
      if (!activeTrack || !bg || bg.trackId !== activeTrack.id || !audio) return false;

      let resumeAt = Math.max(0, currentTimeRef.current || 0);
      try {
        const ytT = ytPlayerRef.current?.getCurrentTime();
        if (typeof ytT === 'number' && Number.isFinite(ytT) && ytT > 0) resumeAt = ytT;
      } catch {
        // Use currentTimeRef
      }

      const targetMode: PlaybackSourceMode = bg.isRemoteStream ? 'native_stream' : 'offline_blob';
      isTransitioningTrackRef.current = true;
      handedOffFromYoutubeRef.current = true;
      playbackModeRef.current = targetMode;
      setPlaybackMode(targetMode);
      try {
        ytPlayerRef.current?.pauseVideo();
      } catch {
        // Ignore
      }
      revokeObjectUrls();
      if (!bg.isRemoteStream) {
        activeObjectUrlsRef.current.push(bg.audioUrl);
        if (bg.coverUrl) {
          activeObjectUrlsRef.current.push(bg.coverUrl);
          setActiveCoverOverride(bg.coverUrl);
        }
      }
      audio.dataset.keepalive = '0';
      audio.loop = false;
      audio.crossOrigin = 'anonymous';
      audio.src = bg.audioUrl;
      audio.playbackRate = settingsRef.current.playbackSpeed;
      audio.volume = mutedRef.current ? 0 : volumeRef.current / 100;
      applySafeAudioSeek(audio, resumeAt);
      audio.play().then(() => {
        isTransitioningTrackRef.current = false;
        setIsPlaying(true);
        setIsBuffering(false);
        syncMediaSessionPosition(resumeAt, durationRef.current, true);
      }).catch(() => {
        isTransitioningTrackRef.current = false;
      });
      return true;
    };

    let bgWatchdogTimer: number | null = null;
    const clearBgWatchdog = () => {
      if (bgWatchdogTimer !== null) {
        window.clearInterval(bgWatchdogTimer);
        bgWatchdogTimer = null;
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        const activeNow = (isPlayingRef.current || pausedByBgSuspensionRef.current) && !backgroundUserPausedRef.current;
        wasPlayingBeforeBackgroundRef.current = activeNow;
        if (!activeNow) {
          clearBgWatchdog();
          return;
        }

        if (isHtmlAudioMode(playbackModeRef.current) && audioRef.current) {
          dspRef.current?.setPlayingState(true);
          dspRef.current?.resumeIfSuspended();
          if (audioRef.current.paused) {
            audioRef.current.play().catch(() => undefined);
          }
          syncMediaSessionPosition(audioRef.current.currentTime || currentTimeRef.current, durationRef.current, true);
        } else if (playbackModeRef.current === 'youtube') {
          if (handoffToPreloadedFullAudio()) {
            // Continue into watchdog below for screen-off resilience
          } else {
            // Clear foreground stall timer so hidden iframe isn't force-reloaded repeatedly
            if (ytStallTimerRef.current !== null) {
              window.clearTimeout(ytStallTimerRef.current);
              ytStallTimerRef.current = null;
            }
            syncMediaSessionPosition(currentTimeRef.current, durationRef.current, true);
          }
        }

        // Lightweight screen-off watchdog: keep DSP AudioContext awake and recover unexpected pauses
        clearBgWatchdog();
        bgWatchdogTimer = window.setInterval(() => {
          if (document.visibilityState !== 'hidden') {
            clearBgWatchdog();
            return;
          }
          if (!wasPlayingBeforeBackgroundRef.current || backgroundUserPausedRef.current || isTransitioningTrackRef.current) {
            return;
          }
          if (isHtmlAudioMode(playbackModeRef.current) && audioRef.current) {
            dspRef.current?.resumeIfSuspended();
            const canPlaySource = playbackModeRef.current === 'offline_blob' || isOnlineRef.current;
            if (audioRef.current.paused && !audioRef.current.ended && canPlaySource) {
              audioRef.current.play().catch(() => undefined);
            }
          }
        }, 4000);
        return;
      }

      clearBgWatchdog();

      // Returned to foreground (screen unlocked / tab focused):
      // Never pause web audio (audioRef.current) on visibilitychange!
      // Keep native_stream / offline_blob playing continuously with live DSP,
      // while any companion HD Video overlay re-syncs muted visually.
      if (handedOffFromYoutubeRef.current) {
        handedOffFromYoutubeRef.current = false;
      }

      if (isHtmlAudioMode(playbackModeRef.current) && audioRef.current) {
        dspRef.current?.resumeIfSuspended();
        dspRef.current?.setPlayingState(!audioRef.current.paused);
        if (wasPlayingBeforeBackgroundRef.current && !backgroundUserPausedRef.current && audioRef.current.paused) {
          audioRef.current.play().catch(() => undefined);
        }
        const cur = audioRef.current.currentTime || currentTimeRef.current || 0;
        syncClockAnchor(cur, false);
        syncMediaSessionPosition(cur, audioRef.current.duration || durationRef.current, true);
      } else if (ytPlayerRef.current && ytReadyRef.current) {
        try {
          if (
            (pausedByBgSuspensionRef.current || wasPlayingBeforeBackgroundRef.current) &&
            !backgroundUserPausedRef.current &&
            isOnlineRef.current
          ) {
            pausedByBgSuspensionRef.current = false;
            const pState = ytPlayerRef.current.getPlayerState?.();
            if (pState !== 1 && pState !== 3) {
              ytPlayerRef.current.playVideo();
            }
          }
          const ytT = ytPlayerRef.current.getCurrentTime();
          if (Number.isFinite(ytT) && ytT > 0) {
            currentTimeRef.current = ytT;
            syncClockAnchor(ytT, false);
            syncMediaSessionPosition(ytT, durationRef.current, true);
          }
        } catch {
          // Ignore
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      clearBgWatchdog();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [revokeObjectUrls, syncClockAnchor, syncMediaSessionPosition]);

  const applyEffectiveVolume = useCallback((vol: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(vol)));
    const lin = mutedRef.current ? 0 : clamped / 100;
    if (audioRef.current && !crossfadeActiveRef.current) {
      if (dspRef.current?.isAttachedTo(audioRef.current)) {
        dspRef.current.setDeckGain(audioRef.current, lin);
      } else {
        audioRef.current.volume = lin;
      }
    }
    if (ytPlayerRef.current && ytReadyRef.current) {
      try {
        if (mutedRef.current) ytPlayerRef.current.mute();
        else {
          ytPlayerRef.current.unMute();
          ytPlayerRef.current.setVolume(clamped);
        }
      } catch {
        // Ignore during init
      }
    }
  }, []);

  const rampVolumeIn = useCallback(
    (fadeSec: number) => {
      if (crossfadeTimerRef.current !== null) {
        window.clearInterval(crossfadeTimerRef.current);
        crossfadeTimerRef.current = null;
      }
      if (fadeSec <= 0 || mutedRef.current) {
        setIsCrossfading(false);
        applyEffectiveVolume(volumeRef.current);
        return;
      }
      const target = volumeRef.current;
      const steps = 10;
      const stepMs = Math.max(100, Math.min(240, (fadeSec * 400) / steps));
      let step = 1;
      applyEffectiveVolume(Math.max(10, target * 0.2));
      crossfadeTimerRef.current = window.setInterval(() => {
        step++;
        applyEffectiveVolume(target * (0.2 + 0.8 * (step / steps)));
        if (step >= steps) {
          if (crossfadeTimerRef.current !== null) {
            window.clearInterval(crossfadeTimerRef.current);
            crossfadeTimerRef.current = null;
          }
          applyEffectiveVolume(target);
          setIsCrossfading(false);
        }
      }, stepMs);
    },
    [applyEffectiveVolume]
  );

  // SMART LARGE DIVERSE QUEUE BUILDER (YouTube Music Official Up-Next Neural Radio + Topic Fallback + Anti-Repeat!)
  const fetchSmartAutoQueue = useCallback(
    async (seedTrack: Track, replaceTail = false): Promise<number> => {
      if (!settingsRef.current.autoMatchQueue) return 0;
      if (!isOnlineRef.current || (typeof navigator !== 'undefined' && !navigator.onLine)) return 0;
      if (seedTrack.isLocalFile) return 0;

      const lockKey = `${seedTrack.id}_${replaceTail ? 'init' : queueRef.current.length}`;
      if (autoFetchLockRef.current === lockKey) return 0;

      autoFetchLockRef.current = lockKey;
      setAutoQueueLoading(true);
      let addedCount = 0;

      try {
        const existingTracks = replaceTail ? [seedTrack] : queueRef.current;
        const excludeIdSet = new Set<string>([
          ...Array.from(sessionPlayedIdsRef.current),
          ...existingTracks.flatMap((t) => [t.id, t.videoId, t.originalVideoId || '']).filter(Boolean),
        ]);
        const excludeIds = Array.from(excludeIdSet).slice(-80).join(',');

        const excludeTitleSet = new Set<string>([
          ...Array.from(sessionPlayedTitlesRef.current),
          ...existingTracks.map((t) => t.title).filter(Boolean),
        ]);
        const excludeTitles = Array.from(excludeTitleSet).slice(-60).join('||');

        const params = new URLSearchParams({
          videoId: seedTrack.originalVideoId || seedTrack.videoId,
          title: seedTrack.title,
          artist: seedTrack.artist,
          exclude: excludeIds,
          excludeTitles,
        });
        if (seedTrack.language) params.set('language', seedTrack.language);
        if (seedTrack.mood) params.set('mood', seedTrack.mood);
        if (seedTrack.era) params.set('era', seedTrack.era);

        const data = await fetchJsonWithTimeout<{
          context?: { language?: string; mood?: string; era?: string };
          tracks?: Track[];
        }>(`/api/music/recommendations?${params.toString()}`, {}, 9000);
        const incoming = data.tracks || [];
        if (incoming.length === 0) return 0;

        setQueue((prev) => {
          const seenIds = new Set<string>([
            ...Array.from(sessionPlayedIdsRef.current),
            ...prev.flatMap((t) => [t.id, t.videoId, t.originalVideoId || '']).filter(Boolean),
          ]);
          const seenTitles = new Set<string>([
            ...Array.from(sessionPlayedTitlesRef.current),
            ...prev.map((t) => canonicalSongKey(t.title)).filter((k) => k.length >= 4),
          ]);

          const unique: Track[] = [];
          for (const t of incoming) {
            if (!t?.id) continue;
            const baseVid = t.originalVideoId || t.videoId || t.id;
            const titleKey = canonicalSongKey(t.title);
            if (seenIds.has(t.id) || seenIds.has(t.videoId) || seenIds.has(baseVid)) continue;
            if (titleKey.length >= 4 && seenTitles.has(titleKey)) continue;
            seenIds.add(t.id);
            if (t.videoId) seenIds.add(t.videoId);
            seenIds.add(baseVid);
            if (titleKey.length >= 4) seenTitles.add(titleKey);
            unique.push(t);
          }
          if (unique.length === 0) return prev;

          addedCount = unique.length;
          const next = [...prev, ...unique];
          queueRef.current = next;

          const langLabel = data.context?.language
            ? data.context.language.charAt(0).toUpperCase() + data.context.language.slice(1)
            : 'Matched';
          const moodTag =
            data.context?.mood && data.context.mood !== 'general'
              ? ` ${data.context.mood.charAt(0).toUpperCase() + data.context.mood.slice(1)}`
              : '';
          onAutoQueueAdded?.(`${langLabel}${moodTag}`, unique.length);
          return next;
        });
        return addedCount;
      } catch {
        return 0;
      } finally {
        if (autoFetchLockRef.current === lockKey) {
          autoFetchLockRef.current = null;
        }
        setAutoQueueLoading(false);
      }
    },
    [onAutoQueueAdded]
  );

  const handleTrackEndedRef = useRef<() => void>(() => {});
  const playNextRef = useRef<() => void>(() => {});

  const resolveDspVideoId = useCallback(
    async (track: Track, dspMode: YouTubeDspMixMode): Promise<string> => {
      const baseId = track.originalVideoId || track.videoId;
      if (dspMode === 'original') return baseId;

      const cacheKey = `${baseId}::${dspMode}`;
      const cached = dspCacheRef.current.get(cacheKey);
      if (cached) return cached;

      try {
        const durParam =
          track.durationSeconds && track.durationSeconds > 20
            ? `&duration=${Math.round(track.durationSeconds)}`
            : '';
        const data = await fetchJsonWithTimeout<{ track?: Track }>(
          `/api/music/alternate?title=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(track.artist)}&dsp=${encodeURIComponent(dspMode)}&exclude=${encodeURIComponent(baseId)}${durParam}`,
          {},
          4200
        );
        if (
          data.track?.videoId &&
          isSameSongTitle(track.title, data.track.title || '', data.track.rawTitle)
        ) {
          dspCacheRef.current.set(cacheKey, data.track.videoId);
          return data.track.videoId;
        }
      } catch {
        // Fallback to original track
      }
      return baseId;
    },
    []
  );

  const loadAndStartTrack = useCallback(
    async (
      track: Track,
      autoPlay = true,
      isCrossfadeEntry = false,
      startSeconds = 0,
      skipAutoDspLookup = false,
      isAutoAdvance = false
    ) => {
      const loadSeq = ++loadSeqRef.current;
      cancelActiveCrossfade(true);
      const cachedStandby = standbyPreloadRef.current;
      const canInstantSwap = Boolean(
        autoPlay &&
          startSeconds <= 0.5 &&
          cachedStandby &&
          cachedStandby.trackId === track.id &&
          cachedStandby.deck !== audioRef.current
      );
      if (canInstantSwap && cachedStandby) {
        const outgoingDeck = audioRef.current;
        const incomingDeck = cachedStandby.deck;
        const canonicalVidFast = track.originalVideoId || track.videoId;
        const normalizedFast =
          track.originalVideoId === canonicalVidFast
            ? track
            : { ...track, originalVideoId: canonicalVidFast };
        const prevUrls = activeObjectUrlsRef.current;
        activeObjectUrlsRef.current = standbyObjectUrlsRef.current;
        standbyObjectUrlsRef.current = [];
        standbyPreloadRef.current = null;
        standbyPreloadInFlightRef.current = null;

        activeDeckIdRef.current = incomingDeck === deckARef.current ? 'A' : 'B';
        audioRef.current = incomingDeck;
        activeTrackIdRef.current = normalizedFast.id;
        activeTrackRef.current = normalizedFast;
        wasAutoAdvancedRef.current = isAutoAdvance;
        lastTrackLoadAtRef.current = Date.now();
        wasPlayingBeforeNetDropRef.current = false;
        wasPlayingBeforeBackgroundRef.current = true;
        backgroundUserPausedRef.current = false;
        pausedByBgSuspensionRef.current = false;
        isTransitioningTrackRef.current = false;
        handedOffFromYoutubeRef.current = false;
        netRetryCountRef.current = 0;
        clearPreloadedBgAudio();
        localErrorRetryRef.current.delete(normalizedFast.id);
        recoveryAttemptsRef.current.delete(normalizedFast.id);
        crossfadeTriggeredForTrackRef.current = null;
        recordTrackAsPlayed(track);

        playbackModeRef.current = cachedStandby.mode;
        setPlaybackMode(cachedStandby.mode);
        setActiveCoverOverride(cachedStandby.coverUrl || null);
        setPlayerNotice(null);
        lastReportedSecRef.current = 0;
        currentTimeRef.current = 0;
        syncClockAnchor(0);
        setCurrentTime(0);
        durationRef.current = normalizedFast.durationSeconds || 0;
        setDuration(normalizedFast.durationSeconds || 0);

        if (ytPlayerRef.current && ytReadyRef.current) {
          try {
            ytPlayerRef.current.pauseVideo();
          } catch {
            // Ignore
          }
        }
        incomingDeck.playbackRate = settingsRef.current.playbackSpeed;
        applyEffectiveVolume(volumeRef.current);
        incomingDeck.currentTime = 0;
        void incomingDeck
          .play()
          .then(() => {
            setIsPlaying(true);
            setIsBuffering(false);
            syncMediaSessionPosition(0, incomingDeck.duration || normalizedFast.durationSeconds || 0, true);
          })
          .catch(() => {
            setIsBuffering(false);
          });
        if (outgoingDeck) {
          try {
            outgoingDeck.pause();
            outgoingDeck.currentTime = 0;
            outgoingDeck.src = '';
          } catch {
            // Ignore
          }
          dspRef.current?.setDeckGain(outgoingDeck, 0);
        }
        for (const u of prevUrls) {
          URL.revokeObjectURL(u);
        }
        onTrackPlayed?.(track);
        return;
      }

      standbyPreloadRef.current = null;
      standbyPreloadInFlightRef.current = null;
      revokeStandbyObjectUrls();
      const canonicalVid = track.originalVideoId || track.videoId;
      const normalizedTrack =
        track.originalVideoId === canonicalVid
          ? track
          : { ...track, originalVideoId: canonicalVid };
      activeTrackIdRef.current = normalizedTrack.id;
      activeTrackRef.current = normalizedTrack;
      wasAutoAdvancedRef.current = isAutoAdvance;
      lastTrackLoadAtRef.current = Date.now();
      wasPlayingBeforeNetDropRef.current = false;
      wasPlayingBeforeBackgroundRef.current = autoPlay;
      backgroundUserPausedRef.current = false;
      pausedByBgSuspensionRef.current = false;
      isTransitioningTrackRef.current = autoPlay;
      handedOffFromYoutubeRef.current = false;
      netRetryCountRef.current = 0;
      clearPreloadedBgAudio();
      localErrorRetryRef.current.delete(normalizedTrack.id);
      recoveryAttemptsRef.current.delete(normalizedTrack.id);
      triedVideoIdsRef.current.set(normalizedTrack.id, new Set([normalizedTrack.videoId]));
      if (netRetryTimerRef.current !== null) {
        window.clearTimeout(netRetryTimerRef.current);
        netRetryTimerRef.current = null;
      }

      const browserOffline =
        !isOnlineRef.current || (typeof navigator !== 'undefined' && !navigator.onLine);
      const shouldCheckOffline =
        offlineMode || browserOffline || Boolean(normalizedTrack.isLocalFile) || preferOfflineDownloadedCopy;

      // Pre-check local IndexedDB BEFORE interrupting active local playback!
      let prefetchedOfflineUrls: { audioUrl: string | null; coverUrl: string | null } | null = null;
      if (shouldCheckOffline) {
        prefetchedOfflineUrls = await getOfflinePlaybackUrls(track.id);
        if (loadSeq !== loadSeqRef.current) {
          if (prefetchedOfflineUrls.audioUrl) URL.revokeObjectURL(prefetchedOfflineUrls.audioUrl);
          if (prefetchedOfflineUrls.coverUrl) URL.revokeObjectURL(prefetchedOfflineUrls.coverUrl);
          return;
        }
        if (!prefetchedOfflineUrls.audioUrl) {
          if (prefetchedOfflineUrls.coverUrl) URL.revokeObjectURL(prefetchedOfflineUrls.coverUrl);
          if (track.isLocalFile) {
            isTransitioningTrackRef.current = false;
            setIsBuffering(false);
            setIsPlaying(false);
            setPlayerNotice('Local audio file is missing from Local Vault. Re-import or restore it in Library.');
            return;
          }
          if (browserOffline || offlineMode) {
            isTransitioningTrackRef.current = false;
            setIsBuffering(false);
            setIsPlaying(false);
            setPlayerNotice(
              'This YouTube track requires an internet connection. Play your imported songs in Local Vault offline.'
            );
            return;
          }
        }
      }

      if (loadSeq !== loadSeqRef.current) return;
      recordTrackAsPlayed(track);
      setPlayerNotice(null);
      setIsBuffering(true);
      lastReportedSecRef.current = Math.floor(startSeconds);
      currentTimeRef.current = startSeconds;
      syncClockAnchor(startSeconds);
      setCurrentTime(startSeconds);
      durationRef.current = track.durationSeconds || 0;
      setDuration(track.durationSeconds || 0);
      setActiveCoverOverride(null);
      crossfadeTriggeredForTrackRef.current = null;
      syncMediaSessionPosition(startSeconds, track.durationSeconds || 0, true);

      const willPlayLocalOrDirect = Boolean(
        prefetchedOfflineUrls?.audioUrl ||
          (normalizedTrack.directAudioUrl && /^https?:\/\//i.test(normalizedTrack.directAudioUrl))
      );

      if (audioRef.current) {
        audioRef.current.loop = false;
        audioRef.current.dataset.keepalive = '0';
        // Only pause audio element when switching AWAY from audio into YouTube (prevents background focus drop on gapless audio-to-audio skip!)
        if (!willPlayLocalOrDirect && !audioRef.current.paused) {
          audioRef.current.pause();
        }
      }
      if (willPlayLocalOrDirect && ytPlayerRef.current && ytReadyRef.current) {
        try {
          ytPlayerRef.current.pauseVideo();
        } catch {
          // Ignore YT pause errors
        }
      }

      revokeObjectUrls();

      if (prefetchedOfflineUrls) {
        if (prefetchedOfflineUrls.coverUrl) {
          activeObjectUrlsRef.current.push(prefetchedOfflineUrls.coverUrl);
          setActiveCoverOverride(prefetchedOfflineUrls.coverUrl);
        }
        if (prefetchedOfflineUrls.audioUrl && audioRef.current) {
          activeObjectUrlsRef.current.push(prefetchedOfflineUrls.audioUrl);
          setPlaybackMode('offline_blob');
          playbackModeRef.current = 'offline_blob';
          audioRef.current.dataset.keepalive = '0';
          audioRef.current.loop = false;
          audioRef.current.src = prefetchedOfflineUrls.audioUrl;
          audioRef.current.playbackRate = settingsRef.current.playbackSpeed;
          applySafeAudioSeek(audioRef.current, startSeconds);
          applyEffectiveVolume(isCrossfadeEntry ? volumeRef.current * 0.2 : volumeRef.current);

          if (autoPlay) {
            try {
              await audioRef.current.play();
              isTransitioningTrackRef.current = false;
              if (isCrossfadeEntry) rampVolumeIn(settingsRef.current.crossfadeSeconds);
              setIsPlaying(true);
              setIsBuffering(false);
            } catch {
              isTransitioningTrackRef.current = false;
              setIsPlaying(false);
              setIsBuffering(false);
              setPlayerNotice('Tap Play to start local audio playback.');
            }
          } else {
            isTransitioningTrackRef.current = false;
            setIsBuffering(false);
          }
          onTrackPlayed?.(track);
          return;
        }
      }

      // Direct CORS-enabled audio URL playback (supports live Web Audio EQ / Bass Boost / 3D Surround)
      if (normalizedTrack.directAudioUrl && /^https?:\/\//i.test(normalizedTrack.directAudioUrl) && audioRef.current) {
        setPlaybackMode('offline_blob');
        playbackModeRef.current = 'offline_blob';
        audioRef.current.dataset.keepalive = '0';
        audioRef.current.loop = false;
        audioRef.current.crossOrigin = 'anonymous';
        audioRef.current.src = normalizedTrack.directAudioUrl;
        audioRef.current.playbackRate = settingsRef.current.playbackSpeed;
        applySafeAudioSeek(audioRef.current, startSeconds);
        applyEffectiveVolume(isCrossfadeEntry ? volumeRef.current * 0.2 : volumeRef.current);

        if (autoPlay) {
          try {
            await audioRef.current.play();
            isTransitioningTrackRef.current = false;
            if (isCrossfadeEntry) rampVolumeIn(settingsRef.current.crossfadeSeconds);
            setIsPlaying(true);
            setIsBuffering(false);
          } catch {
            isTransitioningTrackRef.current = false;
            setIsPlaying(false);
            setIsBuffering(false);
            setPlayerNotice('Tap Play to start direct audio stream.');
          }
        } else {
          isTransitioningTrackRef.current = false;
          setIsBuffering(false);
        }
        onTrackPlayed?.(track);
        void prebufferNextTrackAudio(normalizedTrack.id);
        return;
      }

      // Primary Uninterrupted Lock-Screen & Background Audio Engine:
      // Always prefer full-length HTTP 206 Range AAC stream in native <audio> whenever NOT actively watching HD Video!
      // Guarantees ALL songs work smoothly in background / lock-screen / Median.co AND get real live Dolby, 3D Atmos, Bass Boost & 8D DSP!
      const isHiddenBg = typeof document !== 'undefined' && document.visibilityState === 'hidden';
      const preferNativeStream = !isVideoPresentationRef.current || isHiddenBg;
      if (preferNativeStream && audioRef.current && isOnlineRef.current && !offlineMode) {
        const resolvedUrl = await resolveNativeAudioStreamUrl(
          normalizedTrack,
          settingsRef.current.quality
        );
        if (loadSeq !== loadSeqRef.current) return;
        if (resolvedUrl && audioRef.current) {
          setPlaybackMode('native_stream');
          playbackModeRef.current = 'native_stream';
          if (ytPlayerRef.current && ytReadyRef.current) {
            try {
              ytPlayerRef.current.pauseVideo();
            } catch {
              // Ignore YT pause errors
            }
          }
          audioRef.current.dataset.keepalive = '0';
          audioRef.current.loop = false;
          audioRef.current.crossOrigin = 'anonymous';
          audioRef.current.src = resolvedUrl;
          audioRef.current.playbackRate = settingsRef.current.playbackSpeed;
          applySafeAudioSeek(audioRef.current, startSeconds);
          applyEffectiveVolume(isCrossfadeEntry ? volumeRef.current * 0.2 : volumeRef.current);

          if (autoPlay) {
            try {
              await audioRef.current.play();
              isTransitioningTrackRef.current = false;
              if (isCrossfadeEntry) rampVolumeIn(settingsRef.current.crossfadeSeconds);
              setIsPlaying(true);
              setIsBuffering(false);
              onTrackPlayed?.(track);
              void prebufferNextTrackAudio(normalizedTrack.id);
              return;
            } catch {
              // If browser autoplay policy rejects native audio play, gracefully fall through or show tap notice
              if (isHiddenBg) {
                isTransitioningTrackRef.current = false;
                setIsPlaying(false);
                setIsBuffering(false);
                setPlayerNotice('Tap Play in notification to resume.');
                return;
              }
            }
          } else {
            isTransitioningTrackRef.current = false;
            setIsBuffering(false);
            onTrackPlayed?.(track);
            void prebufferNextTrackAudio(normalizedTrack.id);
            return;
          }
        }
      }

      setPlaybackMode('youtube');
      playbackModeRef.current = 'youtube';
      void prewarmBackgroundAudio(normalizedTrack, loadSeq);
      void prebufferNextTrackAudio(normalizedTrack.id);

      // Keep the unified canonical videoId on track start so Audio & Video map to the same videoId,
      // playback starts immediately with 0ms interruption, and Kinetic 3D lyrics stay 100% synced!
      const targetVideoId =
        skipAutoDspLookup ? normalizedTrack.videoId : canonicalVid;

      if (loadSeq !== loadSeqRef.current) return;
      activeTargetVideoIdRef.current = targetVideoId;
      const triedSet = triedVideoIdsRef.current.get(normalizedTrack.id) || new Set<string>();
      triedSet.add(targetVideoId);
      triedVideoIdsRef.current.set(normalizedTrack.id, triedSet);

      const suggestedQuality = qualityToYouTubeSetting(
        settingsRef.current.quality,
        isVideoPresentationRef.current,
        recentStallCountRef.current
      );
      setAdaptiveQualityLabel(
        getAdaptiveQualityLabel(
          settingsRef.current.quality,
          isVideoPresentationRef.current,
          recentStallCountRef.current
        )
      );

      // Arm fade-in ONLY for when actual audio playback starts (not during silent buffering!)
      crossfadeFadingOutRef.current = false;
      pendingFadeInSecRef.current =
        isCrossfadeEntry && settingsRef.current.crossfadeSeconds > 0
          ? settingsRef.current.crossfadeSeconds
          : 0;

      const startOnYtPlayer = (player: YTPlayerInstance) => {
        if (pendingFadeInSecRef.current > 0 && !mutedRef.current) {
          player.setVolume(Math.max(8, Math.round(volumeRef.current * 0.14)));
        } else {
          player.setVolume(volumeRef.current);
        }
        if (mutedRef.current) player.mute();
        else player.unMute();

        const exactStart = Math.max(0, startSeconds);
        if (autoPlay) {
          player.loadVideoById({
            videoId: targetVideoId,
            startSeconds: exactStart,
            suggestedQuality,
          });
        } else {
          player.cueVideoById({
            videoId: targetVideoId,
            startSeconds: exactStart,
            suggestedQuality,
          });
        }
        player.setPlaybackQuality?.(suggestedQuality);
        player.setPlaybackRate?.(settingsRef.current.playbackSpeed);
        lastAppliedYtQualityRef.current = suggestedQuality;
        lastAppliedYtSpeedRef.current = settingsRef.current.playbackSpeed;
      };

      if (ytPlayerRef.current && ytReadyRef.current) {
        startOnYtPlayer(ytPlayerRef.current);
        onTrackPlayed?.(track);
        return;
      }

      pendingVideoRef.current = { videoId: targetVideoId, startSeconds, autoPlay };

      try {
        const YT = await loadYouTubeIframeApi();
        if (loadSeq !== loadSeqRef.current) return;
        if (!ytContainerRef.current) return;

        if (ytPlayerRef.current && ytReadyRef.current) {
          startOnYtPlayer(ytPlayerRef.current);
          onTrackPlayed?.(track);
          return;
        }

        if (!ytPlayerRef.current) {
          const initialVideoId = pendingVideoRef.current?.videoId || targetVideoId;
          ytPlayerRef.current = new YT.Player(ytContainerRef.current, {
            width: '100%',
            height: '100%',
            videoId: initialVideoId,
            playerVars: {
              autoplay: autoPlay ? 1 : 0,
              start: Math.max(0, Math.floor(startSeconds)),
              controls: 0,
              modestbranding: 1,
              playsinline: 1,
              rel: 0,
              iv_load_policy: 3,
              fs: 0,
              disablekb: 1,
              origin: window.location.origin,
            },
            events: {
              onReady: (event) => {
                ytReadyRef.current = true;
                const p = event.target;
                const pending = pendingVideoRef.current;
                pendingVideoRef.current = null;
                const readyQuality = qualityToYouTubeSetting(
                  settingsRef.current.quality,
                  isVideoPresentationRef.current,
                  recentStallCountRef.current
                );
                p.setVolume(volumeRef.current);
                if (mutedRef.current) p.mute();
                p.setPlaybackQuality?.(readyQuality);
                p.setPlaybackRate?.(settingsRef.current.playbackSpeed);
                if (pending && pending.videoId !== initialVideoId) {
                  if (pending.autoPlay === false) {
                    p.cueVideoById({
                      videoId: pending.videoId,
                      startSeconds: pending.startSeconds || 0,
                      suggestedQuality: readyQuality,
                    });
                  } else {
                    p.loadVideoById({
                      videoId: pending.videoId,
                      startSeconds: pending.startSeconds || 0,
                      suggestedQuality: readyQuality,
                    });
                  }
                } else if (pending ? pending.autoPlay !== false : autoPlay) {
                  p.playVideo();
                }
                setIsBuffering(false);
              },
              onStateChange: (event) => {
                if (playbackModeRef.current !== 'youtube') return;
                const state = event.data;
                if (ytStallTimerRef.current !== null) {
                  window.clearTimeout(ytStallTimerRef.current);
                  ytStallTimerRef.current = null;
                }
                if (state === YT.PlayerState.PLAYING) {
                  isTransitioningTrackRef.current = false;
                  pausedByBgSuspensionRef.current = false;
                  wasPlayingBeforeNetDropRef.current = false;
                  netRetryCountRef.current = 0;
                  setIsPlaying(true);
                  setIsBuffering(false);
                  setPlayerNotice(null);
                  if (pendingFadeInSecRef.current > 0) {
                    const fadeSec = pendingFadeInSecRef.current;
                    pendingFadeInSecRef.current = 0;
                    setIsCrossfading(true);
                    rampVolumeIn(fadeSec);
                  } else if (!crossfadeFadingOutRef.current) {
                    applyEffectiveVolume(volumeRef.current);
                  }
                  const cur = event.target.getCurrentTime();
                  if (Number.isFinite(cur)) {
                    currentTimeRef.current = cur;
                    syncClockAnchor(cur);
                  }
                  const d = event.target.getDuration();
                  if (d > 0) {
                    durationRef.current = d;
                    setDuration(d);
                  }
                  syncMediaSessionPosition(
                    Number.isFinite(cur) ? cur : currentTimeRef.current,
                    d > 0 ? d : durationRef.current,
                    true
                  );
                  const adaptiveQ = qualityToYouTubeSetting(
                    settingsRef.current.quality,
                    isVideoPresentationRef.current,
                    recentStallCountRef.current
                  );
                  if (adaptiveQ !== lastAppliedYtQualityRef.current) {
                    lastAppliedYtQualityRef.current = adaptiveQ;
                    event.target.setPlaybackQuality?.(adaptiveQ);
                  }
                } else if (state === YT.PlayerState.PAUSED) {
                  // Ignore brief transitional PAUSED fired right as loadVideoById swaps tracks
                  if (isTransitioningTrackRef.current || Date.now() - lastTrackLoadAtRef.current < 1400) {
                    return;
                  }
                  if (
                    typeof document !== 'undefined' &&
                    document.visibilityState === 'hidden' &&
                    wasPlayingBeforeBackgroundRef.current &&
                    !backgroundUserPausedRef.current
                  ) {
                    const activeTrack = activeTrackRef.current || queueRef.current[currentIndexRef.current];
                    const bg = preloadedBgAudioRef.current;
                    if (activeTrack && bg && bg.trackId === activeTrack.id && audioRef.current) {
                      const resumeAt = Math.max(0, currentTimeRef.current || 0);
                      const audio = audioRef.current;
                      const targetMode: PlaybackSourceMode = bg.isRemoteStream ? 'native_stream' : 'offline_blob';
                      isTransitioningTrackRef.current = true;
                      revokeObjectUrls();
                      if (!bg.isRemoteStream) {
                        activeObjectUrlsRef.current.push(bg.audioUrl);
                        if (bg.coverUrl) {
                          activeObjectUrlsRef.current.push(bg.coverUrl);
                          setActiveCoverOverride(bg.coverUrl);
                        }
                      }
                      handedOffFromYoutubeRef.current = true;
                      playbackModeRef.current = targetMode;
                      setPlaybackMode(targetMode);
                      audio.dataset.keepalive = '0';
                      audio.loop = false;
                      audio.crossOrigin = 'anonymous';
                      audio.src = bg.audioUrl;
                      audio.playbackRate = settingsRef.current.playbackSpeed;
                      audio.volume = mutedRef.current ? 0 : volumeRef.current / 100;
                      applySafeAudioSeek(audio, resumeAt);
                      audio.play().then(() => {
                        isTransitioningTrackRef.current = false;
                        setIsPlaying(true);
                        setIsBuffering(false);
                        syncMediaSessionPosition(resumeAt, durationRef.current, true);
                      }).catch(() => {
                        isTransitioningTrackRef.current = false;
                      });
                      return;
                    }
                    // Single non-destructive check in background; if browser suspends hidden video iframe,
                    // update Control Centre cleanly rather than getting stuck buffering/looping.
                    window.setTimeout(() => {
                      if (
                        typeof document === 'undefined' ||
                        document.visibilityState !== 'hidden' ||
                        playbackModeRef.current !== 'youtube' ||
                        backgroundUserPausedRef.current
                      ) {
                        return;
                      }
                      try {
                        const pState = ytPlayerRef.current?.getPlayerState?.();
                        if (pState !== 1 && pState !== 3) {
                          pausedByBgSuspensionRef.current = true;
                          setIsPlaying(false);
                          setIsBuffering(false);
                          syncMediaSessionPosition(currentTimeRef.current, durationRef.current, true);
                        }
                      } catch {
                        pausedByBgSuspensionRef.current = true;
                        setIsPlaying(false);
                      }
                    }, 900);
                    return;
                  }
                  setIsPlaying(false);
                  setIsBuffering(false);
                  const cur = event.target.getCurrentTime();
                  if (Number.isFinite(cur)) {
                    currentTimeRef.current = cur;
                    syncClockAnchor(cur);
                  }
                  syncMediaSessionPosition(
                    Number.isFinite(cur) ? cur : currentTimeRef.current,
                    durationRef.current,
                    true
                  );
                } else if (state === YT.PlayerState.BUFFERING) {
                  setIsBuffering(true);
                  // Only recover visible stalls; NEVER run loadVideoById/seekTo reload loops while screen is off / hidden!
                  const isVisible =
                    typeof document === 'undefined' || document.visibilityState === 'visible';
                  if (isOnlineRef.current && isVisible) {
                    ytStallTimerRef.current = window.setTimeout(() => {
                      ytStallTimerRef.current = null;
                      if (
                        (typeof document === 'undefined' || document.visibilityState === 'visible') &&
                        playbackModeRef.current === 'youtube' &&
                        isBufferingRef.current &&
                        isOnlineRef.current &&
                        ytPlayerRef.current &&
                        ytReadyRef.current
                      ) {
                        recentStallCountRef.current = Math.min(3, recentStallCountRef.current + 1);
                        const steppedQ = qualityToYouTubeSetting(
                          settingsRef.current.quality,
                          isVideoPresentationRef.current,
                          recentStallCountRef.current
                        );
                        setAdaptiveQualityLabel(
                          getAdaptiveQualityLabel(
                            settingsRef.current.quality,
                            isVideoPresentationRef.current,
                            recentStallCountRef.current
                          )
                        );
                        try {
                          ytPlayerRef.current.setPlaybackQuality?.(steppedQ);
                          const pos = ytPlayerRef.current.getCurrentTime();
                          if (Number.isFinite(pos) && pos >= 0) {
                            ytPlayerRef.current.seekTo(pos, true);
                          }
                          ytPlayerRef.current.playVideo();
                        } catch {
                          // Ignore transient YT recovery error
                        }
                        ytStallTimerRef.current = window.setTimeout(() => {
                          ytStallTimerRef.current = null;
                          if (
                            (typeof document === 'undefined' || document.visibilityState === 'visible') &&
                            playbackModeRef.current === 'youtube' &&
                            isBufferingRef.current &&
                            isOnlineRef.current &&
                            ytPlayerRef.current &&
                            ytReadyRef.current
                          ) {
                            const vid = activeTargetVideoIdRef.current || activeTrackRef.current?.videoId;
                            if (!vid) return;
                            const resumePos = Math.max(0, currentTimeRef.current || 0);
                            try {
                              ytPlayerRef.current.loadVideoById({
                                videoId: vid,
                                startSeconds: resumePos,
                                suggestedQuality: 'medium',
                              });
                              ytPlayerRef.current.playVideo();
                            } catch {
                              // Ignore
                            }
                          }
                        }, 7000);
                      }
                    }, 6000);
                  } else if (!isOnlineRef.current) {
                    wasPlayingBeforeNetDropRef.current = true;
                    resumeAtOnReconnectRef.current = Math.max(0, currentTimeRef.current || 0);
                  }
                } else if (state === YT.PlayerState.ENDED) {
                  // Ignore stale ENDED events fired within 1.5s of switching to a newly selected song
                  if (Date.now() - lastTrackLoadAtRef.current < 1500) {
                    return;
                  }
                  if (
                    (!isOnlineRef.current || (typeof navigator !== 'undefined' && !navigator.onLine)) &&
                    durationRef.current > 10 &&
                    currentTimeRef.current < durationRef.current - 5
                  ) {
                    wasPlayingBeforeNetDropRef.current = true;
                    resumeAtOnReconnectRef.current = Math.max(0, currentTimeRef.current || 0);
                    setIsPlaying(false);
                    setPlayerNotice('Connection lost — will auto-resume when back online...');
                    return;
                  }
                  isTransitioningTrackRef.current = true;
                  handleTrackEndedRef.current();
                }
              },
              onError: async () => {
                isTransitioningTrackRef.current = false;
                setIsBuffering(false);
                const failedSeq = loadSeqRef.current;
                const active = activeTrackRef.current || queueRef.current[currentIndexRef.current];
                if (!active) return;
                const failedTrackId = active.id;
                const baseVideoId = active.originalVideoId || active.videoId;
                const failedVideoId = activeTargetVideoIdRef.current || active.videoId;
                const resumeAt = Math.max(0, currentTimeRef.current || 0);

                // First check if a downloaded offline copy exists in IndexedDB so playback never stops!
                const offlineUrls = await getOfflinePlaybackUrls(active.id).catch(() => null);
                if (
                  loadSeqRef.current !== failedSeq ||
                  activeTrackIdRef.current !== failedTrackId
                ) {
                  if (offlineUrls?.audioUrl) URL.revokeObjectURL(offlineUrls.audioUrl);
                  if (offlineUrls?.coverUrl) URL.revokeObjectURL(offlineUrls.coverUrl);
                  return;
                }
                if (offlineUrls?.audioUrl && audioRef.current) {
                  revokeObjectUrls();
                  activeObjectUrlsRef.current.push(offlineUrls.audioUrl);
                  if (offlineUrls.coverUrl) {
                    activeObjectUrlsRef.current.push(offlineUrls.coverUrl);
                    setActiveCoverOverride(offlineUrls.coverUrl);
                  }
                  setPlaybackMode('offline_blob');
                  playbackModeRef.current = 'offline_blob';
                  audioRef.current.dataset.keepalive = '0';
                  audioRef.current.loop = false;
                  audioRef.current.crossOrigin = 'anonymous';
                  audioRef.current.src = offlineUrls.audioUrl;
                  audioRef.current.playbackRate = settingsRef.current.playbackSpeed;
                  applyEffectiveVolume(volumeRef.current);
                  applySafeAudioSeek(audioRef.current, resumeAt);
                  audioRef.current.play().catch(() => {});
                  setPlayerNotice('Switched seamlessly to Offline Vault audio');
                  return;
                }

                // If the error was caused by a network drop, arm reconnect auto-resume instead of failing
                if (!isOnlineRef.current || (typeof navigator !== 'undefined' && !navigator.onLine)) {
                  wasPlayingBeforeNetDropRef.current = true;
                  resumeAtOnReconnectRef.current = resumeAt;
                  setPlayerNotice('Network dropped — waiting to resume automatically...');
                  return;
                }

                const triedSet = triedVideoIdsRef.current.get(failedTrackId) || new Set<string>();
                if (failedVideoId) triedSet.add(failedVideoId);
                triedVideoIdsRef.current.set(failedTrackId, triedSet);

                // If a DSP swapped alternate failed, evict its bad cache entry and revert to the exact unified original videoId!
                if (failedVideoId && failedVideoId !== baseVideoId && !triedSet.has(baseVideoId)) {
                  const activeDsp = settingsRef.current.youtubeDspMix;
                  if (activeDsp !== 'original') {
                    dspCacheRef.current.delete(`${baseVideoId}::${activeDsp}`);
                  }
                  triedSet.add(baseVideoId);
                  activeTargetVideoIdRef.current = baseVideoId;
                  const restored: Track = { ...active, videoId: baseVideoId, originalVideoId: baseVideoId };
                  activeTrackRef.current = restored;
                  const updatedQ = queueRef.current.map((item) => (item.id === failedTrackId ? restored : item));
                  queueRef.current = updatedQ;
                  setQueue(updatedQ);
                  if (ytPlayerRef.current && ytReadyRef.current) {
                    setPlayerNotice(`Playing original stream for "${active.title}"...`);
                    ytPlayerRef.current.loadVideoById({
                      videoId: baseVideoId,
                      startSeconds: resumeAt,
                      suggestedQuality: qualityToYouTubeSetting(
                        settingsRef.current.quality,
                        isVideoPresentationRef.current,
                        recentStallCountRef.current
                      ),
                    });
                    return;
                  }
                }

                // Try up to 2 verified SAME-SONG embeddable streams: (1) YouTube Music Topic, (2) Embeddable Official Audio/Lyrics
                const recoveryModes: Array<'topic' | 'embeddable'> = ['topic', 'embeddable'];
                const attempts = recoveryAttemptsRef.current.get(failedTrackId) || 0;
                if (attempts < recoveryModes.length) {
                  const mode = recoveryModes[attempts];
                  recoveryAttemptsRef.current.set(failedTrackId, attempts + 1);
                  setPlayerNotice(`Recovering stream for "${active.title}"...`);
                  try {
                    const excludeParam = Array.from(triedSet).join(',');
                    const altData = await fetchJsonWithTimeout<{ track?: Track }>(
                      `/api/music/alternate?title=${encodeURIComponent(active.title)}&artist=${encodeURIComponent(active.artist)}&dsp=${mode}&exclude=${encodeURIComponent(excludeParam)}`,
                      {},
                      8000
                    );
                    if (
                      loadSeqRef.current !== failedSeq ||
                      activeTrackIdRef.current !== failedTrackId
                    ) {
                      return;
                    }
                    if (
                      altData.track?.videoId &&
                      !triedSet.has(altData.track.videoId) &&
                      isSameSongTitle(active.title, altData.track.title || '', altData.track.rawTitle) &&
                      ytPlayerRef.current &&
                      ytReadyRef.current
                    ) {
                      triedSet.add(altData.track.videoId);
                      activeTargetVideoIdRef.current = altData.track.videoId;
                      const replacement: Track = {
                        ...active,
                        originalVideoId: baseVideoId,
                        videoId: altData.track.videoId,
                        thumbnail: altData.track.thumbnail || active.thumbnail,
                        highResThumbnail: altData.track.highResThumbnail || active.highResThumbnail,
                      };
                      activeTrackRef.current = replacement;
                      const updatedQ = queueRef.current.map((item) =>
                        item.id === failedTrackId ? replacement : item
                      );
                      queueRef.current = updatedQ;
                      setQueue(updatedQ);
                      ytPlayerRef.current.loadVideoById({
                        videoId: replacement.videoId,
                        startSeconds: resumeAt,
                        suggestedQuality: qualityToYouTubeSetting(
                          settingsRef.current.quality,
                          isVideoPresentationRef.current,
                          recentStallCountRef.current
                        ),
                      });
                      return;
                    }
                  } catch {
                    // Fall through to fallback
                  }
                }

                if (
                  loadSeqRef.current !== failedSeq ||
                  activeTrackIdRef.current !== failedTrackId
                ) {
                  return;
                }

                // Robust continuous playback fallback: advance to next playable queue track so playback doesn't stop
                if (queueRef.current.length > 1) {
                  setPlayerNotice(`"${active.title}" stream unavailable — continuing queue...`);
                  window.setTimeout(() => {
                    if (
                      loadSeqRef.current === failedSeq &&
                      activeTrackIdRef.current === failedTrackId
                    ) {
                      playNextRef.current();
                    }
                  }, 650);
                } else {
                  setIsPlaying(false);
                  setPlayerNotice(`"${active.title}" is restricted from embedded playback by YouTube.`);
                }
              },
            },
          });
        }
        onTrackPlayed?.(normalizedTrack);
      } catch {
        setIsBuffering(false);
        setPlayerNotice('Could not connect to YouTube Music.');
      }
    },
    [applyEffectiveVolume, cancelActiveCrossfade, clearPreloadedBgAudio, offlineMode, onTrackPlayed, prebufferNextTrackAudio, preferOfflineDownloadedCopy, prewarmBackgroundAudio, rampVolumeIn, recordTrackAsPlayed, resolveNativeAudioStreamUrl, revokeObjectUrls, revokeStandbyObjectUrls, stopBackgroundKeepaliveElement, syncClockAnchor, syncMediaSessionPosition]
  );

  // Switch ANY playing song live into Normal Dolby / 3D Dolby Atmos / Bass Boosted / 8D / Slowed+Reverb.
  // If playing in YouTube iframe, seamlessly hands off to full-length native <audio> stream at the EXACT timestamp
  // so real live Web Audio DSP works for ALL songs immediately!
  const switchLiveYouTubeDspMix = useCallback(
    async (mixMode: YouTubeDspMixMode, overrideSettings?: AudioEngineSettings) => {
      const effectiveSettings = overrideSettings || settingsRef.current;
      if (overrideSettings) {
        settingsRef.current = overrideSettings;
      }
      const active = activeTrackRef.current || queueRef.current[currentIndexRef.current];
      if (!active) {
        dspRef.current?.applySettings(effectiveSettings);
        syncDspStatus();
        return;
      }

      // If already in native <audio> or offline blob, attach DSP synchronously and apply settings live — 0ms reload!
      if (isHtmlAudioMode(playbackModeRef.current)) {
        if (mixMode !== 'original' || hasActiveDspEffect(effectiveSettings)) {
          ensureDspAttachedIfNeeded(true);
        }
        dspRef.current?.setPlayingState(isPlayingRef.current);
        dspRef.current?.applySettings(effectiveSettings);
        dspRef.current?.resumeIfSuspended();
        syncDspStatus();
        return;
      }

      if (active.isLocalFile) return;

      const reqSeq = loadSeqRef.current;
      const targetTrackId = active.id;
      const baseVideoId = active.originalVideoId || active.videoId;
      let resumeAt = Math.max(0, currentTimeRef.current || 0);
      try {
        const liveT = ytPlayerRef.current?.getCurrentTime();
        if (typeof liveT === 'number' && Number.isFinite(liveT) && liveT >= 0) {
          resumeAt = liveT;
        }
      } catch {
        // Keep currentTimeRef
      }

      if (mixMode === 'original') {
        if (active.videoId !== baseVideoId || activeTargetVideoIdRef.current !== baseVideoId) {
          const restored: Track = { ...active, videoId: baseVideoId, originalVideoId: baseVideoId };
          activeTrackRef.current = restored;
          const updatedQ = queueRef.current.map((item) => (item.id === targetTrackId ? restored : item));
          queueRef.current = updatedQ;
          setQueue(updatedQ);
          void loadAndStartTrack(restored, isPlayingRef.current, false, resumeAt, true, false);
        }
        syncDspStatus();
        return;
      }

      const modeLabel =
        mixMode === '8d'
          ? '8D Surround'
          : mixMode === 'bass'
            ? 'Deep Bass Boosted'
            : mixMode === 'loudness'
              ? 'Loudness Enhancer'
              : mixMode === 'normal_dolby'
                ? 'Normal Dolby'
                : mixMode === 'dolby'
                  ? '3D Dolby Atmos'
                  : 'Slowed + Reverb';

      // Preferred for ALL non-slowed DSP modes: hand off to native full-length HTTP 206 audio stream
      // so real-time Web Audio Dolby, 3D Atmos, Bass Boost, Loudness & 8D work instantly on EVERY song!
      if (mixMode !== 'slowed' && isOnlineRef.current && audioRef.current) {
        setPlayerNotice(`Activating live ${modeLabel} DSP...`);
        const streamUrl = await resolveNativeAudioStreamUrl(active, effectiveSettings.quality);
        if (loadSeqRef.current !== reqSeq || activeTrackIdRef.current !== targetTrackId) return;
        if (streamUrl && audioRef.current) {
          let latestAt = resumeAt;
          try {
            const liveT = ytPlayerRef.current?.getCurrentTime();
            if (typeof liveT === 'number' && Number.isFinite(liveT) && liveT >= 0) latestAt = liveT;
          } catch {
            // Keep resumeAt
          }
          isTransitioningTrackRef.current = true;
          try {
            ytPlayerRef.current?.pauseVideo();
          } catch {
            // Ignore
          }
          playbackModeRef.current = 'native_stream';
          setPlaybackMode('native_stream');
          audioRef.current.dataset.keepalive = '0';
          audioRef.current.loop = false;
          audioRef.current.crossOrigin = 'anonymous';
          audioRef.current.src = streamUrl;
          audioRef.current.playbackRate = effectiveSettings.playbackSpeed;
          ensureDspAttachedIfNeeded(true);
          dspRef.current?.applySettings(settingsRef.current);
          applySafeAudioSeek(audioRef.current, latestAt);
          applyEffectiveVolume(volumeRef.current);
          if (isPlayingRef.current) {
            dspRef.current?.setPlayingState(true);
            await audioRef.current.play().catch(() => undefined);
          }
          isTransitioningTrackRef.current = false;
          syncDspStatus();
          setPlayerNotice(`Live ${modeLabel} active · "${active.title}"`);
          window.setTimeout(() => setPlayerNotice(null), 2200);
          return;
        }
      }

      setPlayerNotice(`Switching live to ${modeLabel}...`);
      const nextVideoId = await resolveDspVideoId(active, mixMode);
      if (loadSeqRef.current !== reqSeq || activeTrackIdRef.current !== targetTrackId) {
        return;
      }
      let latestResumeAt = resumeAt;
      try {
        const liveT = ytPlayerRef.current?.getCurrentTime();
        if (typeof liveT === 'number' && Number.isFinite(liveT) && liveT >= 0) {
          latestResumeAt = liveT;
        }
      } catch {
        // Keep previous resumeAt
      }
      if (nextVideoId && nextVideoId !== active.videoId && nextVideoId !== baseVideoId) {
        const swapped: Track = {
          ...active,
          originalVideoId: baseVideoId,
          videoId: nextVideoId,
        };
        activeTrackRef.current = swapped;
        const updatedQ = queueRef.current.map((item) => (item.id === targetTrackId ? swapped : item));
        queueRef.current = updatedQ;
        setQueue(updatedQ);
        void loadAndStartTrack(swapped, isPlayingRef.current, false, latestResumeAt, true, false);
      } else {
        setPlayerNotice(`Active: ${modeLabel} · "${active.title}"`);
        window.setTimeout(() => setPlayerNotice(null), 2000);
      }
    },
    [applyEffectiveVolume, ensureDspAttachedIfNeeded, loadAndStartTrack, resolveDspVideoId, resolveNativeAudioStreamUrl, syncDspStatus]
  );

  // Seamless YT Music Topic Audio <-> Official HD Music Video Switch!
  // Keeps native_stream studio audio running continuously so live Normal Dolby, 3D Dolby Atmos,
  // Deep Bass+, Loudness+, and 8D DSP stay 100% active in BOTH YT Topic and HD Video modes!
  // The visible muted companionVideoPlayerRef in App.tsx displays the synced Official HD Music Video.
  const switchMediaPresentation = useCallback(
    async (toVideo: boolean, preferredVideoId?: string) => {
      isVideoPresentationRef.current = toVideo;
      recentStallCountRef.current = 0;
      const adaptiveQ = qualityToYouTubeSetting(settingsRef.current.quality, toVideo, 0);
      setAdaptiveQualityLabel(getAdaptiveQualityLabel(settingsRef.current.quality, toVideo, 0));

      const active = activeTrackRef.current || queueRef.current[currentIndexRef.current];
      if (!active || active.isLocalFile) {
        syncDspStatus();
        return;
      }

      const reqSeq = loadSeqRef.current;
      const targetTrackId = active.id;
      const audioMasterId = active.originalVideoId || active.videoId;

      if (toVideo) {
        // Resolve the Official Music Video ID in the background if not yet stored,
        // without interrupting native_stream audio or live Web Audio DSP!
        let officialVideoId =
          (preferredVideoId && preferredVideoId !== audioMasterId ? preferredVideoId : '') ||
          (active.videoVersionId && active.videoVersionId !== audioMasterId ? active.videoVersionId : '');

        if (!officialVideoId && isOnlineRef.current) {
          try {
            const durParam =
              active.durationSeconds && active.durationSeconds > 20
                ? `&duration=${Math.round(active.durationSeconds)}`
                : '';
            const data = await fetchJsonWithTimeout<{ track?: Track }>(
              `/api/music/alternate?title=${encodeURIComponent(active.title)}&artist=${encodeURIComponent(active.artist)}&dsp=video&exclude=${encodeURIComponent(audioMasterId)}${durParam}`,
              {},
              7000
            );
            if (data?.track?.videoId && /^[a-zA-Z0-9_-]{11}$/.test(data.track.videoId)) {
              officialVideoId = data.track.videoId;
            }
          } catch {
            // Keep existing videoId fallback
          }
        }
        if (loadSeqRef.current !== reqSeq || activeTrackIdRef.current !== targetTrackId) return;

        if (officialVideoId && active.videoVersionId !== officialVideoId) {
          const updated: Track = {
            ...active,
            originalVideoId: audioMasterId,
            videoVersionId: officialVideoId,
          };
          activeTrackRef.current = updated;
          const updatedQ = queueRef.current.map((item) => (item.id === targetTrackId ? updated : item));
          queueRef.current = updatedQ;
          setQueue(updatedQ);
        }

        // If already on native_stream or offline_blob, DO NOT pause or switch to the hidden iframe —
        // keep studio audio + live Dolby/3D Atmos DSP playing while companionVideoPlayerRef renders HD video!
        if (playbackModeRef.current === 'native_stream' || playbackModeRef.current === 'offline_blob') {
          syncDspStatus();
          return;
        }

        // Already on YouTube iframe fallback: just keep quality & playback healthy
        if (playbackModeRef.current === 'youtube' && ytPlayerRef.current && ytReadyRef.current) {
          try {
            if (adaptiveQ !== lastAppliedYtQualityRef.current) {
              lastAppliedYtQualityRef.current = adaptiveQ;
              ytPlayerRef.current.setPlaybackQuality?.(adaptiveQ);
            }
            if (isPlayingRef.current && ytPlayerRef.current.getPlayerState?.() !== 1) {
              ytPlayerRef.current.playVideo();
            }
          } catch {
            // Ignore
          }
        }
        syncDspStatus();
        return;
      }

      // Switching back to YT Music Topic Audio view:
      // native_stream / offline_blob already plays with clean Topic cover art & live DSP!
      if (playbackModeRef.current === 'youtube' && settingsRef.current.youtubeDspMix !== 'slowed' && isOnlineRef.current) {
        let resumeAt = Math.max(0, currentTimeRef.current || 0);
        try {
          const liveT = ytPlayerRef.current?.getCurrentTime?.();
          if (typeof liveT === 'number' && Number.isFinite(liveT) && liveT >= 0) {
            resumeAt = liveT;
          }
        } catch {
          // Keep currentTimeRef
        }
        const wasPlaying = isPlayingRef.current;
        const topicTrack: Track = {
          ...active,
          originalVideoId: audioMasterId,
          videoId: audioMasterId,
        };
        activeTrackRef.current = topicTrack;
        void loadAndStartTrack(topicTrack, wasPlaying, false, resumeAt, false, false).finally(() => {
          syncDspStatus();
        });
      } else {
        syncDspStatus();
      }
    },
    [loadAndStartTrack, syncDspStatus]
  );

  const setMediaPresentationFlag = useCallback((toVideo: boolean) => {
    isVideoPresentationRef.current = toVideo;
    recentStallCountRef.current = 0;
    setAdaptiveQualityLabel(getAdaptiveQualityLabel(settingsRef.current.quality, toVideo, 0));
  }, []);

  const playNext = useCallback(
    async (isCrossfadeTransition = false, isAutoAdvance = false) => {
      let q = queueRef.current;
      if (q.length === 0) return;
      let nextIdx = currentIndexRef.current + 1;

      if (shuffleRef.current && q.length > 1) {
        // Prefer tracks not yet played in this session so shuffle NEVER repeats songs unnecessarily!
        const unplayedIndices: number[] = [];
        for (let i = 0; i < q.length; i++) {
          if (i === currentIndexRef.current) continue;
          const item = q[i];
          const key = canonicalSongKey(item.title);
          const alreadyHeard =
            sessionPlayedIdsRef.current.has(item.id) ||
            sessionPlayedIdsRef.current.has(item.videoId) ||
            (key.length >= 4 && sessionPlayedTitlesRef.current.has(key));
          if (!alreadyHeard) unplayedIndices.push(i);
        }
        if (unplayedIndices.length > 0) {
          nextIdx = unplayedIndices[Math.floor(Math.random() * unplayedIndices.length)];
        } else {
          let candidate = currentIndexRef.current;
          while (candidate === currentIndexRef.current) {
            candidate = Math.floor(Math.random() * q.length);
          }
          nextIdx = candidate;
        }
      } else if (nextIdx >= q.length) {
        if (repeatRef.current === 'all') {
          nextIdx = 0;
        } else if (
          settingsRef.current.autoMatchQueue &&
          isOnlineRef.current &&
          q[currentIndexRef.current] &&
          !q[currentIndexRef.current].isLocalFile
        ) {
          // If the queue ended after 1 song (or reached the tail), automatically fetch Up Next songs before stopping!
          await fetchSmartAutoQueue(q[currentIndexRef.current], false);
          q = queueRef.current;
          if (nextIdx >= q.length) {
            if (q.length > 1) {
              nextIdx = 0;
            } else {
              setIsPlaying(false);
              return;
            }
          }
        } else {
          setIsPlaying(false);
          return;
        }
      }

      currentIndexRef.current = nextIdx;
      setCurrentIndex(nextIdx);
      const nextTrack = q[nextIdx];
      void loadAndStartTrack(nextTrack, true, isCrossfadeTransition, 0, false, isAutoAdvance);

      if (q.length - nextIdx <= 5 && nextTrack) {
        void fetchSmartAutoQueue(nextTrack, false);
      }
    },
    [fetchSmartAutoQueue, loadAndStartTrack]
  );

  playNextRef.current = () => playNext(false, true);

  const playPrevious = useCallback(() => {
    const q = queueRef.current;
    if (q.length === 0) return;
    if (currentTimeRef.current > 4) {
      if (isHtmlAudioMode(playbackModeRef.current) && audioRef.current) {
        audioRef.current.currentTime = 0;
      } else if (ytPlayerRef.current && ytReadyRef.current) {
        ytPlayerRef.current.seekTo(0, true);
      }
      lastReportedSecRef.current = 0;
      currentTimeRef.current = 0;
      syncClockAnchor(0);
      setCurrentTime(0);
      syncMediaSessionPosition(0, durationRef.current, true);
      return;
    }
    const prevIdx =
      currentIndexRef.current <= 0 ? q.length - 1 : currentIndexRef.current - 1;
    currentIndexRef.current = prevIdx;
    setCurrentIndex(prevIdx);
    isTransitioningTrackRef.current = true;
    void loadAndStartTrack(q[prevIdx], true, false, 0, false, false);
  }, [loadAndStartTrack, syncClockAnchor, syncMediaSessionPosition]);

  useEffect(() => {
    handleTrackEndedRef.current = () => {
      const q = queueRef.current;
      const idx = currentIndexRef.current;
      if (repeatRef.current === 'one' && idx >= 0 && q[idx]) {
        void loadAndStartTrack(q[idx], true, false, 0, false, true);
      } else {
        playNext(false, true);
      }
    };
  }, [loadAndStartTrack, playNext]);

  // Pick the next queue index cleanly (respects shuffle anti-repeat & repeat-all)
  const getNextQueueIndex = useCallback((): number => {
    const q = queueRef.current;
    if (q.length < 2) return repeatRef.current === 'all' && q.length === 1 ? 0 : -1;
    if (shuffleRef.current) {
      const unplayed: number[] = [];
      for (let i = 0; i < q.length; i++) {
        if (i === currentIndexRef.current) continue;
        const item = q[i];
        const key = canonicalSongKey(item.title);
        const alreadyHeard =
          sessionPlayedIdsRef.current.has(item.id) ||
          sessionPlayedIdsRef.current.has(item.videoId) ||
          (key.length >= 4 && sessionPlayedTitlesRef.current.has(key));
        if (!alreadyHeard) unplayed.push(i);
      }
      if (unplayed.length > 0) return unplayed[0];
      return (currentIndexRef.current + 1) % q.length;
    }
    const nextIdx = currentIndexRef.current + 1;
    if (nextIdx < q.length) return nextIdx;
    return repeatRef.current === 'all' ? 0 : -1;
  }, []);

  // Preload next track onto the standby <audio> deck so overlapping dual-deck crossfade starts with 0ms gap!
  const preloadStandbyDeck = useCallback(
    async (nextTrack: Track) => {
      const standby = getStandbyDeck();
      if (!standby || !nextTrack) return;
      if (standbyPreloadRef.current?.trackId === nextTrack.id && standbyPreloadRef.current.deck === standby) {
        return;
      }
      if (standbyPreloadInFlightRef.current === nextTrack.id) return;
      standbyPreloadInFlightRef.current = nextTrack.id;

      try {
        let srcUrl: string | null = null;
        let coverUrl: string | null = null;
        let mode: PlaybackSourceMode = 'native_stream';

        if (nextTrack.isLocalFile || offlineMode || preferOfflineDownloadedCopy) {
          const off = await getOfflinePlaybackUrls(nextTrack.id).catch(() => null);
          if (off?.audioUrl) {
            revokeStandbyObjectUrls();
            standbyObjectUrlsRef.current.push(off.audioUrl);
            if (off.coverUrl) standbyObjectUrlsRef.current.push(off.coverUrl);
            srcUrl = off.audioUrl;
            coverUrl = off.coverUrl;
            mode = 'offline_blob';
          } else if (off?.coverUrl) {
            URL.revokeObjectURL(off.coverUrl);
          }
        }

        if (!srcUrl && nextTrack.directAudioUrl && /^https?:\/\//i.test(nextTrack.directAudioUrl)) {
          srcUrl = nextTrack.directAudioUrl;
          mode = 'offline_blob';
        }

        if (!srcUrl && !nextTrack.isLocalFile && isOnlineRef.current && !offlineMode) {
          srcUrl = await resolveNativeAudioStreamUrl(nextTrack, settingsRef.current.quality);
          mode = 'native_stream';
        }

        if (!srcUrl || standbyPreloadInFlightRef.current !== nextTrack.id) return;

        standby.dataset.keepalive = '0';
        standby.loop = false;
        standby.crossOrigin = 'anonymous';
        standby.playbackRate = settingsRef.current.playbackSpeed;
        standby.preload = 'auto';
        standby.src = srcUrl;
        dspRef.current?.setDeckGain(standby, 0);
        try {
          standby.load();
        } catch {
          // Ignore load hint error
        }

        standbyPreloadRef.current = {
          trackId: nextTrack.id,
          deck: standby,
          srcUrl,
          coverUrl,
          mode,
          ready: standby.readyState >= 2,
        };
      } finally {
        if (standbyPreloadInFlightRef.current === nextTrack.id) {
          standbyPreloadInFlightRef.current = null;
        }
      }
    },
    [getStandbyDeck, offlineMode, preferOfflineDownloadedCopy, resolveNativeAudioStreamUrl, revokeStandbyObjectUrls]
  );

  // TRUE Overlapping Equal-Power Dual-Deck Crossfade!
  // Both Track A (outgoing) and Track B (incoming) play SIMULTANEOUSLY while blending smoothly via cos/sin gains!
  const startTrueDualDeckCrossfade = useCallback(
    async (outgoingTrack: Track, nextIdx: number, fadeDurationSec: number): Promise<boolean> => {
      const nextTrack = queueRef.current[nextIdx];
      const outgoing = audioRef.current;
      const preloaded = standbyPreloadRef.current;
      if (!nextTrack || !outgoing || !preloaded || preloaded.trackId !== nextTrack.id) {
        return false;
      }
      const incoming = preloaded.deck;
      if (!incoming || incoming === outgoing) return false;

      // Ensure both decks share our DSP bus if DSP is enabled (safe per-deck GainNodes!)
      ensureDspAttachedIfNeeded(false);

      const baseTarget = mutedRef.current ? 0 : volumeRef.current / 100;
      const cfMs = Math.max(1500, Math.min(12000, fadeDurationSec * 1000));

      try {
        incoming.playbackRate = settingsRef.current.playbackSpeed;
        incoming.currentTime = 0;
        dspRef.current?.setDeckGain(incoming, 0);
        await incoming.play();
      } catch {
        return false;
      }

      // Immediately flip logical active deck & UI metadata to Track B while Track A continues fading out underneath!
      if (crossfadeTimerRef.current !== null) {
        window.clearInterval(crossfadeTimerRef.current);
        crossfadeTimerRef.current = null;
      }

      const prevActiveUrls = [...activeObjectUrlsRef.current];
      activeObjectUrlsRef.current = [...standbyObjectUrlsRef.current];
      standbyObjectUrlsRef.current = [];
      standbyPreloadRef.current = null;

      activeDeckIdRef.current = incoming === deckARef.current ? 'A' : 'B';
      audioRef.current = incoming;
      playbackModeRef.current = preloaded.mode;
      setPlaybackMode(preloaded.mode);
      setActiveCoverOverride(preloaded.coverUrl || null);

      const normalizedNext: Track = {
        ...nextTrack,
        originalVideoId: nextTrack.originalVideoId || nextTrack.videoId,
      };
      ++loadSeqRef.current;
      activeTrackIdRef.current = normalizedNext.id;
      activeTrackRef.current = normalizedNext;
      currentIndexRef.current = nextIdx;
      setCurrentIndex(nextIdx);
      recordTrackAsPlayed(normalizedNext);
      onTrackPlayed?.(normalizedNext);

      const nextDur =
        Number.isFinite(incoming.duration) && incoming.duration > 0
          ? incoming.duration
          : normalizedNext.durationSeconds || 0;
      lastReportedSecRef.current = 0;
      currentTimeRef.current = 0;
      syncClockAnchor(0);
      setCurrentTime(0);
      durationRef.current = nextDur;
      setDuration(nextDur);
      setIsPlaying(true);
      setIsBuffering(false);
      setIsCrossfading(true);
      crossfadeFadingOutRef.current = false;
      crossfadeTriggeredForTrackRef.current = outgoingTrack.id;
      syncMediaSessionPosition(0, nextDur, true);

      const startedAtMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      crossfadeActiveRef.current = {
        outgoing,
        incoming,
        startedAtMs,
        durationMs: cfMs,
      };

      crossfadeTimerRef.current = window.setInterval(() => {
        const cf = crossfadeActiveRef.current;
        if (!cf) {
          if (crossfadeTimerRef.current !== null) {
            window.clearInterval(crossfadeTimerRef.current);
            crossfadeTimerRef.current = null;
          }
          return;
        }
        const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const p = Math.max(0, Math.min(1, (nowMs - cf.startedAtMs) / cf.durationMs));
        const liveVol = mutedRef.current ? 0 : volumeRef.current / 100;

        // Equal-power crossfade curve keeps perceived loudness perfectly constant across the blend!
        const outGain = Math.cos(p * (Math.PI / 2)) * liveVol;
        const inGain = Math.sin(p * (Math.PI / 2)) * liveVol;
        dspRef.current?.setDeckGain(cf.outgoing, outGain);
        dspRef.current?.setDeckGain(cf.incoming, inGain);

        if (p >= 1) {
          if (crossfadeTimerRef.current !== null) {
            window.clearInterval(crossfadeTimerRef.current);
            crossfadeTimerRef.current = null;
          }
          try {
            cf.outgoing.pause();
            cf.outgoing.currentTime = 0;
            cf.outgoing.src = '';
          } catch {
            // Ignore cleanup error
          }
          dspRef.current?.setDeckGain(cf.outgoing, 0);
          dspRef.current?.setDeckGain(cf.incoming, liveVol || baseTarget);
          for (const url of prevActiveUrls) {
            URL.revokeObjectURL(url);
          }
          crossfadeActiveRef.current = null;
          setIsCrossfading(false);
        }
      }, 40);

      if (queueRef.current.length - nextIdx <= 5) {
        void fetchSmartAutoQueue(normalizedNext, false);
      }
      return true;
    },
    [ensureDspAttachedIfNeeded, fetchSmartAutoQueue, onTrackPlayed, recordTrackAsPlayed, syncClockAnchor, syncMediaSessionPosition]
  );

  // ZERO-LAG Progress Poll + True Dual-Deck Overlapping Crossfade Engine:
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!isPlayingRef.current) return;

      let t = currentTimeRef.current;
      let d = durationRef.current;

      if (playbackModeRef.current === 'youtube' && ytPlayerRef.current && ytReadyRef.current) {
        try {
          const ytT = ytPlayerRef.current.getCurrentTime();
          const ytD = ytPlayerRef.current.getDuration();
          if (Number.isFinite(ytT)) {
            t = ytT;
            currentTimeRef.current = ytT;
            const sec = Math.floor(ytT);
            if (sec !== lastReportedSecRef.current) {
              lastReportedSecRef.current = sec;
              setCurrentTime(ytT);
            }
          }
          if (Number.isFinite(ytD) && ytD > 0 && Math.abs(ytD - durationRef.current) > 0.5) {
            d = ytD;
            durationRef.current = ytD;
            setDuration(ytD);
          }
        } catch {
          return;
        }
      } else if (isHtmlAudioMode(playbackModeRef.current) && audioRef.current) {
        t = audioRef.current.currentTime || 0;
        d = Number.isFinite(audioRef.current.duration) ? audioRef.current.duration : d;
      }

      const cfSec = settingsRef.current.crossfadeSeconds;
      const active = queueRef.current[currentIndexRef.current];
      const nextIdx = getNextQueueIndex();
      const hasNext = nextIdx >= 0 && nextIdx !== currentIndexRef.current;

      // Always preload the upcoming track onto the standby deck ~24s before the current song ends
      // so lock-screen auto-advance AND manual Next skip play in 0ms with zero buffering!
      if (active && hasNext && d > 12 && !crossfadeActiveRef.current) {
        const remainingForPreload = d - t;
        const preloadWindowSec = Math.max(24, cfSec + 18);
        if (remainingForPreload <= preloadWindowSec && remainingForPreload > 0.5) {
          const upcomingTrack = queueRef.current[nextIdx];
          if (upcomingTrack) {
            void preloadStandbyDeck(upcomingTrack);
          }
        }
      }

      if (cfSec > 0 && active && hasNext && repeatRef.current !== 'one' && d > cfSec + 4) {
        const remaining = d - t;

        // TRUE overlapping dual-deck crossfade for HTML5 / Native AAC / Offline Vault songs!
        if (
          isHtmlAudioMode(playbackModeRef.current) &&
          !crossfadeActiveRef.current &&
          crossfadeTriggeredForTrackRef.current !== active.id &&
          remaining <= cfSec &&
          remaining > 0.25
        ) {
          const preloaded = standbyPreloadRef.current;
          const nextTrack = queueRef.current[nextIdx];
          if (preloaded && nextTrack && preloaded.trackId === nextTrack.id) {
            crossfadeTriggeredForTrackRef.current = active.id;
            void startTrueDualDeckCrossfade(active, nextIdx, cfSec).then((started) => {
              if (!started) {
                playNext(true, true);
              }
            });
            return;
          }
        }

        // Fallback for YouTube iframe mode (since YouTube only provides 1 player): smooth short handoff
        if (playbackModeRef.current === 'youtube' && !crossfadeActiveRef.current) {
          const handoffThreshold = Math.min(1.6, Math.max(0.8, cfSec * 0.25));
          if (remaining > handoffThreshold && remaining <= cfSec) {
            crossfadeFadingOutRef.current = true;
            setIsCrossfading(true);
            const ratio = Math.max(0, Math.min(1, (remaining - handoffThreshold) / Math.max(0.5, cfSec - handoffThreshold)));
            const easedGain = 0.2 + 0.8 * Math.pow(ratio, 1.25);
            applyEffectiveVolume(volumeRef.current * easedGain);
          } else if (remaining <= handoffThreshold && crossfadeTriggeredForTrackRef.current !== active.id) {
            crossfadeTriggeredForTrackRef.current = active.id;
            crossfadeFadingOutRef.current = false;
            playNext(true, true);
          } else if (remaining > cfSec && crossfadeFadingOutRef.current) {
            crossfadeFadingOutRef.current = false;
            setIsCrossfading(false);
            applyEffectiveVolume(volumeRef.current);
          }
        }
      } else if (crossfadeFadingOutRef.current && !crossfadeActiveRef.current) {
        crossfadeFadingOutRef.current = false;
        setIsCrossfading(false);
        applyEffectiveVolume(volumeRef.current);
      }
    }, 180);

    return () => window.clearInterval(timer);
  }, [applyEffectiveVolume, getNextQueueIndex, playNext, preloadStandbyDeck, startTrueDualDeckCrossfade]);

  // Sleep Timer countdown
  useEffect(() => {
    if (sleepTimerRemainingSec === null) return;
    if (sleepTimerRemainingSec <= 0) {
      setSleepTimerRemainingSec(null);
      cancelActiveCrossfade(true);
      if (isHtmlAudioMode(playbackModeRef.current) && audioRef.current) {
        audioRef.current.pause();
      } else if (ytPlayerRef.current && ytReadyRef.current) {
        ytPlayerRef.current.pauseVideo();
      }
      setIsPlaying(false);
      setPlayerNotice('Sleep timer ended — playback paused.');
      return;
    }

    const id = window.setTimeout(() => {
      setSleepTimerRemainingSec((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => window.clearTimeout(id);
  }, [sleepTimerRemainingSec]);

  const setSleepTimerMinutes = useCallback((minutes: number) => {
    setSleepTimerRemainingSec(minutes <= 0 ? null : minutes * 60);
  }, []);

  const resumePlayback = useCallback(() => {
    if (!currentTrack) return;
    backgroundUserPausedRef.current = false;
    pausedByBgSuspensionRef.current = false;
    wasPlayingBeforeBackgroundRef.current = true;
    unlockAudioEngine();
    if (isHtmlAudioMode(playbackModeRef.current) && audioRef.current) {
      ensureDspAttachedIfNeeded(false);
      if (dspRef.current?.isAttachedTo(audioRef.current)) {
        dspRef.current.setPlayingState(true);
        dspRef.current.resumeIfSuspended();
      }
      if (audioRef.current.paused) {
        audioRef.current.play().catch(() => {});
      }
      syncMediaSessionPosition(audioRef.current.currentTime || currentTimeRef.current, durationRef.current, true);
      return;
    }
    if (ytPlayerRef.current && ytReadyRef.current) {
      ytPlayerRef.current.playVideo();
      syncMediaSessionPosition(currentTimeRef.current, durationRef.current, true);
    } else {
      void loadAndStartTrack(currentTrack, true, false, currentTimeRef.current || 0, true);
    }
  }, [currentTrack, ensureDspAttachedIfNeeded, loadAndStartTrack, syncMediaSessionPosition, unlockAudioEngine]);

  const pausePlayback = useCallback(() => {
    backgroundUserPausedRef.current = true;
    pausedByBgSuspensionRef.current = false;
    wasPlayingBeforeBackgroundRef.current = false;
    cancelActiveCrossfade(true);
    if (isHtmlAudioMode(playbackModeRef.current) && audioRef.current) {
      if (!audioRef.current.paused) {
        audioRef.current.pause();
      }
      setIsPlaying(false);
      syncMediaSessionPosition(audioRef.current.currentTime || currentTimeRef.current, durationRef.current, true);
      return;
    }
    if (ytPlayerRef.current && ytReadyRef.current) {
      ytPlayerRef.current.pauseVideo();
    }
    setIsPlaying(false);
    syncMediaSessionPosition(currentTimeRef.current, durationRef.current, true);
  }, [cancelActiveCrossfade, syncMediaSessionPosition]);

  const togglePlayPause = useCallback(() => {
    if (!currentTrack) return;
    if (isHtmlAudioMode(playbackModeRef.current) && audioRef.current) {
      if (audioRef.current.paused) {
        backgroundUserPausedRef.current = false;
        pausedByBgSuspensionRef.current = false;
        wasPlayingBeforeBackgroundRef.current = true;
        ensureDspAttachedIfNeeded(false);
        dspRef.current?.resumeIfSuspended();
        audioRef.current.play().catch(() => {});
      } else {
        backgroundUserPausedRef.current = true;
        pausedByBgSuspensionRef.current = false;
        wasPlayingBeforeBackgroundRef.current = false;
        cancelActiveCrossfade(true);
        audioRef.current.pause();
      }
      return;
    }
    if (ytPlayerRef.current && ytReadyRef.current) {
      if (isPlayingRef.current) {
        backgroundUserPausedRef.current = true;
        pausedByBgSuspensionRef.current = false;
        wasPlayingBeforeBackgroundRef.current = false;
        cancelActiveCrossfade(true);
        ytPlayerRef.current.pauseVideo();
      } else {
        backgroundUserPausedRef.current = false;
        pausedByBgSuspensionRef.current = false;
        wasPlayingBeforeBackgroundRef.current = true;
        unlockAudioEngine();
        ytPlayerRef.current.playVideo();
      }
    } else {
      backgroundUserPausedRef.current = false;
      pausedByBgSuspensionRef.current = false;
      wasPlayingBeforeBackgroundRef.current = true;
      unlockAudioEngine();
      void loadAndStartTrack(currentTrack, true, false, 0, false);
    }
  }, [cancelActiveCrossfade, currentTrack, ensureDspAttachedIfNeeded, loadAndStartTrack, unlockAudioEngine]);

  const playSingleTrackWithSmartQueue = useCallback(
    (track: Track, contextLabel?: string) => {
      unlockAudioEngine();
      if (contextLabel) setQueueLabel(contextLabel);

      if (
        currentIndexRef.current >= 0 &&
        queueRef.current[currentIndexRef.current]?.id === track.id
      ) {
        togglePlayPause();
        return;
      }

      queueRef.current = [track];
      currentIndexRef.current = 0;
      setQueue([track]);
      setCurrentIndex(0);
      void loadAndStartTrack(track, true, false, 0, false, false);
      void fetchSmartAutoQueue(track, true);
    },
    [fetchSmartAutoQueue, loadAndStartTrack, togglePlayPause, unlockAudioEngine]
  );

  const playTrackFromList = useCallback(
    (track: Track, list?: Track[], contextLabel?: string) => {
      unlockAudioEngine();
      const rawQueue = list && list.length > 0 ? list : [track];
      const baseList = rawQueue.some((t) => t.id === track.id) ? rawQueue : [track, ...rawQueue];
      let nextQueue = dedupeTrackList(baseList, track.id);
      let foundIdx = nextQueue.findIndex((t) => t.id === track.id);
      if (foundIdx < 0) {
        nextQueue = [track, ...nextQueue];
        foundIdx = 0;
      }
      const targetIdx = foundIdx;

      if (contextLabel) setQueueLabel(contextLabel);

      if (
        currentIndexRef.current >= 0 &&
        queueRef.current[currentIndexRef.current]?.id === track.id
      ) {
        togglePlayPause();
        return;
      }

      queueRef.current = nextQueue;
      currentIndexRef.current = targetIdx;
      setQueue(nextQueue);
      setCurrentIndex(targetIdx);
      void loadAndStartTrack(nextQueue[targetIdx], true, false, 0, false, false);

      if (nextQueue.length - targetIdx <= 8) {
        void fetchSmartAutoQueue(nextQueue[targetIdx], false);
      }
    },
    [fetchSmartAutoQueue, loadAndStartTrack, togglePlayPause, unlockAudioEngine]
  );

  // Add one or multiple tracks to Up Next queue strictly avoiding duplicates & repeated titles
  const addTracksToQueue = useCallback(
    (incoming: Track[], label?: string): { added: number; skipped: number } => {
      const prev = queueRef.current;
      const seenIds = new Set<string>(
        prev.flatMap((t) => [t.id, t.videoId, t.originalVideoId || '']).filter(Boolean)
      );
      const seenTitles = new Set<string>(
        prev.map((t) => canonicalSongKey(t.title)).filter((k) => k.length >= 4)
      );

      const toAdd: Track[] = [];
      let skipped = 0;

      for (const t of incoming) {
        if (!t?.id) continue;
        const baseVid = t.originalVideoId || t.videoId || t.id;
        const titleKey = canonicalSongKey(t.title);
        if (seenIds.has(t.id) || seenIds.has(t.videoId) || seenIds.has(baseVid)) {
          skipped += 1;
          continue;
        }
        if (titleKey.length >= 4 && seenTitles.has(titleKey)) {
          skipped += 1;
          continue;
        }
        seenIds.add(t.id);
        if (t.videoId) seenIds.add(t.videoId);
        seenIds.add(baseVid);
        if (titleKey.length >= 4) seenTitles.add(titleKey);
        toAdd.push(t);
      }

      if (toAdd.length === 0) {
        return { added: 0, skipped };
      }

      if (prev.length === 0) {
        unlockAudioEngine();
        if (label) setQueueLabel(label);
        queueRef.current = toAdd;
        currentIndexRef.current = 0;
        setQueue(toAdd);
        setCurrentIndex(0);
        void loadAndStartTrack(toAdd[0], true, false, 0, false, false);
        if (toAdd.length <= 8) {
          void fetchSmartAutoQueue(toAdd[0], false);
        }
      } else {
        setQueue((cur) => {
          const next = dedupeTrackList([...cur, ...toAdd]);
          queueRef.current = next;
          return next;
        });
      }

      return { added: toAdd.length, skipped };
    },
    [fetchSmartAutoQueue, loadAndStartTrack, unlockAudioEngine]
  );

  const addTrackToQueue = useCallback(
    (track: Track): boolean => {
      return addTracksToQueue([track]).added > 0;
    },
    [addTracksToQueue]
  );

  // Insert a song to play immediately after the current song (or start playing now if queue is empty)
  const playTrackNext = useCallback(
    (track: Track): { status: 'playing_now' | 'queued_next' | 'already_playing' } => {
      const prev = queueRef.current;
      const curIdx = currentIndexRef.current;
      if (prev.length === 0 || curIdx < 0) {
        unlockAudioEngine();
        queueRef.current = [track];
        currentIndexRef.current = 0;
        setQueue([track]);
        setCurrentIndex(0);
        void loadAndStartTrack(track, true, false, 0, false, false);
        void fetchSmartAutoQueue(track, false);
        return { status: 'playing_now' };
      }

      const currentTrackItem = prev[curIdx];
      if (currentTrackItem && currentTrackItem.id === track.id) {
        return { status: 'already_playing' };
      }

      const withoutDup = prev.filter((item, idx) => idx === curIdx || item.id !== track.id);
      const nextCurrentIdx = withoutDup.findIndex((item) => item.id === currentTrackItem?.id);
      const insertAt = nextCurrentIdx >= 0 ? nextCurrentIdx + 1 : curIdx + 1;
      const updated = [
        ...withoutDup.slice(0, insertAt),
        track,
        ...withoutDup.slice(insertAt),
      ];
      queueRef.current = updated;
      if (nextCurrentIdx >= 0 && nextCurrentIdx !== curIdx) {
        currentIndexRef.current = nextCurrentIdx;
        setCurrentIndex(nextCurrentIdx);
      }
      setQueue(updated);
      return { status: 'queued_next' };
    },
    [fetchSmartAutoQueue, loadAndStartTrack, unlockAudioEngine]
  );

  const seekTo = useCallback((seconds: number) => {
    const clamped = Math.max(0, Math.min(seconds, durationRef.current || seconds));
    lastReportedSecRef.current = Math.floor(clamped);
    currentTimeRef.current = clamped;
    syncClockAnchor(clamped);
    setCurrentTime(clamped);
    if (isHtmlAudioMode(playbackModeRef.current) && audioRef.current) {
      audioRef.current.currentTime = clamped;
    } else if (ytPlayerRef.current && ytReadyRef.current) {
      ytPlayerRef.current.seekTo(clamped, true);
    }
    syncMediaSessionPosition(clamped, durationRef.current, true);
  }, [syncClockAnchor, syncMediaSessionPosition]);

  /**
   * Single-source-of-truth sub-frame playback timestamp (ms) for 60fps vocal lyrics sync.
   * Zero drift over long sessions: reads live HTMLAudioElement time directly or interpolates
   * monotonically ONLY between genuine fresh YouTube player ticks, pausing immediately during buffering.
   */
  const getPreciseCurrentTimeMs = useCallback((): number => {
    if (isHtmlAudioMode(playbackModeRef.current) && audioRef.current) {
      return Math.max(0, (audioRef.current.currentTime || 0) * 1000);
    }
    if (playbackModeRef.current === 'youtube' && ytPlayerRef.current && ytReadyRef.current) {
      try {
        const liveYt = ytPlayerRef.current.getCurrentTime();
        if (Number.isFinite(liveYt)) {
          const liveMs = Math.max(0, liveYt * 1000);
          const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
          const speed = settingsRef.current.playbackSpeed || 1;

          // When paused or buffering, freeze strictly on the real player timestamp (never drift ahead!)
          if (!isPlayingRef.current || isBufferingRef.current) {
            lastRawYtTimeSecRef.current = liveYt;
            clockAnchorTrackTimeMsRef.current = liveMs;
            clockAnchorPerfMsRef.current = now;
            return liveMs;
          }

          const elapsedSinceAnchor = Math.min(650, Math.max(0, now - clockAnchorPerfMsRef.current));
          const projectedMs = Math.max(0, clockAnchorTrackTimeMsRef.current + elapsedSinceAnchor * speed);

          // Re-anchor cleanly on genuine forward ticks or real backward seeks (> 140ms),
          // while ignoring tiny YouTube postMessage backward micro-jitter (< 140ms).
          const isForwardTick = liveYt - lastRawYtTimeSecRef.current > 0.004;
          const isRealBackwardSeek = liveMs + 140 < projectedMs;
          if (isForwardTick || isRealBackwardSeek) {
            lastRawYtTimeSecRef.current = liveYt;
            clockAnchorTrackTimeMsRef.current = liveMs;
            clockAnchorPerfMsRef.current = now;
            return liveMs;
          }

          // Smooth sub-frame interpolation between YouTube IFrame ticks (handles 250-500ms YT jitter smoothly)
          return projectedMs;
        }
      } catch {
        // Fallback to anchored ref
      }
    }
    return Math.max(0, currentTimeRef.current * 1000);
  }, []);

  const skipBy = useCallback(
    (deltaSeconds: number) => {
      seekTo(currentTimeRef.current + deltaSeconds);
    },
    [seekTo]
  );

  const setVolume = useCallback(
    (nextVolume: number) => {
      const clamped = Math.max(0, Math.min(100, Math.round(nextVolume)));
      setVolumeState(clamped);
      if (clamped > 0 && mutedRef.current) {
        setIsMuted(false);
        mutedRef.current = false;
      }
      applyEffectiveVolume(clamped);
    },
    [applyEffectiveVolume]
  );

  const toggleMute = useCallback(() => {
    const nextMuted = !mutedRef.current;
    setIsMuted(nextMuted);
    mutedRef.current = nextMuted;
    applyEffectiveVolume(volumeRef.current);
  }, [applyEffectiveVolume]);

  const cycleRepeat = useCallback(() => {
    setRepeat((prev) => (prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'));
  }, []);

  // Keep OS Control Centre / Lock-Screen progress scrubber synced cleanly on state transitions (no 1Hz jitter!)
  useEffect(() => {
    if (!currentTrack) return;
    syncMediaSessionPosition(currentTimeRef.current, duration, true);
  }, [audioSettings.playbackSpeed, currentTrack, duration, isPlaying, syncMediaSessionPosition]);

  return {
    ytContainerRef,
    queue,
    currentIndex,
    currentTrack,
    queueLabel,
    isPlaying,
    isBuffering,
    isCrossfading,
    autoQueueLoading,
    currentTime,
    duration,
    volume,
    isMuted,
    shuffle,
    repeat,
    playbackMode,
    dspStatus,
    adaptiveQualityLabel,
    activeCoverOverride,
    playerNotice,
    sleepTimerRemainingSec,
    setSleepTimerMinutes,
    playSingleTrackWithSmartQueue,
    playTrackFromList,
    playTrackNext,
    addTrackToQueue,
    addTracksToQueue,
    unlockAndApplyDsp,
    setMediaPresentationFlag,
    switchLiveYouTubeDspMix,
    switchMediaPresentation,
    resumePlayback,
    pausePlayback,
    togglePlayPause,
    playNext: () => {
      void playNext(false);
    },
    playPrevious,
    seekTo,
    skipBy,
    setVolume,
    toggleMute,
    setShuffle,
    cycleRepeat,
    fetchSmartAutoQueue,
    getPreciseCurrentTimeMs,
  };
}
