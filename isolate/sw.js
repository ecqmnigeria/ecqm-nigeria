/* Pro-Code Solutions service worker — Web Push notification handler. */

self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

// Chromium installability check: a service worker with a `fetch` handler.
// Intentionally a pass-through (no caching) — the loader is always very
// simple; we just need the handler to exist so Chrome offers install.
self.addEventListener("fetch", () => {
  // No respondWith() — the network serves everything as usual.
});

self.addEventListener("push", (event) => {
  let data = { title: "Pro-Code Solutions EV Charging", body: "" };
  try {
    if (event.data) {
      const parsed = event.data.json();
      data = {
        title: parsed.title || data.title,
        body: parsed.body || parsed.message || "",
      };
    }
  } catch (e) {
    if (event.data) data.body = event.data.text();
  }

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: "/logo.svg",
      badge: "/logo.svg",
      tag: "ecqm-" + Date.now(),
      data: { url: "/dashboard" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ("focus" in client) return client.focus();
      }
      return self.clients.openWindow("/dashboard");
    }),
  );
});
