import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { questHarness } from "./helpers/quest-harness.mjs";

const endpoint = "https://fcm.googleapis.com/test-device";
const authSecret = "a".repeat(22);
const deviceId = "12345678-1234-4234-8234-123456789abc";
function timeline({ admin = true, owned = true, failed = false } = {}) {
  const reads = [];
  const db = {
    from: (table) => {
      const read = { table, filters: {} };
      reads.push(read);
      const query = {
        select(columns) {
          read.columns = columns;
          return this;
        },
        eq(key, value) {
          read.filters[key] = value;
          return this;
        },
        order(key, value) {
          read.order = { key, ...value };
          return this;
        },
        async maybeSingle() {
          return { data: owned ? { device_id: deviceId, protocol_version: 2 } : null, error: null };
        },
        async limit(count) {
          read.limit = count;
          return {
            data: [{ id: "delivery", state: "accepted", attempts: 1 }],
            error: failed ? { message: "PRIVATE_DB_DETAIL" } : null,
          };
        },
      };
      return query;
    },
  };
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
        return { userId: "caller" };
      },
    },
    "@/integrations/supabase/client.server": { supabaseAdmin: db },
    "@/lib/chat/chat.push.transport.server": { validPushEndpoint: (value) => value === endpoint },
  }).load("@/lib/chat/chat.push-timeline.functions");
  return { reads, run: (data = { endpoint, authSecret }) => mod.getSupportPushTimeline({ data }) };
}
test("timeline verifies exact owned admin capability before querying current device generation", async () => {
  const h = timeline();
  const result = await h.run();
  assert.deepEqual(h.reads[0].filters, {
    endpoint,
    auth_secret: authSecret,
    user_id: "caller",
    is_admin: true,
  });
  assert.deepEqual(h.reads[1].filters, { device_id: deviceId });
  assert.equal(h.reads[1].limit, 10);
  assert.deepEqual(h.reads[1].order, { key: "created_at", ascending: false });
  assert.equal(result.protocolVersion, 2);
  assert.ok(!h.reads[1].columns.includes("token"));
  assert.ok(!h.reads[1].columns.includes("endpoint"));
  assert.ok(!JSON.stringify(result).includes(endpoint));
  assert.ok(!JSON.stringify(result).includes(authSecret));
});
test("timeline rejects non-admin, missing ownership and invalid capability before history read", async () => {
  for (const settings of [{ admin: false }, { owned: false }]) {
    const h = timeline(settings);
    await assert.rejects(h.run());
    assert.ok(!h.reads.some((read) => read.table === "support_push_deliveries"));
  }
  const h = timeline();
  assert.throws(() => h.run({ endpoint: "https://attacker.test", authSecret }));
  assert.throws(() => h.run({ endpoint, authSecret: "bad" }));
  assert.equal(h.reads.length, 0);
  await assert.rejects(
    timeline({ failed: true }).run(),
    (error) => !error.message.includes("PRIVATE_DB_DETAIL"),
  );
});
function probe({ status = 201, insertError = false, transportError = false } = {}) {
  const inserts = [],
    updates = [],
    sends = [];
  const mod = questHarness(
    {
      "@/lib/chat/chat.push.transport.server": {
        base64url: (bytes) => Buffer.from(bytes).toString("base64url"),
        sendPushRequest: async (...args) => {
          sends.push(args);
          if (transportError) throw Error("synthetic network failure");
          return { status };
        },
      },
    },
    { Uint8Array },
  ).load("@/lib/chat/chat.push-probe.server");
  const db = {
    from: () => ({
      insert: async (value) => {
        inserts.push(value);
        return { error: insertError ? {} : null };
      },
      update: (value) => ({
        eq: async (key, id) => {
          updates.push({ value, key, id });
          return { error: null };
        },
      }),
    }),
  };
  const device = {
    endpoint,
    auth_secret: authSecret,
    p256dh: "browser-public-key",
    origin: "https://www.wovbotz.com",
    device_id: deviceId,
  };
  return {
    inserts,
    updates,
    sends,
    run: (value = device) => mod.sendCorrelatedPushTest(db, value),
    device,
  };
}
test("probe stores capability hash only and passes generic correlated metadata to encrypted transport", async () => {
  const h = probe();
  const result = await h.run();
  const wire = JSON.parse(new TextDecoder().decode(h.sends[0][1].data));
  assert.deepEqual(Object.keys(wire).sort(), [
    "attemptId",
    "deliveryId",
    "kind",
    "receipt",
    "sentAt",
    "v",
  ]);
  assert.equal(wire.kind, "test");
  assert.equal(wire.v, 2);
  assert.equal(wire.receipt.url, "https://www.wovbotz.com/api/support/push-receipt");
  assert.match(wire.receipt.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(
    h.inserts[0].receipt_token_hash,
    createHash("sha256").update(wire.receipt.token).digest("hex"),
  );
  assert.ok(!JSON.stringify(h.inserts).includes(wire.receipt.token));
  assert.equal(h.inserts[0].device_id, deviceId);
  assert.equal(h.inserts[0].job_id, null);
  const expiryDelta =
    Date.parse(h.inserts[0].receipt_expires_at) - Date.parse(h.inserts[0].started_at);
  assert.ok(expiryDelta >= 86_399_000 && expiryDelta <= 86_401_000);
  assert.equal(h.inserts[0].id, wire.deliveryId);
  assert.equal(result.deliveryId, wire.deliveryId);
  assert.equal(h.updates[0].value.state, "accepted");
  assert.ok(!JSON.stringify(result).includes(wire.receipt.token));
});
test("probe refuses unsafe origin and failed insert before any push", async () => {
  const origin = probe();
  await assert.rejects(origin.run({ ...origin.device, origin: "https://attacker.test" }));
  assert.equal(origin.inserts.length, 0);
  assert.equal(origin.sends.length, 0);
  const failed = probe({ insertError: true });
  await assert.rejects(failed.run());
  assert.equal(failed.sends.length, 0);
});
test("probe records provider rejection and network failure against exact correlation ID", async () => {
  const rejected = probe({ status: 429 });
  const result = await rejected.run();
  assert.equal(result.status, 429);
  assert.equal(rejected.updates[0].value.state, "failed");
  assert.equal(rejected.updates[0].id, result.deliveryId);
  const failed = probe({ transportError: true });
  await assert.rejects(failed.run());
  assert.equal(failed.updates[0].value.error_code, "REQUEST_FAILED");
  assert.equal(failed.updates[0].id, failed.inserts[0].id);
});
