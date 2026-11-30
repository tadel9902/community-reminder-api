import test from "node:test";
import assert from "node:assert/strict";
import { questHarness, core, notifications, settings, state } from "./helpers/quest-harness.mjs";

const harness = questHarness({
  [core]: {},
  [notifications]: {},
  "@/lib/autoskip/engine/economy/flair-charge.server": {},
});
const money = harness.load("@/lib/autoskip/engine/economy/flair-parser.server");
const votes = harness.load("@/lib/autoskip/engine/quest/vote-evaluator.server");
const opener = harness.load("@/lib/autoskip/engine/quest/quest-eligibility.server");

for (const [input, expected] of [
  ["", 0],
  ["500", 500],
  ["1k4", 1400],
  ["2m", 2000000],
  ["3b", 3000000000],
  ["-100", -100],
  ["-1k4", -1400],
  ["1,400", 1400],
]) {
  test(`money ${JSON.stringify(input)} => ${expected}`, () =>
    assert.equal(money.parseMoneyShorthand(input), expected));
}
for (const value of [0, 10, 999, 1000, 1400, 1234, 1000000, -1400]) {
  test(`money round trip ${value}`, () =>
    assert.equal(money.parseMoneyShorthand(money.formatShorthand(value)), value));
}
test("balance reads both currencies and preserves unrelated text", () => {
  const updated = money.calculateUpdatedFlair("VIP 1k4🪙 50💎", 100, 10, "SUBTRACT");
  assert.equal(money.parseBalance(updated).gold, 1300);
  assert.equal(money.parseBalance(updated).gem, 40);
  assert.match(updated, /VIP/);
});
test("missing balance starts at zero and permits negative result", () => {
  assert.equal(
    money.parseBalance(money.calculateUpdatedFlair(null, 100, 0, "SUBTRACT")).gold,
    -100,
  );
});
for (const [balance, allowDebt, enabled, max, expected] of [
  [100, false, false, 0, true],
  [99, false, false, 0, false],
  [0, true, false, 0, false],
  [0, true, true, 100, true],
  [-1, true, true, 100, false],
  [-1000, true, true, 0, true],
]) {
  test(`debt boundary ${balance}/${allowDebt}/${enabled}/${max}`, () => {
    assert.equal(
      money.checkAffordability(balance, 100, "gold", {
        allowDebt,
        debtConfig: { gold: { enabled, max } },
      }).allowed,
      expected,
    );
  });
}
const members = [
  { playerId: "a", username: "Alice", flair: "100🪙 10💎" },
  { playerId: "b", username: "Bob", flair: "99🪙 9💎" },
  { playerId: "leader", username: "Leader", flair: "0🪙" },
];
test("eligibility excludes departed and poor members, exempts leader", () => {
  const r = opener.filterEligiblePlayers(
    members,
    ["a", "b", "leader", "gone"],
    100,
    false,
    settings(),
    "leader",
  );
  assert.equal(r.eligible.join(","), "a,leader");
  assert.equal(r.skipped.length, 2);
});
test("zero price still excludes departed members", () => {
  assert.equal(
    opener
      .filterEligiblePlayers(members, ["b", "gone"], 0, false, settings(), null)
      .eligible.join(","),
    "b",
  );
});
test("votes deduplicate VIP and exclude poor/departed voters", () => {
  const s = settings();
  s.vipConfig = { enabled: true, players: [{ playerId: "a", type: "both" }] };
  const result = votes.evaluateQuestVotes(
    [{ id: "q" }],
    { q: ["a", "a", "b", "gone", "leader"] },
    members,
    s,
    "leader",
  );
  assert.equal(result[0].votes, 2);
});
test("processed quests cannot be selected again", () => {
  assert.equal(
    votes.evaluateQuestVotes([{ id: "q" }], { q: ["a", "leader"] }, members, settings(), "leader", [
      "q",
    ]).length,
    0,
  );
});
test("gold and gem use separate minimum votes", () => {
  const result = votes.evaluateQuestVotes(
    [{ id: "gold" }, { id: "gem", purchasableWithGems: true }],
    { gold: ["a"], gem: ["a"] },
    members,
    settings(),
  );
  assert.equal(result.map((r) => r.id).join(","), "gem");
});

function lifecycle(upstream = {}, extraMocks = {}) {
  return questHarness({
    [core]: { isWovNotFound: (e) => e.status === 404, ...upstream },
    [notifications]: { sendBotNotification: async () => {} },
    "@/lib/autoskip/engine/quest/quest-opener.server": {
      openQuestForPlayers: async () => ({
        success: true,
        participants: ["a"],
        questType: "GOLD",
        questStt: 1,
      }),
    },
    "@/lib/autoskip/engine/xp/xp-reward.server": {
      fetchFinishedQuestParticipants: async () => ({ matched: true, participants: [] }),
      settleQuestXp: async () => ({ complete: true }),
    },
    "@/lib/autoskip/engine/quest/quest-run.server": {
      getQuestRun: async () => ({
        id: "run",
        quest_id: "q",
        stage: "running",
        payload: { participants: [], settings: settings(), overrides: {}, leaderId: null },
      }),
      runPayloadSchema: { parse: (value) => value },
      updateQuestRun: async () => {},
    },
    "@/lib/autoskip/engine/quest/quest-opening-journal.server": {},
    ...extraMocks,
  }).load("@/lib/autoskip/engine/quest/vote-lifecycle.server");
}
const timers = { ...lifecycle(), ...harness.load("@/lib/autoskip/engine/quest/vote-timer.server") };
test("duration deadline before/at/after boundary", () => {
  const original = Date.now;
  Date.now = () => 60000;
  try {
    const config = settings().voteConfig;
    assert.equal(timers.isVoteDeadlineReached(config, new Date(1).toISOString()), false);
    assert.equal(timers.isVoteDeadlineReached(config, new Date(0).toISOString()), true);
    assert.equal(timers.isVoteDeadlineReached(config, new Date(-1).toISOString()), true);
  } finally {
    Date.now = original;
  }
});
test("zero duration and invalid start never trigger", () => {
  assert.equal(timers.isVoteDeadlineReached({ time: {} }, new Date().toISOString()), false);
  assert.equal(timers.isVoteDeadlineReached(settings().voteConfig, "invalid"), false);
});
test("calendar uses absolute time", () => {
  assert.equal(
    timers.isVoteDeadlineReached(
      { timeMode: "calendar", scheduledDate: "2000-01-01T00:00:00Z" },
      "invalid",
    ),
    true,
  );
});
test("changing timer config rearms timer", async () => {
  const r = await timers.processVoteCycle("c", "k", null, settings(), {
    ...state(),
    voteTimerKey: "old",
    voteTimerConsumed: true,
  });
  assert.equal(r.voteTimerConsumed, false);
  assert.equal(r.status, "VOTING");
});
test("consumed timer does not reopen", async () => {
  const s = settings();
  const r = await timers.processVoteCycle("c", "k", null, s, {
    ...state(),
    voteTimerKey: timers.buildVoteTimerKey(s.voteConfig),
    voteTimerConsumed: true,
  });
  assert.equal(r.status, "VOTING");
});
test("deadline moves VOTING to PROCESSING", async () => {
  const s = settings();
  const r = await timers.processVoteCycle("c", "k", null, s, {
    ...state(),
    voteTimerKey: timers.buildVoteTimerKey(s.voteConfig),
  });
  assert.equal(r.status, "PROCESSING");
  assert.equal(r.voteTimerConsumed, true);
});
test("RESTING waits five minutes", async () => {
  assert.equal(
    (await timers.processVoteCycle("c", "k", null, settings(), state("RESTING"))).status,
    "RESTING",
  );
});
for (const openAllQuest of [false, true]) {
  test(`RESTING expiry openAll=${openAllQuest}`, async () => {
    const r = await timers.processVoteCycle(
      "c",
      "k",
      null,
      { ...settings(), openAllQuest },
      { ...state("RESTING"), phaseStartTime: "2000-01-01T00:00:00Z" },
    );
    assert.equal(r.status, openAllQuest ? "PROCESSING" : "VOTING");
  });
}
test("external active quest synchronizes without claiming", async () => {
  const engine = lifecycle({
    getActiveQuest: async () => ({ quest: { id: "external" }, participants: [{ playerId: "a" }] }),
  });
  const r = await engine.processVoteCycle("c", "k", null, settings(), state("PROCESSING"));
  assert.equal(r.status, "RUNNING");
  assert.equal(r.activeQuest.id, "external");
});
test("transient active check keeps RUNNING", async () => {
  const engine = lifecycle({
    getActiveQuest: async () => {
      throw { status: 503 };
    },
  });
  await assert.rejects(engine.processVoteCycle("c", "k", null, settings(), state("RUNNING")));
});
test("finished quest enters RESTING and marks processed", async () => {
  const engine = lifecycle({ getActiveQuest: async () => null });
  const r = await engine.processVoteCycle("c", "k", null, settings(), {
    ...state("RUNNING"),
    activeQuest: { id: "q", participants: ["a"], operationId: "run" },
  });
  assert.equal(r.status, "RESTING");
  assert.equal(r.processedQuestIds.join(","), "q");
});
