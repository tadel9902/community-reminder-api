import test from "node:test";
import assert from "node:assert/strict";
import { auditRoom, input, userId } from "./helpers/autoskip-audit-harness.mjs";
import { fullSettings } from "./helpers/quest-ledger-harness.mjs";
const base = "@/lib/autoskip/functions/";

test("settings roundtrip, failed write, schedule save/read/delete", async () => {
  const r = auditRoom();
  const s = fullSettings();
  delete s.clanId;
  delete s.userId;
  s.voteConfig.shuffleOnFail = false;
  const settings = r.h.load(base + "quest/quest-settings.functions");
  assert.equal(
    (await r.invoke(settings.saveClanBotSettings, { ...input, settings: s })).success,
    true,
  );
  assert.equal(r.state.rows.clan_bot_settings[0].vote_config.voteQuest, true);
  r.state.fail = "clan_bot_settings:upsert";
  assert.equal(
    (await r.invoke(settings.saveClanBotSettings, { ...input, settings: s })).success,
    false,
  );
  r.state.fail = null;
  const schedule = r.h.load(base + "quest/quest-schedule.functions");
  const payload = {
    ...input,
    questId: "q",
    questNumber: 1,
    scheduledTime: "2099-01-01T00:00:00Z",
    autoAddNewVoters: false,
    players: [{ playerId: "a", name: "Alice" }],
  };
  assert.equal((await r.invoke(schedule.saveScheduledQuest, payload)).success, true);
  const result = await r.invoke(
    r.h.load(base + "quest/quest-queries.functions").getClanQuestsData,
    input,
  );
  assert.equal(result.scheduledQuests.length, 1);
  assert.equal(result.settings.voteQuest, true);
  assert.equal(
    (await r.invoke(schedule.deleteScheduledQuest, { ...input, questId: "q" })).success,
    true,
  );
  assert.equal(r.state.rows.clan_scheduled_quests.length, 0);
});
test("schedule unresolved player and journal uncertainty block changes", async () => {
  const r = auditRoom(),
    api = r.h.load(base + "quest/quest-schedule.functions");
  await assert.rejects(
    r.invoke(api.saveScheduledQuest, {
      ...input,
      questId: "q",
      questNumber: 1,
      scheduledTime: null,
      autoAddNewVoters: false,
      players: [{ playerId: null, name: "Missing" }],
    }),
  );
  r.state.rows.clan_quest_runs = [{ clan_id: "c", quest_id: "q", stage: "needs_review" }];
  await assert.rejects(r.invoke(api.deleteScheduledQuest, { ...input, questId: "q" }));
});
test("manual buy reaches real journal and claim using simulated HTTP", async () => {
  const r = auditRoom();
  const settings = fullSettings();
  delete settings.clanId;
  delete settings.userId;
  settings.voteConfig.shuffleOnFail = false;
  await r.invoke(r.h.load(base + "quest/quest-settings.functions").saveClanBotSettings, {
    ...input,
    settings,
  });
  // No charge for leader; all quest opening/participation/journal code remains real.
  r.state.httpHook = (c) => {
    if (c.url.endsWith("/quests/claim")) {
      r.state.active = { quest: { id: "q" }, participants: [{ playerId: "a" }] };
      return Response.json({});
    }
  };
  const result = await r.invoke(r.h.load(base + "quest/quest-buy.functions").triggerBuyQuestNow, {
    ...input,
    questId: "q",
    players: [{ playerId: "a", name: "Alice" }],
  });
  assert.equal(result.success, true, result.message);
  assert.equal(r.state.calls.filter((c) => c.url?.endsWith("/claim")).length, 1);
  assert.equal(r.state.rows.clan_scheduled_quests[0].claimed, true);
  assert.equal(r.state.rows.clan_quest_runs[0].stage, "running");
});
test("lifecycle reset idle succeeds; running and DB read errors refuse reset", async () => {
  const r = auditRoom(),
    api = r.h.load(base + "autoskip-lifecycle.functions");
  r.state.rows.clan_quest_state = [{ clan_id: "c", status: "VOTING", active_quest: { id: null } }];
  assert.equal((await r.invoke(api.resetVoteTimer, input)).success, true);
  assert.equal((await r.invoke(api.getClanQuestState, input)).status, "VOTING");
  r.state.rows.clan_quest_state[0].status = "RUNNING";
  assert.equal((await r.invoke(api.resetVoteTimer, input)).success, false);
  r.state.fail = "clan_quest_state:select";
  assert.equal((await r.invoke(api.resetVoteTimer, input)).success, false);
});
test("health counts pending and review work; no tick is stalled", async () => {
  const r = auditRoom(),
    api = r.h.load(base + "autoskip-lifecycle.functions");
  r.state.rows.clan_quest_effects = [
    { clan_id: "c", status: "pending" },
    { clan_id: "c", status: "needs_review" },
  ];
  r.state.rows.clan_quest_runs = [{ clan_id: "c", stage: "needs_review" }];
  const result = await r.invoke(api.getTickHealth, input);
  assert.equal(result.isStalled, true);
  assert.equal(result.pendingCharges, 2);
  assert.equal(result.reviewRequired, 2);
});
test("setup list redacts key, leader lookup, remove clan key", async () => {
  const r = auditRoom(),
    api = r.h.load(base + "autoskip-setup.functions");
  assert.equal(
    (await r.invoke(api.validateBotApiKey, { userId, apiKey: "fake-key" })).clans[0].isOwnedByMe,
    true,
  );
  const listed = await r.invoke(api.getVerifiedClans, { userId });
  assert.equal(JSON.stringify(listed).includes("fake-key"), false);
  assert.equal((await r.invoke(api.getClanLeaderInfo, { leaderId: "a" })).leader.username, "Alice");
  assert.equal((await r.invoke(api.removeClanApiKey, input)).success, true);
  assert.equal(r.state.rows.clan_verifications[0].api_key, null);
});
test("active key status returns valid and excludes expired", async () => {
  const r = auditRoom(),
    api = r.h.load(base + "autoskip-key.functions");
  assert.equal((await r.invoke(api.getActiveKeyStatus, { userId })).hasActiveKey, true);
  r.state.rows.autoskip_keys[0].expires_at = "2000-01-01T00:00:00Z";
  assert.equal((await r.invoke(api.getActiveKeyStatus, { userId })).hasActiveKey, false);
});
test("activity logs remain clan scoped, cleanup keeps unresolved charges", async () => {
  const r = auditRoom(),
    api = r.h.load(base + "clan-logs.functions");
  r.state.rows.flair_charge_retries = [
    {
      id: "pending",
      clan_id: "c",
      resolved: false,
      gem: 0,
      gold: 10,
      attempts: 1,
      created_at: "2000-01-01T00:00:00Z",
    },
    { id: "other", clan_id: "other", resolved: true, created_at: "2000-01-01T00:00:00Z" },
  ];
  const log = await r.invoke(api.getClanActivityLogs, input);
  assert.equal(log.items.length, 1);
  assert.equal(log.items[0].id, "flair-pending");
  await r.invoke(api.cleanupClanLogs, input);
  assert.equal(r.state.rows.flair_charge_retries.length, 2);
});
