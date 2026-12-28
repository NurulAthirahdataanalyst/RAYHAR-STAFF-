import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

// Register PWA service worker and auto-reload once when a newer build's SW takes control
if ('serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let hasReloadedForSw = false;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || hasReloadedForSw) return;
    hasReloadedForSw = true;
    window.location.reload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((registration) => {
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            registration.update().catch(() => {});
          }
        });
      })
      .catch(() => {
        // Service worker registration failed - non-critical
      });
  });
}

import { ErrorBoundary } from "./components/ErrorBoundary";

createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
