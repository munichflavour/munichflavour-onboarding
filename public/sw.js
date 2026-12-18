// Service Worker: Munich Flavour
// Strategie: "network-first, cache als Offline-Fallback" für App-Shell, Dokumentenliste und einmal
// geöffnete Dokumente (view). Online kommt immer der aktuelle Stand vom Server; nur ohne Netz
// bleiben zuvor gesehene Inhalte lesbar. Gelöschte oder nicht mehr erlaubte Dokumente fliegen aus dem Cache.

const STATIC_CACHE = 'mf-portal-static-v121';
const RUNTIME_CACHE = 'mf-portal-runtime-v1';

const APP_SHELL = [
  '/login.html',
  '/passwort.html',
  '/js/passwort.js',
  '/neues-passwort.html',
  '/js/neues-passwort.js',
  '/employee.html',
  '/admin.html',
  '/view.html',
  '/manifest.json',
  '/css/style.css',
  '/js/login.js',
  '/js/employee.js',
  '/js/admin.js',
  '/js/admin-eventabschluss.js',
  '/js/admin-einsatz.js',
  '/js/view.js',
  '/eventabschluss.html',
  '/js/eventabschluss.js',
  '/js/icons.js',
  '/js/shared.js',
  '/js/pull-refresh.js',
  '/js/theme.js',
  '/js/theme-menu.js',
  '/assets/logo.jpg',
  '/assets/start-bar.jpg',
  '/assets/logo-white.png',
  '/fonts/Archivo-400-900-normal.woff2',
  '/fonts/SpaceMono-400-normal.woff2',
  '/fonts/SpaceMono-700-normal.woff2',
  '/fonts/InstrumentSerif-400-italic.woff2'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then(cache => Promise.allSettled(APP_SHELL.map(url => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== STATIC_CACHE && k !== RUNTIME_CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Antworten aus dem Zwischenspeicher bekommen eine Markierung, damit die Seite "alter Stand" anzeigen kann.
function markCached(response) {
  const headers = new Headers(response.headers);
  headers.set('X-MF-Cached', '1');
  return response.blob().then(body => new Response(body, { status: response.status, statusText: response.statusText, headers }));
}

// Gespeichert wird nur, was der Server nicht ausdrücklich davon ausnimmt („Cache-Control: no-store“).
function storable(response) {
  return !!response && response.ok && !/no-store/i.test(response.headers.get('Cache-Control') || '');
}

function networkFirst(request, cacheName) {
  return caches.open(cacheName).then(cache =>
    fetch(request).then(response => {
      if (storable(response)) cache.put(request, response.clone());
      return response;
    }).catch(() => cache.match(request).then(cached => cached ? markCached(cached) : Promise.reject(new Error('offline, kein Cache vorhanden'))))
  );
}

// Dokumente und Anhänge: online immer vom Server. Antwortet der Server mit 401, 403 oder 404 (abgemeldet,
// gelöscht, kein Zugriff), wird auch die gespeicherte Fassung gelöscht. Nur bei Netzwerkfehler aus dem Cache.
function networkFirstDocument(request, cacheName) {
  return caches.open(cacheName).then(cache =>
    fetch(request).then(response => {
      if (storable(response)) cache.put(request, response.clone());
      else if ([401, 403, 404].includes(response.status)) return cache.delete(request).then(() => response);
      return response;
    }).catch(() => cache.match(request).then(cached => cached ? markCached(cached) : Promise.reject(new Error('offline, kein Cache vorhanden'))))
  );
}

function cacheFirst(request, cacheName) {
  return caches.open(cacheName).then(cache =>
    cache.match(request).then(cached => {
      if (cached) return cached;
      return fetch(request).then(response => {
        if (storable(response)) cache.put(request, response.clone());
        return response;
      });
    })
  );
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/karten')) return;   // Kartengenerator: immer live, nie zwischenspeichern
  if (url.pathname.startsWith('/catering') || url.pathname.startsWith('/api/catering')) return;   // Catering-Kalkulator: immer live
  if (url.pathname.startsWith('/anfragen') || url.pathname.startsWith('/api/anfragen')) return;   // Anfragen: immer live
  if (url.pathname.startsWith('/buchhaltung')) return;   // Buchhaltung: immer live, nie zwischenspeichern
  if (url.pathname.startsWith('/api/admin/personal') || url.pathname.startsWith('/api/me/unterlagen')
    || url.pathname.startsWith('/api/admin/stunden') || url.pathname.startsWith('/api/me/stunden')) return;   // Personalakte und Stunden: nie zwischenspeichern

  // Einmal geöffnete Dokumente: online immer frisch, offline die zuletzt gesehene Fassung
  if (/^\/api\/documents\/\d+\/view$/.test(url.pathname) || /^\/api\/announcements\/attachments\/\d+\/view$/.test(url.pathname)) {
    event.respondWith(networkFirstDocument(request, RUNTIME_CACHE));
    return;
  }

  // pdf.js (für die Dokumenten-Vorschau): ändert sich nie, nach erstem Laden aus dem Cache
  if (url.pathname.startsWith('/vendor/pdfjs/')) {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
    return;
  }

  // Dokumentenliste & Ankündigungen: frisch wenn online, sonst letzter bekannter Stand
  if (url.pathname === '/api/documents' || url.pathname === '/api/announcements') {
    event.respondWith(networkFirst(request, RUNTIME_CACHE));
    return;
  }

  // App-Shell (Seiten, CSS, JS, Manifest, Logo): frisch wenn online, sonst aus dem Cache
  if (APP_SHELL.includes(url.pathname) || request.mode === 'navigate') {
    event.respondWith(networkFirst(request, STATIC_CACHE));
    return;
  }

  // Alles andere (Login, Session, Admin-Aktionen, Push) → immer live, kein Caching
});

// ===== PUSH NOTIFICATIONS =====
self.addEventListener('push', event => {
  let data = { title: 'Munich Flavour', body: 'Neue Benachrichtigung', url: '/admin.html' };
  try { data = event.data.json(); } catch(e) {}
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: '/assets/logo.jpg',
      badge: '/assets/logo.jpg',
      data: { url: data.url },
      vibrate: [200, 100, 200],
      requireInteraction: false
    })
  );
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = event.notification.data?.url || '/admin.html';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
      for (const client of clientList) {
        if (client.url.includes(url) && 'focus' in client) return client.focus();
      }
      if (clients.openWindow) return clients.openWindow(url);
    })
  );
});
