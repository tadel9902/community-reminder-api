/* No fetch handler or page cache. Only timestamps/error names are kept for diagnostics. */
const DIAGNOSTICS_CACHE = "support-push-diagnostics-v1";
const STATE_CACHE = "support-push-state-v2";
const DAY = 86400000;
let serial = Promise.resolve();
function locked(work) {
  const next = serial.then(work, work);
  serial = next.catch(() => {});
  return next;
}
function payloadData(event) {
  try {
    const data = event.data?.json();
    if (
      data?.v !== 2 ||
      !/^[0-9a-f-]{36}$/i.test(data.deliveryId) ||
      !/^[0-9a-f-]{36}$/i.test(data.attemptId) ||
      !["message", "test"].includes(data.kind) ||
      !/^[A-Za-z0-9_-]{43}$/.test(data.receipt?.token)
    )
      return null;
    const url = new URL(data.receipt.url);
    if (
      url.origin !== self.location.origin ||
      url.pathname !== "/api/support/push-receipt" ||
      url.search ||
      url.hash ||
      url.username ||
      url.password
    )
      return null;
    return data;
  } catch {
    return null;
  }
}
async function readState() {
  try {
    const cache = await caches.open(STATE_CACHE);
    const response = await cache.match(
      new URL("/__support_push_state__", self.location.origin).href,
    );
    const state = response ? await response.json() : { seen: [], pending: [] };
    state.seen = state.seen.filter((entry) => entry.at > Date.now() - DAY).slice(-500);
    state.pending = state.pending.filter((entry) => entry.at > Date.now() - DAY).slice(-500);
    return state;
  } catch {
    return { seen: [], pending: [] };
  }
}
async function saveState(state) {
  try {
    const cache = await caches.open(STATE_CACHE);
    await cache.put(
      new URL("/__support_push_state__", self.location.origin).href,
      new Response(
        JSON.stringify({ seen: state.seen.slice(-500), pending: state.pending.slice(-500) }),
      ),
    );
  } catch {
    /* Native notification must not depend on diagnostic storage. */
  }
}
let flushing;
function flushReceipts() {
  if (flushing) return flushing;
  flushing = flushBatch().finally(() => {
    flushing = null;
  });
  return flushing;
}
async function flushBatch() {
  const state = await locked(readState);
  const removed = new Set();
  const key = (entry) => JSON.stringify(entry.body);
  // Bound network work; remaining reports survive until the next push/page visit.
  for (const entry of state.pending.slice(0, 5)) {
    try {
      const response = await fetch(
        new URL("/api/support/push-receipt", self.location.origin).href,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(entry.body),
          credentials: "omit",
          redirect: "error",
          signal: AbortSignal.timeout(3000),
        },
      );
      if (response.ok || response.status === 400 || response.status === 413)
        removed.add(key(entry));
    } catch {
      /* Retry the persisted report on a later visit or push. */
    }
  }
  await locked(async () => {
    const latest = await readState();
    latest.pending = latest.pending.filter((entry) => !removed.has(key(entry)));
    await saveState(latest);
  });
}
async function displaySupportNotification(source, payload = null) {
  const status = {
    receivedAt: Date.now(),
    displayedAt: null,
    error: null,
    ...(payload
      ? { deliveryId: payload.deliveryId, attemptId: payload.attemptId, kind: payload.kind }
      : {}),
  };
  const state = payload ? await readState() : null;
  if (payload && state.seen.some((entry) => entry.id === payload.deliveryId)) {
    return status;
  }
  try {
    const senderName =
      typeof payload?.senderName === "string"
        ? payload.senderName
            .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 80)
        : "";
    await self.registration.showNotification("WovBotZ · Live Support", {
      icon: "/sdy-icon-192.png",
      badge: "/sdy-notification-badge.png",
      body:
        source === "local" || payload?.kind === "test"
          ? "Đây là thông báo kiểm tra trực tiếp trên thiết bị."
          : senderName
            ? `${senderName} vừa gửi tin nhắn. Chạm để mở Live Support.`
            : "Bạn có tin nhắn hỗ trợ mới. Chạm để mở Live Support.",
      tag:
        source === "local"
          ? "support-local-test"
          : payload?.kind === "test"
            ? "support-server-test"
            : "support-new-message",
      renotify: true,
      requireInteraction: false,
      vibrate: [200, 100, 200],
      timestamp: Date.now(),
      ...(payload ? { data: { payload, receivedAt: status.receivedAt } } : {}),
    });
    status.displayedAt = Date.now();
  } catch (error) {
    status.error = ["NotAllowedError", "InvalidStateError", "TypeError", "AbortError"].includes(
      error?.name,
    )
      ? error.name
      : "UnknownError";
  }
  try {
    const cache = await caches.open(DIAGNOSTICS_CACHE);
    await cache.put(
      new URL(`/__support_push_diagnostics__/${source}`, self.location.origin).href,
      new Response(JSON.stringify(status)),
    );
  } catch {
    /* Diagnostics storage must not prevent native notifications. */
  }
  if (payload) {
    // Mark handled only after the display attempt; failures are reported explicitly.
    state.seen.push({
      id: payload.deliveryId,
      at: Date.now(),
      receivedAt: status.receivedAt,
      displayedAt: status.displayedAt,
    });
    state.pending.push({
      at: Date.now(),
      body: {
        deliveryId: payload.deliveryId,
        token: payload.receipt.token,
        receivedAt: status.receivedAt,
        displayedAt: status.displayedAt,
        clickedAt: null,
        error: status.error,
      },
    });
    await saveState(state);
  }
  return status;
}
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("push", (event) => {
  const payload = payloadData(event);
  event.waitUntil(
    locked(() => displaySupportNotification("push", payload)).then(
      () => payload && flushReceipts(),
    ),
  );
});
self.addEventListener("message", (event) => {
  if (!event.source?.url || new URL(event.source.url).origin !== self.location.origin) return;
  if (event.data?.type === "support-flush-receipts") {
    event.waitUntil(flushReceipts());
    return;
  }
  if (event.data?.type !== "support-local-test" || !event.ports?.[0]) return;
  event.waitUntil(
    displaySupportNotification("local").then((status) =>
      event.ports[0].postMessage({ version: 1, ...status }),
    ),
  );
});
self.addEventListener("pushsubscriptionchange", (event) => {
  // Never reassign a subscription without the current owner's authenticated page.
  event.waitUntil(
    (async () => {
      const cache = await caches.open(DIAGNOSTICS_CACHE);
      await cache.put(
        new URL("/__support_push_diagnostics__/subscription", self.location.origin).href,
        new Response(JSON.stringify({ needsSync: true, changedAt: Date.now() })),
      );
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      windows.forEach((client) => {
        if (new URL(client.url).origin === self.location.origin)
          client.postMessage({ type: "support-subscription-changed" });
      });
    })().catch(() => {}),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const details = event.notification.data;
      let report;
      if (details?.payload && details.receivedAt) {
        report = locked(async () => {
          const state = await readState();
          const seen = state.seen.find((entry) => entry.id === details.payload.deliveryId);
          // Do not fabricate a display timestamp if local diagnostic state was evicted.
          if (!seen?.displayedAt) return;
          state.pending.push({
            at: Date.now(),
            body: {
              deliveryId: details.payload.deliveryId,
              token: details.payload.receipt.token,
              receivedAt: details.receivedAt,
              displayedAt: seen.displayedAt,
              clickedAt: Math.max(Date.now(), seen.displayedAt),
              error: null,
            },
          });
          await saveState(state);
        }).then(flushReceipts);
      }
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const existing = windows.find(
        (client) => new URL(client.url).origin === self.location.origin,
      );
      if (existing) {
        await existing.focus();
        existing.postMessage({ type: "support-open" });
      } else await self.clients.openWindow("/?support=1");
      await report;
    })(),
  );
});
