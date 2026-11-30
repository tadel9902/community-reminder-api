import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import vm from "node:vm";
import { MessageChannel } from "node:worker_threads";
import { questHarness } from "./helpers/quest-harness.mjs";

const endpoint = "https://fcm.googleapis.com/device";
const payload = { endpoint, authSecret: "abcdefghijklmnopqrstuv" };
function serverTestHarness({
  admin = true,
  owned = true,
  status = 201,
  transportError = false,
} = {}) {
  const sent = [],
    filters = {};
  const mod = questHarness({
    "@tanstack/react-start": {
      createServerFn: () => {
        let validate;
        return {
          validator(fn) {
            validate = fn;
            return this;
          },
          handler(fn) {
            return ({ data }) => fn({ data: validate(data) });
          },
        };
      },
    },
    "@/lib/chat/chat.auth.server": {
      assertChatAdmin: async () => {
        if (!admin) throw Error("forbidden");
        return { userId: "caller", isAdmin: true };
      },
    },
    "@/integrations/supabase/client.server": {
      supabaseAdmin: {
        from: () => ({
          select() {
            return this;
          },
          eq(key, value) {
            filters[key] = value;
            return this;
          },
          async maybeSingle() {
            return {
              data: owned
                ? {
                    endpoint,
                    last_push_attempt_at: "2026-10-17T15:48:00Z",
                    last_push_finished_at: "2026-10-17T15:48:01Z",
                    last_push_http_status: 201,
                    last_push_error_code: null,
                  }
                : null,
              error: null,
            };
          },
        }),
      },
    },
    "@/lib/chat/chat.push.transport.server": {
      validPushEndpoint: (value) => value === endpoint,
      sendPushSignal: async (value) => {
        sent.push(value);
        if (transportError) throw Error("PRIVATE_KEY_VALUE");
        return status;
      },
    },
  }).load("@/lib/chat/chat.push-test.functions");
  return {
    sent,
    filters,
    send: (data = payload) => mod.testSupportPushDevice({ data }),
    read: (data = payload) => mod.getSupportPushDelivery({ data }),
  };
}

test("real-delivery status is scoped to caller admin device, returns no keys, and sends nothing", async () => {
  const h = serverTestHarness();
  const result = await h.read();
  assert.equal(result.httpStatus, 201);
  assert.equal(h.filters.user_id, "caller");
  assert.equal(h.filters.auth_secret, payload.authSecret);
  assert.ok(!JSON.stringify(result).includes(endpoint));
  assert.ok(!JSON.stringify(result).includes(payload.authSecret));
  assert.equal(h.sent.length, 0);
  for (const options of [{ admin: false }, { owned: false }])
    await assert.rejects(serverTestHarness(options).read());
});
test("server test is restricted to caller's admin device and capability", async () => {
  const h = serverTestHarness();
  assert.equal((await h.send()).accepted, true);
  assert.deepEqual(h.filters, {
    endpoint,
    auth_secret: payload.authSecret,
    user_id: "caller",
    is_admin: true,
  });
  assert.deepEqual(h.sent, [endpoint]);
  for (const options of [{ admin: false }, { owned: false }]) {
    const blocked = serverTestHarness(options);
    await assert.rejects(blocked.send());
    assert.deepEqual(blocked.sent, []);
  }
});
test("server test rejects invalid input before delivery", async () => {
  const h = serverTestHarness();
  for (const invalid of [
    { ...payload, endpoint: "https://localhost/" },
    { ...payload, authSecret: "wrong" },
  ]) {
    assert.throws(
      () => h.send(invalid),
      (error) => {
        assert.match(error.message, /Hãy tắt rồi bật lại thông báo/);
        assert.doesNotMatch(error.message, /localhost|authSecret|endpoint|"code"|"path"/);
        return true;
      },
    );
  }
  assert.deepEqual(h.sent, []);
});
test("provider rejections are explicit and transport errors do not expose secrets", async () => {
  for (const status of [401, 403, 404, 410, 429, 500])
    await assert.rejects(serverTestHarness({ status }).send());
  await assert.rejects(
    serverTestHarness({ transportError: true }).send(),
    (error) => !error.message.includes("PRIVATE_KEY_VALUE"),
  );
});

async function workerHarness(fail = false) {
  const handlers = {},
    saved = new Map(),
    notifications = [];
  const self = {
    location: { origin: "https://www.wovbotz.com" },
    addEventListener: (type, handler) => {
      handlers[type] = handler;
    },
    registration: {
      showNotification: async (...args) => {
        notifications.push(args);
        if (fail) {
          const error = new Error("private details");
          error.name = "NotAllowedError";
          throw error;
        }
      },
    },
  };
  vm.runInNewContext(await fs.readFile("public/support-push-sw.js", "utf8"), {
    self,
    Date,
    URL,
    Response,
    caches: {
      open: async () => ({ put: async (url, response) => saved.set(url, await response.json()) }),
    },
  });
  let work;
  return {
    saved,
    notifications,
    async push() {
      handlers.push({
        waitUntil: (p) => {
          work = p;
        },
      });
      await work;
    },
    async local(origin = self.location.origin) {
      const replies = [];
      handlers.message({
        data: { type: "support-local-test" },
        source: { url: `${origin}/` },
        ports: [{ postMessage: (reply) => replies.push(reply) }],
        waitUntil: (p) => {
          work = p;
        },
      });
      if (work) await work;
      return replies;
    },
  };
}
test("worker records receipt and accepted display locally, separately from local test", async () => {
  const h = await workerHarness();
  await h.push();
  const push = h.saved.get("https://www.wovbotz.com/__support_push_diagnostics__/push");
  assert.ok(push.receivedAt > 0 && push.displayedAt >= push.receivedAt);
  assert.equal(push.error, null);
  const replies = await h.local();
  assert.equal(replies[0].version, 1);
  assert.ok(h.saved.has("https://www.wovbotz.com/__support_push_diagnostics__/local"));
  assert.equal(h.notifications[0][1].tag, "support-new-message");
  assert.equal(h.notifications[1][1].tag, "support-local-test");
  assert.deepEqual(Object.keys(push).sort(), ["displayedAt", "error", "receivedAt"]);
});
test("worker records display rejection without private exception message", async () => {
  const h = await workerHarness(true);
  await h.push();
  const push = [...h.saved.values()][0];
  assert.equal(push.error, "NotAllowedError");
  assert.equal(push.displayedAt, null);
  assert.ok(!JSON.stringify(push).includes("private details"));
});
test("worker rejects local test request from a foreign page", async () => {
  const h = await workerHarness();
  assert.equal((await h.local("https://foreign.test")).length, 0);
  assert.equal(h.notifications.length, 0);
});

function clientHarness(permission = "granted") {
  const worker = {
    postMessage: (_data, ports) =>
      ports[0].postMessage({ version: 1, receivedAt: 1, displayedAt: 2, error: null }),
  };
  return questHarness(
    {
      "@/components/chat/utils/supportPush": { pushRegistration: async () => ({ active: worker }) },
    },
    {
      Notification: { permission },
      MessageChannel,
      setTimeout,
      clearTimeout,
    },
  ).load("@/components/chat/utils/supportPushDiagnostics");
}
test("client local test reports worker response and rejects blocked permission", async () => {
  const receipt = await clientHarness().showLocalPushTest();
  assert.equal(receipt.displayedAt, 2);
  await assert.rejects(clientHarness("denied").showLocalPushTest());
});
test("client validates stored diagnostic data", () => {
  const h = clientHarness();
  for (const value of [null, {}, { receivedAt: "bad", displayedAt: null, error: null }])
    assert.equal(h.parsePushReceipt(value), null);
  assert.equal(
    h.parsePushReceipt({ receivedAt: 1, displayedAt: null, error: "NotAllowedError" }).error,
    "NotAllowedError",
  );
});
