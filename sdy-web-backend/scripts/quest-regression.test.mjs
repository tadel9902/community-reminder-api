import { ledgerHarness, fullSettings } from "./helpers/quest-ledger-harness.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { questHarness, core, notifications, settings, state } from "./helpers/quest-harness.mjs";

for (const status of [401, 403]) {
  for (const phase of ["RUNNING", "PROCESSING"]) {
    test(`Q-B10: active ${status} preserves ${phase} without further game calls`, async () => {
      let reads = 0;
      const engine = questHarness({
        [core]: {
          getActiveQuest: async () => {
            throw { status };
          },
          isWovNotFound: () => false,
          getAvailableQuests: async () => {
            reads++;
            return [];
          },
        },
        "@/lib/autoskip/engine/quest/quest-run.server": {},
        "@/lib/autoskip/engine/quest/quest-opening-journal.server": {},
        [notifications]: {},
        "@/lib/autoskip/engine/quest/quest-opener.server": {},
        "@/lib/autoskip/engine/xp/xp-reward.server": {
          fetchFinishedQuestParticipants: async () => {
            reads++;
            return { matched: false };
          },
        },
      }).load("@/lib/autoskip/engine/quest/vote-lifecycle.server");
      if (phase === "RUNNING")
        await assert.rejects(engine.processVoteCycle("c", "k", null, settings(), state(phase)));
      else
        assert.equal(
          (await engine.processVoteCycle("c", "k", null, settings(), state(phase))).status,
          phase,
        );
      assert.equal(reads, 0);
    });
  }
}

function participation(upstream) {
  return questHarness({ [core]: upstream }).load(
    "@/lib/autoskip/engine/quest/participation.server",
  );
}
test("Q-B01: participation write failure aborts opening", async () => {
  const engine = participation({
    setParticipateInQuests: async () => {
      throw new Error("403");
    },
  });
  await assert.rejects(engine.applyQuestParticipation("c", "k", [], ["a"]), /403/);
});
test("Q-B02: fresh verification also disables unwanted participants", async () => {
  let unwanted = true;
  const reads = [];
  const engine = participation({
    setParticipateInQuests: async (_c, id, enabled) => {
      if (id === "b") unwanted = enabled;
    },
    getClanMembers: async (_c, _k, fresh) => {
      reads.push(fresh);
      return [
        { playerId: "a", participateInClanQuests: true },
        { playerId: "b", participateInClanQuests: unwanted },
      ];
    },
  });
  await engine.applyQuestParticipation("c", "k", [], ["a"]);
  assert.equal(unwanted, false);
  assert.equal(reads.every(Boolean), true);
});
test("Q-B03: verification exhaustion cannot return success", async () => {
  const engine = participation({
    setParticipateInQuests: async () => {},
    getClanMembers: async () => [{ playerId: "a", participateInClanQuests: false }],
  });
  await assert.rejects(engine.applyQuestParticipation("c", "k", [], ["a"]));
});
test("Q-B04: player leaving during verification aborts", async () => {
  const engine = participation({
    setParticipateInQuests: async () => {},
    getClanMembers: async () => [],
  });
  await assert.rejects(engine.applyQuestParticipation("c", "k", [], ["a"]));
});
test("Q-B05: failed participation never claims or charges", async () => {
  let claims = 0,
    charges = 0;
  const engine = questHarness({
    "@/lib/autoskip/engine/economy/event-journal.server": { assertEconomySettled: async () => {} },
    [core]: {
      getActiveQuest: async () => ({}),
      getAvailableQuests: async () => [{ id: "q" }],
      getClanMembers: async () => [{ playerId: "a" }],
      claimQuest: async () => {
        claims++;
      },
    },
    "@/lib/autoskip/engine/core/clan-lock.server": { assertClanLease: async () => {} },
    "@/lib/autoskip/engine/quest/quest-run.server": {
      unfinishedQuestRun: async () => null,
      createQuestRun: async () => ({ id: "run" }),
      planQuestEffects: async () => {},
      updateQuestRun: async () => {},
      runPayloadSchema: { parse: (value) => value },
    },
    "@/lib/autoskip/engine/quest/quest-opening-journal.server": {
      currentHistoryBaseline: async () => "",
      publishQuestRun: async () => {},
    },
    [notifications]: {},
    "@/lib/autoskip/engine/quest/participation.server": {
      applyQuestParticipation: async () => {
        throw new Error("failure");
      },
    },
    "@/lib/autoskip/engine/economy/flair-charge.server": {
      chargeQuestFee: async () => {
        charges++;
      },
    },
  }).load("@/lib/autoskip/engine/quest/quest-opener.server");
  const result = await engine.openQuestForPlayers({
    lockToken: "test",
    clanId: "c",
    apiKey: "k",
    settings: { ...settings(), priceConfig: { enabled: false } },
    leaderId: null,
    questId: "q",
    playerIds: ["a"],
  });
  assert.equal(result.success, false);
  assert.equal(result.detail.reason, "PARTICIPATION_FAILED");
  assert.equal(result.transient, true);
  assert.equal(claims + charges, 0);
});
test("Q-B06: repeated participant ID is eligible only once", () => {
  const engine = questHarness({
    [core]: {},
    [notifications]: {},
    "@/lib/autoskip/engine/economy/flair-charge.server": {},
  }).load("@/lib/autoskip/engine/quest/quest-eligibility.server");
  assert.equal(
    engine.filterEligiblePlayers([{ playerId: "a" }], ["a", "a"], 0, false, settings(), null)
      .eligible.length,
    1,
  );
});
function xpHarness(upstream) {
  const h = ledgerHarness();
  const run = {
    id: "run",
    clan_id: "c",
    quest_id: "q",
    stage: "running",
    payload: {
      questStt: 1,
      questType: "GOLD",
      participants: ["a"],
      leaderId: null,
      price: 0,
      overrides: { usePrice: true, useVip: true, useTopXp: true, usePenalty: true, useDebt: true },
      settings: fullSettings(),
      historyBaseline: "old",
    },
    started_at: new Date().toISOString(),
  };
  h.state.rows.clan_quest_runs.push(run);
  const mocks = {
    ...h.mocks,
    [core]: {
      ...h.mocks[core],
      ...upstream,
      getClanMembers: async () =>
        ((await upstream.getClanMembers?.()) ?? [{ playerId: "a" }]).map((m) => ({
          ...m,
          flair: h.state.flair,
        })),
      updateMemberFlair: async (c, id, flair) => {
        await upstream.updateMemberFlair?.(c, id, flair);
        h.state.flair = flair;
      },
    },
  };
  const engine = questHarness(mocks).load("@/lib/autoskip/engine/xp/xp-reward.server");
  return {
    ...engine,
    settleQuestXp: (...args) =>
      engine.settleQuestXp(
        ...args,
        ...(args.length === 5 ? [null] : []),
        structuredClone(run),
        "test",
      ),
  };
}
test("Q-B07: history failure propagates so worker retains RUNNING", async () => {
  const engine = xpHarness({
    getQuestHistory: async () => {
      throw new Error("network");
    },
  });
  await assert.rejects(engine.fetchFinishedQuestParticipants("c", "k", "q", ["a"]), /network/);
});
test("Q-B08: reward and penalty compose instead of overwriting", async () => {
  const writes = [];
  const engine = xpHarness({
    getClanMembers: async () => [{ playerId: "a", flair: "1000🪙" }],
    updateMemberFlair: async (_c, _p, flair) => {
      writes.push(flair);
    },
  });
  const s = {
    ...settings(),
    topXpReward: { enabled: true, top1: 100 },
    priceConfig: { xpSettings: { enabled: true, reqXp: 12000, perXpRate: 0.1 } },
  };
  const result = await engine.settleQuestXp("c", "k", s, null, [
    { playerId: "a", username: "Alice", xp: 11000 },
  ]);
  assert.equal(writes.at(-1), "1k🪙");
  assert.equal(result.rewarded, 1);
  assert.equal(result.penalized, 1);
});
test("Q-B09: failed flair write cannot be counted or announced as reward", async () => {
  const engine = xpHarness({
    getClanMembers: async () => [{ playerId: "a", flair: "1000🪙" }],
    updateMemberFlair: async () => {
      throw new Error("403");
    },
  });
  const result = await engine.settleQuestXp(
    "c",
    "k",
    { ...settings(), topXpReward: { enabled: true, top1: 100 } },
    null,
    [{ playerId: "a", xp: 11000 }],
  );
  assert.equal(result.rewarded, 0);
});
for (const xp of [9999, 10000, 10001]) {
  test(`XP reward threshold ${xp}`, async () => {
    const engine = xpHarness({
      getClanMembers: async () => [{ playerId: "a", flair: "0🪙" }],
      updateMemberFlair: async () => {},
    });
    const r = await engine.settleQuestXp(
      "c",
      "k",
      { ...settings(), topXpReward: { enabled: true, top1: 100 } },
      null,
      [{ playerId: "a", xp }],
    );
    assert.equal(r.rewarded, xp > 10000 ? 1 : 0);
  });
}
