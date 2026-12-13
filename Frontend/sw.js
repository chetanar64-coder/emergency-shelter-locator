/* =========================================================
   Service Worker — Emergency Shelter & Resource Locator PWA
   Cache-First for static assets & local map tiles
   ========================================================= */

const STATIC_CACHE = "shelter-static-v10";
const TILE_CACHE = "shelter-tiles-v1";

const PRECACHE_ASSETS = [
  "./",
  "./index.html",
  "./admin.html",
  "./admin-login.html",
  "./style.css",
  "./admin.css",
  "./config.js",
  "./script.js",
  "./admin.js",
  "./offline-sync.js",
  "./manifest.json",
  "./vendor/leaflet/leaflet.css",
  "./vendor/leaflet/leaflet.js",
  "./vendor/leaflet/images/marker-icon.png",
  "./vendor/leaflet/images/marker-icon-2x.png",
  "./vendor/leaflet/images/marker-shadow.png",
  "./vendor/leaflet/images/layers.png",
  "./vendor/leaflet/images/layers-2x.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png"
];

// Install: pre-cache all static application assets
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => {
      return cache.addAll(PRECACHE_ASSETS);
    }).then(() => self.skipWaiting())
  );
});

// Activate: remove outdated caches and take control immediately
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== STATIC_CACHE && key !== TILE_CACHE)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

function isApiRequest(url) {
  const path = url.pathname;
  return (
    path.startsWith("/shelters") ||
    path.startsWith("/reservations") ||
    path.startsWith("/admin/") ||
    path.startsWith("/api/")
  );
}

// Fetch: Cache-First for static assets and local map tiles
self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isApiRequest(url)) return;

  // Map tiles: Cache-First with network fallback
  if (url.pathname.includes("/tiles/")) {
    event.respondWith(
      caches.open(TILE_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        try {
          const response = await fetch(request);
          if (response.ok) {
            cache.put(request, response.clone());
          }
          return response;
        } catch (err) {
          return new Response("", { status: 404, statusText: "Offline tile missing" });
        }
      })
    );
    return;
  }

  // Vendor/icons: Cache-First; App shell (.html/.js/.css): Network-First when online, Cache fallback when offline
  const isVendorOrIcon =
    url.pathname.includes("/vendor/") ||
    url.pathname.includes("/icons/");

  if (isVendorOrIcon) {
    event.respondWith(
      caches.match(request, { ignoreSearch: true }).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      })
    );
    return;
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() =>
        caches.match(request, { ignoreSearch: true }).then((cached) => {
          if (cached) return cached;
          if (request.mode === "navigate") {
            return caches.match("./index.html");
          }
          return new Response("Offline", { status: 503, statusText: "Offline" });
        })
      )
  );
});
