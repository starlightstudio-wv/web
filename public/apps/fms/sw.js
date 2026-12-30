const CACHE_NAME = "starlight-fms-v30";
const APP_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./fms-shell.js",
  "./fms-unlocked.enc.json",
  "./src/fms-preview.js",
  "./zcta-centroids.json",
  "./favicon.ico",
  "./icons/icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./icons/favicon-16x16.png",
  "./icons/favicon-32x32.png",
  "./icons/favicon-48x48.png",
  "/shared/license-client.js",
  "/shared/app-updates.js"
];
const FONTS_CSS = "https://starlightstudio.cc/fonts/fonts.css";
const FONTS_PREFIX = "https://starlightstudio.cc/fonts/";

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      await cache.addAll(APP_ASSETS);
    } catch (_) {}
    try {
      const res = await fetch(FONTS_CSS, { mode: "cors" });
      if (res.ok) {
        const css = await res.clone().text();
        await cache.put(FONTS_CSS, res);
        const urls = (css.match(/url\(([^)]+)\)/g) || [])
          .map((u) => new URL(u.slice(4, -1).trim().replace(/^['"]|['"]$/g, ""), FONTS_CSS).href)
          .filter((u) => /\/manrope-[^/]*-latin(-ext)?\.woff2$/.test(u));
        await Promise.all(
          urls.map((u) =>
            fetch(u, { mode: "cors" })
              .then((r) => (r.ok ? cache.put(u, r) : undefined))
              .catch(() => {})
          )
        );
      }
    } catch (_) { /* fonts get cached later, when opened online */ }
    self.skipWaiting();
  })());
});

// Every app on this site shares one storage area, so touch only this app's own caches.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith("starlight-fms-") && k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "version" && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ type: "version", version: CACHE_NAME });
  }
});

self.addEventListener("fetch", (event) => {
  const url = event.request.url;
  if (event.request.method !== "GET") return;
  if (url.includes("/verify") || url.includes("/exchange-session") || url.includes("/recover") || url.includes("/release") || url.includes("/reset-request") || url.includes("/reset-confirm") || url.includes("/portal")) {
    return;
  }

  const isSameOrigin = new URL(url).origin === self.location.origin;
  const isFonts = url.indexOf(FONTS_PREFIX) === 0;
  event.respondWith(
    fetch(event.request, isSameOrigin ? { cache: "no-cache" } : undefined)
      .then((res) => {
        if (res && res.status === 200 && (isFonts || res.type === "basic" || res.type === "cors")) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return res;
      })
      .catch(() => caches.open(CACHE_NAME).then((cache) => cache.match(event.request)))
  );
});
