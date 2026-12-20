import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (import.meta.env.PROD) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
        // Ignore service worker registration errors
      });
    });
  } else {
    // In dev mode, ensure any leftover service worker / shell caches do not serve stale Vite dep hashes
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => undefined);
    if ('caches' in window) {
      caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys.filter((k) => k.startsWith('vishalwave-shell-')).map((k) => caches.delete(k))
          )
        )
        .catch(() => undefined);
    }
  }
}

createRoot(document.getElementById('root')!).render(<App />);
