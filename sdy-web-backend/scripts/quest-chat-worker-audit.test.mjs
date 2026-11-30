import test from "node:test";
import assert from "node:assert/strict";
import { auditRoom, userId } from "./helpers/autoskip-audit-harness.mjs";
import { questHarness, state as questState } from "./helpers/quest-harness.mjs";
import { fullSettings } from "./helpers/quest-ledger-harness.mjs";
const commands = "@/lib/autoskip/engine/chat/command-handler.server";
const workerPath = "@/lib/autoskip/engine/core/autoskip-system-tick.server";

async function chat(r, message, config, leaderId = "leader") {
  r.state.chat = [{ msg: message, playerUsername: "Alice", date: new Date().toISOString() }];
  const s = fullSettings();
  s.voteConfig.shuffleOnFail = false;
  s.commandConfig = config;
  return r.h
    .load(commands)
    .processChatCommands("c", "fake-key", s, questState(), leaderId, "2000-01-01T00:00:00Z");
}
const sent = (r) =>
  r.state.calls
    .filter((c) => c.url?.endsWith("/chat") && c.method === "POST")
    .map((c) => JSON.parse(c.body).message);

test("chat .check returns balance and substitutes template", async () => {
  const r = auditRoom();
  await chat(r, ".check", { check: { enabled: true, template: "{PlayerName}: {Gold}" } });
  assert.match(sent(r)[0], /Alice/);
  assert.match(sent(r)[0], /1[.,]?000/);
});
test("A09 !me uses sender identity", async () => {
  const r = auditRoom();
  await chat(r, "!me", { check: { enabled: true } });
  assert.match(sent(r)[0], /Alice/);
  assert.doesNotMatch(sent(r)[0], /Không tìm thấy/);
});
test("chat .warning includes general, XP and quest warnings; exempts leader", async () => {
  const r = auditRoom();
  r.state.rows.clan_xp_snapshots = [
    { clan_id: "c", player_id: "a", username: "Alice", xp_week: 10 },
  ];
  await chat(r, ".warning", {
    warning: {
      enabled: true,
      generalItems: [{ active: true, content: "rule" }],
      xp: { enabled: true, amount: 100 },
      quest: { enabled: true, amount: 2 },
    },
  });
  assert.equal(sent(r).length, 4);
  assert.match(sent(r).join(" "), /Alice/);
});
test("chat .bet validates amount and logs a completed flair mutation", async () => {
  const r = auditRoom();
  await chat(r, ".bet 10", { bet: { enabled: true, maxAmount: 20 } });
  assert.equal(r.state.calls.filter((c) => c.method === "PUT").length, 1);
  assert.equal(r.state.rows.clan_bet_logs.length, 1);
  assert.ok(
    [990, 1010].includes(
      r.h
        .load("@/lib/autoskip/engine/economy/flair-parser.server")
        .parseBalance(r.state.members[0].flair).gold,
    ),
  );
  const invalid = auditRoom();
  await chat(invalid, ".bet 21", { bet: { enabled: true, maxAmount: 20 } });
  assert.equal(invalid.state.calls.filter((c) => c.method === "PUT").length, 0);
});
test("A10 failed bet write sends no success and preserves journal outcome", async () => {
  const r = auditRoom();
  r.state.httpHook = (c) => (c.method === "PUT" ? new Response(null, { status: 500 }) : undefined);
  await assert.rejects(chat(r, ".bet 10", { bet: { enabled: true, maxAmount: 20 } }));
  assert.equal(sent(r).length, 0);
  assert.equal(r.state.members[0].flair, "1000🪙");
  const event = r.state.rows.clan_economy_events[0];
  const delta = event.gold;
  r.state.httpHook = null;
  await r.h
    .load("@/lib/autoskip/engine/economy/event-journal.server")
    .recoverEconomyEvents("c", "key", "lease");
  assert.equal(r.state.rows.clan_economy_events[0].gold, delta);
  assert.equal(r.state.rows.clan_bet_logs.length, 1);
  assert.equal(sent(r).length, 1);
});

test("chat .open quest unauthorized sender cannot claim", async () => {
  const r = auditRoom();
  await chat(r, ".open quest 1", { openQuest: { enabled: true } });
  assert.match(sent(r)[0], /Chỉ trưởng/);
  assert.equal(r.state.calls.filter((c) => c.url?.endsWith("/claim")).length, 0);
});
test("chat .open quest leader with invalid number receives syntax", async () => {
  const r = auditRoom();
  await chat(r, ".open quest 0", { openQuest: { enabled: true } }, "a");
  assert.match(sent(r)[0], /Cú pháp/);
});
test("chat .open quest authorized leader opens once through journal and HTTP", async () => {
  const r = auditRoom();
  r.state.httpHook = (c) => {
    if (c.url.endsWith("/quests/claim")) {
      r.state.active = { quest: { id: "q" }, participants: [{ playerId: "a" }] };
      return Response.json({});
    }
  };
  const result = await chat(r, ".open quest 1", { openQuest: { enabled: true } }, "a");
  assert.equal(result.sendErrors.length, 0);
  assert.equal(r.state.calls.filter((c) => c.url?.endsWith("/claim")).length, 1);
  assert.equal(r.state.rows.clan_quest_runs[0].stage, "running");
});
test("chat caps each player to three commands per tick", async () => {
  const r = auditRoom();
  r.state.chat = Array.from({ length: 5 }, (_, i) => ({
    msg: ".links",
    playerUsername: "Alice",
    date: new Date(Date.now() + i).toISOString(),
  }));
  const s = fullSettings();
  s.commandConfig = { links: { enabled: true, items: [{ active: true, content: "link" }] } };
  await r.h
    .load(commands)
    .processChatCommands("c", "key", s, questState(), null, "2000-01-01T00:00:00Z");
  assert.equal(sent(r).length, 3);
});
test("A11 refused welcome remains pending and retries once", async () => {
  const r = auditRoom();
  r.state.ledger = [
    { id: "join", type: "JOIN", playerUsername: "Bob", creationTime: new Date().toISOString() },
  ];
  r.state.httpHook = (c) => (c.method === "POST" ? new Response(null, { status: 429 }) : undefined);
  const s = fullSettings();
  s.notificationConfig = { welcome: { enabled: true, message: "Welcome {PlayerName}" } };
  const api = r.h.load("@/lib/autoskip/engine/chat/welcome-scanner.server");
  const failed = await api.processClanWelcome("c", "key", s, "2000-01-01T00:00:00Z", "lease");
  assert.equal(failed.sendErrors.length, 1);
  assert.equal(r.state.rows.clan_economy_events[0].delivery, "pending");
  r.state.httpHook = null;
  r.state.rows.clan_economy_events[0].retry_after = null;
  const next = await api.processClanWelcome("c", "key", s, "2000-01-01T00:00:00Z", "lease");
  await api.processClanWelcome("c", "key", s, next.newCheckTime, "lease");
  assert.equal(sent(r).length, 4);
  assert.equal(r.state.rows.clan_economy_events[0].delivery, "sent");
});

test("worker active finite license runs and logs one clan", async () => {
  const r = auditRoom();
  const result = await r.h.load(workerPath).runAutoskipTick();
  assert.equal(result.totalClans, 1);
  assert.equal(result.results[0].success, true, result.results[0].error);
  assert.equal(r.state.rows.autoskip_tick_logs.length, 1);
});

test("Basic needs no Premium license and only skips a finished tier for an enabled clan", async () => {
  const r = auditRoom();
  r.state.rows.autoskip_keys = [];
  r.state.rows.clan_verifications = [];
  r.state.rows.user_roles = [{ user_id: userId, role: "admin" }];
  r.state.rows.autoskip_basic_clans = [
    { clan_id: "c", user_id: userId, enabled: true, api_key: "fixture-key" },
    { clan_id: "disabled", user_id: userId, enabled: false, api_key: "fixture-key" },
    { clan_id: "non-admin", user_id: "regular-user", enabled: true, api_key: "fixture-key" },
  ];
  const worker = r.h.load(workerPath);
  r.state.active = { quest: { id: "q" }, tierFinished: false };
  assert.equal((await worker.runAutoskipTick()).results[0].status, "BASIC_WAITING");
  assert.equal(r.state.calls.filter((c) => c.method === "POST").length, 0);

  r.state.active.tierFinished = true;
  const result = await worker.runAutoskipTick();
  assert.equal(result.totalClans, 1);
  assert.equal(result.results[0].status, "BASIC_SKIPPED");
  const writes = r.state.calls.filter((c) => c.method === "POST");
  assert.equal(writes.length, 1);
  assert.match(writes[0].url, /\/clans\/c\/quests\/active\/skipWaitingTime$/);
  assert.ok(r.state.calls.every(({ url }) => !url || url.includes("/clans/c/")));

  r.state.rows.user_roles = [];
  assert.equal((await worker.runAutoskipTick()).totalClans, 0);
});

test("worker uses Premium when the same clan also has Basic enabled", async () => {
  const r = auditRoom();
  r.state.rows.autoskip_basic_clans = [{ clan_id: "c", enabled: true, api_key: "fixture-key" }];
  const result = await r.h.load(workerPath).runAutoskipTick();
  assert.equal(result.totalClans, 1);
  assert.doesNotMatch(result.results[0].status ?? "", /^BASIC_/);
});

test("worker expired license does not call game", async () => {
  const r = auditRoom();
  r.state.rows.autoskip_keys[0].expires_at = "2000-01-01T00:00:00Z";
  assert.equal((await r.h.load(workerPath).runAutoskipTick()).totalClans, 0);
  assert.equal(r.state.calls.filter((c) => c.url).length, 0);
});
test("A12 permanent license runs in cron", async () => {
  const r = auditRoom();
  Object.assign(r.state.rows.autoskip_keys[0], { duration: "Vĩnh Viễn", expires_at: null });
  assert.equal(
    await r.h.load("@/lib/autoskip/guards/active-key-guard.server").hasValidActiveKey(userId),
    true,
  );
  assert.equal((await r.h.load(workerPath).runAutoskipTick()).totalClans, 1);
});
test("A13 key query failure fails tick instead of recording zero-clan success", async () => {
  const r = auditRoom();
  r.state.fail = "autoskip_keys:select";
  await assert.rejects(r.h.load(workerPath).runAutoskipTick());
  assert.equal((r.state.rows.autoskip_tick_logs ?? []).length, 0);
});

test("worker disabled bot without commands performs only XP snapshot", async () => {
  const r = auditRoom();
  r.state.rows.clan_bot_settings[0].auto_skip = false;
  const result = await r.h.load(workerPath).runAutoskipTick();
  assert.equal(result.results[0].status, "AUTOSKIP_DISABLED");
  assert.equal(r.state.calls.filter((c) => ["POST", "PUT"].includes(c.method)).length, 0);
});
test("worker disabled bot with links uses CHAT_ONLY", async () => {
  const r = auditRoom();
  Object.assign(r.state.rows.clan_bot_settings[0], {
    auto_skip: false,
    command_config: { links: { enabled: true, items: [{ active: true, content: "link" }] } },
  });
  r.state.chat = [{ msg: ".links", playerUsername: "Alice", date: new Date().toISOString() }];
  const result = await r.h.load(workerPath).runAutoskipTick();
  assert.equal(result.results[0].status, "CHAT_ONLY");
  assert.equal(sent(r).length, 1);
});
test("A14 worker reports failed XP snapshot", async () => {
  const r = auditRoom();
  r.state.fail = "clan_xp_snapshots:upsert";
  const result = await r.h.load(workerPath).runAutoskipTick();
  assert.equal(result.results[0].success, false);
  assert.equal(r.state.rows.clan_xp_snapshots?.length ?? 0, 0);
});
test("A15 donate is credited once after state save fails and tick retries", async () => {
  const r = auditRoom();
  r.state.rows.clan_bot_settings[0].auto_flair = true;
  r.state.ledger = [
    {
      id: "donation-1",
      type: "DONATE",
      playerId: "a",
      gold: 50,
      creationTime: new Date().toISOString(),
    },
  ];
  r.state.fail = "clan_quest_state:update";
  const worker = r.h.load(workerPath);
  const first = await worker.runAutoskipTick();
  assert.equal(first.results[0].success, false);
  r.state.fail = null;
  const second = await worker.runAutoskipTick();
  assert.equal(second.results[0].success, true);
  const balance = r.h
    .load("@/lib/autoskip/engine/economy/flair-parser.server")
    .parseBalance(r.state.members[0].flair).gold;
  assert.equal(balance, 1050);
  assert.equal(r.state.calls.filter((c) => c.url?.endsWith("/flair")).length, 1);
});
test("100 repeated idle ticks preserve donation and command idempotence when storage succeeds", async () => {
  const r = auditRoom();
  r.state.rows.clan_bot_settings[0].auto_flair = true;
  r.state.ledger = [
    { id: "one", type: "DONATE", playerId: "a", gold: 50, creationTime: new Date().toISOString() },
  ];
  const worker = r.h.load(workerPath);
  for (let tick = 0; tick < 100; tick++) {
    const result = await worker.runAutoskipTick();
    assert.equal(result.results[0].success, true, result.results[0].error);
  }
  assert.equal(r.state.calls.filter((c) => c.url?.endsWith("/flair")).length, 1);
});
for (const [secret, header, expected] of [
  [undefined, undefined, 503],
  ["fake", "wrong", 401],
  ["fake", "Bearer fake", 200],
]) {
  test(`cron HTTP entry: ${expected}`, async () => {
    let ticks = 0;
    const h = questHarness(
      {
        "@tanstack/react-router": { createFileRoute: () => (x) => x },
        "@/lib/autoskip/engine": {
          runAutoskipTick: async () => {
            ticks++;
            return { totalClans: 0 };
          },
        },
      },
      { Response, process: { env: { CRON_SECRET: secret } } },
    );
    const route = h.load("@/routes/api/cron/autoskip-tick").Route;
    for (const method of ["GET", "POST"]) {
      const response = await route.server.handlers[method]({
        request: new Request("https://fake.invalid", {
          headers: header ? { authorization: header } : {},
        }),
      });
      assert.equal(response.status, expected);
    }
    assert.equal(ticks, expected === 200 ? 2 : 0);
  });
}
