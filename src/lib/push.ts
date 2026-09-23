import type { ConvexReactClient } from "convex/react";
import { api } from "@/convex/_generated/api";function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");  const raw = atob(base64);  const outputArray = new Uint8Array(new ArrayBuffer(raw.length));  for (let i = 0; i < raw.length; i++) {    outputArray[i] = raw.charCodeAt(i);  }  return outputArray;}

/** Register /sw.js and subscribe this browser to Web Push notifications. */
export async function enablePushNotifications(
  client: ConvexReactClient,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      return { ok: false, reason: "This browser doesn't support push notifications." };
    }

    const vapidKey: string | null = await client.query(
      api.pushConfig.vapidPublicKey,
      {},
    );
    if (!vapidKey) {
      return {
        ok: false,
        reason: "Push isn't configured on the server yet (missing VAPID keys).",
      };
    }

    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      return { ok: false, reason: "Notification permission was denied." };
    }

    const registration = await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;

    const existing = await registration.pushManager.getSubscription();
    const subscription =
      existing ??
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(          vapidKey,        ) as unknown as BufferSource,
      }));

    const json = subscription.toJSON();
    const endpoint = json.endpoint as string;
    const keys = json.keys as { p256dh: string; auth: string };

    await client.mutation(api.notifications.subscribePush, {
      endpoint,
      p256dh: keys.p256dh,
      auth: keys.auth,
      userAgent: navigator.userAgent.slice(0, 200),
    });

    return { ok: true };
  } catch (e) {
    return {
      ok: false,
      reason: e instanceof Error ? e.message : "Failed to enable notifications.",
    };
  }
}
