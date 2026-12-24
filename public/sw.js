/*
 * Minimal service worker for Web Push (FR-039 staff, FR-064 customer).
 *
 * It does no caching of app pages — the board and status page are always fetched fresh
 * from the server (FR-040), and caching an order board would show stale tickets. Its
 * only job is to receive a push and show a notification, and to handle a notification
 * click by focusing or opening the relevant page.
 */

self.addEventListener('install', (event) => {
  // Activate the new worker immediately.
  self.skipWaiting();
});

/*
 * Installability requires a `fetch` handler on the service worker (Chromium will not
 * offer `beforeinstallprompt` / the install prompt without one). This one is a pure
 * pass-through: it never serves a cached shell, so an order board or status page is
 * always fresh from the server (FR-040) and nothing goes stale offline.
 *
 * Calling `event.respondWith(fetch(event.request))` is the minimum that satisfies the
 * presence check while keeping the "no cache" rule explicit. Cross-origin requests are
 * left alone (return early) so a third-party request is not intercepted.
 */
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (event.request.method !== 'GET') return;
  event.respondWith(fetch(event.request));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = { title: 'Village Headmaster Orders', body: 'You have an update.' };
  try {
    if (event.data) payload = Object.assign(payload, event.data.json());
  } catch (error) {
    // Non-JSON payload: keep the default text rather than failing to notify.
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      tag: payload.tag || 'vhm-order',
      // A new order should not be missed: keep it visible until tapped, and vibrate
      // on phones that support it. The sound is the OS default notification sound.
      requireInteraction: true,
      vibrate: [200, 100, 200],
      data: { url: payload.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url.includes(url) && 'focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(url);
      return undefined;
    }),
  );
});
