import test from "node:test";
import assert from "node:assert/strict";
import { ledgerHarness } from "./helpers/quest-ledger-harness.mjs";
test("queued admission and penalty compose without overwriting, then replay no writes", async () => {
  const h = ledgerHarness();
  h.state.rows.clan_quest_effects = ["fee", "penalty"].map((kind) => ({
    id: kind,
    run_id: "run",
    clan_id: "c",
    player_id: "a",
    player_name: "Alice",
    kind,
    gold: -100,
    gem: 0,
    status: "pending",
    attempts: 0,
  }));
  const engine = h.harness.load("@/lib/autoskip/engine/economy/quest-effects.server");
  assert.equal((await engine.processQuestEffects("run", "k", "test")).complete, true);
  assert.equal(h.state.writes.join(","), "900🪙,800🪙");
  await engine.processQuestEffects("run", "k", "test");
  assert.equal(h.state.writes.length, 2);
});
