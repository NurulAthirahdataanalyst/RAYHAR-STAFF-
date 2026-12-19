import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

// Register PWA service worker (network-first HTML in sw.js already serves latest builds without forcing a double-reload)
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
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
