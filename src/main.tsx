import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

// Register PWA service worker in production only (without forcing mid-session reloads);
// in dev mode, unregister any leftover service worker so localhost never double-loads.
if ('serviceWorker' in navigator) {
  if (import.meta.env.DEV) {
    navigator.serviceWorker.getRegistrations().then((registrations) => {
      registrations.forEach((registration) => {
        registration.unregister().catch(() => {});
      });
    }).catch(() => {});
  } else {
    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('/sw.js', { updateViaCache: 'none' })
        .catch(() => {
          // Service worker registration failed - non-critical
        });
    });
  }
}

import { ErrorBoundary } from "./components/ErrorBoundary";

createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
