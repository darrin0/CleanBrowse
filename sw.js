// Cache identifier and static app shell assets for offline Clean Browser startup
const CACHE_NAME = "clean-browse-shell-v35";
const APP_SHELL_URLS = [
  "./",
  "./index.html",
  "./install.html",
  "./install.css",
  "./bug-report.css",
  "./bug-report.js",
  "./parent-allowlist.css",
  "./parent-allowlist.js",
  "./link-gate.css",
  "./link-gate.js",
  "./studio-sync.js",
  "./custom-skin.js",
  "./install-hook.js",
  "./install-page.js",
  "./manifest.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/logo-browser.png",
  "./icons/logo-suite.png",
  "./icons/logo-ai.png",
  "./icons/logo-music.png",
  "./icons/logo-code.png"
];

// Install phase: precache the Clean Browser shell and activate immediately
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL_URLS))
  );
  self.skipWaiting();
});

// Activate phase: remove older caches and take control of open clients
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((oldKey) => caches.delete(oldKey))
      )
    )
  );
  self.clients.claim();
});

// Fetch interceptor: network-first for same-origin app files; bypass third-party reader/API requests
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) {
    return;
  }

  event.respondWith(
    fetch(req, { cache: "no-cache" })
      .then((networkRes) => {
        if (networkRes && networkRes.ok) {
          const copy = networkRes.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return networkRes;
      })
      .catch(() =>
        caches.match(req).then((cached) => cached || caches.match("./index.html"))
      )
  );
});
