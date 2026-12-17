const CACHE_NAME = "starlight-gis-v12";
const APP_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./gis-shell.js",
  "./gis-unlocked.enc.json",
  "./src/gis-preview.js",
  "./manifest.json",
  "./favicon.ico",
  "./icons/icon.svg",
  "./icons/favicon-16x16.png",
  "./icons/favicon-32x32.png",
  "./icons/apple-touch-icon.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./vendor/maplibre-gl.css",
  "./vendor/maplibre-gl.js",
  "./vendor/turf.min.js",
  "./vendor/proj4.js",
  "./vendor/shp.min.js",
  "./vendor/togeojson.umd.js",
  "./vendor/geotiff.js",
  "./vendor/fonts/manrope.css",
  "./vendor/fonts/manrope-latin-400-normal.woff2",
  "./vendor/fonts/manrope-latin-700-normal.woff2",
  "/shared/license-client.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = event.request.url;
  if (event.request.method !== "GET") return;
  if (url.includes("/verify") || url.includes("/exchange-session") || url.includes("/recover") || url.includes("/release") || url.includes("/reset-request") || url.includes("/reset-confirm") || url.includes("/portal")) {
    return;
  }

  // Network-first so local updates are always fresh, falling back to cache when offline
  const isSameOrigin = new URL(url).origin === self.location.origin;
  event.respondWith(
    fetch(event.request, isSameOrigin ? { cache: "no-cache" } : undefined)
      .then((res) => {
        if (res && res.status === 200 && (res.type === "basic" || res.type === "cors")) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});
