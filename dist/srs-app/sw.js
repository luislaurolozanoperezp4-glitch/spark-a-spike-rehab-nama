// Service worker: caches the app shell so the UI opens offline once installed.
// Only active on https:// or localhost (browsers do not run service workers
// on plain http, e.g. http://192.168.4.1, where the robot serves the app).
// Robot data (/api/*, /ws) is never cached.
const CACHE = 'srs-v2.9.2';
const SHELL = [
  './', './index.html', './manifest.json', './icon.svg', './favicon.svg', './favicon.ico', './icons/favicon-32.png', './icons/apple-touch-icon.png', './icons/icon-192.png', './icons/icon-512.png', './css/themes.css', './css/app.css', './css/drive.css', './css/activities.css', './css/sessions.css', './css/settings.css',
  './js/main.js', './js/conn.js', './js/i18n.js', './js/ui.js', './js/audio.js', './js/chart.js',
  './js/icons.js', './js/theme.js',
  './js/screens/connect.js', './js/screens/drive.js', './js/screens/activities.js',
  './js/screens/sessions.js', './js/screens/calibrate.js', './js/screens/settings.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api/') || url.origin !== location.origin) return;
  // Network first (so updates show up), cache as fallback when offline.
  e.respondWith(fetch(e.request)
    .then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true })));
});
