/*
 * Service worker: shows the push notifications the server sends to a
 * technician's phone (src/lib/push.ts) and opens the job when one is tapped.
 * It caches nothing — the app needs the network to be of any use.
 */

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "UniCloud CRM", body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "UniCloud CRM";
  event.waitUntil(
    (async () => {
      // A chat message while the app is in front: no sound, and the page is told,
      // so the room takes the notice away if it is the one open (room-panel.tsx).
      // Not skipped, because Safari withdraws permission from a site whose
      // pushes show nothing.
      const chat = String(data.tag || "").startsWith("chat:");
      const wins = chat ? await self.clients.matchAll({ type: "window", includeUncontrolled: true }) : [];
      const inFront = wins.filter((w) => w.focused);
      const quiet = inFront.length > 0;
      await self.registration.showNotification(title, {
        body: data.body || "",
        icon: "/pwa-192.png",
        badge: "/pwa-badge.png",
        tag: data.tag,
        // A second notice about the same job replaces the first, and still buzzes.
        renotify: Boolean(data.tag) && !quiet,
        // ด่วน: stays until the technician deals with it, and buzzes longer.
        requireInteraction: Boolean(data.urgent),
        // A silent notification with a vibration pattern is an error.
        ...(quiet
          ? { silent: true }
          : { vibrate: data.urgent ? [400, 150, 400, 150, 400] : [200, 100, 200] }),
        data: { url: data.url || "/my-jobs" },
      });
      inFront.forEach((w) => w.postMessage({ shown: data.tag }));
    })()
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/my-jobs", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      // Reuse an open window of the app rather than stacking new ones.
      for (const w of wins) {
        if (new URL(w.url).origin === self.location.origin && "focus" in w) {
          await w.focus();
          if ("navigate" in w) await w.navigate(url);
          return;
        }
      }
      await self.clients.openWindow(url);
    })()
  );
});
