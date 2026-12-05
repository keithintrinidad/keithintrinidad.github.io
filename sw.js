// Service worker for the launcher (1.3). It sits at the root of the site, so it
// only answers for the launcher's own files and lets every other app's
// requests go straight to the network, untouched.
const CACHE = "launcher-1.3.0";
const FILES = ["./", "index.html", "style.css", "app.js", "apps.json", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png"];
const OWN = new Set(FILES.map((f) => new URL(f, self.registration.scope).pathname));

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("launcher-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Fresh files whenever the network answers within a few seconds, so a new
// version shows on the next load; the saved copy only when offline or slow.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || !OWN.has(url.pathname)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const net = fetch(e.request, { cache: "no-cache" }).then((res) => {
      if (res.ok) cache.put(url.pathname, res.clone());
      return res;
    });
    const slow = new Promise((resolve) => setTimeout(resolve, 3000));
    try {
      const res = await Promise.race([net, slow]);
      if (res) return res;
    } catch { /* offline */ }
    const hit = await cache.match(url.pathname, { ignoreSearch: true });
    return hit || net;
  })());
});
