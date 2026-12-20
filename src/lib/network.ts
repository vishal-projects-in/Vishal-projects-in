import { handleStaticClientApiFallback } from './staticApiFallback';

export type NetworkErrorKind = 'offline' | 'timeout' | 'server' | 'invalid_response' | 'aborted';

export class NetworkRequestError extends Error {
  readonly kind: NetworkErrorKind;
  readonly status?: number;

  constructor(kind: NetworkErrorKind, message: string, status?: number) {
    super(message);
    this.name = 'NetworkRequestError';
    this.kind = kind;
    this.status = status;
  }
}

// Optional external backend origin for GitHub Pages / Vercel / APK builds pointing to a hosted Express server
const CONFIGURED_API_BASE = (
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL ||
  ''
)
  .trim()
  .replace(/\/+$/, '');

// Once we detect this host is static-only (no Express `/api/*`), route directly to browser-safe CORS APIs
let staticHostDetected =
  typeof window !== 'undefined' &&
  !CONFIGURED_API_BASE &&
  (['file:', 'capacitor:', 'ionic:', 'app:'].includes(window.location.protocol) ||
    Boolean((window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()));

export function isStaticHostMode(): boolean {
  return staticHostDetected;
}

export function markStaticHostDetected(): void {
  staticHostDetected = true;
}

export function resolveApiUrl(input: string): string {
  if (!input.startsWith('/api/')) return input;
  return CONFIGURED_API_BASE ? `${CONFIGURED_API_BASE}${input}` : input;
}

function isRawTechnicalErrorMessage(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes('unexpected token') ||
    lower.includes('is not valid json') ||
    lower.includes('json.parse') ||
    lower.includes('the page could not be found') ||
    lower.includes('the page c') ||
    lower.includes('<!doctype') ||
    lower.includes('<html') ||
    lower.includes('failed to fetch') ||
    lower.includes('load failed') ||
    lower.includes('networkerror when attempting to fetch')
  );
}

/**
 * Reliable fetch helper with timeout, external AbortSignal chaining,
 * strict JSON validation, and automatic static-host fallback (GitHub Pages / Vercel / Netlify / APK).
 */
export async function fetchJsonWithTimeout<T>(
  input: string,
  init: RequestInit = {},
  timeoutMs = 9500
): Promise<T> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new NetworkRequestError(
      'offline',
      'No internet connection. Connect to the internet to use online features.'
    );
  }

  const isLocalApiPath = input.startsWith('/api/');

  // Fast path if we already know this deployment is static-only (e.g. GitHub Pages / Vercel static / APK)
  if (isLocalApiPath && staticHostDetected) {
    const fallback = await handleStaticClientApiFallback(input, init);
    if (fallback !== null) return fallback as T;
  }

  const controller = new AbortController();
  let timedOut = false;

  const externalSignal = init.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      throw new NetworkRequestError('aborted', 'Request cancelled.');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const targetUrl = resolveApiUrl(input);
    const res = await fetch(targetUrl, {
      ...init,
      signal: controller.signal,
    });

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const isJsonHeader = contentType.includes('application/json');
    const rawText = await res.text();

    // Parse body safely so non-JSON text ("The page could not be found", HTML, empty) NEVER throws raw SyntaxError!
    let parsedJson: unknown = undefined;
    let validJson = false;
    const trimmed = rawText.trim();
    if (trimmed.length > 0 && (trimmed.startsWith('{') || trimmed.startsWith('['))) {
      try {
        parsedJson = JSON.parse(trimmed);
        validJson = true;
      } catch {
        validJson = false;
      }
    }

    // Detect static hosts (Vercel "The page could not be found", GitHub Pages 404 HTML, Netlify SPA rewrite, 405, or missing backend)
    if (
      isLocalApiPath &&
      (!validJson || (!isJsonHeader && (res.status === 404 || res.status === 405 || res.status === 200)) || res.status === 404 || res.status === 405)
    ) {
      if (!validJson && (res.status === 404 || res.status === 405 || res.status === 200)) {
        staticHostDetected = true;
      }
      const fallback = await handleStaticClientApiFallback(input, init);
      if (fallback !== null) return fallback as T;
    }

    if (!res.ok) {
      let serverMsg = '';
      if (validJson && parsedJson && typeof parsedJson === 'object' && 'error' in parsedJson) {
        const errVal = (parsedJson as { error?: unknown }).error;
        if (typeof errVal === 'string') serverMsg = errVal;
      }
      // If backend returned 5xx or non-JSON error on a local /api/* route, try browser-direct fallback before failing!
      if (isLocalApiPath && (!validJson || res.status >= 500)) {
        const fallback = await handleStaticClientApiFallback(input, init);
        if (fallback !== null) return fallback as T;
      }
      throw new NetworkRequestError(
        'server',
        serverMsg ||
          (res.status >= 500
            ? 'Vishal Wave server is temporarily unavailable. Please try again.'
            : `Request could not be completed (HTTP ${res.status}).`),
        res.status
      );
    }

    if (validJson) {
      return parsedJson as T;
    }

    if (isLocalApiPath) {
      staticHostDetected = true;
      const fallback = await handleStaticClientApiFallback(input, init);
      if (fallback !== null) return fallback as T;
    }

    throw new NetworkRequestError(
      'invalid_response',
      'Received an unexpected response from the server. Please try again.'
    );
  } catch (err) {
    if (err instanceof NetworkRequestError) throw err;
    if ((err as Error)?.name === 'AbortError' && !timedOut) {
      throw new NetworkRequestError('aborted', 'Request cancelled.');
    }

    // In APK WebViews (file:// / capacitor://) or blocked origins where `/api/*` throws TypeError or times out,
    // automatically recover via the browser-direct CORS fallback engine instead of showing an error!
    if (isLocalApiPath && (typeof navigator === 'undefined' || navigator.onLine)) {
      try {
        if (!timedOut) staticHostDetected = true;
        const fallback = await handleStaticClientApiFallback(input, init);
        if (fallback !== null) return fallback as T;
      } catch {
        // Fall through to friendly error
      }
    }

    if (timedOut) {
      throw new NetworkRequestError(
        'timeout',
        'Connection is slow and the request timed out. Check your internet and tap Retry.'
      );
    }
    throw new NetworkRequestError(
      'offline',
      'Unable to reach Vishal Wave online services. You can keep playing your Local Audio Vault offline.'
    );
  } finally {
    window.clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export function getFriendlyNetworkError(err: unknown, fallback: string): string {
  if (err instanceof NetworkRequestError) {
    return isRawTechnicalErrorMessage(err.message) ? fallback : err.message;
  }
  if (err instanceof Error && err.message && !isRawTechnicalErrorMessage(err.message)) {
    return err.message;
  }
  return fallback;
}
