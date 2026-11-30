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
test("admin key check returns a live roster without credentials or member expiry", async () => {
  const h = await configured();
  const status = await h.admin.configStatus();
  assert.equal(status.members[0].playerId, "member-a");
  assert.equal(status.configured, true);
  assert.ok(!JSON.stringify(status).includes("secret-bot-key"));
  assert.ok(!JSON.stringify(status).includes("encrypted_key"));
  assert.ok(!JSON.stringify(status).includes("expires_at"));
  assert.notEqual(h.state.config.encrypted_key, "secret-bot-key");
});
test("AES-GCM roundtrip and corruption, wrong secret and malformed envelope fail closed", async () => {
  const h = harness(),
    c = h.load("@/lib/clan-bot/clan-bot.crypto.server");
  const value = await c.encryptApiKey("Bot secret");
  assert.equal(await c.decryptApiKey(value), "Bot secret");
  const parts = value.split(".");
  parts[2] = Buffer.alloc(30).toString("base64");
  await assert.rejects(c.decryptApiKey(parts.join(".")));
  await assert.rejects(c.decryptApiKey("v1.bad"));
  h.env.XXXIBGDRGN_KEY_ENCRYPTION_SECRET = crypto.randomBytes(32).toString("base64");
  await assert.rejects(c.decryptApiKey(value));
});
test("members receive isolated 24-hour tickets; nonmembers receive an explicit denial", async () => {
  const h = await configured();
  const result = await h.verify("member-a", nonce);
  assert.equal(result.valid, true);
  const claims = JSON.parse(result.ticket.payload);
  assert.equal(claims.aud, "xxxibgdrgn");
  assert.equal(claims.kid, "xxxibgdrgn-v2");
  assert.equal(claims.clanId, clanId);
  assert.equal(claims.nonce, nonce);
  assert.equal(claims.expiresAt - claims.issuedAt, 86400000);
  assert.ok(
    crypto.verify(
      "sha256",
      Buffer.from(result.ticket.payload),
      { key: h.keys.publicKey, dsaEncoding: "ieee-p1363" },
      Buffer.from(result.ticket.signature, "base64"),
    ),
  );
  assert.equal((await h.verify("outsider", nonce)).code, "NOT_MEMBER");
});
test("empty roster is a denial; upstream errors and malformed data are service failures", async () => {
  for (const status of [0, 401, 403, 429, 500]) {
    const h = await configured();
    h.state.upstreamStatus = status;
    assert.equal((await h.verify("member-a", nonce)).code, "SERVICE_UNAVAILABLE");
  }
  const bad = await configured();
  bad.state.malformed = true;
  assert.equal((await bad.verify("member-a", nonce)).code, "SERVICE_UNAVAILABLE");
  const empty = await configured();
  empty.state.members = [];
  assert.equal((await empty.verify("member-a", nonce)).code, "NOT_MEMBER");
});
test("bad replacements preserve the old key; valid replacement pins clan ID even after rename", async () => {
  const h = await configured(),
    old = { ...h.state.config };
  h.state.upstreamStatus = 403;
  await assert.rejects(h.admin.updateKey("invalid-replacement", clanId, 1, "admin-a"));
  assert.deepEqual(h.state.config, old);
  h.state.upstreamStatus = 200;
  h.state.clans[0].name = "New clan name";
  await h.admin.updateKey("replacement-key", clanId, 1, "admin-a");
  assert.equal(h.state.config.clan_id, clanId);
  assert.equal(h.state.config.revision, 2);
  assert.equal((await h.verify("member-a", nonce)).valid, true);
  assert.ok(
    h.state.calls.some((call) => call.init?.headers.Authorization === "Bot replacement-key"),
  );
  await assert.rejects(
    h.admin.updateKey("third-key", "22222222-2222-4222-8222-222222222222", 2, "admin-a"),
  );
});
test("missing configuration, disabled bot, quota and database failure are distinct", async () => {
  const h = await configured();
  await h.admin.toggleConfig(false, 1, "admin-a");
  assert.equal((await h.verify("member-a", nonce)).code, "DISABLED");
  await assert.rejects(h.admin.toggleConfig(true, 1, "admin-a"));
  h.state.config = null;
  assert.equal((await h.verify("member-a", nonce)).code, "NOT_CONFIGURED");
  h.state.quota = false;
  assert.equal((await h.verify("member-a", nonce)).code, "RATE_LIMITED");
  h.state.dbError = true;
  assert.equal((await h.verify("member-a", nonce)).code, "SERVICE_UNAVAILABLE");
});
test("verification reads only the requested member; CRM roster coalesces and rotates independently", async () => {
  const h = await configured();
  const before = h.state.calls.filter((call) => call.url?.endsWith("/members")).length;
  const results = await Promise.all(Array.from({ length: 8 }, () => h.verify("member-a", nonce)));
  assert.ok(results.every((result) => result.valid));
  assert.equal(h.state.calls.filter((call) => call.url?.endsWith("/members")).length, before);
  assert.equal(h.state.calls.filter((call) => call.url?.endsWith("/members/member-a")).length, 8);
  await Promise.all(Array.from({ length: 8 }, () => h.admin.configStatus()));
  assert.equal(h.state.calls.filter((call) => call.url?.endsWith("/members")).length - before, 1);
  h.state.members = [{ playerId: "member-a", username: "Renamed", status: "ACCEPTED" }];
  await h.admin.updateKey("new-key", clanId, 1, "admin-a");
  assert.equal((await h.admin.configStatus()).members[0].username, "Renamed");
});
test("all admin operations reject anonymous and non-admin requests; public RPC shares quota", async () => {
  const h = harness(),
    fn = h.load("@/lib/clan-bot/clan-bot.functions");
  for (const [name, data] of [
    ["fetchClanBotStatusFn", undefined],
    ["inspectClanBotKeyFn", { apiKey: "secret" }],
    ["saveClanBotKeyFn", { apiKey: "secret", clanId, revision: 0 }],
    ["toggleClanBotFn", { enabled: true, revision: 1 }],
  ]) {
    h.state.token = false;
    await assert.rejects(h.invoke(fn[name], data), /401/);
    h.state.token = true;
    h.state.admin = false;
    await assert.rejects(h.invoke(fn[name], data), /403/);
  }
  h.state.token = false;
  assert.equal(
    (await h.invoke(fn.verifyClanBotFn, { playerId: "member-a", nonce })).code,
    "NOT_CONFIGURED",
  );
  assert.ok(h.state.calls.some((call) => call.quota?.bucket_key === "player:member-a"));
  await assert.rejects(
    h.invoke(fn.verifyClanBotFn, { playerId: "member-a", nonce, apiKey: "bad" }),
  );
});
test("IP quota uses Cloudflare context, never an arbitrary forwarded header", async () => {
  const h = harness(),
    fn = h.load("@/lib/clan-bot/clan-bot.functions");
  h.state.ip = "127.0.0.9";
  await h.invoke(fn.verifyClanBotFn, { playerId: "member-a", nonce });
  assert.equal(h.state.calls.filter((call) => call.quota).length, 1);
  h.state.cf = true;
  await h.invoke(fn.verifyClanBotFn, { playerId: "member-a", nonce });
  assert.equal(h.state.calls.filter((call) => call.quota).length, 3);
});

test("member departure is immediate despite a cached CRM roster; config changes cannot sign a stale result", async () => {
  const h = await configured();
  await h.admin.configStatus();
  assert.equal((await h.verify("member-a", nonce)).valid, true);
  h.state.members = [];
  assert.equal((await h.verify("member-a", nonce)).code, "NOT_MEMBER");
  for (const disable of [true, false]) {
    const next = await configured();
    next.state.fetchHook = async (url) => {
      if (url.endsWith("/members/member-a"))
        next.state.config = {
          ...next.state.config,
          enabled: !disable,
          revision: next.state.config.revision + 1,
        };
    };
    assert.equal(
      (await next.verify("member-a", nonce)).code,
      disable ? "DISABLED" : "SERVICE_UNAVAILABLE",
    );
  }
});

test("missing member bodies, pending membership and upstream failures are handled separately", async () => {
  for (const status of [204, 404]) {
    const h = await configured();
    h.state.upstreamStatus = status;
    assert.equal((await h.verify("member-a", nonce)).code, "NOT_MEMBER");
  }
  for (const status of ["INVITED", "JOIN_REQUESTED"]) {
    const h = await configured();
    h.state.members[0].status = status;
    assert.equal((await h.verify("member-a", nonce)).code, "NOT_MEMBER");
  }
  for (const payload of [
    { playerId: "someone-else", status: "ACCEPTED" },
    { playerId: "member-a" },
  ]) {
    const h = await configured();
    h.state.memberResponse = payload;
    assert.equal((await h.verify("member-a", nonce)).code, "SERVICE_UNAVAILABLE");
  }
});

test("CRM roster failure does not affect verification of a single member", async () => {
  const h = await configured();
  h.state.fetchHook = async (url) => {
    if (url.endsWith("/members")) throw new Error("Roster unavailable");
  };
  assert.equal((await h.admin.configStatus()).members.length, 0);
  assert.ok((await h.admin.configStatus()).memberError);
  assert.equal((await h.verify("member-a", nonce)).valid, true);
  assert.equal((await h.verify("outsider", nonce)).code, "NOT_MEMBER");
});
