const STATIC_CACHE = "sufaly-static-v6";
const RUNTIME_CACHE = "sufaly-runtime-v6";
const IMAGE_CACHE = "sufaly-images-v6";

const APP_SHELL_ROUTES = [
  "/",
  "/login",
  "/join",
  "/contact",
  "/faq",
  "/terms",
  "/privacy",
  "/cookies",
  "/acceptable-use",
  "/dmca",
  "/refunds",
  "/guidelines",
  "/success",
  "/dashboard",
  "/feed",
  "/settings",
  "/payouts",
  "/notifs",
  "/admin",
  "/offline"
];

const STATIC_ASSETS = [
  "/css/mobile-fixes.css",
  "/css/page-loader.css",
  "/css/site.css",
  "/js/admin-posts.js",
  "/js/dashboard-posts.js",
  "/js/feed.js",
  "/js/login.js",
  "/js/mobile-zoom-lock.js",
  "/js/model-app.js",
  "/js/notifs.js",
  "/js/page-loader.js",
  "/js/payouts.js",
  "/js/post-feed-shared.js",
  "/js/pwa.js",
  "/js/settings.js",
  "/site.webmanifest",
  "/favicon.ico",
  "/favicon-32x32.png",
  "/favicon-16x16.png",
  "/img/apple-touch-icon.png",
  "/img/icon-192.png",
  "/img/icon-512.png",
  "/img/logo.png"
];

const PRECACHE_URLS = APP_SHELL_ROUTES.concat(STATIC_ASSETS);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(PRECACHE_URLS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      const validCaches = new Set([STATIC_CACHE, RUNTIME_CACHE, IMAGE_CACHE]);
      return Promise.all(
        keys.map((key) => {
          if (validCaches.has(key)) {
            return null;
          }
          return caches.delete(key);
        })
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;

  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);

  if (url.origin === self.location.origin && url.pathname.startsWith("/api/")) {
    event.respondWith(fetch(request));
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(handleNavigationRequest(request));
    return;
  }

  if (isImageRequest(request, url)) {
    event.respondWith(cacheFirst(request, IMAGE_CACHE));
    return;
  }

  if (isAppAssetRequest(url)) {
    event.respondWith(staleWhileRevalidate(request, RUNTIME_CACHE));
  }
});

async function handleNavigationRequest(request) {
  try {
    const response = await fetch(request);
    const cache = await caches.open(RUNTIME_CACHE);
    cache.put(normalizeRouteKey(request.url), response.clone());
    return response;
  } catch (error) {
    const cachedResponse = await matchCachedRoute(request.url);
    if (cachedResponse) {
      return cachedResponse;
    }

    return caches.match("/offline");
  }
}

async function matchCachedRoute(requestUrl) {
  const normalizedKey = normalizeRouteKey(requestUrl);
  const staticCache = await caches.open(STATIC_CACHE);
  const runtimeCache = await caches.open(RUNTIME_CACHE);

  return (
    (await runtimeCache.match(normalizedKey)) ||
    (await staticCache.match(normalizedKey)) ||
    (await staticCache.match("/offline"))
  );
}

function normalizeRouteKey(requestUrl) {
  const url = new URL(requestUrl, self.location.origin);
  const pathname = url.pathname === "" ? "/" : url.pathname;
  return pathname;
}

function isImageRequest(request, url) {
  return request.destination === "image" || /\.(?:png|jpg|jpeg|gif|svg|webp|ico)$/i.test(url.pathname);
}

function isAppAssetRequest(url) {
  if (url.origin === self.location.origin) {
    return /\.(?:css|js|json|webmanifest)$/i.test(url.pathname);
  }

  return [
    "https://cdn.tailwindcss.com",
    "https://fonts.googleapis.com",
    "https://fonts.gstatic.com"
  ].some((origin) => url.href.startsWith(origin));
}

async function cacheFirst(request, cacheName) {
  const cachedResponse = await caches.match(request);
  if (cachedResponse) {
    return cachedResponse;
  }

  const response = await fetch(request);
  const cache = await caches.open(cacheName);
  cache.put(request, response.clone());
  return response;
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cachedResponse = await cache.match(request);
  const networkResponsePromise = fetch(request).then((response) => {
    cache.put(request, response.clone());
    return response;
  }).catch(() => null);

  if (cachedResponse) {
    return cachedResponse;
  }

  const networkResponse = await networkResponsePromise;
  if (networkResponse) {
    return networkResponse;
  }

  const fallbackResponse = await caches.match(request);
  if (fallbackResponse) {
    return fallbackResponse;
  }

  return fetch(request);
}
