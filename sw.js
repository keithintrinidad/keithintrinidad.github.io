// Service worker for the launcher. It sits at the root of the site, so it
// only answers for the launcher's own files and lets every other app's
// requests go straight to the network, untouched.
const CACHE = "launcher-1.1.0";
const FILES = ["./", "index.html", "style.css", "app.js", "apps.json", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png"];
const OWN = new Set(FILES.map((f) => new URL(f, self.registration.scope).pathname));
const FRESH_FIRST = new Set([new URL("apps.json", self.registration.scope).pathname]);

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

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || !OWN.has(url.pathname)) return;
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const hit = await cache.match(url.pathname, { ignoreSearch: true });
      const net = fetch(e.request).then((res) => {
        if (res.ok) cache.put(url.pathname, res.clone());
        return res;
      });
      if (FRESH_FIRST.has(url.pathname)) return net.catch(() => hit);
      net.catch(() => {});
      return hit || net;
    })
  );
});
