import test from "node:test";
import assert from "node:assert/strict";
import { questHarness } from "./helpers/quest-harness.mjs";

function harness({ result = 201, failRecord = false, send } = {}) {
  const row = { endpoint: "https://fcm.googleapis.com/device", updated_at: "original" };
  const updates = [],
    sent = [];
  const db = {
    from() {
      let values;
      const filters = {};
      return {
        update(value) {
          values = value;
          return this;
        },
        eq(key, value) {
          filters[key] = value;
          return this;
        },
        abortSignal() {
          return this;
        },
        then(resolve) {
          updates.push({ values, filters });
          if (!failRecord && Object.entries(filters).every(([key, value]) => row[key] === value))
            Object.assign(row, values);
          resolve({ error: failRecord ? { code: "offline" } : null });
        },
      };
    },
  };
  const h = questHarness(
    {
      "@/lib/chat/chat.push.transport.server": {
        sendPushSignal: async (endpoint) => {
          sent.push(endpoint);
          if (send) return send();
          if (result === "error") throw Error("PRIVATE_DETAILS");
          return result;
        },
      },
    },
    { AbortSignal },
  );
  const mod = h.load("@/lib/chat/chat.push-delivery.server");
  return {
    row,
    updates,
    sent,
    deliver: (messageId = "message") =>
      mod.sendTrackedSupportPush(
        db,
        { endpoint: row.endpoint, updated_at: row.updated_at },
        messageId,
      ),
  };
}

test("real delivery records message correlation, pending and accepted status without content", async () => {
  const h = harness();
  assert.equal(await h.deliver("message-id"), 201);
  assert.equal(h.updates.length, 2);
  assert.equal(h.updates[0].values.last_push_finished_at, null);
  assert.equal(h.row.last_push_message_id, "message-id");
  assert.equal(h.row.last_push_http_status, 201);
  assert.ok(h.row.last_push_finished_at);
  assert.equal(h.row.last_push_error_code, null);
  assert.equal(h.updates[1].filters.last_push_attempt_id, h.updates[0].values.last_push_attempt_id);
  assert.ok(!Object.keys(h.row).some((key) => /content|auth_secret/.test(key)));
});
test("provider rejection is recorded, preserving HTTP status", async () => {
  const h = harness({ result: 403 });
  assert.equal(await h.deliver(), 403);
  assert.equal(h.row.last_push_http_status, 403);
});
test("transport failure records only a fixed code, never exception text", async () => {
  const h = harness({ result: "error" });
  await assert.rejects(h.deliver());
  assert.equal(h.row.last_push_error_code, "UNKNOWN");
  assert.ok(!JSON.stringify(h.updates).includes("PRIVATE_DETAILS"));
});
test("recording failure cannot suppress notification delivery", async () => {
  const h = harness({ failRecord: true });
  assert.equal(await h.deliver(), 201);
  assert.equal(h.sent.length, 1);
});
test("late result from older send cannot overwrite newer attempt", async () => {
  let finishOld, oldStarted;
  const started = new Promise((resolve) => {
    oldStarted = resolve;
  });
  let count = 0;
  const h = harness({
    send: () => {
      count += 1;
      if (count === 1) {
        oldStarted();
        return new Promise((resolve) => {
          finishOld = resolve;
        });
      }
      return 201;
    },
  });
  const old = h.deliver("old-message");
  await started;
  await h.deliver("new-message");
  finishOld(500);
  await old;
  assert.equal(h.row.last_push_message_id, "new-message");
  assert.equal(h.row.last_push_http_status, 201);
});
