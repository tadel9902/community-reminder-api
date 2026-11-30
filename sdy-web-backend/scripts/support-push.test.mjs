import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import vm from "node:vm";
import { PGlite } from "@electric-sql/pglite";
import { questHarness } from "./helpers/quest-harness.mjs";

const transport = "@/lib/chat/chat.push.transport.server";
test("push endpoint allowlist rejects SSRF, redirects-to-private and lookalike hosts", () => {
  const { validPushEndpoint } = questHarness({}, { URL }).load(transport);
  for (const endpoint of [
    "https://fcm.googleapis.com/a",
    "https://updates.push.services.mozilla.com/a",
    "https://web.push.apple.com/a",
    "https://notify.windows.com/a",
    "https://wns2.bn3p.notify.windows.com/a",
  ])
    assert.equal(validPushEndpoint(endpoint), true);
  for (const endpoint of [
    "http://fcm.googleapis.com/a",
    "https://127.0.0.1/a",
    "https://fcm.googleapis.com.evil.test/a",
    "https://evil@fcm.googleapis.com/a",
    "https://fcm.googleapis.com:8443/a",
    "https://fcm.googleapis.com/a#x",
    "https://notify.windows.com.evil.test/a",
    "https://evilnotify.windows.com/a",
    "https://evil@wns2.notify.windows.com/a",
    "https://wns2.notify.windows.com:8443/a",
    "https://wns2.notify.windows.com/a#secret",
    "http://wns2.notify.windows.com/a",
    "bad",
  ])
    assert.equal(validPushEndpoint(endpoint), false);
});

test("subscription validation never exposes Zod issues or input capabilities", () => {
  const { parsePushInput } = questHarness().load("@/lib/chat/chat.push-validation.server");
  const { z } = questHarness().load("zod");
  const schema = z.object({ endpoint: z.string().url(), authSecret: z.string().length(22) });
  const valid = { endpoint: "https://notify.windows.com/device", authSecret: "a".repeat(22) };
  assert.deepEqual(parsePushInput(schema, valid), valid);
  for (const input of [null, {}, { endpoint: "secret-endpoint", authSecret: "private-token" }]) {
    assert.throws(
      () => parsePushInput(schema, input),
      (error) => {
        assert.match(error.message, /Hãy tắt rồi bật lại thông báo/);
        assert.doesNotMatch(error.message, /endpoint|authSecret|private-token|code|path/);
        return true;
      },
    );
  }
});

test("real WebCrypto VAPID signature verifies, has bounded expiry, and request has no message body", async () => {
  const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  const jwk = await crypto.subtle.exportKey("jwk", keys.privateKey);
  const publicKey = Buffer.from(await crypto.subtle.exportKey("raw", keys.publicKey)).toString(
    "base64url",
  );
  let request;
  const mod = questHarness(
    {},
    {
      URL,
      btoa,
      Uint8Array,
      AbortSignal,
      process: {
        env: {
          SUPPORT_PUSH_PUBLIC_KEY: publicKey,
          SUPPORT_PUSH_PRIVATE_KEY: jwk.d,
        },
      },
      fetch: async (url, init) => {
        request = { url, ...init };
        return new Response(null, { status: 201 });
      },
    },
  ).load(transport);
  assert.equal(await mod.sendPushSignal("https://fcm.googleapis.com/test"), 201);
  assert.equal(request.redirect, "manual");
  assert.equal(request.headers.Urgency, "high");
  assert.equal(request.body, undefined);
  const token = request.headers.Authorization.match(/^vapid t=(.*), k=/)[1];
  const [head, body, sig] = token.split(".");
  const claims = JSON.parse(Buffer.from(body, "base64url"));
  assert.equal(claims.aud, "https://fcm.googleapis.com");
  assert.ok(claims.exp > Date.now() / 1000 && claims.exp <= Date.now() / 1000 + 3600);
  assert.equal(
    await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      keys.publicKey,
      Buffer.from(sig, "base64url"),
      new TextEncoder().encode(`${head}.${body}`),
    ),
    true,
  );
  await assert.rejects(mod.sendPushSignal("https://localhost/"));
});

function senderHarness(devices, roles = [{ user_id: "admin" }], status = 201) {
  const sent = [],
    deleted = [];
  const db = {
    from(table) {
      const eq = {},
        options = { offset: 0, end: 99, deleting: false };
      return {
        select() {
          return this;
        },
        eq(k, v) {
          eq[k] = v;
          return this;
        },
        gte() {
          return this;
        },
        order() {
          return this;
        },
        range(a, b) {
          options.offset = a;
          options.end = b;
          return this;
        },
        delete() {
          options.deleting = true;
          return this;
        },
        then(resolve) {
          if (options.deleting) {
            deleted.push(eq.endpoint);
            return resolve({ error: null });
          }
          const rows =
            table === "user_roles"
              ? roles
              : devices
                  .filter((d) => Object.entries(eq).every(([k, v]) => d[k] === v))
                  .slice(options.offset, options.end + 1);
          return resolve({ data: rows, error: null });
        },
      };
    },
  };
  const mod = questHarness({
    [transport]: {
      getSupportPushConfig: () => ({}),
      sendPushSignal: async (endpoint) => {
        sent.push(endpoint);
        if (status === "throw") throw Error("offline");
        return status;
      },
    },
  }).load("@/lib/chat/chat.push.server");
  return {
    sent,
    deleted,
    send: (conversation, role, user = null) =>
      mod.notifySupportRecipients(db, conversation, role, user),
  };
}
const dev = (endpoint, user_id, is_admin, extra = {}) => ({
  endpoint,
  user_id,
  is_admin,
  updated_at: "now",
  ...extra,
});
test("customer messages notify current admins only, across all pages", async () => {
  const devices = Array.from({ length: 105 }, (_, i) => dev(`a${i}`, "admin", true));
  devices.push(dev("revoked-admin", "former", true), dev("customer", "owner", false));
  const h = senderHarness(devices);
  await h.send({ id: "room", user_id: "owner" }, "user", "owner");
  assert.equal(h.sent.length, 105);
  assert.ok(!h.sent.includes("revoked-admin"));
});
test("admin replies notify only owner of the exact room; sender and other guests excluded", async () => {
  const devices = [
    dev("owner", "owner", false, { conversation_id: "room" }),
    dev("foreign", "foreign", false, { conversation_id: "room" }),
    dev("other-room", "owner", false, { conversation_id: "other" }),
  ];
  const h = senderHarness(devices);
  await h.send({ id: "room", user_id: "owner" }, "admin", "admin");
  assert.deepEqual(h.sent, ["owner"]);
  const guest = senderHarness([
    dev("guest", null, false, { conversation_id: "room", guest_id: "g" }),
    dev("foreign", null, false, { conversation_id: "room", guest_id: "other" }),
  ]);
  await guest.send({ id: "room", guest_id: "g" }, "admin", "admin");
  assert.deepEqual(guest.sent, ["guest"]);
});
test("410 removes expired device; delivery failures do not fail saved messages", async () => {
  const h = senderHarness([dev("expired", "admin", true)], undefined, 410);
  await h.send({ id: "room" }, "guest");
  assert.deepEqual(h.deleted, ["expired"]);
  const offline = senderHarness([dev("offline", "admin", true)], undefined, "throw");
  await assert.doesNotReject(offline.send({ id: "room" }, "guest"));
});

test("worker shows generic native notification and opens existing chat without navigating away", async () => {
  const handlers = {},
    notifications = [],
    messages = [];
  let focused = false;
  const self = {
    addEventListener: (type, handler) => {
      handlers[type] = handler;
    },
    location: { origin: "https://wovbotz.com" },
    registration: { showNotification: async (...args) => notifications.push(args) },
    clients: {
      matchAll: async () => [
        {
          url: "https://wovbotz.com/hesaibot",
          focus: async () => {
            focused = true;
          },
          postMessage: (m) => messages.push(m),
        },
      ],
    },
  };
  vm.runInNewContext(await fs.readFile("public/support-push-sw.js", "utf8"), { self, URL });
  let work;
  handlers.push({
    waitUntil: (p) => {
      work = p;
    },
  });
  await work;
  assert.equal(notifications.length, 1);
  handlers.notificationclick({
    notification: { close() {} },
    waitUntil: (p) => {
      work = p;
    },
  });
  await work;
  assert.equal(focused, true);
  assert.equal(messages[0].type, "support-open");
});

test("push SQL enforces private subscriptions, device capability and atomic quota", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid primary key);",
    );
    await db.exec(await fs.readFile("supabase/migrations/20261017120000_support_push.sql", "utf8"));
    const guest = "11111111-1111-4111-8111-111111111111";
    const save = (endpoint, secret = "secret", owner = "guest") =>
      db.query("SELECT save_support_push_device($1,$2,null,$3,$4,false)", [
        endpoint,
        secret,
        owner,
        guest,
      ]);
    await save("https://fcm.googleapis.com/one");
    await assert.rejects(save("https://fcm.googleapis.com/one", "forged", "attacker"));
    assert.equal(
      (await db.query("SELECT guest_id FROM support_push_subscriptions")).rows[0].guest_id,
      "guest",
    );
    const attempts = await Promise.allSettled(
      Array.from({ length: 12 }, (_, i) => save(`https://fcm.googleapis.com/${i}`)),
    );
    assert.equal(attempts.filter((r) => r.status === "fulfilled").length, 9);
    await db.exec("SET ROLE authenticated");
    await assert.rejects(db.query("SELECT * FROM support_push_subscriptions"));
    await assert.rejects(save("https://fcm.googleapis.com/anon"));
    await db.exec("RESET ROLE");
    assert.equal(
      (
        await db.query(
          "SELECT relrowsecurity FROM pg_class WHERE relname='support_push_subscriptions'",
        )
      ).rows[0].relrowsecurity,
      true,
    );
  } finally {
    await db.close();
  }
});
