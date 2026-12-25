// Lemonade & Zombies offline worker. Built 2026-12-25 16:11, version 30b3b1c922 (a new version replaces the old copy).
const VERSION = '30b3b1c922';
const CACHE = 'lemon-zombies-' + VERSION;
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'];
const FONTS_CSS = 'https://starlightstudio.cc/fonts/fonts.css';

self.addEventListener('install', function (e) {
  e.waitUntil((async function () {
    const cache = await caches.open(CACHE);
    await cache.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); }));
    // fonts: the stylesheet and every font file it points to (skipped quietly if offline)
    try {
      const res = await fetch(FONTS_CSS, { mode: 'cors' });
      if (res.ok) {
        const css = await res.clone().text();
        await cache.put(FONTS_CSS, res);
        const urls = (css.match(/url\(([^)]+)\)/g) || []).map(function (u) { return new URL(u.slice(4, -1), FONTS_CSS).href; }).filter(function (u) { return /\/(dm-sans|fira-mono)-[^/]*-latin(-ext)?\.woff2$/.test(u); });
        await Promise.all(urls.map(function (u) { return fetch(u, { mode: 'cors' }).then(function (r) { if (r.ok) return cache.put(u, r); }).catch(function () {}); }));
      }
    } catch (err) { /* fonts are cached later, the first time the game is opened online */ }
    self.skipWaiting();
  })());
});

self.addEventListener('activate', function (e) {
  e.waitUntil((async function () {
    const keys = await caches.keys();
    await Promise.all(keys.filter(function (k) { return k.indexOf('lemon-zombies-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', function (e) {
  const req = e.request;
  if (req.method !== 'GET') return;
  // opening the game: always the saved copy (works offline); the browser checks for a new version by itself
  if (req.mode === 'navigate') {
    e.respondWith(caches.match('index.html').then(function (r) { return r || fetch(req); }));
    return;
  }
  e.respondWith(caches.match(req).then(function (hit) {
    if (hit) return hit;
    return fetch(req).then(function (res) {
      if (res.ok && (req.url.indexOf('https://starlightstudio.cc/fonts/') === 0 || new URL(req.url).origin === self.location.origin)) {
        const copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); });
      }
      return res;
    });
  }));
});
