self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
    if (clients.some((client) => client.visibilityState === 'visible')) return;
    return self.registration.showNotification(payload.title || 'MyTruckMovers', {
      body: payload.body || 'You have an update.',
      icon: '/assets/icon-192.png',
      badge: '/assets/icon-32.png',
      data: payload.data || { url: '/' },
    });
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const requested = event.notification.data && event.notification.data.url;
  const safePath = typeof requested === 'string' && requested.startsWith('/') &&
    !requested.startsWith('//') && !requested.includes('\\') ? requested : '/';
  const target = new URL(safePath, self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
    const existing = clients.find((client) => new URL(client.url).origin === self.location.origin);
    if (existing) {
      existing.navigate(target);
      return existing.focus();
    }
    return self.clients.openWindow(target);
  }));
});
