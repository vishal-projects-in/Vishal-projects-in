const CACHE_NAME = 'vishalwave-shell-v4';
const APP_SHELL_URLS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon.svg',
  '/favicon.ico',
  '/apple-touch-icon.png',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
];

const MEDIA_EXT_RE = /\.(?:mp3|m4a|aac|wav|flac|ogg|oga|opus|mp4|webm|m3u8|ts)$/i;
const DEV_SOURCE_EXT_RE = /\.(?:tsx?|jsx?|mjs|map)$/i;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL_URLS))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('vishalwave-shell-') && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

function shouldBypassServiceWorker(request, url) {
  if (request.method !== 'GET') return true;
  if (request.headers.has('range')) return true;

  // Never intercept cross-origin requests (YouTube API, iframes, ytimg, googlevideo, streams)
  if (url.origin !== self.location.origin) return true;

  // Never cache backend API, auth, or Vite dev-server module graph URLs
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/auth/') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/node_modules/') ||
    url.pathname.startsWith('/@') ||
    url.searchParams.has('v') ||
    url.searchParams.has('t') ||
    url.searchParams.has('import') ||
    DEV_SOURCE_EXT_RE.test(url.pathname)
  ) {
    return true;
  }

  // Never cache audio or video media files in SW
  if (
    request.destination === 'audio' ||
    request.destination === 'video' ||
    MEDIA_EXT_RE.test(url.pathname)
  ) {
    return true;
  }

  return false;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (shouldBypassServiceWorker(request, url)) {
    return;
  }

  // App shell navigations: network-first, fall back to cached shell when offline
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match('/index.html').then((cached) => cached || caches.match('/')))
    );
    return;
  }

  // Static production app shell assets (/assets/*, icons, manifest): stale-while-revalidate
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});
