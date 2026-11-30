import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../public/support-push-sw.js", import.meta.url), "utf8");
const origin = "https://example.test";
function payload(id = 1, kind = "message") {
  return {
    v: 2,
    deliveryId: `12345678-1234-4234-8234-${String(id).padStart(12, "0")}`,
    attemptId: "12345678-1234-4234-8234-123456789abc",
    kind,
    receipt: { url: `${origin}/api/support/push-receipt`, token: "a".repeat(43) },
  };
}
function harness({ failDisplay, initial, offline = false, send } = {}) {
  const listeners = {},
    notifications = [],
    requests = [],
    storage = new Map();
  let now = 200000000,
    disconnected = offline;
  class Clock extends Date {
    static now() {
      return now++;
    }
  }
  if (initial) storage.set(`${origin}/__support_push_state__`, JSON.stringify(initial));
  const caches = {
    open: async () => ({
      match: async (key) => (storage.has(key) ? new Response(storage.get(key)) : undefined),
      put: async (key, response) => storage.set(key, await response.text()),
    }),
  };
  const self = {
    location: { origin },
    addEventListener: (name, callback) => {
      listeners[name] = callback;
    },
    registration: {
      showNotification: async (title, options) => {
        notifications.push({ title, options });
        if (failDisplay) throw Object.assign(new Error("PRIVATE_DETAIL"), { name: failDisplay });
      },
    },
    clients: { matchAll: async () => [], openWindow: async () => {} },
  };
  vm.runInNewContext(source, {
    self,
    caches,
    Response,
    URL,
    AbortSignal,
    Date: Clock,
    fetch: async (url, options) => {
      requests.push({ url, options });
      if (send) return send(url, options);
      if (disconnected) throw Error("offline");
      return new Response(null, { status: 204 });
    },
  });
  const dispatch = (name, extra = {}) => {
    let work;
    listeners[name]({
      ...extra,
      waitUntil: (promise) => {
        work = promise;
      },
    });
    return work;
  };
  return {
    notifications,
    requests,
    storage,
    push: (data) => dispatch("push", { data: data ? { json: () => data } : null }),
    click: (index = 0) =>
      dispatch("notificationclick", {
        notification: { data: notifications[index].options.data, close() {} },
      }),
    flush: (url = `${origin}/`) =>
      dispatch("message", { data: { type: "support-flush-receipts" }, source: { url } }),
    connect: () => {
      disconnected = false;
    },
    state: () => JSON.parse(storage.get(`${origin}/__support_push_state__`)),
  };
}
test("v2 concurrent duplicate deliveries display and report only once", async () => {
  const h = harness();
  await Promise.all([h.push(payload()), h.push(payload())]);
  assert.equal(h.notifications.length, 1);
  assert.equal(h.requests.length, 1);
  const body = JSON.parse(h.requests[0].options.body);
  assert.equal(body.deliveryId, payload().deliveryId);
  assert.equal(h.requests[0].options.credentials, "omit");
  assert.equal(body.error, null);
});

test("slow receipt network does not delay a second native display or overwrite its pending state", async () => {
  let release;
  const blocked = new Promise((resolve) => {
    release = resolve;
  });
  const h = harness({ send: () => blocked });
  const first = h.push(payload(1));
  for (let turns = 0; h.requests.length === 0 && turns < 100; turns++)
    await new Promise(setImmediate);
  assert.equal(h.requests.length, 1);
  const second = h.push(payload(2));
  for (let turns = 0; h.notifications.length < 2 && turns < 100; turns++)
    await new Promise(setImmediate);
  assert.equal(h.notifications.length, 2);
  for (let turns = 0; h.state().pending.length < 2 && turns < 100; turns++)
    await new Promise(setImmediate);
  assert.equal(h.state().pending.length, 2);
  release(new Response(null, { status: 204 }));
  await Promise.all([first, second]);
  assert.equal(h.state().seen.length, 2);
  assert.deepEqual(
    h.state().pending.map((entry) => entry.body.deliveryId),
    [payload(2).deliveryId],
  );
  await h.flush();
  assert.equal(h.state().pending.length, 0);
});

test("click report retains actual original display completion time", async () => {
  const h = harness();
  await h.push(payload());
  const original = JSON.parse(h.requests[0].options.body);
  assert.ok(original.displayedAt > original.receivedAt);
  await h.click();
  const clicked = JSON.parse(h.requests[1].options.body);
  assert.equal(clicked.displayedAt, original.displayedAt);
  assert.equal(clicked.receivedAt, original.receivedAt);
  assert.ok(clicked.clickedAt >= clicked.displayedAt);
});
test("message and test tags differ; unknown exception details are reduced", async () => {
  const h = harness();
  await h.push(payload(1));
  await h.push(payload(2, "test"));
  assert.equal(h.notifications[0].options.tag, "support-new-message");
  assert.equal(h.notifications[1].options.tag, "support-server-test");
  const failed = harness({ failDisplay: "PRIVATE_ERROR_NAME" });
  await failed.push(payload());
  const body = JSON.parse(failed.requests[0].options.body);
  assert.equal(body.error, "UnknownError");
  assert.equal(body.displayedAt, null);
  assert.ok(!JSON.stringify(body).includes("PRIVATE"));
});
test("offline report persists before network and page flush retries without redisplay", async () => {
  const h = harness({ offline: true });
  await h.push(payload());
  assert.equal(h.state().pending.length, 1);
  h.connect();
  await h.flush();
  assert.equal(h.state().pending.length, 0);
  assert.equal(h.notifications.length, 1);
  assert.equal(h.requests.length, 2);
});
test("state prunes entries older than 24h and enforces 500-entry bound", async () => {
  const initial = {
    seen: [
      { id: payload(999).deliveryId, at: 0 },
      ...Array.from({ length: 501 }, (_, i) => ({ id: payload(i).deliveryId, at: 199999990 })),
    ],
    pending: [],
  };
  const h = harness({ initial });
  await h.push(payload(999));
  assert.equal(h.notifications.length, 1);
  assert.equal(h.state().seen.length, 500);
  assert.ok(h.state().seen.every((entry) => entry.at > 0));
});
test("cross-origin/malformed receipt capabilities never initiate reporting", async () => {
  for (const url of [
    "https://other.test/api/support/push-receipt",
    `${origin}/wrong`,
    `${origin}/api/support/push-receipt?token=secret`,
  ]) {
    const h = harness();
    const data = payload();
    data.receipt.url = url;
    await h.push(data);
    assert.equal(h.requests.length, 0);
    assert.equal(h.notifications.length, 1); // Generic legacy notification, no capability use.
  }
  const h = harness({ offline: true });
  await h.push(payload());
  h.connect();
  await h.flush("https://other.test/");
  assert.equal(h.requests.length, 1);
  assert.equal(h.state().pending.length, 1);
});

test("pending report queue expires old entries, caps at 500 and bounds each flush", async () => {
  const initial = {
    seen: [],
    pending: [
      { at: 0, body: { deliveryId: "expired" } },
      ...Array.from({ length: 501 }, (_, id) => ({
        at: 199999990,
        body: { deliveryId: payload(id).deliveryId },
      })),
    ],
  };
  const h = harness({ initial, offline: true });
  await h.push(payload(999));
  assert.equal(h.state().pending.length, 500);
  assert.equal(h.requests.length, 5);
  assert.ok(h.state().pending.every((entry) => entry.at > 0));
});

test("notification displays a bounded sender label, legacy fallback and no chat content", async () => {
  const h = harness();
  await h.push({ ...payload(71), senderName: "hi\n\u202etest" });
  assert.match(h.notifications[0].options.body, /hi test vừa gửi tin nhắn/);
  assert.ok(!h.notifications[0].options.body.includes("\u202e"));
  await h.push({ ...payload(72), senderName: "WovBotZ hỗ trợ" });
  assert.match(h.notifications[1].options.body, /WovBotZ hỗ trợ vừa gửi tin nhắn/);
  await h.push(payload(73));
  assert.match(h.notifications[2].options.body, /Bạn có tin nhắn hỗ trợ mới/);
});
