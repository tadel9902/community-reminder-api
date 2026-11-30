import test from "node:test";
import assert from "node:assert/strict";
import { auditRoom, input } from "./helpers/autoskip-audit-harness.mjs";
const journal = "@/lib/autoskip/engine/economy/event-journal.server";
const scanner = "@/lib/autoskip/engine/economy/donate-scanner.server";
const settings = { autoFlair: true, notificationConfig: {} };
const puts = (r) => r.state.calls.filter((c) => c.method === "PUT");
const balance = (r) =>
  r.h
    .load("@/lib/autoskip/engine/economy/flair-parser.server")
    .parseBalance(r.state.members[0].flair).gold;
function donationRoom() {
  const r = auditRoom();
  r.state.ledger = [
    {
      id: "event-1",
      type: "DONATE",
      playerId: "a",
      gold: 50,
      creationTime: new Date().toISOString(),
    },
  ];
  r.run = () =>
    r.h.load(scanner).processClanDonations("c", "key", settings, "2000-01-01T00:00:00Z", "lease");
  return r;
}
for (const op of ["upsert", "update"]) {
  test(`journal ${op} failure prevents first flair write`, async () => {
    const r = donationRoom();
    r.state.fail = `clan_economy_events:${op}`;
    await assert.rejects(r.run());
    assert.equal(puts(r).length, 0);
    r.state.fail = null;
    await r.run();
    assert.equal(balance(r), 1050);
  });
}
test("lost response after successful PUT is reconciled after process restart without second PUT", async () => {
  const r = donationRoom();
  r.state.httpHook = (call) => {
    if (call.method === "PUT") {
      r.state.members[0].flair = JSON.parse(call.body).flair;
      throw new TypeError("fetch failed after upstream commit");
    }
  };
  await assert.rejects(r.run());
  assert.equal(balance(r), 1050);
  const restarted = auditRoom();
  restarted.state.rows = structuredClone(r.state.rows);
  restarted.state.members = structuredClone(r.state.members);
  await restarted.h.load(journal).recoverEconomyEvents("c", "key", "new-lease");
  assert.equal(puts(restarted).length, 0);
  assert.equal(restarted.state.rows.clan_economy_events[0].status, "applied");
});
test("journal final save fails after PUT; retry confirms balance rather than adding twice", async () => {
  const r = donationRoom();
  r.state.httpHook = (call) => {
    if (call.method === "PUT") {
      r.state.members[0].flair = JSON.parse(call.body).flair;
      r.state.fail = "clan_economy_events:update";
      return Response.json({});
    }
  };
  await assert.rejects(r.run());
  r.state.fail = null;
  r.state.httpHook = null;
  await r.run();
  assert.equal(balance(r), 1050);
  assert.equal(puts(r).length, 1);
});
test("external balance change during uncertain transaction becomes needs_review", async () => {
  const r = donationRoom();
  r.state.httpHook = (call) =>
    call.method === "PUT" ? new Response(null, { status: 500 }) : undefined;
  await assert.rejects(r.run());
  r.state.httpHook = null;
  r.state.members[0].flair = "777🪙";
  await assert.rejects(r.run());
  assert.equal(puts(r).length, 1);
  assert.equal(balance(r), 777);
  assert.equal(r.state.rows.clan_economy_events[0].status, "needs_review");
  const health = await r.invoke(
    r.h.load("@/lib/autoskip/functions/autoskip-lifecycle.functions").getTickHealth,
    input,
  );
  assert.equal(health.reviewRequired, 1);
});
test("lost lease prevents economic mutation", async () => {
  const r = donationRoom();
  r.state.fail = "renew_clan_execution_lease";
  await assert.rejects(r.run());
  assert.equal(puts(r).length, 0);
});
test("same timestamp with distinct event IDs credits both once", async () => {
  const r = donationRoom();
  r.state.ledger.push({ ...r.state.ledger[0], id: "event-2" });
  await r.run();
  await r.run();
  assert.equal(balance(r), 1100);
  assert.equal(puts(r).length, 2);
});
test("ambiguous duplicate identity is rejected before any write", async () => {
  const r = donationRoom();
  delete r.state.ledger[0].id;
  r.state.ledger.push({ ...r.state.ledger[0] });
  await assert.rejects(r.run());
  assert.equal(puts(r).length, 0);
});
test("ambiguous message delivery is not blindly resent", async () => {
  const r = auditRoom(),
    api = r.h.load(journal);
  const event = await api.ensureEvent("c", "message", {
    kind: "welcome",
    player_id: null,
    gold: 0,
    gem: 0,
    message: "Welcome",
  });
  r.state.httpHook = (c) => {
    if (c.method === "POST") throw new TypeError("fetch failed");
  };
  await assert.rejects(api.applyEvent(event, "key", "lease"));
  r.state.httpHook = null;
  assert.equal((await api.recoverEconomyEvents("c", "key", "lease")).length, 1);
  assert.equal(r.state.calls.filter((c) => c.method === "POST").length, 1);
  assert.equal(r.state.rows.clan_economy_events[0].delivery, "needs_review");
});
test("pending journal is recovered even when autoSkip is disabled and ledger no longer contains event", async () => {
  const r = donationRoom();
  r.state.httpHook = (c) => (c.method === "PUT" ? new Response(null, { status: 500 }) : undefined);
  await assert.rejects(r.run());
  r.state.httpHook = null;
  r.state.ledger = [];
  r.state.rows.clan_bot_settings[0].auto_skip = false;
  const result = await r.h
    .load("@/lib/autoskip/engine/core/autoskip-system-tick.server")
    .runAutoskipTick();
  assert.equal(result.results[0].success, true, result.results[0].error);
  assert.equal(balance(r), 1050);
});
test("uncertain welcome delivery is visible but does not stop later donations", async () => {
  const r = donationRoom();
  Object.assign(r.state.rows.clan_bot_settings[0], {
    auto_flair: true,
    notification_config: { welcome: { enabled: true, message: "Welcome {PlayerName}" } },
  });
  r.state.ledger.push({
    id: "join",
    type: "JOIN",
    playerUsername: "Bob",
    creationTime: r.state.ledger[0].creationTime,
  });
  r.state.httpHook = (c) => (c.method === "POST" ? new Response(null, { status: 500 }) : undefined);
  const worker = r.h.load("@/lib/autoskip/engine/core/autoskip-system-tick.server");
  assert.equal((await worker.runAutoskipTick()).results[0].success, false);
  r.state.ledger.push({ ...r.state.ledger[0], id: "event-2", gold: 100 });
  const result = await worker.runAutoskipTick();
  assert.equal(result.results[0].success, false);
  assert.equal(balance(r), 1150);
  assert.equal(r.state.calls.filter((c) => c.method === "POST").length, 1);
});
