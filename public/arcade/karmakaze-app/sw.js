// Karmakaze offline worker. Built 2026-12-07 21:36, version 8f6ff68d7b (a new version replaces the old copy).
const VERSION = '8f6ff68d7b';
const PREFIX = 'karmakaze-app-';
const CACHE = PREFIX + VERSION;
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'];
const FONTS_CSS = 'https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400;0,9..40,500;0,9..40,600;0,9..40,700;0,9..40,800;0,9..40,900;1,9..40,900&family=Fira+Mono:wght@400;500&display=swap';

self.addEventListener('install', function (e) {
  e.waitUntil((async function () {
    const cache = await caches.open(CACHE);
    await cache.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); }));
    try {   // fonts: the stylesheet and every font file it points to (skipped quietly if offline)
      const res = await fetch(FONTS_CSS, { mode: 'cors' });
      if (res.ok) {
        const css = await res.clone().text();
        await cache.put(FONTS_CSS, res);
        const urls = (css.match(/url\((https:[^)]+)\)/g) || []).map(function (u) { return u.slice(4, -1); });
        await Promise.all(urls.map(function (u) { return fetch(u, { mode: 'cors' }).then(function (r) { if (r.ok) return cache.put(u, r); }).catch(function () {}); }));
      }
    } catch (err) { /* fonts get cached later, the first time the game is opened online */ }
    self.skipWaiting();
  })());
});

self.addEventListener('activate', function (e) {
  e.waitUntil((async function () {
    const keys = await caches.keys();
    await Promise.all(keys.filter(function (k) { return k.indexOf(PREFIX) === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', function (e) {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (req.mode === 'navigate') {   // opening the game: always the saved copy (works offline)
    e.respondWith(caches.match('index.html').then(function (r) { return r || fetch(req); }));
    return;
  }
  e.respondWith(caches.match(req).then(function (hit) {
    if (hit) return hit;
    return fetch(req).then(function (res) {
      if (res.ok && (req.url.indexOf('fonts.g') > 0 || new URL(req.url).origin === self.location.origin)) {
        const copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); });
      }
      return res;
    });
  }));
});
