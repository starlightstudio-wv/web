const CACHE_NAME = "starlight-educator-v26";
const SHELL_ASSETS = [
  "./",
  "./index.html",
  "./projector.html",
  "./styles.css",
  "./manifest.json",
  "./educator-shell.js",
  "./library-panel.js",
  "./src/educator-preview.js",
  "./vendor/qr-encoder.js",
  "./src/zip-reader.js",
  "./src/zip-writer.js",
  "/shared/license-client.js",
  "/shared/edu-protocol.js",
  "/shared/word-pictures.js",
  "/shared/edu-math.js",
  "/shared/edu-blocks.js",
  "/shared/edu-screens.js",
  "/shared/qr-scan.js",
  "./icons/icon.svg",
  "./icons/icon-live.svg",
  "./icons/favicon-16x16.png",
  "./icons/favicon-32x32.png",
  "./icons/favicon-48x48.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS).catch(() => {})).then(() => self.skipWaiting())
  );
});

// Every app on this site shares one storage area, so touch only this app's own caches.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith("starlight-educator-") && k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Never serve stale encrypted bundle
  if (url.pathname.endsWith(".enc.json")) return;

  event.respondWith(
    caches.open(CACHE_NAME).then((cache) => cache.match(req)).then((cached) => {
      const fetchPromise = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || fetchPromise;
    })
  );
});
