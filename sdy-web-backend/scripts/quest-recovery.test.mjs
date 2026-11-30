import test from "node:test";
import assert from "node:assert/strict";
import { ledgerHarness, fullSettings } from "./helpers/quest-ledger-harness.mjs";

async function opened() {
  const h = ledgerHarness();
  const engine = h.harness.load("@/lib/autoskip/engine/quest/quest-opener.server");
  const result = await engine.openQuestForPlayers({
    clanId: "c",
    apiKey: "k",
    settings: fullSettings(),
    leaderId: null,
    questId: "q",
    playerIds: ["a"],
    lockToken: "test",
  });
  return { ...h, result, run: h.state.rows.clan_quest_runs[0] };
}
test("opening journals admission before claim, publishes operation and charges once", async () => {
  const h = await opened();
  assert.equal(h.result.success, true);
  assert.equal(h.state.claims, 1);
  assert.equal(h.state.flair, "900🪙");
  assert.equal(h.run.stage, "running");
  assert.equal(h.state.rows.clan_quest_state[0].active_quest.operationId, h.run.id);
  const recovery = h.harness.load("@/lib/autoskip/engine/quest/quest-opening-journal.server");
  await recovery.recoverQuestOpening("c", "k", "test");
  assert.equal(h.state.writes.length, 1);
  assert.equal(h.state.claims, 1);
});
test("claim success with lost response is recovered without another POST", async () => {
  const h = ledgerHarness();
  h.state.claimError = true;
  const engine = h.harness.load("@/lib/autoskip/engine/quest/quest-opener.server");
  const result = await engine.openQuestForPlayers({
    clanId: "c",
    apiKey: "k",
    settings: fullSettings(),
    leaderId: null,
    questId: "q",
    playerIds: ["a"],
    lockToken: "test",
  });
  assert.equal(result.detail.reason, "OPEN_PENDING");
  assert.equal(h.state.writes.length, 0);
  await h.harness
    .load("@/lib/autoskip/engine/quest/quest-opening-journal.server")
    .recoverQuestOpening("c", "k", "test");
  assert.equal(h.state.claims, 1);
  assert.equal(h.state.flair, "900🪙");
});
test("state persistence failure after claim recovers without another fee or claim", async () => {
  const h = ledgerHarness();
  h.state.fail = "clan_quest_state:upsert";
  const engine = h.harness.load("@/lib/autoskip/engine/quest/quest-opener.server");
  await assert.rejects(
    engine.openQuestForPlayers({
      clanId: "c",
      apiKey: "k",
      settings: fullSettings(),
      leaderId: null,
      questId: "q",
      playerIds: ["a"],
      lockToken: "test",
    }),
  );
  h.state.fail = null;
  await h.harness
    .load("@/lib/autoskip/engine/quest/quest-opening-journal.server")
    .recoverQuestOpening("c", "k", "test");
  assert.equal(h.state.claims, 1);
  assert.equal(h.state.flair, "900🪙");
});
test("journal failure prevents claim and fees", async () => {
  const h = ledgerHarness();
  h.state.fail = "clan_quest_runs:insert";
  await assert.rejects(
    h.harness.load("@/lib/autoskip/engine/quest/quest-opener.server").openQuestForPlayers({
      clanId: "c",
      apiKey: "k",
      settings: fullSettings(),
      leaderId: null,
      questId: "q",
      playerIds: ["a"],
      lockToken: "test",
    }),
  );
  assert.equal(h.state.claims, 0);
  assert.equal(h.state.writes.length, 0);
});
test("XP reward/penalty and worker restart are replay safe", async () => {
  const h = await opened();
  const xp = h.harness.load("@/lib/autoskip/engine/xp/xp-reward.server");
  const s = fullSettings();
  const args = [
    "c",
    "k",
    s,
    null,
    [{ playerId: "a", username: "Alice", xp: 11000 }],
    null,
    structuredClone(h.run),
    "test",
  ];
  assert.equal((await xp.settleQuestXp(...args)).complete, true);
  assert.equal(h.state.flair, "900🪙");
  const count = h.state.writes.length;
  await xp.settleQuestXp(...args);
  assert.equal(h.state.writes.length, count);
});
test("lost flair response is checked against the target and is not deducted again", async () => {
  const h = await opened();
  const run = h.run;
  const plans = h.harness.load("@/lib/autoskip/engine/quest/quest-run.server");
  await plans.planQuestEffects(run, [
    { player_id: "a", player_name: "Alice", kind: "penalty", gold: -50, gem: 0 },
  ]);
  h.state.lostReply = true;
  const effects = h.harness.load("@/lib/autoskip/engine/economy/quest-effects.server");
  assert.equal((await effects.processQuestEffects(run.id, "k", "test")).complete, false);
  h.state.lostReply = false;
  const writes = h.state.writes.length;
  assert.equal((await effects.processQuestEffects(run.id, "k", "test")).complete, true);
  assert.equal(h.state.writes.length, writes);
  assert.equal(h.state.flair, "850🪙");
});
test("uncertain write with changed balance is quarantined instead of overwriting", async () => {
  const h = await opened();
  await h.harness
    .load("@/lib/autoskip/engine/quest/quest-run.server")
    .planQuestEffects(h.run, [
      { player_id: "a", player_name: "Alice", kind: "penalty", gold: -50, gem: 0 },
    ]);
  h.state.uploadError = true;
  const effects = h.harness.load("@/lib/autoskip/engine/economy/quest-effects.server");
  await effects.processQuestEffects(h.run.id, "k", "test");
  h.state.flair = "1200🪙";
  h.state.uploadError = false;
  const writes = h.state.writes.length;
  assert.equal((await effects.processQuestEffects(h.run.id, "k", "test")).complete, false);
  assert.equal(h.state.writes.length, writes);
  assert.equal(
    h.state.rows.clan_quest_effects.find((e) => e.kind === "penalty").status,
    "needs_review",
  );
});
test("history delay keeps tracked RUNNING until history changes", async () => {
  const h = await opened();
  h.state.active = {};
  const runner = h.harness.load("@/lib/autoskip/engine/quest/running-quest.server");
  const state = {
    status: "RUNNING",
    executionToken: "test",
    clanId: "c",
    activeQuest: h.state.rows.clan_quest_state[0].active_quest,
    processedQuestIds: [],
  };
  assert.equal(
    (await runner.processRunningQuest("c", "k", null, fullSettings(), state)).status,
    "RUNNING",
  );
  h.state.history = [{ quest: { id: "q" }, participants: [{ playerId: "a", xp: 12000 }] }];
  assert.equal(
    (await runner.processRunningQuest("c", "k", null, fullSettings(), state)).status,
    "RESTING",
  );
});
test("lost lease prevents any external monetary write", async () => {
  const h = await opened();
  h.state.validLease = false;
  await h.harness
    .load("@/lib/autoskip/engine/quest/quest-run.server")
    .planQuestEffects(h.run, [
      { player_id: "a", player_name: "Alice", kind: "penalty", gold: -50, gem: 0 },
    ]);
  const writes = h.state.writes.length;
  await assert.rejects(
    h.harness
      .load("@/lib/autoskip/engine/economy/quest-effects.server")
      .processQuestEffects(h.run.id, "k", "test"),
  );
  assert.equal(h.state.writes.length, writes);
});
