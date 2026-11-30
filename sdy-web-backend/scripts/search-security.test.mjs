import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test, { after } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE TABLE public.players(id uuid); CREATE TABLE public.player_names(id uuid);
`);
await db.exec(
  await readFile("supabase/migrations/20261011080000_search_abuse_protection.sql", "utf8"),
);
await db.exec(
  await readFile("supabase/migrations/20261014080000_increase_search_budget.sql", "utf8"),
);
await db.exec(await readFile("supabase/migrations/20261014090000_review_search_abuse.sql", "utf8"));
await db.exec(
  await readFile("supabase/migrations/20261014100000_simplify_search_abuse_actions.sql", "utf8"),
);
after(() => db.close());
const ip = "a".repeat(64);
const userKey = "b".repeat(64);
const userId = "11111111-1111-4111-8111-111111111111";
async function reset() {
  await db.exec("TRUNCATE search_rate_limits, search_abuse_subjects, search_abuse_events");
}
async function consume({ ipKey = ip, account = null, weight = 5 } = {}) {
  const { rows } = await db.query(
    "SELECT consume_search_budget($1, $2, $3, $4, $5::jsonb) AS result",
    [
      ipKey,
      account,
      weight,
      account ? userId : null,
      JSON.stringify({
        ip: "192.0.2.1",
        operation: "searchUsername",
        query: "example-player",
        requestId: "test-ray",
      }),
    ],
  );
  return rows[0].result;
}
test("normal guest lookups remain available and quota counts across calls", async () => {
  await reset();
  for (let i = 0; i < 40; i++) assert.equal((await consume()).allowed, true);
  const denied = await consume();
  assert.equal(denied.allowed, false);
  assert.equal(denied.blocked, false);
  const { rows } = await db.query("SELECT event_type, evidence FROM search_abuse_events");
  assert.equal(rows[0].event_type, "quota_denied");
  assert.equal(rows[0].evidence.request.query, "example-player");
  assert.equal(rows[0].evidence.limits[0].limit, 200);
});
test("parallel calls cannot bypass the shared quota", async () => {
  await reset();
  const results = await Promise.all(Array.from({ length: 44 }, () => consume()));
  assert.equal(results.filter((result) => result.allowed).length, 40);
});
test("eight denied requests produce evidence and a temporary block", async () => {
  await reset();
  for (let i = 0; i < 40; i++) await consume();
  for (let i = 0; i < 7; i++) assert.equal((await consume()).blocked, false);
  const blocked = await consume();
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.retryAfter, 1800);
  assert.equal((await consume({ weight: 1 })).blocked, true);
  const { rows } = await db.query(
    "SELECT event_type, evidence FROM search_abuse_events WHERE event_type = 'auto_block'",
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].evidence.denialsInMinute, 8);
});
test("changing IP does not reset an authenticated account's quota", async () => {
  await reset();
  for (let i = 0; i < 80; i++) {
    assert.equal(
      (await consume({ account: userKey, ipKey: i.toString(16).padStart(64, "0") })).allowed,
      true,
    );
  }
  assert.equal((await consume({ account: userKey, ipKey: "c".repeat(64) })).allowed, false);
});
test("daily quota persists across minute windows", async () => {
  await reset();
  await db.query(
    `INSERT INTO search_rate_limits(bucket_key, window_start, credits, expires_at)
    VALUES ($1, date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC', 1000, now() + interval '1 day')`,
    [`guest:${ip}:1 day`],
  );
  assert.equal((await consume()).allowed, false);
});

test("authenticated daily quota allows 3000 credits and rejects the next lookup", async () => {
  await reset();
  await db.query(
    `INSERT INTO search_rate_limits(bucket_key, window_start, credits, expires_at)
    VALUES ($1, date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC', 2995, now() + interval '1 day')`,
    [`user:${userKey}:1 day`],
  );
  assert.equal((await consume({ account: userKey })).allowed, true);
  assert.equal((await consume({ account: userKey })).allowed, false);
});

test("shared IP budget enforces the increased minute and daily limits", async () => {
  for (const [duration, limit, start] of [
    ["00:01:00", 600, "date_trunc('minute', now())"],
    ["1 day", 10000, "date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'"],
  ]) {
    await reset();
    await db.query(
      `INSERT INTO search_rate_limits(bucket_key, window_start, credits, expires_at)
      VALUES ($1, ${start}, $2, now() + interval '1 day')`,
      [`ip:${ip}:${duration}`, limit - 5],
    );
    assert.equal((await consume({ account: userKey })).allowed, true);
    assert.equal((await consume({ account: userKey })).allowed, false);
    const { rows } = await db.query("SELECT evidence FROM search_abuse_events");
    assert.equal(rows[0].evidence.limits[0].scope, "ip");
    assert.equal(rows[0].evidence.limits[0].limit, limit);
  }
});
test("block expiry and admin unblock work and leave an audit trail", async () => {
  await reset();
  for (let i = 0; i < 48; i++) await consume();
  const key = `guest:${ip}`;
  await db.query("SELECT set_search_abuse_block($1, 0, $2, $3)", [
    key,
    "Reviewed false positive",
    userId,
  ]);
  assert.equal((await consume()).blocked, false);
  await db.query("SELECT set_search_abuse_block($1, 30, $2, $3)", [
    key,
    "Reviewed repeated requests",
    userId,
  ]);
  assert.equal((await consume()).blocked, true);
  await db.query(
    "UPDATE search_abuse_subjects SET blocked_until = now() - interval '1 second' WHERE subject_key = $1",
    [key],
  );
  assert.equal((await consume()).blocked, false);
  const { rows } = await db.query(
    "SELECT event_type FROM search_abuse_events WHERE event_type LIKE 'admin_%'",
  );
  assert.equal(rows.length, 2);
});
test("public browser roles cannot read logs or execute protection RPCs", async () => {
  for (const role of ["anon", "authenticated"]) {
    await db.exec(`SET ROLE ${role}`);
    await assert.rejects(db.query("SELECT * FROM search_abuse_events"), /permission denied/);
    await assert.rejects(db.query("SELECT get_search_abuse_report(NULL)"), /permission denied/);
    await assert.rejects(consume(), /permission denied/);
    await assert.rejects(
      db.query("SELECT review_search_abuse($1, 'dismissed', 'Reviewed', $2, false)", [
        [`guest:${ip}`],
        userId,
      ]),
      /permission denied/,
    );
    await assert.rejects(db.query("SELECT * FROM players"), /permission denied/);
    await db.exec("RESET ROLE");
  }
});

async function pureModule(filename) {
  const context = vm.createContext({ URL });
  const source = ts.transpileModule(await readFile(filename, "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  const module = new vm.SourceTextModule(source, { context });
  await module.link(
    () =>
      new vm.SyntheticModule(
        ["z"],
        function () {
          this.setExport("z", z);
        },
        { context },
      ),
  );
  await module.evaluate();
  return module.namespace;
}
test("wildcard names are literal and oversized search inputs are rejected", async () => {
  const { escapeSearchPattern, searchNameSchema } = await pureModule(
    "src/lib/search/search-input.ts",
  );
  assert.equal(escapeSearchPattern("%_\\"), "\\%\\_\\\\");
  assert.equal(searchNameSchema.safeParse("x".repeat(65)).success, false);
  assert.equal(searchNameSchema.safeParse("ab\u0000cd").success, false);
  assert.equal(searchNameSchema.parse(" Player_Name "), "Player_Name");
});
test("IPv6 rotation is grouped and evidence never includes auth fields", async () => {
  const { normalizeSearchIp, summarizeSearchInput } = await pureModule(
    "src/integrations/supabase/search-ip.ts",
  );
  assert.equal(normalizeSearchIp("2001:db8::1"), normalizeSearchIp("2001:0db8:0:0:abcd::2"));
  assert.equal(normalizeSearchIp(null), "unknown");
  assert.equal(normalizeSearchIp("999.1.2.3"), "unknown");
  assert.equal(
    summarizeSearchInput({ username: "public-name", password: "secret", token: "secret" }),
    "public-name",
  );
  assert.equal(summarizeSearchInput({ password: "secret", token: "secret" }), "");
});
