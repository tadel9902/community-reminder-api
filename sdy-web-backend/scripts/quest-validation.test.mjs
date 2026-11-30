import test from "node:test";
import assert from "node:assert/strict";
import { questHarness } from "./helpers/quest-harness.mjs";
import { fullSettings } from "./helpers/quest-ledger-harness.mjs";

const h = questHarness();
const { scheduledQuestSchema, botSettingsSchema } = h.load(
  "@/lib/autoskip/types/quest-input.schemas",
);
const { resolveQuestParticipants } = h.load(
  "@/lib/autoskip/engine/quest/quest-participants.server",
);
const scope = {
  userId: "11111111-1111-4111-8111-111111111111",
  clanId: "c",
  questId: "q",
  questNumber: 1,
  players: [{ playerId: "a", name: "Alice" }],
  autoAddNewVoters: true,
};
for (const date of ["invalid", "2026-10-13T20:00:00", "2000-01-01T00:00:00Z"]) {
  test(`server rejects bad scheduled time ${date}`, () =>
    assert.equal(scheduledQuestSchema.safeParse({ ...scope, scheduledTime: date }).success, false));
}
test("server accepts future time with timezone and exclusion IDs", () =>
  assert.equal(
    scheduledQuestSchema.safeParse({
      ...scope,
      scheduledTime: "2027-01-01T07:00:00+07:00",
      excludedPlayerIds: ["b"],
    }).success,
    true,
  ));
const validSettings = (() => {
  const s = fullSettings();
  delete s.clanId;
  delete s.userId;
  return s;
})();
test("nested settings validate all numeric and boolean types", () => {
  assert.equal(botSettingsSchema.safeParse(validSettings).success, true);
  for (const bad of [
    { ...validSettings, autoSkip: "false" },
    { ...validSettings, priceConfig: { ...validSettings.priceConfig, gold: -1 } },
    { ...validSettings, voteConfig: { ...validSettings.voteConfig, minGold: 1.5 } },
    {
      ...validSettings,
      priceConfig: {
        ...validSettings.priceConfig,
        xpSettings: { ...validSettings.priceConfig.xpSettings, perXpRate: Infinity },
      },
    },
  ]) {
    assert.equal(botSettingsSchema.safeParse(bad).success, false);
  }
});
test("mixed IDs and names resolve every participant and deduplicate IDs", () => {
  const members = [
    { playerId: "a", username: "Alice" },
    { playerId: "b", username: "Bob" },
  ];
  const result = resolveQuestParticipants(
    [
      { playerId: "a", name: "Alice" },
      { playerId: null, name: " bob " },
      { playerId: "a", name: "ALICE" },
    ],
    members,
  );
  assert.equal(result.map((p) => p.playerId).join(","), "a,b");
});
test("an unresolved participant fails the whole selection instead of silently omitting", () => {
  assert.throws(() =>
    resolveQuestParticipants(
      [
        { playerId: "a", name: "Alice" },
        { playerId: null, name: "Missing" },
      ],
      [{ playerId: "a", username: "Alice" }],
    ),
  );
});
