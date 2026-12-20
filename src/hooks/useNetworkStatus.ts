import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isStaticHostMode, markStaticHostDetected, resolveApiUrl } from '../lib/network';

export type NetworkStatusReason = 'online' | 'device_offline' | 'server_unreachable';

export interface NetworkStatusState {
  isOnline: boolean;
  isOffline: boolean;
  deviceOnline: boolean;
  serverReachable: boolean;
  isChecking: boolean;
  reason: NetworkStatusReason;
  lastCheckedAt: number | null;
  /** Increments ONLY when transitioning from offline -> online so feeds refresh cleanly once */
  reconnectEpoch: number;
  checkNow: () => Promise<boolean>;
  reportNetworkFailure: () => void;
}

const PROBE_TIMEOUT_MS = 7500;
const BASE_RETRY_MS = 12_000;
const MAX_RETRY_MS = 45_000;

async function probePublicInternet(signal: AbortSignal): Promise<boolean> {
  const endpoints = [
    `https://i.ytimg.com/vi/NJAv_7lHUIU/default.jpg?t=${Date.now()}`,
    `https://itunes.apple.com/search?term=a&limit=1&t=${Date.now()}`,
    `https://lrclib.net/api/search?q=kesariya`,
  ];
  try {
    await Promise.any(
      endpoints.map((url) =>
        fetch(url, {
          method: 'GET',
          mode: 'no-cors',
          cache: 'no-store',
          signal,
        })
      )
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Active internet + backend service availability monitor.
 * Does NOT rely solely on navigator.onLine — verifies actual reachability via GET /api/health
 * (and automatically verifies public HTTPS reachability on static hosts & standalone Android APKs).
 */
export function useNetworkStatus(): NetworkStatusState {
  const initialDeviceOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

  const [deviceOnline, setDeviceOnline] = useState<boolean>(initialDeviceOnline);
  const [serverReachable, setServerReachable] = useState<boolean>(initialDeviceOnline);
  const [isChecking, setIsChecking] = useState<boolean>(false);
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null);
  const [reconnectEpoch, setReconnectEpoch] = useState<number>(0);

  const wasOnlineRef = useRef<boolean>(initialDeviceOnline);
  const inFlightRef = useRef<Promise<boolean> | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const retryDelayRef = useRef<number>(BASE_RETRY_MS);
  const consecutiveFailuresRef = useRef<number>(0);
  const mountedRef = useRef<boolean>(true);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const verifyConnection = useCallback(async (): Promise<boolean> => {
    if (inFlightRef.current) return inFlightRef.current;

    const browserOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    if (mountedRef.current) setDeviceOnline(browserOnline);

    if (!browserOnline) {
      consecutiveFailuresRef.current = 0;
      if (mountedRef.current) {
        setServerReachable(false);
        setIsChecking(false);
        setLastCheckedAt(Date.now());
      }
      wasOnlineRef.current = false;
      return false;
    }

    const probe = (async () => {
      if (mountedRef.current) setIsChecking(true);
      const ctrl = new AbortController();
      const timer = window.setTimeout(() => ctrl.abort(), PROBE_TIMEOUT_MS);

      try {
        let ok = false;
        if (isStaticHostMode()) {
          ok = await probePublicInternet(ctrl.signal);
        } else {
          try {
            const res = await fetch(resolveApiUrl(`/api/health?t=${Date.now()}`), {
              method: 'GET',
              cache: 'no-store',
              signal: ctrl.signal,
            });
            const contentType = (res.headers.get('content-type') || '').toLowerCase();
            if (res.ok && contentType.includes('application/json')) {
              ok = true;
            } else {
              // Static hosts (Vercel, GitHub Pages, Netlify, extracted ZIP) return HTML/404 for /api/health
              markStaticHostDetected();
              ok = await probePublicInternet(ctrl.signal);
            }
          } catch {
            // Standalone APK WebView (file:// / capacitor://) or local static server — verify public internet directly!
            const publicOk = await probePublicInternet(ctrl.signal);
            if (publicOk) {
              markStaticHostDetected();
              ok = true;
            }
          }
        }

        // Avoid flipping the whole app to "server_unreachable" on a single transient probe hiccup while navigator.onLine is true
        if (!ok) {
          consecutiveFailuresRef.current += 1;
        } else {
          consecutiveFailuresRef.current = 0;
        }
        const effectiveOnline = ok || consecutiveFailuresRef.current < 2;

        if (mountedRef.current) {
          setServerReachable(effectiveOnline);
          setLastCheckedAt(Date.now());
          setIsChecking(false);
          if (ok) {
            retryDelayRef.current = BASE_RETRY_MS;
            clearRetryTimer();
            if (!wasOnlineRef.current) {
              setReconnectEpoch((prev) => prev + 1);
            }
          }
        }
        wasOnlineRef.current = effectiveOnline;
        return effectiveOnline;
      } catch {
        consecutiveFailuresRef.current += 1;
        const effectiveOnline = consecutiveFailuresRef.current < 2;
        if (mountedRef.current) {
          setServerReachable(effectiveOnline);
          setLastCheckedAt(Date.now());
          setIsChecking(false);
        }
        wasOnlineRef.current = effectiveOnline;
        return effectiveOnline;
      } finally {
        window.clearTimeout(timer);
        inFlightRef.current = null;
      }
    })();

    inFlightRef.current = probe;
    return probe;
  }, [clearRetryTimer]);

  // Battery-friendly exponential backoff probe ONLY while disconnected & app is visible
  const scheduleOfflineProbe = useCallback(() => {
    clearRetryTimer();
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    const delay = retryDelayRef.current;
    retryDelayRef.current = Math.min(MAX_RETRY_MS, Math.round(delay * 1.6));

    retryTimerRef.current = window.setTimeout(() => {
      void verifyConnection().then((ok) => {
        if (!ok && mountedRef.current) {
          scheduleOfflineProbe();
        }
      });
    }, delay);
  }, [clearRetryTimer, verifyConnection]);

  useEffect(() => {
    mountedRef.current = true;
    void verifyConnection().then((ok) => {
      if (!ok && mountedRef.current) scheduleOfflineProbe();
    });

    const onBrowserOnline = () => {
      setDeviceOnline(true);
      retryDelayRef.current = BASE_RETRY_MS;
      void verifyConnection().then((ok) => {
        if (!ok && mountedRef.current) scheduleOfflineProbe();
      });
    };

    const onBrowserOffline = () => {
      clearRetryTimer();
      setDeviceOnline(false);
      setServerReachable(false);
      wasOnlineRef.current = false;
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        clearRetryTimer();
      } else if (document.visibilityState === 'visible') {
        // Re-verify reachability when returning from background (Android resume!)
        void verifyConnection().then((ok) => {
          if (!ok && mountedRef.current) scheduleOfflineProbe();
        });
      }
    };

    window.addEventListener('online', onBrowserOnline);
    window.addEventListener('offline', onBrowserOffline);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      mountedRef.current = false;
      clearRetryTimer();
      window.removeEventListener('online', onBrowserOnline);
      window.removeEventListener('offline', onBrowserOffline);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [clearRetryTimer, scheduleOfflineProbe, verifyConnection]);

  const reportNetworkFailure = useCallback(() => {
    // Only trigger an active probe if we currently think we're online
    if (wasOnlineRef.current) {
      void verifyConnection().then((ok) => {
        if (!ok && mountedRef.current) scheduleOfflineProbe();
      });
    }
  }, [scheduleOfflineProbe, verifyConnection]);

  const isOnline = deviceOnline && serverReachable;
  const reason: NetworkStatusReason = !deviceOnline
    ? 'device_offline'
    : !serverReachable
      ? 'server_unreachable'
      : 'online';

  return useMemo(
    () => ({
      isOnline,
      isOffline: !isOnline,
      deviceOnline,
      serverReachable,
      isChecking,
      reason,
      lastCheckedAt,
      reconnectEpoch,
      checkNow: verifyConnection,
      reportNetworkFailure,
    }),
    [
      deviceOnline,
      isChecking,
      isOnline,
      lastCheckedAt,
      reason,
      reconnectEpoch,
      reportNetworkFailure,
      serverReachable,
      verifyConnection,
    ]
  );
}
