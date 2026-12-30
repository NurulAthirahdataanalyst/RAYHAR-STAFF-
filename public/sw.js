// Rayhar Staff Portal - Service Worker
const CACHE_NAME = 'rayhar-staff-v7';
const STATIC_ASSETS = [
  '/favicon.png',
];

// Install event - cache static assets (do not force skipWaiting/clients.claim to avoid mid-session controllerchange reloads)
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS);
    })
  );
});

// Activate event - clean old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      );
    })
  );
});

// Fetch event - network-first strategy for API and HTML navigations, cache-first for static assets
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Skip non-GET requests
  if (request.method !== 'GET') return;

  // Never intercept service worker script itself or API/cross-origin calls
  if (
    url.pathname === '/sw.js' ||
    url.pathname.startsWith('/api') ||
    url.hostname !== self.location.hostname
  ) {
    return;
  }

  // Network-first (bypassing HTTP cache) for navigation / HTML requests so all users get the latest build immediately
  if (request.mode === 'navigate' || url.pathname === '/' || url.pathname.endsWith('.html')) {
    event.respondWith(
      fetch(request, { cache: 'no-store' })
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const responseClone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(request, responseClone);
            });
          }
          return networkResponse;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Never cache or serve HTML SPA fallbacks as CSS/JS static assets (prevents cache poisoning after deployments)
  const isCodeOrStyleAsset = /\.(?:css|js|mjs|map)$/i.test(url.pathname) || url.pathname.startsWith('/assets/');
  const isValidAssetResponse = (resp) => {
    if (!resp || resp.status !== 200) return false;
    if (isCodeOrStyleAsset) {
      const contentType = (resp.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('text/html')) return false;
    }
    return true;
  };

  // Cache-first for static assets
  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      if (cachedResponse && isValidAssetResponse(cachedResponse)) {
        // Return cache, but also update cache in background
        fetch(request).then((networkResponse) => {
          if (isValidAssetResponse(networkResponse)) {
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(request, networkResponse);
            });
          }
        }).catch(() => {});
        return cachedResponse;
      }

      return fetch(request).then((networkResponse) => {
        if (isValidAssetResponse(networkResponse)) {
          const responseClone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(request, responseClone);
          });
        }
        return networkResponse;
      });
    })
  );
});
