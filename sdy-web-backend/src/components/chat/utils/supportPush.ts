import { removeSupportPushSubscription, saveSupportPushSubscription } from "@/lib/chat";

const BINDING = "sdy_support_push_owner";
export function supportsPush() {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}
export async function pushRegistration() {
  const registered = navigator.serviceWorker.register("/support-push-sw.js", {
    scope: "/",
    updateViaCache: "none",
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const registration = await Promise.race([
      registered.then(async (registration) => {
        await navigator.serviceWorker.ready;
        return registration;
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Bộ nhận thông báo chưa sẵn sàng. Hãy tải lại trang.")),
          10_000,
        );
      }),
    ]);
    registration.active?.postMessage({ type: "support-flush-receipts" });
    return registration;
  } finally {
    clearTimeout(timer);
  }
}
function device(subscription: PushSubscription) {
  const json = subscription.toJSON();
  if (!json.keys?.["auth"]) throw new Error("Không thể xác nhận thiết bị.");
  return {
    endpoint: subscription.endpoint,
    authSecret: json.keys["auth"],
    ...(json.keys["p256dh"] &&
    typeof location !== "undefined" &&
    ["https://wovbotz.com", "https://www.wovbotz.com"].includes(location.origin)
      ? { p256dh: json.keys["p256dh"], origin: location.origin, workerVersion: "2" }
      : {}),
  };
}
async function disableDevice(subscription: PushSubscription) {
  const registration = await navigator.serviceWorker.getRegistration("/support-push-sw.js");
  const current = await registration?.pushManager.getSubscription();
  await removeSupportPushSubscription({ data: device(subscription) });
  // A different tab may have replaced this captured subscription while we waited for the lock.
  if (current && current.endpoint !== subscription.endpoint) return;
  await subscription.unsubscribe();
  localStorage.removeItem(BINDING);
}
async function inspectDevice(
  identity: string,
  conversationId: string | null,
  guestId: string | null,
) {
  const registration = await navigator.serviceWorker.getRegistration("/support-push-sw.js");
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return null;
  if (localStorage.getItem(BINDING) !== identity) {
    await disableDevice(subscription);
    return null;
  }
  // Refresh this script even when a previously opted-in user never clicks Enable again.
  await pushRegistration();
  if (identity.startsWith("admin:") || conversationId) {
    await saveSupportPushSubscription({
      data: { ...device(subscription), conversationId, guestId },
    });
  }
  return subscription;
}
async function enableDevice(
  publicKey: string,
  identity: string,
  conversationId: string | null,
  guestId: string | null,
) {
  const registration = await pushRegistration();
  const key = Uint8Array.from(atob(publicKey.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
    c.charCodeAt(0),
  );
  const existing = await registration.pushManager.getSubscription();
  const existingKey = existing?.options?.applicationServerKey;
  if (existingKey && !equalKey(new Uint8Array(existingKey), key))
    throw new Error("Đăng ký đang dùng khóa cũ. Hãy tắt rồi bật lại thông báo.");
  const subscription =
    existing ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: key,
    }));
  try {
    await saveSupportPushSubscription({
      data: { ...device(subscription), conversationId, guestId },
    });
    localStorage.setItem(BINDING, identity);
    return subscription;
  } catch (error) {
    if (!existing) await subscription.unsubscribe();
    throw error;
  }
}

function equalKey(left: Uint8Array, right: Uint8Array) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

// Serialize device changes across queries, account transitions and browser tabs.
let pending: Promise<unknown> = Promise.resolve();
async function deviceLock<T>(work: () => Promise<T>): Promise<T> {
  if (navigator.locks) return await navigator.locks.request("sdy-support-push", work);
  const next = pending.then(work, work);
  pending = next.catch(() => undefined);
  return next;
}
export function disablePush(subscription: PushSubscription) {
  return deviceLock(() => disableDevice(subscription));
}
export function currentPush(
  identity: string,
  conversationId: string | null,
  guestId: string | null,
) {
  return deviceLock(() => inspectDevice(identity, conversationId, guestId));
}
export function enablePush(
  publicKey: string,
  identity: string,
  conversationId: string | null,
  guestId: string | null,
) {
  // Request directly from the click to retain user activation.
  const permission = Notification.requestPermission();
  return deviceLock(async () => {
    if ((await permission) !== "granted")
      throw new Error("Hãy cho phép thông báo trong cài đặt trình duyệt của wovbotz.com.");
    return enableDevice(publicKey, identity, conversationId, guestId);
  });
}
