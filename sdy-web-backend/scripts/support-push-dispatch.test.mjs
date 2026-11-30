import test from "node:test";
import assert from "node:assert/strict";
import { questHarness } from "./helpers/quest-harness.mjs";

function setup({ queued = false, lookupError = false, dispatchError = false } = {}) {
  const calls = { queue: [], legacy: [], tables: [] };
  const db = {
    from(table) {
      calls.tables.push(table);
      const query = {
        select() {
          return query;
        },
        eq() {
          return query;
        },
        gte() {
          return query;
        },
        order() {
          return query;
        },
        range() {
          return query;
        },
        async maybeSingle() {
          return {
            data: queued ? { id: "message" } : null,
            error: lookupError ? Error("lookup") : null,
          };
        },
        then(resolve, reject) {
          const data =
            table === "user_roles"
              ? [{ user_id: "admin" }]
              : [
                  {
                    endpoint: "https://fcm.googleapis.com/test",
                    user_id: "admin",
                    is_admin: true,
                    updated_at: new Date().toISOString(),
                  },
                ];
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        },
      };
      return query;
    },
  };
  const mod = questHarness({
    "@/lib/chat/chat.push.transport.server": { getSupportPushConfig: () => ({}) },
    "@/lib/chat/chat.push-delivery.server": {
      sendTrackedSupportPush: async (...args) => {
        calls.legacy.push(args);
        return 201;
      },
    },
    "@/lib/chat/chat.push-dispatch.server": {
      dispatchSupportPushQueue: async (...args) => {
        calls.queue.push(args);
        if (dispatchError) throw Error("dispatch");
      },
    },
  }).load("@/lib/chat/chat.push.server");
  const notify = () =>
    mod.notifySupportRecipients(db, { id: "room", guest_id: "guest" }, "guest", null, "message");
  return { calls, notify };
}

test("persisted queue job exclusively dispatches queue without legacy recipient lookup", async () => {
  const f = setup({ queued: true });
  await f.notify();
  assert.equal(f.calls.queue.length, 1);
  assert.equal(f.calls.queue[0][1], "message");
  assert.equal(f.calls.legacy.length, 0);
  assert.deepEqual(f.calls.tables, ["support_push_jobs"]);
});
test("no persisted queue job keeps the legacy path exactly once", async () => {
  const f = setup();
  await f.notify();
  assert.equal(f.calls.queue.length, 0);
  assert.equal(f.calls.legacy.length, 1);
  assert.equal(f.calls.legacy[0][2], "message");
});
test("job lookup error never falls back or fails the saved message", async () => {
  const f = setup({ lookupError: true });
  await assert.doesNotReject(f.notify());
  assert.equal(f.calls.queue.length, 0);
  assert.equal(f.calls.legacy.length, 0);
  assert.deepEqual(f.calls.tables, ["support_push_jobs"]);
});
test("queue dispatch failure never duplicates via legacy or fails the saved message", async () => {
  const f = setup({ queued: true, dispatchError: true });
  await assert.doesNotReject(f.notify());
  assert.equal(f.calls.queue.length, 1);
  assert.equal(f.calls.legacy.length, 0);
  assert.deepEqual(f.calls.tables, ["support_push_jobs"]);
});
