const CACHE_NAME = "starlight-educator-v39";
const SHELL_ASSETS = [
  "./",
  "./index.html",
  "./projector.html",
  "./styles.css",
  "./manifest.json",
  "./educator-shell.js",
  "./educator-unlocked.enc.json",
  "./library-panel.js",
  "./src/educator-preview.js",
  "./vendor/qr-encoder.js",
  "./src/zip-reader.js",
  "./src/zip-writer.js",
  "/shared/license-client.js",
  "/shared/app-updates.js",
  "/shared/edu-protocol.js",
  "/shared/word-pictures.js",
  "/shared/edu-math.js",
  "/shared/edu-blocks.js",
  "/shared/edu-screens.js",
  "/shared/qr-scan.js",
  "/shared/keep-awake.js",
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
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // All-or-nothing install: bypass HTTP cache and let any failure abort the install
    // so the previous complete cache stays active.
    try {
      await Promise.all(SHELL_ASSETS.map(async (url) => {
        const res = await fetch(url, { cache: "reload" });
        if (!res || !res.ok) {
          throw new Error("Failed to cache " + url);
        }
        await cache.put(url, res);
      }));
    } catch (err) {
      await caches.delete(CACHE_NAME);
      throw err;
    }
    await self.skipWaiting();
  })());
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

  // Network-first so updates are always fresh, falling back to cache when offline.
  event.respondWith(
    fetch(req, { cache: "no-cache" })
      .then((res) => {
        if (res && res.status === 200 && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.open(CACHE_NAME).then((cache) => cache.match(req)))
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "version" && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: CACHE_NAME });
  }
});
