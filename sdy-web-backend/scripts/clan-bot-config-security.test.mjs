import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { harness, clanId } from "./helpers/clan-bot-harness.mjs";
const nonce = crypto.randomUUID();
async function configured() {
  const h = harness();
  const admin = h.load("@/lib/clan-bot/clan-bot.admin.server");
  await admin.updateKey("secret-bot-key", clanId, 0, "admin-a");
  return { ...h, admin, verify: h.load("@/lib/clan-bot/clan-bot.verify.server").verifyClanBot };
}
test("all accessible clans are selectable by ID, including duplicate names; single clan never auto-selects", async () => {
  const h = harness(),
    admin = h.load("@/lib/clan-bot/clan-bot.admin.server");
  const first = await admin.inspectKey("secret-key");
  assert.equal(first.clan, null);
  assert.equal(first.revision, 0);
  h.state.clans = [
    { id: clanId, name: "Any clan" },
    { id: "22222222-2222-4222-8222-222222222222", name: "Any clan" },
  ];
  const list = await admin.inspectKey("secret-key");
  assert.equal(list.candidates.length, 2);
  assert.equal(list.clan, null);
  const chosen = await admin.inspectKey("secret-key", h.state.clans[1].id);
  assert.equal(chosen.clan.id, h.state.clans[1].id);
  await assert.rejects(admin.updateKey("secret-key", undefined, 0, "admin-a"));
  assert.equal(h.state.config, null);
});

test("saved-key clan changes remain server-side; access failure leaves the entire config unchanged", async () => {
  const h = await configured();
  const before = { ...h.state.config };
  const nextId = "22222222-2222-4222-8222-222222222222";
  h.state.clans.push({ id: nextId, name: "Another clan" });
  const checked = await h.admin.inspectKey(undefined, nextId);
  assert.equal(checked.clan.id, nextId);
  assert.equal(checked.revision, 1);
  assert.ok(!JSON.stringify(checked).includes("secret-bot-key"));
  assert.ok(!JSON.stringify(checked).includes(before.encrypted_key));
  h.state.upstreamStatus = 403;
  await assert.rejects(h.admin.updateKey(undefined, nextId, 1, "admin-b"));
  assert.deepEqual(h.state.config, before);
  h.state.upstreamStatus = 200;
  await h.admin.updateKey(undefined, nextId, 1, "admin-b");
  assert.equal(h.state.config.clan_id, nextId);
  assert.equal(h.state.config.encrypted_key, before.encrypted_key);
  assert.equal(h.state.config.revision, 2);
  const claims = JSON.parse((await h.verify("member-a", nonce)).ticket.payload);
  assert.equal(claims.clanId, nextId);
  h.state.clans = [];
  await assert.rejects(h.admin.updateKey(undefined, nextId, 2, "admin-b"));
  assert.equal(h.state.config.revision, 2);
});

test("caller revision rejects stale screens and database CAS rejects simultaneous saves", async () => {
  const h = await configured();
  await h.admin.updateKey("replacement", clanId, 1, "admin-b");
  await assert.rejects(h.admin.updateKey("stale-screen", clanId, 1, "admin-a"));
  assert.equal(h.state.config.revision, 2);
  const simultaneous = await Promise.allSettled([
    h.admin.updateKey("one-key", clanId, 2, "admin-a"),
    h.admin.updateKey("two-key", clanId, 2, "admin-b"),
  ]);
  assert.equal(simultaneous.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(h.state.config.revision, 3);
  const fresh = harness(),
    admin = fresh.load("@/lib/clan-bot/clan-bot.admin.server");
  const initial = await Promise.allSettled([
    admin.updateKey("one-key", clanId, 0, "admin-a"),
    admin.updateKey("two-key", clanId, 0, "admin-b"),
  ]);
  assert.equal(initial.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(fresh.state.config.revision, 1);
  await assert.rejects(
    harness().load("@/lib/clan-bot/clan-bot.admin.server").inspectKey(undefined, clanId),
  );
});

test("RPC schemas require explicit clan and revision, permit stored key and reject leaked extension clan selection", async () => {
  const h = await configured(),
    fn = h.load("@/lib/clan-bot/clan-bot.functions");
  for (const data of [{ apiKey: "secret" }, { clanId }, { clanId, revision: -1 }]) {
    await assert.rejects(h.invoke(fn.saveClanBotKeyFn, data));
  }
  const listed = await h.invoke(fn.inspectClanBotKeyFn, {});
  assert.equal(listed.clan, null);
  await h.invoke(fn.saveClanBotKeyFn, { clanId, revision: 1 });
  assert.equal(h.state.config.revision, 2);
  await assert.rejects(h.invoke(fn.verifyClanBotFn, { playerId: "member-a", nonce, clanId }));
});

test("switching clan uses only its roster and delayed verification cannot issue an old clan ticket", async () => {
  const h = await configured();
  const nextId = "22222222-2222-4222-8222-222222222222";
  h.state.clans.push({ id: nextId, name: "New clan" });
  h.state.membersByClan = {
    [clanId]: [{ playerId: "member-a", status: "ACCEPTED" }],
    [nextId]: [{ playerId: "member-b", status: "ACCEPTED" }],
  };
  let release, entered;
  const waiting = new Promise((resolve) => {
    entered = resolve;
  });
  h.state.fetchHook = async (url) => {
    if (url.endsWith("/members/member-a")) {
      entered();
      await new Promise((resolve) => {
        release = resolve;
      });
    }
  };
  const oldVerification = h.verify("member-a", nonce);
  await waiting;
  await h.admin.updateKey(undefined, nextId, 1, "admin-b");
  release();
  assert.equal((await oldVerification).code, "SERVICE_UNAVAILABLE");
  h.state.fetchHook = undefined;
  assert.equal((await h.verify("member-a", nonce)).code, "NOT_MEMBER");
  assert.equal(JSON.parse((await h.verify("member-b", nonce)).ticket.payload).clanId, nextId);
});
