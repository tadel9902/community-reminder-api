import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { questHarness } from "./helpers/quest-harness.mjs";

const a = "11111111-1111-4111-8111-111111111111",
  b = "22222222-2222-4222-8222-222222222222";
async function fixture() {
  const db = new PGlite();
  await db.exec(
    "create role anon; create role authenticated; create role service_role; create table profile_music_links(player_id uuid primary key,verified_at timestamptz not null)",
  );
  await db.exec(await readFile("supabase/migrations/20261026140000_profile_visits.sql", "utf8"));
  await db.query("insert into profile_music_links values($1,now()-interval '1 day'),($2,now())", [
    a,
    b,
  ]);
  const today = (
    await db.query("select (now() at time zone 'Asia/Ho_Chi_Minh')::date::text as visit_date")
  ).rows[0].visit_date;
  const rankings = async () =>
    (await db.query("select profile_visit_rankings(6) data")).rows[0].data;
  const record = async (id, hash = "a".repeat(64), day = today) =>
    (await db.query("select record_profile_visit($1,$2,$3) data", [id, hash, day])).rows[0].data;
  return { db, today, rankings, record };
}
test("actual SQL counts once per viewer/profile/day, including concurrent requests, and changes rank", async () => {
  const h = await fixture();
  try {
    assert.equal((await h.rankings())[0].playerId, b);
    const results = await Promise.all(Array.from({ length: 8 }, () => h.record(a)));
    assert.equal(results.filter((r) => r.counted).length, 1);
    assert.equal((await h.rankings())[0].playerId, a);
    assert.equal((await h.rankings())[0].visits7d, 1);
    await h.record(b, "b".repeat(64));
    await h.record(b, "c".repeat(64));
    assert.equal((await h.rankings())[0].playerId, b);
    assert.equal((await h.rankings())[0].visits7d, 2);
    assert.equal((await h.record(a)).counted, false);
  } finally {
    await h.db.close();
  }
});
test("seven Vietnam calendar days, expiry/retention, bounded rankings and verified-only membership", async () => {
  const h = await fixture();
  try {
    await h.db.query(
      "insert into profile_visit_daily(player_id,visit_day,viewer_hash) values($1,$2::date-6,$3),($1,$2::date-7,$4),($1,$2::date-20,$5)",
      [a, h.today, "a".repeat(64), "b".repeat(64), "c".repeat(64)],
    );
    assert.equal((await h.rankings())[0].visits7d, 1);
    await assert.rejects(h.record(a, "short"));
    await assert.rejects(h.record(a, "d".repeat(64), "2099-01-01"));
    await h.record(a, "e".repeat(64));
    assert.equal((await h.rankings())[0].visits7d, 2);
    assert.equal(
      (
        await h.db.query(
          "select count(*)::int n from profile_visit_daily where visit_day<$1::date-13",
          [h.today],
        )
      ).rows[0].n,
      0,
    );
    await h.db.query("delete from profile_music_links where player_id=$1", [a]);
    assert.equal(
      (await h.rankings()).some((r) => r.playerId === a),
      false,
    );
  } finally {
    await h.db.close();
  }
});
test("browser roles cannot read private viewer hashes or forge visits through RPC", async () => {
  const h = await fixture();
  try {
    for (const role of ["anon", "authenticated"]) {
      await h.db.exec(`set role ${role}`);
      await assert.rejects(h.db.query("select * from profile_visit_daily"), /permission denied/);
      await assert.rejects(h.record(a), /permission denied/);
      await assert.rejects(h.rankings(), /permission denied/);
      await h.db.exec("reset role");
    }
    await h.db.exec("set role service_role");
    assert.equal((await h.record(a)).counted, true);
  } finally {
    await h.db.close();
  }
});
test("signed receipts reject tampering, expiry, future issuance and day rollover", async () => {
  const env = { SUPABASE_SERVICE_ROLE_KEY: "test-only-key-not-a-real-credential" };
  const { signVisit, verifyVisit, visitDay } = questHarness({}, { process: { env }, btoa }).load(
    "@/lib/search/profile-visits.crypto.server",
  );
  const now = Date.parse("2026-10-26T12:00:00Z");
  const ticket = await signVisit(a, "viewer:one", now);
  const decoded = await verifyVisit(ticket, now + 2000);
  assert.equal(decoded.p, a);
  assert.equal(decoded.d, "2026-10-26");
  assert.equal((await verifyVisit(await signVisit(a, "viewer:one", now), now)).v, decoded.v);
  assert.notEqual((await verifyVisit(await signVisit(a, "viewer:two", now), now)).v, decoded.v);
  await assert.rejects(verifyVisit(ticket.replace(/.$/, ticket.endsWith("a") ? "b" : "a"), now));
  await assert.rejects(verifyVisit(ticket, now + 600000));
  await assert.rejects(verifyVisit(ticket, now - 10000));
  assert.equal(visitDay(Date.parse("2026-10-26T17:00:00Z")), "2026-10-27");
  const midnight = await signVisit(a, "viewer:one", Date.parse("2026-10-26T16:59:59Z"));
  await assert.rejects(verifyVisit(midnight, Date.parse("2026-10-26T17:00:00Z")));
  env.SUPABASE_SERVICE_ROLE_KEY = "different-test-key";
  await assert.rejects(verifyVisit(ticket, now));
});

test("server refuses an immediate receipt replay before the minimum viewing interval", async () => {
  let now = 100000,
    calls = 0;
  const receipt = { p: a, v: "a".repeat(64), d: "2026-10-26", e: now + 600000 };
  const { recordVisitTicket } = questHarness(
    {
      "@/integrations/supabase/client.server": {
        supabaseAdmin: {
          rpc: async (name, args) => {
            assert.equal(name, "record_profile_visit");
            assert.equal(args.p_player, a);
            calls++;
            return { data: { counted: true, summary: { visits7d: 1, rank: 1 } }, error: null };
          },
        },
      },
      "@/integrations/supabase/search-ip": {},
      "@tanstack/react-start/server": {},
      "@/lib/search/profile-visits.crypto.server": { verifyVisit: async () => receipt },
    },
    { Date: { now: () => now } },
  ).load("@/lib/search/profile-visits.server");
  await assert.rejects(recordVisitTicket("receipt"), /not ready/);
  assert.equal(calls, 0);
  now += 2000;
  assert.equal((await recordVisitTicket("receipt")).summary.visits7d, 1);
  assert.equal(calls, 1);
});

test("ranking considers every verified profile before selecting the top six", async () => {
  const h = await fixture();
  try {
    const ids = Array.from(
      { length: 7 },
      (_, i) => `${String(i + 10).padStart(8, "0")}-0000-4000-8000-000000000000`,
    );
    for (const id of ids)
      await h.db.query(
        "insert into profile_music_links values($1,'2026-01-01T00:00:00Z'::timestamptz)",
        [id],
      );
    const last = ids.at(-1);
    assert.equal(
      (await h.rankings()).some((r) => r.playerId === last),
      false,
    );
    await h.record(last, "f".repeat(64));
    assert.equal((await h.rankings())[0].playerId, last);
    assert.equal((await h.rankings()).length, 6);
  } finally {
    await h.db.close();
  }
});
