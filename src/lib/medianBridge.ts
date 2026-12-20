/**
 * Safe feature-detected helpers for Median.co (GoNative) Android/iOS WebView wrappers.
 * Falls back cleanly in normal browsers and PWAs without requiring any Median-only packages.
 */

interface MedianGlobal {
  webview?: {
    openExternal?: (url: string) => void;
  };
  browser?: {
    open?: (opts: { url: string; mode?: 'external' | 'appbrowser' }) => void;
  };
  audio?: {
    play?: () => void;
  };
}

declare global {
  interface Window {
    median?: MedianGlobal;
    gonative?: MedianGlobal;
  }
}

export function isMedianWebView(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.median || window.gonative) return true;
  const ua = navigator.userAgent || '';
  if (/median|gonative/i.test(ua)) return true;
  // Detect standard Android WebView (`wv` token or Chrome Version/x.x without standalone Chrome)
  return /\bwv\b/i.test(ua) || (/Android/i.test(ua) && /Version\/\d+\.\d+/i.test(ua));
}

export function isEmbeddedMobileWebView(): boolean {
  if (typeof window === 'undefined') return false;
  if (isMedianWebView()) return true;
  const ua = navigator.userAgent || '';
  return /FBAN|FBAV|Instagram|Line\/|Twitter|Snapchat/i.test(ua);
}

/**
 * Attempts to open a URL in the device's real system browser (Chrome / Custom Tabs)
 * when running inside Median.co / GoNative so Google Sign-In inside Spotify OAuth works.
 */
export function openExternalInSystemBrowser(url: string): boolean {
  if (typeof window === 'undefined' || !/^https?:\/\//i.test(url)) return false;
  try {
    const bridge = window.median || window.gonative;
    if (bridge?.browser?.open) {
      bridge.browser.open({ url, mode: 'external' });
      return true;
    }
    if (bridge?.webview?.openExternal) {
      bridge.webview.openExternal(url);
      return true;
    }
  } catch {
    // Fall through to normal browser handling
  }
  return false;
}
