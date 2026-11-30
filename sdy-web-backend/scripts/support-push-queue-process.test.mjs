import test from "node:test";
import assert from "node:assert/strict";
import { questHarness } from "./helpers/quest-harness.mjs";
function fixture(
  count = 1,
  {
    stale = false,
    eligible = true,
    legacy = false,
    senderName = "Guest",
    senderRole = "guest",
  } = {},
) {
  const deliveries = Array.from({ length: count }, (_, i) => ({
    id: `delivery-${i}`,
    job_id: "job",
    endpoint: `https://fcm.googleapis.com/${i}`,
    device_id: `device-${i}`,
    attempts: 1,
    lease_id: "lease",
    attempt_id: `attempt-${i}`,
    created_at: new Date().toISOString(),
  }));
  const writes = [];
  let active = 0,
    maxActive = 0;
  const db = {
    rpc: async (name) => ({
      data:
        name === "claim_support_push"
          ? deliveries
          : name === "support_push_sender_name"
            ? senderName
            : eligible,
      error: null,
    }),
    from(table) {
      let operation = "select",
        values,
        filters = {};
      const chain = {
        select() {
          return chain;
        },
        eq(key, value) {
          filters[key] = value;
          return chain;
        },
        gt() {
          return chain;
        },
        update(value) {
          operation = "update";
          values = value;
          return chain;
        },
        delete() {
          operation = "delete";
          return chain;
        },
        async maybeSingle() {
          if (operation === "update") {
            writes.push({ table, values, filters });
            return { data: stale ? null : { id: filters.id }, error: null };
          }
          if (table === "support_push_subscriptions")
            return {
              data: {
                endpoint: filters.endpoint,
                device_id: filters.device_id,
                p256dh: "key",
                auth_secret: "secret",
                protocol_version: legacy ? 1 : 2,
                origin: "https://wovbotz.com",
              },
              error: null,
            };
          return { data: { id: "job", sender_role: senderRole }, error: null };
        },
        then(resolve, reject) {
          return Promise.resolve()
            .then(() => {
              writes.push({ table, values, filters, operation });
              return { data: null, error: null };
            })
            .then(resolve, reject);
        },
      };
      return chain;
    },
  };
  const send = async (device, payload) => {
    active++;
    maxActive = Math.max(active, maxActive);
    assert.match(payload.receipt.token, /^[A-Za-z0-9_-]{43}$/);
    await new Promise((resolve) => setTimeout(resolve, 2));
    active--;
    return { status: 201 };
  };
  const mod = questHarness({}, { btoa, Uint8Array }).load("@/lib/chat/chat.push-queue.server");
  return { db, send, writes, mod, max: () => maxActive };
}
test("actual processor limits concurrency10, stores capability hashes and does not retry accepted deliveries", async () => {
  const f = fixture(25);
  const result = await f.mod.processSupportPushQueue(f.db, { send: f.send });
  assert.equal(result.accepted, 25);
  assert.equal(f.max(), 10);
  const tokens = f.writes.filter(
    (w) => w.table === "support_push_attempts" && w.values.receipt_token_hash,
  );
  assert.equal(tokens.length, 25);
  assert.match(tokens[0].values.receipt_token_hash, /^[a-f0-9]{64}$/);
  assert.equal(f.writes.filter((w) => w.values?.state === "accepted").length, 25);
});
test("stale lease and revoked recipient cannot send", async () => {
  for (const flags of [{ stale: true }, { stale: true, legacy: true }, { eligible: false }]) {
    const f = fixture(1, flags);
    let sent = 0;
    await f.mod.processSupportPushQueue(f.db, {
      send: async () => {
        sent++;
        return { status: 201 };
      },
    });
    assert.equal(sent, 0);
  }
});
test("expired endpoint cleanup is generation-bound and retryable failure records due time", async () => {
  const f = fixture();
  await f.mod.processSupportPushQueue(f.db, { send: async () => ({ status: 410 }) });
  const cleanup = f.writes.find((w) => w.operation === "delete");
  assert.equal(cleanup.filters.device_id, "device-0");
  const r = fixture();
  await r.mod.processSupportPushQueue(r.db, {
    send: async () => ({ status: 429, retryAfterMs: 120000 }),
  });
  const pending = r.writes.find((w) => w.values?.state === "pending");
  assert.ok(new Date(pending.values.next_attempt_at).getTime() > Date.now() + 110000);
});

test("encrypted payload labels use sanitized persisted sender, admin branding and safe fallback", async () => {
  for (const [options, expected] of [
    [{ senderName: "hi\n\u202etest" }, "hi test"],
    [{ senderName: "Guest", senderRole: "admin" }, "WovBotZ hỗ trợ"],
    [{ senderName: null }, "Khách hàng"],
  ]) {
    const f = fixture(1, options);
    let payload;
    await f.mod.processSupportPushQueue(f.db, {
      send: async (_device, data) => {
        payload = data;
        return { status: 201 };
      },
    });
    assert.equal(payload.senderName, expected);
    assert.ok(!Object.hasOwn(payload, "content"));
  }
});
