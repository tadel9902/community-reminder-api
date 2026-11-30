import { auditRoom } from "./helpers/autoskip-audit-harness.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { questHarness, core } from "./helpers/quest-harness.mjs";
import { ledgerHarness, fullSettings } from "./helpers/quest-ledger-harness.mjs";

// Run production HTTP adapter against in-memory HTTP responses. No sockets or secrets.
function room(reply = () => Response.json({}), mocks = {}) {
  const calls = [],
    delays = [];
  const h = questHarness(mocks, {
    AbortSignal,
    setInterval: () => 0,
    clearInterval() {},
    fetch: async (url, options) => {
      calls.push({ url, ...options });
      return reply(calls.at(-1), calls.length);
    },
    setTimeout: (fn, ms) => {
      delays.push(ms);
      fn();
      return 0;
    },
  });
  return { api: h.load(core), h, calls, delays };
}

const routes = [
  ["getClanInfo", ["c", "test-key"], "GET", "clans/c"],
  ["getAvailableQuests", ["c", "test-key"], "GET", "clans/c/quests/available"],
  ["getActiveQuest", ["c", "test-key"], "GET", "clans/c/quests/active"],
  ["claimQuest", ["c", "q", "test-key"], "POST", "clans/c/quests/claim", { questId: "q" }],
  [
    "skipActiveQuestWaitingTime",
    ["c", "test-key"],
    "POST",
    "clans/c/quests/active/skipWaitingTime",
  ],
  ["shuffleQuests", ["c", "test-key"], "POST", "clans/c/quests/available/shuffle"],
  ["getClanMembers", ["c", "test-key"], "GET", "clans/c/members"],
  [
    "updateMemberFlair",
    ["c", "a", "900🪙", "test-key"],
    "PUT",
    "clans/c/members/a/flair",
    { flair: "900🪙" },
  ],
  [
    "setParticipateInQuests",
    ["c", "a", true, "test-key"],
    "PUT",
    "clans/c/members/a/participateInQuests",
    { participateInQuests: true },
  ],
  ["sendClanChatMessage", ["c", "hello", "test-key"], "POST", "clans/c/chat", { message: "hello" }],
  ["getClanChatMessages", ["c", "test-key"], "GET", "clans/c/chat"],
  ["getClanLedger", ["c", "test-key"], "GET", "clans/c/ledger"],
  ["getQuestVotes", ["c", "test-key"], "GET", "clans/c/quests/votes"],
  ["getQuestHistory", ["c", "test-key"], "GET", "clans/c/quests/history"],
  ["getDetailedMembers", ["c", "test-key"], "GET", "clans/c/members/detailed"],
];
for (const [name, args, method, path, body] of routes) {
  test(`HTTP contract: ${name}`, async () => {
    const r = room(() => new Response(null, { status: 204 }));
    await r.api[name](...args);
    assert.equal(r.calls.length, 1);
    assert.equal(r.calls[0].url, `https://api.wolvesville.com/${path}`);
    assert.equal(r.calls[0].method ?? "GET", method);
    assert.equal(r.calls[0].headers.Authorization, "Bot test-key");
    assert.deepEqual(r.calls[0].body ? JSON.parse(r.calls[0].body) : undefined, body);
    assert.ok(r.calls[0].signal instanceof AbortSignal);
  });
}
for (const status of [400, 401, 403, 408, 429, 500, 503]) {
  test(`active HTTP ${status} is not mistaken for idle`, async () => {
    const r = room(() => new Response("fault", { status }));
    await assert.rejects(r.api.getActiveQuest("c", "key"), (e) => e.status === status);
    assert.equal(r.calls.length, status === 429 ? 3 : 1);
  });
}
test("404 means no active quest", async () => {
  const r = room(() => new Response(null, { status: 404 }));
  assert.equal(Object.keys(await r.api.getActiveQuest("c", "key")).length, 0);
});
test("429 retries recover after 1200 and 2400 milliseconds", async () => {
  const r = room((_, n) => (n < 3 ? new Response(null, { status: 429 }) : Response.json([])));
  await r.api.getClanMembers("c", "key");
  assert.deepEqual(r.delays, [1200, 2400]);
});
test("network failure and malformed JSON propagate", async () => {
  const r = room(() => {
    throw new TypeError("fetch failed");
  });
  await assert.rejects(r.api.getClanMembers("c", "key"), /fetch failed/);
  const bad = room(() => new Response("{", { headers: { "content-type": "application/json" } }));
  await assert.rejects(bad.api.getClanMembers("c", "key"));
});
test("fresh member read bypasses cache", async () => {
  const r = room((_, n) => Response.json([{ revision: n }]));
  await r.api.getClanMembers("c", "key");
  await r.api.getClanMembers("c", "key");
  assert.equal(r.calls.length, 1);
  assert.equal((await r.api.getClanMembers("c", "key", true))[0].revision, 2);
});
test("late GET response cannot repopulate cache after a mutation", async () => {
  let release, entered;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const started = new Promise((resolve) => {
    entered = resolve;
  });
  const r = room(async (call, n) => {
    if (n === 1) {
      entered();
      return gate;
    }
    return Response.json(call.method === "PUT" ? {} : [{ revision: n }]);
  });
  const old = r.api.getClanMembers("c", "key");
  await started;
  await r.api.updateMemberFlair("c", "a", "900", "key");
  release(Response.json([{ revision: 1 }]));
  await old;
  assert.equal((await r.api.getClanMembers("c", "key"))[0].revision, 3);
});
test("uncertain mutation invalidates old reads even when response fails", async () => {
  const r = room((call, n) =>
    call.method === "PUT" ? new Response(null, { status: 500 }) : Response.json([{ revision: n }]),
  );
  await r.api.getClanMembers("c", "key");
  await assert.rejects(r.api.updateMemberFlair("c", "a", "900", "key"));
  assert.equal((await r.api.getClanMembers("c", "key"))[0].revision, 3);
});
test("A03 distinct credentials never share cached reads", async () => {
  const r = room((_, n) => Response.json({ revision: n }));
  await r.api.getClanInfo("c", "first-12345678");
  const second = await r.api.getClanInfo("c", "second-12345678");
  assert.equal(second.revision, 2);
  assert.equal(r.calls.length, 2);
});
test("A02 consecutive ticks fetch fresh active state after skip", async () => {
  let finished = true;
  const r = room((call) => {
    if (call.method === "POST") {
      finished = false;
      return Response.json({});
    }
    return Response.json({ quest: { id: "q" }, tierFinished: finished });
  });
  const skipper = r.h.load("@/lib/autoskip/engine/quest/tier-skipper.server");
  await skipper.handleAutoSkipTier("c", "key", { autoSkip: true });
  await skipper.handleAutoSkipTier("c", "key", { autoSkip: true });
  assert.equal(r.calls.filter((c) => c.method === "POST").length, 1);
  assert.equal(r.calls.filter((c) => !c.method).length, 2);
});
test("disabled autoskip makes no HTTP calls", async () => {
  const r = room();
  const skipper = r.h.load("@/lib/autoskip/engine/quest/tier-skipper.server");
  assert.equal(await skipper.handleAutoSkipTier("c", "key", { autoSkip: false }), false);
  assert.equal(r.calls.length, 0);
});

test("real worker + HTTP: donate, welcome, links, XP and persisted cursors across two ticks", async () => {
  const db = ledgerHarness().db;
  const now = new Date().toISOString();
  let flair = "1000🪙";
  const r = room(
    (call) => {
      const path = new URL(call.url).pathname;
      if (path.endsWith("/flair")) {
        flair = JSON.parse(call.body).flair;
        return Response.json({});
      }
      if (call.method === "POST") return Response.json({});
      if (path === "/clans/c") return Response.json({ leaderId: "a" });
      if (path.endsWith("/quests/active")) return new Response(null, { status: 404 });
      if (path.endsWith("/members") || path.endsWith("/members/detailed"))
        return Response.json([
          { playerId: "a", username: "Alice", flair, xp: 100, xpDurations: { week: 200 } },
        ]);
      if (path.endsWith("/ledger"))
        return Response.json([
          { type: "DONATE", playerId: "a", playerUsername: "Alice", gold: 50, creationTime: now },
          { type: "JOIN", playerUsername: "Bob", creationTime: now },
        ]);
      if (path.endsWith("/chat"))
        return Response.json([{ msg: ".links", playerUsername: "Alice", date: now }]);
      throw new Error(`Unexpected simulated route: ${path}`);
    },
    {
      "@/integrations/supabase/client.server": { supabaseAdmin: db },
      "@/lib/autoskip/engine/core/quest-ledger-db.server": { questLedgerDb: db },
    },
  );
  await db.from("clan_bot_settings").insert({
    clan_id: "c",
    auto_skip: true,
    auto_flair: true,
    notification_config: {
      donate: { enabled: true, message: "Thanks {PlayerName} {Amount}" },
      welcome: { enabled: true, message: "Welcome {PlayerName}" },
    },
    command_config: { links: { enabled: true, items: [{ active: true, content: "Test link" }] } },
  });
  const worker = r.h.load("@/lib/autoskip/engine/core/autoskip-orchestrator.server");
  const clan = { clan_id: "c", api_key: "key", user_id: "u", leader_id: "a" };
  const first = await worker.executeClanTick(clan, fullSettings());
  assert.equal(first.success, true, first.error);
  assert.equal(first.donationsHandled, 1);
  assert.equal(
    r.h.load("@/lib/autoskip/engine/economy/flair-parser.server").parseBalance(flair).gold,
    1050,
  );
  assert.equal(r.calls.filter((c) => c.method === "POST").length, 3);
  const second = await worker.executeClanTick(clan, fullSettings());
  assert.equal(second.success, true, second.error);
  assert.equal(second.donationsHandled, 0);
  assert.equal(r.calls.filter((c) => c.method === "POST").length, 3);
  const snapshots = await db.from("clan_xp_snapshots").select();
  assert.equal(snapshots.data[0].xp_week, 100);
  const states = await db.from("clan_quest_state").select();
  assert.equal(states.data[0].donate_cursor_at, now);
  assert.equal(states.data[0].welcome_cursor_at, now);
  assert.equal(states.data[0].chat_cursor_at, now);
});

test("A01 failed donate remains recoverable in journal", async () => {
  const r = auditRoom();
  r.state.ledger = [
    {
      id: "donation",
      type: "DONATE",
      playerId: "a",
      gold: 50,
      creationTime: new Date().toISOString(),
    },
  ];
  r.state.httpHook = (c) => (c.method === "PUT" ? new Response(null, { status: 500 }) : undefined);
  const scanner = r.h.load("@/lib/autoskip/engine/economy/donate-scanner.server");
  const settings = { autoFlair: true, notificationConfig: {} };
  await assert.rejects(
    scanner.processClanDonations("c", "key", settings, "2000-01-01T00:00:00Z", "lease"),
  );
  assert.equal(r.state.rows.clan_economy_events[0].status, "applying");
  r.state.httpHook = null;
  await scanner.processClanDonations("c", "key", settings, "2000-01-01T00:00:00Z", "lease");
  assert.equal(r.state.rows.clan_economy_events[0].status, "applied");
  assert.equal(
    r.h
      .load("@/lib/autoskip/engine/economy/flair-parser.server")
      .parseBalance(r.state.members[0].flair).gold,
    1050,
  );
});
