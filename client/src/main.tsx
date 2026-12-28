import React from 'react';
import ReactDOM from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import { isNativeAndroid } from './utils/serverOrigin';
import './index.css';

// Recover cleanly once if a mobile PWA tab holds stale HTML referencing an evicted JS/CSS chunk
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  try {
    const key = 'qgate_chunk_reload_at';
    const last = Number(sessionStorage.getItem(key) || '0');
    if (Date.now() - last > 30_000) {
      sessionStorage.setItem(key, String(Date.now()));
      window.location.reload();
    }
  } catch {
    window.location.reload();
  }
});

if (!isNativeAndroid() && 'serviceWorker' in navigator) {
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      window.dispatchEvent(new CustomEvent('qgate:sw-update-available'));
    },
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      const checkForUpdate = () => {
        if (navigator.onLine) {
          void registration.update().catch(() => undefined);
        }
      };
      // Check for updates every 15 minutes during long 8-hour factory shifts
      window.setInterval(checkForUpdate, 15 * 60 * 1000);
      // Also check whenever the operator returns to the PWA on mobile
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) checkForUpdate();
      });
    },
  });
  (window as Window & { __qgateUpdateSW?: (reloadPage?: boolean) => Promise<void> }).__qgateUpdateSW =
    updateSW;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
