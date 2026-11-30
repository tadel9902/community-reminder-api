import test from "node:test";
import assert from "node:assert/strict";
import { questHarness } from "./helpers/quest-harness.mjs";
import { ledgerHarness, fullSettings } from "./helpers/quest-ledger-harness.mjs";

const userId = "11111111-1111-4111-8111-111111111111";
function resetHarness() {
  const h = ledgerHarness();
  h.state.rows.clan_verifications = [{ clan_id: "c", user_id: userId, verified: true }];
  const engine = questHarness(
    {
      ...h.mocks,
      "@tanstack/react-start": {
        createServerFn: () => ({
          middleware() {
            return this;
          },
          validator(fn) {
            this.validate = fn;
            return this;
          },
          handler(fn) {
            return async (input) => fn({ data: this.validate(input) });
          },
        }),
      },
      "@/integrations/supabase/access-middleware": { requireUserScope: {} },
    },
    { setInterval: () => 0, clearInterval() {} },
  ).load("@/lib/autoskip/functions/autoskip-lifecycle.functions");
  return { ...h, engine };
}
test("reset vote is refused during RUNNING or pending opening", async () => {
  for (const phase of ["RUNNING", "VOTING"]) {
    const h = resetHarness();
    const row = {
      clan_id: "c",
      status: phase,
      active_quest: phase === "RUNNING" ? { id: "q" } : { id: null },
    };
    h.state.rows.clan_quest_state.push(row);
    if (phase === "VOTING") h.state.rows.clan_quest_runs.push({ clan_id: "c", stage: "claiming" });
    assert.equal((await h.engine.resetVoteTimer({ userId, clanId: "c" })).success, false);
    assert.equal(row.status, phase);
  }
});
test("idle reset rearms vote under shared clan lease", async () => {
  const h = resetHarness();
  const row = {
    clan_id: "c",
    status: "VOTING",
    active_quest: { id: null },
    vote_timer_consumed: true,
  };
  h.state.rows.clan_quest_state.push(row);
  assert.equal((await h.engine.resetVoteTimer({ userId, clanId: "c" })).success, true);
  assert.equal(row.vote_timer_consumed, false);
});
test("switching to a clan without settings resets the actual settings hook", () => {
  const slots = [];
  const dependencies = [];
  let index = 0,
    effectIndex = 0;
  const react = {
    useState(initial) {
      const slot = index++;
      if (!(slot in slots)) slots[slot] = initial;
      return [
        slots[slot],
        (value) => {
          slots[slot] = typeof value === "function" ? value(slots[slot]) : value;
        },
      ];
    },
    useEffect(fn, deps) {
      const slot = effectIndex++;
      if (
        !dependencies[slot] ||
        deps.some((value, i) => !Object.is(value, dependencies[slot][i]))
      ) {
        dependencies[slot] = deps;
        fn();
      }
    },
  };
  const { useClanSettings } = questHarness({
    react,
    "@tanstack/react-query": {
      useMutation: () => ({ mutateAsync() {}, isPending: false }),
      useQueryClient: () => ({ invalidateQueries() {} }),
    },
    "@/hooks/useAuth": { useAuth: () => ({ user: { id: userId } }) },
    "@/lib/autoskip": { ...questHarness().load("@/lib/autoskip/types"), saveClanBotSettings() {} },
  }).load("@/hooks/useClanSettings");
  function render(clanId, settings) {
    index = 0;
    effectIndex = 0;
    return useClanSettings(clanId, settings);
  }
  const settings = fullSettings();
  render("c", settings);
  assert.equal(render("c", settings).autoSkip, true);
  render("new-clan", null);
  const result = render("new-clan", null);
  assert.equal(result.autoSkip, false);
  assert.equal(result.priceConfig.gold, 0);
  assert.equal(result.vipPlayers.length, 0);
});
