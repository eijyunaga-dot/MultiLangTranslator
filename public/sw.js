const CACHE_NAME = "multilang-translator-pwa-v4.0.1";
const BASE_URL = new URL("./", self.location.href);
const INDEX_URL = new URL("./index.html", BASE_URL).href;
const APP_SHELL_URLS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./fonts/TwemojiCountryFlags.woff2",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png",
].map((rel) => new URL(rel, BASE_URL).href);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL_URLS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const relPath = url.pathname.startsWith(BASE_URL.pathname)
    ? url.pathname.slice(BASE_URL.pathname.length)
    : url.pathname.replace(/^\/+/, "");

  // APIリクエストはキャッシュせず常にネットワークへ送る
  if (url.pathname.startsWith("/api/") || relPath.startsWith("api/")) {
    event.respondWith(fetch(request));
    return;
  }

  // ビルド済みハッシュアセット・フォント・アイコンは Cache First + ネットワーク補完
  if (
    relPath.startsWith("assets/") ||
    relPath.startsWith("fonts/") ||
    relPath.startsWith("icons/")
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      })
    );
    return;
  }

  // ナビゲーション・シェルは Network First（オフライン時はキャッシュへフォールバック）
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() =>
        caches.match(request).then((cached) => cached || caches.match(INDEX_URL))
      )
  );
});
