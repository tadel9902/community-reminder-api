import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { auditRoom, userId, otherId, input } from "./helpers/autoskip-audit-harness.mjs";

const base = "@/lib/autoskip/functions/";
const modules = [
  "autoskip-basic.functions",
  "autoskip-key.functions",
  "autoskip-setup.functions",
  "autoskip-members.functions",
  "autoskip-lifecycle.functions",
  "clan-logs.functions",
  "quest/quest-buy.functions",
  "quest/quest-queries.functions",
  "quest/quest-schedule.functions",
  "quest/quest-settings.functions",
  "quest/quest-shuffle.functions",
];

// Discover every protected server function; exercise its real middleware with parsed-scope input.
// Endpoint schema validation is bypassed ONLY in these middleware-isolation tests.
for (const module of modules) {
  const exports = auditRoom().h.load(base + module);
  for (const [name, fn] of Object.entries(exports).filter(([, v]) => v?.handle)) {
    test(`AUTH ${name}: anonymous and spoofed user rejected before handler`, async () => {
      const r = auditRoom(),
        target = r.h.load(base + module)[name];
      const scoped = { ...target, validate: undefined };
      r.state.authenticated = false;
      await assert.rejects(r.invoke(scoped, input), /401/);
      r.state.authenticated = true;
      await assert.rejects(r.invoke(scoped, { ...input, userId: otherId }), /403/);
      assert.equal(r.state.calls.length, 0);
    });
    test(`SCHEMA ${name}: invalid payload rejected`, async () => {
      const r = auditRoom();
      await assert.rejects(r.invoke(r.h.load(base + module)[name], { userId: "invalid" }));
      assert.equal(r.state.calls.length, 0);
    });
  }
}

test("key: activate, remove and reactivate preserves original expiry", async () => {
  const r = auditRoom(),
    api = r.h.load(base + "autoskip-key.functions");
  Object.assign(r.state.rows.autoskip_keys[0], { is_used: false, user_id: null, expires_at: null });
  const first = await r.invoke(api.activateAutoskipKey, { userId, keyCode: "ABC-DEF-GHI" });
  assert.equal(first.success, true);
  await r.invoke(api.removeActiveKey, { userId });
  const second = await r.invoke(api.activateAutoskipKey, { userId, keyCode: "ABC-DEF-GHI" });
  assert.equal(second.success, true);
  assert.equal(first.key.expiresAt, second.key.expiresAt);
  assert.equal(r.state.rows.clan_verifications[0].api_key, null);
});

test("Basic denies non-admins and limits each admin to their own clans", async () => {
  const r = auditRoom();
  const clanId = "1c2e2d8e-2563-44fb-a5f8-9ffae1c4b65c";
  const apiKey = "fixture-key";
  r.state.rows.autoskip_keys = [];
  r.state.rows.clan_verifications = [];
  r.mocks["@/lib/wov/server"].fetchBotAuthorizedClans = async () => [{ id: clanId, name: "Clan" }];
  const api = r.h.load(base + "autoskip-basic.functions");
  const payload = { userId, apiKey, clanId };
  for (const [fn, data] of [
    [api.findBasicClans, payload],
    [api.listBasicClans, payload],
    [api.getBasicTickLog, payload],
    [api.saveBasicClan, payload],
    [api.changeBasicClan, { ...payload, action: "disable" }],
  ]) {
    await assert.rejects(r.invoke(fn, data), /403 Forbidden: Admin required/);
  }
  assert.ok(r.state.calls.every(({ db }) => db === "user_roles"));

  r.state.rows.user_roles = [
    { user_id: userId, role: "admin" },
    { user_id: otherId, role: "admin" },
  ];
  assert.equal((await r.invoke(api.findBasicClans, payload))[0].id, clanId);
  await assert.rejects(
    r.invoke(api.saveBasicClan, { ...payload, clanId: otherId }),
    /không có quyền/,
  );
  assert.equal((await r.invoke(api.saveBasicClan, payload)).success, true);
  assert.equal(r.state.rows.autoskip_basic_clans[0].api_key, apiKey);
  assert.equal((await r.invoke(api.listBasicClans, { userId }))[0].api_key, undefined);

  r.state.userId = otherId;
  assert.equal((await r.invoke(api.listBasicClans, { userId: otherId })).length, 0);
  await assert.rejects(
    r.invoke(api.changeBasicClan, { userId: otherId, clanId, action: "remove" }),
  );
});

test("Basic log reports cron health and only returns Basic records for the admin's clans", async () => {
  const r = auditRoom();
  const ranAt = "2000-01-01T00:00:00Z";
  r.state.rows.user_roles = [{ user_id: userId, role: "admin" }];
  r.state.rows.autoskip_basic_clans = [
    { clan_id: "c", user_id: userId, clan_name: "My clan" },
    { clan_id: "other", user_id: otherId, clan_name: "Other clan" },
  ];
  r.state.rows.autoskip_tick_logs = [
    {
      ran_at: ranAt,
      results: [
        { clanId: "c", status: "NO_SETTINGS" },
        { clanId: "other", status: "BASIC_SKIPPED" },
        { clanId: "c", status: "BASIC_ERROR", error: "internal error detail" },
      ],
    },
  ];
  const api = r.h.load(base + "autoskip-basic.functions");
  const log = await r.invoke(api.getBasicTickLog, { userId });
  assert.equal(log.lastTickAt, ranAt);
  assert.equal(log.isStalled, true);
  assert.deepEqual(structuredClone(log.entries), [
    { ranAt, clanId: "c", clanName: "My clan", status: "BASIC_ERROR" },
  ]);
});
test("key: rejects other owner and expired reactivation", async () => {
  const r = auditRoom(),
    api = r.h.load(base + "autoskip-key.functions");
  r.state.rows.autoskip_keys[0].user_id = otherId;
  assert.equal(
    (await r.invoke(api.activateAutoskipKey, { userId, keyCode: "ABC-DEF-GHI" })).success,
    false,
  );
  Object.assign(r.state.rows.autoskip_keys[0], {
    is_used: false,
    user_id: null,
    original_activated_at: "2000-01-01T00:00:00Z",
    expires_at: "2000-02-01T00:00:00Z",
  });
  assert.equal(
    (await r.invoke(api.activateAutoskipKey, { userId, keyCode: "ABC-DEF-GHI" })).success,
    false,
  );
});
test("A04 remove key fails atomically on DB error", async () => {
  const r = auditRoom();
  r.state.fail = "autoskip_keys:update";
  assert.equal(
    (await r.invoke(r.h.load(base + "autoskip-key.functions").removeActiveKey, { userId })).success,
    false,
  );
  assert.equal(r.state.rows.autoskip_keys[0].is_used, true);
});
test("setup: inactive license denies validation and challenge", async () => {
  const r = auditRoom();
  r.state.rows.autoskip_keys = [];
  const api = r.h.load(base + "autoskip-setup.functions");
  assert.equal(
    (await r.invoke(api.validateBotApiKey, { userId, apiKey: "fake-key" })).success,
    false,
  );
  assert.equal(
    (await r.invoke(api.createLeaderChallenge, { ...input, leaderId: "a", apiKey: "fake-key" }))
      .success,
    false,
  );
  assert.equal(r.state.calls.filter((c) => c.wov).length, 0);
});
test("setup: expired challenge and wrong bio rejected", async () => {
  const r = auditRoom(),
    api = r.h.load(base + "autoskip-setup.functions");
  Object.assign(r.state.rows.clan_verifications[0], {
    verification_code: "challenge",
    verification_expires_at: "2000-01-01T00:00:00Z",
  });
  const payload = { ...input, leaderId: "a", apiKey: "fake-key" };
  assert.equal((await r.invoke(api.verifyLeaderChallenge, payload)).success, false);
  r.state.rows.clan_verifications[0].verification_expires_at = "2099-01-01T00:00:00Z";
  r.state.leader.personalMessage = "wrong";
  assert.equal((await r.invoke(api.verifyLeaderChallenge, payload)).success, false);
});
test("A05 unrelated player cannot verify arbitrary clan", async () => {
  const r = auditRoom(),
    api = r.h.load(base + "autoskip-setup.functions");
  const challenge = await r.invoke(api.createLeaderChallenge, {
    userId,
    clanId: "victim-clan",
    leaderId: "unrelated-player",
    apiKey: "fake-key",
  });
  assert.equal(challenge.success, false);
  const result = await r.invoke(api.verifyLeaderChallenge, {
    userId,
    clanId: "victim-clan",
    leaderId: "unrelated-player",
    apiKey: "arbitrary-key",
  });
  assert.equal(result.success, false);
  assert.equal(
    r.state.rows.clan_verifications.some((v) => v.clan_id === "victim-clan"),
    false,
  );
});
test("setup binds credential, rejects replay, and verifies real leader", async () => {
  const r = auditRoom(),
    api = r.h.load(base + "autoskip-setup.functions");
  const payload = { ...input, leaderId: "a", apiKey: "fake-key" };
  const challenge = await r.invoke(api.createLeaderChallenge, payload);
  assert.equal(challenge.success, true);
  r.state.leader.personalMessage = challenge.verificationCode;
  assert.equal(
    (await r.invoke(api.verifyLeaderChallenge, { ...payload, apiKey: "other-key" })).success,
    false,
  );
  assert.equal((await r.invoke(api.verifyLeaderChallenge, payload)).success, true);
  assert.equal((await r.invoke(api.verifyLeaderChallenge, payload)).success, false);
});

for (const operation of ["upsert", "update"]) {
  test(`A06 setup refuses verification ${operation} DB failure`, async () => {
    const r = auditRoom(),
      api = r.h.load(base + "autoskip-setup.functions");
    r.state.fail = `clan_verifications:${operation}`;
    Object.assign(r.state.rows.clan_verifications[0], {
      verified: false,
      verification_code: "challenge",
      verification_expires_at: "2099-01-01T00:00:00Z",
    });
    const fn = operation === "upsert" ? api.createLeaderChallenge : api.verifyLeaderChallenge;
    const result = await r.invoke(fn, { ...input, leaderId: "a", apiKey: "fake-key" });
    assert.equal(result.success, false);
    assert.equal(r.state.rows.clan_verifications[0].verified, false);
  });
}
test("queries/members/lifecycle: valid reads return expected data", async () => {
  const r = auditRoom();
  const queries = r.h.load(base + "quest/quest-queries.functions");
  assert.equal((await r.invoke(queries.getClanQuestsData, input)).quests[0].cost, 2400);
  assert.equal((await r.invoke(queries.getClanMembers, input))[0].name, "Alice");
  assert.equal((await r.invoke(queries.getQuestVotes, input)).votes.q[0], "a");
  assert.equal((await r.invoke(queries.getQuestVotersMap, input)).q[0].name, "Alice");
  const overview = await r.invoke(
    r.h.load(base + "autoskip-members.functions").getClanMembersOverview,
    input,
  );
  assert.equal(overview.members[0].gold, 1000);
  const xp = await r.invoke(
    r.h.load(base + "autoskip-members.functions").captureXpSnapshotNow,
    input,
  );
  assert.equal(xp.success, true);
  const lifecycle = r.h.load(base + "autoskip-lifecycle.functions");
  assert.equal((await r.invoke(lifecycle.getXpSnapshotOverview, input)).memberCount, 1);
});
test("A07 queries propagate upstream 503 instead of empty success", async () => {
  const r = auditRoom();
  r.state.httpStatus = 503;
  const api = r.h.load(base + "quest/quest-queries.functions");
  for (const fn of [api.getClanQuestsData, api.getClanMembers, api.getQuestVotes])
    await assert.rejects(r.invoke(fn, input));
});

test("clan scope rejects unowned clan across read and write APIs", async () => {
  const r = auditRoom();
  r.state.rows.clan_verifications = [];
  const api = r.h.load(base + "quest/quest-queries.functions");
  await assert.rejects(r.invoke(api.getClanQuestsData, input));
  await assert.rejects(
    r.invoke(r.h.load(base + "quest/quest-shuffle.functions").triggerShuffleQuests, input),
    /403/,
  );
  assert.equal(
    await r.invoke(r.h.load(base + "autoskip-members.functions").getClanMembersOverview, input),
    null,
  );
  assert.equal(r.state.calls.filter((c) => c.url).length, 0);
});
test("shuffle success and HTTP error are distinguished", async () => {
  const r = auditRoom(),
    api = r.h.load(base + "quest/quest-shuffle.functions");
  assert.equal((await r.invoke(api.triggerShuffleQuests, input)).success, true);
  r.state.httpStatus = 403;
  assert.equal((await r.invoke(api.triggerShuffleQuests, input)).success, false);
});
test("A08 cleanup reports failed deletion", async () => {
  const r = auditRoom();
  r.state.fail = "clan_bet_logs:delete";
  r.state.rows.clan_bet_logs = [{ clan_id: "c", created_at: "2000-01-01T00:00:00Z" }];
  const result = await r.invoke(r.h.load(base + "clan-logs.functions").cleanupClanLogs, input);
  assert.equal(result.success, false);
  assert.equal(r.state.rows.clan_bet_logs.length, 1);
});
test("inventory includes every protected function module", () => {
  const files = fs
    .readdirSync("src/lib/autoskip/functions", { recursive: true })
    .filter((f) => f.endsWith(".functions.ts") && !f.includes("demo-quest"));
  assert.equal(files.length, modules.length);
});
