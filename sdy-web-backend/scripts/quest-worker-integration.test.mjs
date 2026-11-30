import test from "node:test";
import assert from "node:assert/strict";
import { questHarness } from "./helpers/quest-harness.mjs";
import { ledgerHarness, fullSettings } from "./helpers/quest-ledger-harness.mjs";

test("real worker locks before reading state, opens scheduled quest, and persists the journal operation", async () => {
  const h = ledgerHarness();
  const s = fullSettings();
  s.voteQuest = false;
  h.state.rows.clan_quest_state.push({
    clan_id: "c",
    status: "VOTING",
    active_quest: { id: null, participants: [], status: "WAITING" },
    processed_quest_ids: [],
    phase_start_time: new Date().toISOString(),
  });
  h.state.rows.clan_bot_settings = [
    {
      clan_id: "c",
      user_id: "u",
      auto_skip: true,
      auto_flair: false,
      allow_debt: false,
      debt_config: s.debtConfig,
      vip_config: s.vipConfig,
      vote_config: s.voteConfig,
      price_config: s.priceConfig,
      top_xp_reward: s.topXpReward,
      notification_config: {},
      command_config: {},
    },
  ];
  h.state.rows.clan_scheduled_quests.push({
    id: crypto.randomUUID(),
    clan_id: "c",
    quest_id: "q",
    quest_number: 1,
    claimed: false,
    scheduled_time: "2000-01-01T00:00:00Z",
    updated_at: new Date().toISOString(),
    players: [{ playerId: "a", name: "Alice" }],
    rule_overrides: {},
    auto_add_new_voters: false,
  });
  const harness = questHarness(
    {
      ...h.mocks,
      "@/lib/autoskip/engine/economy/donate-scanner.server": {
        processClanDonations: async () => ({ donationCount: 0, newCheckTime: null }),
      },
      "@/lib/autoskip/engine/chat/welcome-scanner.server": {
        processClanWelcome: async () => ({ newCheckTime: null }),
      },
      "@/lib/autoskip/engine/chat/command-handler.server": {
        processChatCommands: async () => ({ newChatTime: null, sendErrors: [] }),
      },
      "@/lib/autoskip/engine/xp/xp-snapshot.server": { ensureDailyXpSnapshot: async () => {} },
    },
    { setInterval: () => 0, clearInterval() {} },
  );
  const result = await harness
    .load("@/lib/autoskip/engine/core/autoskip-orchestrator.server")
    .executeClanTick({ clan_id: "c", api_key: "k", user_id: "u", leader_id: null }, s);
  assert.equal(result.success, true);
  assert.equal(result.status, "RUNNING");
  assert.equal(h.state.activity[0], "rpc:acquire_clan_execution_lease");
  assert.equal(h.state.claims, 1);
  assert.equal(h.state.flair, "900🪙");
  assert.equal(
    h.state.rows.clan_quest_state[0].active_quest.operationId,
    h.state.rows.clan_quest_runs[0].id,
  );
  assert.equal(h.state.activity.at(-1), "rpc:release_clan_execution_lease");
});
