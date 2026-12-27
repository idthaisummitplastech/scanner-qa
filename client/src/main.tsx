import React from 'react';
import ReactDOM from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import { isNativeAndroid } from './utils/serverOrigin';
import './index.css';

if (!isNativeAndroid() && 'serviceWorker' in navigator) {
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      window.dispatchEvent(new CustomEvent('qgate:sw-update-available'));
    },
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      // Check for updates every 15 minutes during long 8-hour factory shifts
      window.setInterval(() => {
        void registration.update().catch(() => undefined);
      }, 15 * 60 * 1000);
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
