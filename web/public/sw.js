// Cache only same-origin, fingerprinted public assets. Never intercept API or auth requests.
const assets = "lifted-assets-v1";
self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin ||
      !/^\/assets\/[\w.-]+-[\w-]{8}\.(js|css)$/.test(url.pathname) || url.search ||
      event.request.headers.has("Authorization")) return;
  event.respondWith((async () => {
    const cache = await caches.open(assets);
    const hit = await cache.match(event.request);
    if (hit) return hit;
    const response = await fetch(event.request);
    if (response.ok && !response.redirected) {
      await cache.put(event.request, response.clone()).catch(() => undefined);
    }
    return response;
  })());
});

self.addEventListener("push", event => {
  event.waitUntil(self.registration.showNotification("getLifted", {
    body:"Your workout reminder",tag:"workout",icon:"/lifted.svg"
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow("/plan"));
});
