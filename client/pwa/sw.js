// Video Downloader service worker.
//
// Deliberately conservative: it exists so the site is installable
// (Chrome requires a service worker with a fetch handler for the
// install prompt) and so repeat opens paint the app shell fast. It
// NEVER caches the actions API (every lookup/download state must be
// live), never caches downloaded media, and never serves a stale
// page shell: navigations are network-first, static assets are
// stale-while-revalidate, and anything else goes straight to the
// network untouched.

const CACHE = "vd-shell-v1";

self.addEventListener("install", (event) => {
  // Activate this worker as soon as it is installed; combined with
  // clients.claim below, an updated worker takes over on the next
  // navigation instead of waiting for every tab to close.
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

// Download notifications are posted through this worker (see the
// client): tapping one — e.g. "Download complete — tap to open" —
// brings the app to the front, where the finished file's Open
// button is waiting.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      for (const client of windowClients) {
        if ("focus" in client) {
          await client.focus();
          return;
        }
      }
      await self.clients.openWindow("./");
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // The actions API and any blob/file responses are always live —
  // never intercepted, never cached.
  if (url.pathname.includes("/actions") || url.pathname.includes("/blobs")) {
    return;
  }

  // Page navigations: network first, falling back to the cached
  // shell only when the network is unreachable.
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(request);
          const cache = await caches.open(CACHE);
          await cache.put("./", fresh.clone());
          return fresh;
        } catch {
          const cache = await caches.open(CACHE);
          const cached = await cache.match("./");
          if (cached) return cached;
          throw new Error("offline and no cached shell");
        }
      })(),
    );
    return;
  }

  // Static assets (JS/CSS/icons): serve the cached copy instantly,
  // refresh it in the background.
  if (
    url.pathname.includes("/assets/") ||
    url.pathname.includes("/icons/") ||
    url.pathname.endsWith(".webmanifest")
  ) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        const cached = await cache.match(request);
        const network = fetch(request)
          .then(async (fresh) => {
            if (fresh.ok) await cache.put(request, fresh.clone());
            return fresh;
          })
          .catch(() => null);
        if (cached) {
          event.waitUntil(network);
          return cached;
        }
        const fresh = await network;
        if (fresh) return fresh;
        throw new Error("offline and asset not cached");
      })(),
    );
  }
});
