/*
 * St. Luke web app helper ("service worker").
 * Shows announcements and reminders as phone notifications while the app is closed,
 * and opens the right screen when one is tapped. It doesn't cache pages: church
 * information should always be up to date.
 *
 * The server sends "data" messages through Firebase Cloud Messaging:
 *   { title, body, url, image?, tag? }
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

function readPayload(event) {
  if (!event.data) return {};
  try {
    const p = event.data.json();
    // FCM wraps data messages as { data: {...} }; a plain payload is accepted too.
    return Object.assign({}, p.notification || {}, p.data || {}, p.data ? {} : p);
  } catch (e) {
    return { body: event.data.text() };
  }
}

self.addEventListener('push', (event) => {
  const p = readPayload(event);
  const title = p.title || 'St. Luke Worship & Word Church';
  // iPhones require every push to show a notification, so always show one.
  event.waitUntil(
    self.registration.showNotification(title, {
      body: p.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      image: p.image || undefined,
      tag: p.tag || undefined,
      data: { url: p.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if (new URL(w.url).origin === self.location.origin) {
          // App already open: bring it forward and tell it which screen to show.
          w.postMessage({ type: 'open', url });
          return w.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
