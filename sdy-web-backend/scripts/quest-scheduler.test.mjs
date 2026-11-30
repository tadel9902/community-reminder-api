import test from "node:test";
import assert from "node:assert/strict";
import { questHarness, core, settings, state } from "./helpers/quest-harness.mjs";

function runner({
  busy = false,
  result = { success: true, participants: ["a"], questType: "GOLD" },
  autoAdd = false,
  players = [{ playerId: "a" }],
  dbError = false,
  excluded = [],
} = {}) {
  const writes = [],
    opens = [],
    chats = [];
  const rows = [1, 2].map((n) => ({
    id: `schedule-${n}`,
    quest_id: `q${n}`,
    players,
    auto_add_new_voters: autoAdd,
    quest_number: n,
    excluded_player_ids: excluded,
  }));
  const db = {
    from() {
      let values, id;
      return {
        select() {
          return this;
        },
        eq(key, value) {
          if (key === "id") id = value;
          return this;
        },
        not() {
          return this;
        },
        lte() {
          return this;
        },
        order() {
          return this;
        },
        update(value) {
          values = value;
          return this;
        },
        then(resolve) {
          if (values) writes.push({ id, ...values });
          resolve({ data: values ? null : rows, error: dbError ? { message: "db error" } : null });
        },
      };
    },
  };
  const engine = questHarness({
    "@/integrations/supabase/client.server": { supabaseAdmin: db },
    [core]: {
      getQuestVotesMap: async () => ({ q1: ["a", "b", "b"] }),
      getClanMembers: async () => [{ playerId: "b", username: "Bob" }],
      sendClanChatMessage: async (_c, msg) => {
        chats.push(msg);
      },
    },
    "@/lib/autoskip/engine/quest/quest-opener.server": {
      openQuestForPlayers: async (params) => {
        opens.push(params);
        return result;
      },
    },
  }).load("@/lib/autoskip/engine/quest/scheduled-quest-runner.server");
  const questState = state(busy ? "RUNNING" : "VOTING");
  return {
    rows,
    writes,
    opens,
    chats,
    questState,
    run: () => engine.processScheduledQuestsForClan("c", "k", settings(), null, questState),
  };
}
test("schedule opens only one successful quest per tick", async () => {
  const r = runner();
  assert.equal(await r.run(), 1);
  assert.equal(r.opens.length, 1);
  assert.equal(r.questState.status, "RUNNING");
  assert.equal(r.writes[0].claimed, true);
});
test("busy schedules wait and notify once per schedule", async () => {
  const r = runner({ busy: true });
  assert.equal(await r.run(), 0);
  assert.equal(r.opens.length, 0);
  assert.equal(r.chats.length, 2);
  r.rows.forEach((row) => {
    row.busy_notified_at = "already";
  });
  await r.run();
  assert.equal(r.chats.length, 2);
});
test("transient opening failure preserves schedule", async () => {
  const r = runner({ result: { success: false, transient: true } });
  await r.run();
  assert.equal(r.writes.length, 0);
});
test("business failure is consumed and tries next schedule", async () => {
  const r = runner({ result: { success: false, transient: false, message: "unavailable" } });
  await r.run();
  assert.equal(r.opens.length, 2);
  assert.equal(r.writes.filter((w) => w.claimed).length, 2);
});
test("auto add merges voters without duplicates", async () => {
  const r = runner({ autoAdd: true });
  await r.run();
  assert.equal(r.opens[0].playerIds.join(","), "a,b");
});
test("disabled auto add keeps manual players", async () => {
  const r = runner();
  await r.run();
  assert.equal(r.opens[0].playerIds.join(","), "a");
});
test("explicitly excluded voter remains excluded across worker ticks", async () => {
  const r = runner({ autoAdd: true, excluded: ["b"] });
  await r.run();
  assert.equal(r.opens[0].playerIds.join(","), "a");
});
test("database read failure does not open", async () => {
  const r = runner({ dbError: true });
  await r.run();
  assert.equal(r.opens.length, 0);
});
