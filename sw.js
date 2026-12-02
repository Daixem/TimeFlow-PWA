const BUILD_VERSION = "__TIMEFLOW_BUILD__";
const CACHE_PREFIX = "timeflow-";
const CACHE_NAME = `${CACHE_PREFIX}app-${BUILD_VERSION}`;
const APP_SHELL = [
  "./", "index.html", "manifest.webmanifest?v=__TIMEFLOW_BUILD__", "release-notes.json",
  "css/style.css?v=__TIMEFLOW_BUILD__", "css/pwa.css?v=__TIMEFLOW_BUILD__", "css/sprint3.css?v=__TIMEFLOW_BUILD__", "css/sprint4.css?v=__TIMEFLOW_BUILD__", "css/sprint5.css?v=__TIMEFLOW_BUILD__", "css/sprint6.css?v=__TIMEFLOW_BUILD__", "css/sprint7.css?v=__TIMEFLOW_BUILD__", "css/sprint8.css?v=__TIMEFLOW_BUILD__", "css/hourrise-auth.css?v=__TIMEFLOW_BUILD__", "css/sprint9.css?v=__TIMEFLOW_BUILD__", "css/sprint10.css?v=__TIMEFLOW_BUILD__", "css/sprint11.css?v=__TIMEFLOW_BUILD__", "css/sprint12.css?v=__TIMEFLOW_BUILD__", "css/stamp.css?v=__TIMEFLOW_BUILD__", "css/compat.css?v=__TIMEFLOW_BUILD__", "css/private-home.css?v=__TIMEFLOW_BUILD__", "css/private-schedule-import.css?v=__TIMEFLOW_BUILD__", "css/private-schedule-saved.css?v=__TIMEFLOW_BUILD__", "css/private-schedule-corrections.css?v=__TIMEFLOW_BUILD__", "css/private-schedule-learning.css?v=__TIMEFLOW_BUILD__", "css/private-schedule-private-view.css?v=__TIMEFLOW_BUILD__", "css/private-schedule-manual.css?v=__TIMEFLOW_BUILD__", "css/private-notifications.css?v=__TIMEFLOW_BUILD__", "css/private-clean.css?v=__TIMEFLOW_BUILD__", "css/private-account.css?v=__TIMEFLOW_BUILD__", "css/private-beta-access.css?v=__TIMEFLOW_BUILD__", "css/theme-personalization.css?v=__TIMEFLOW_BUILD__", "css/personalization-options.css?v=__TIMEFLOW_BUILD__", "css/font-language-options.css?v=__TIMEFLOW_BUILD__", "css/adaptive-ui-fixes.css?v=__TIMEFLOW_BUILD__", "css/support-feedback.css?v=__TIMEFLOW_BUILD__", "css/settings-organization.css?v=__TIMEFLOW_BUILD__", "css/device-safe-layout.css?v=__TIMEFLOW_BUILD__", "css/unified-glass.css?v=__TIMEFLOW_BUILD__", "css/private-beta-personalization.css?v=__TIMEFLOW_BUILD__",
  "js/work-time-api.js?v=__TIMEFLOW_BUILD__", "js/branding-splash.js?v=__TIMEFLOW_BUILD__", "js/platform.js?v=__TIMEFLOW_BUILD__", "js/shell.js?v=__TIMEFLOW_BUILD__", "js/script.js?v=__TIMEFLOW_BUILD__", "js/sprint3.js?v=__TIMEFLOW_BUILD__", "js/sprint4.js?v=__TIMEFLOW_BUILD__", "js/backup-data.js?v=__TIMEFLOW_BUILD__", "js/sprint5.js?v=__TIMEFLOW_BUILD__", "js/sprint6.js?v=__TIMEFLOW_BUILD__", "js/sprint7.js?v=__TIMEFLOW_BUILD__", "js/sprint8.js?v=__TIMEFLOW_BUILD__", "js/hourrise-login.js?v=__TIMEFLOW_BUILD__", "js/sync-conflict.js?v=__TIMEFLOW_BUILD__", "js/sprint9.js?v=__TIMEFLOW_BUILD__", "js/sprint10.js?v=__TIMEFLOW_BUILD__", "js/sprint11.js?v=__TIMEFLOW_BUILD__", "js/sprint12.js?v=__TIMEFLOW_BUILD__", "js/stamp.js?v=__TIMEFLOW_BUILD__", "js/private-home.js?v=__TIMEFLOW_BUILD__", "js/private-schedule-import.js?v=__TIMEFLOW_BUILD__", "js/private-clean.js?v=__TIMEFLOW_BUILD__", "js/private-account.js?v=__TIMEFLOW_BUILD__", "js/work-protection.js?v=__TIMEFLOW_BUILD__", "js/settings-organization.js?v=__TIMEFLOW_BUILD__", "js/support-feedback.js?v=__TIMEFLOW_BUILD__", "js/ui-localization.js?v=__TIMEFLOW_BUILD__", "js/private-reminders.js?v=__TIMEFLOW_BUILD__", "js/private-beta-legal.js?v=__TIMEFLOW_BUILD__", "js/private-beta-access.js?v=__TIMEFLOW_BUILD__", "js/private-beta-personalization.js?v=__TIMEFLOW_BUILD__",
  "vendor/pdfjs/pdf.min.mjs", "vendor/pdfjs/pdf.worker.min.mjs",
  "vendor/tesseract/tesseract.esm.min.js", "vendor/tesseract/worker.min.js", "vendor/tesseract/core/tesseract-core-lstm.wasm.js", "vendor/tesseract/core/tesseract-core-simd-lstm.wasm.js", "vendor/tesseract/core/tesseract-core-lstm.wasm", "vendor/tesseract/core/tesseract-core-simd-lstm.wasm", "vendor/tesseract/lang/4.0.0/deu.traineddata.gz",
  "assets/branding/timeflow-phoenix-mark-v1.png", "assets/icons/timeflow-phoenix-icon-192.png", "assets/icons/timeflow-phoenix-icon-512.png", "assets/icons/timeflow-phoenix-maskable-512.png"
];

self.addEventListener("install", (event) => {
  // `reload` is intentional: an HTTP cache (notably Safari's) must not seed a
  // freshly versioned app cache with files from the preceding deployment.
  const freshShell = APP_SHELL.map((url) => new Request(url, { cache: "reload" }));
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(freshShell)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map((key) => caches.delete(key))))
    .then(() => self.clients.claim())
    .then(() => self.clients.matchAll({ type: "window" }))
    .then((clients) => clients.forEach((client) => client.postMessage({ type: "TIMEFLOW_UPDATED", version: BUILD_VERSION }))));
});

// Server-sent Web Push messages are displayed by the service worker, so they
// can arrive even when no TimeFlow tab is open. The server only reaches this
// handler after the user has granted permission and registered the device.
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data?.json?.() || {}; } catch (_error) { data = { body: event.data?.text?.() || "" }; }
  const title = String(data.title || "HourRise");
  const options = {
    body: String(data.body || "Neue Informationen sind verfügbar."),
    icon: data.icon || "assets/icons/timeflow-phoenix-icon-192.png",
    badge: data.badge || "assets/icons/timeflow-phoenix-icon-192.png",
    tag: data.tag || `timeflow-push-${Date.now()}`,
    renotify: Boolean(data.renotify),
    data: { url: data.url || "./", ...(data.data && typeof data.data === "object" ? data.data : {}) }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

function offlineShell() {
  return caches.match("./").then((response) => response || caches.match("index.html"));
}

function cacheSuccessful(request, response) {
  if (!response || !(response.ok || response.type === "opaque")) return response;
  const copy = response.clone();
  return caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).then(() => response);
}

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const requestUrl = new URL(event.request.url);
  const scopeUrl = new URL(self.registration.scope);
  const inScope = requestUrl.origin === scopeUrl.origin && requestUrl.pathname.startsWith(scopeUrl.pathname);
  const relativePath = inScope ? requestUrl.pathname.slice(scopeUrl.pathname.length) : "";

  // Personenbezogene API-Antworten werden weder beantwortet noch im PWA-Cache gespeichert.
  if (!inScope || relativePath.startsWith("api/")) return;

  // Build-Metadaten müssen online immer frisch sein. Sie werden bewusst nicht
  // in den App-Cache geschrieben, damit ein alter Versionsnachweis keinen
  // neueren Release verdecken kann. Offline bleibt die installierte App-Shell
  // weiterhin vollständig nutzbar; nur der Online-Versionscheck entfällt.
  if (relativePath === "version.json") {
    event.respondWith(fetch(event.request, { cache: "no-store" }));
    return;
  }

  if (event.request.mode === "navigate") {
    event.respondWith(fetch(event.request, { cache: "no-store" })
      .then((response) => cacheSuccessful("./", response))
      .catch(offlineShell));
    return;
  }

  if (["script", "style", "manifest"].includes(event.request.destination)) {
    event.respondWith(fetch(event.request, { cache: "no-store" })
      .then((response) => cacheSuccessful(event.request, response))
      .catch(() => caches.match(event.request, { ignoreSearch: true })));
    return;
  }

  event.respondWith(caches.match(event.request).then((cached) => cached || fetch(event.request)
    .then((response) => cacheSuccessful(event.request, response))));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = new URL(event.notification.data?.url || "./", self.location.href).href;
  const action = event.notification.data?.action;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
    const appClient = clients.find((client) => new URL(client.url).origin === new URL(targetUrl).origin);
    const notificationId = event.notification.data?.id;
    if (appClient) {
      if (notificationId || action) appClient.postMessage({ type: "TIMEFLOW_NOTIFICATION_OPEN", id: notificationId || "", action });
      return appClient.focus();
    }
    const url = new URL(targetUrl);
    if (action === "chat") url.searchParams.set("open", "chat");
    if (notificationId) url.searchParams.set("notificationId", notificationId);
    return self.clients.openWindow(url.href);
  }));
});
