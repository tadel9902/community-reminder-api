import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test, { after } from "node:test";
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
async function seedSubjects(count) {
  const keys = Array.from(
    { length: count },
    (_, index) => `guest:${index.toString(16).padStart(64, "0")}`,
  );
  for (const key of keys) {
    await db.query(
      "INSERT INTO search_abuse_subjects(subject_key, ip_address, denied_count, blocked_until) VALUES ($1, '192.0.2.1', 8, now() + interval '30 minutes')",
      [key],
    );
  }
  return keys;
}

test("bulk approval clears blocks, records each decision, and preserves search quota", async () => {
  await reset();
  const keys = await seedSubjects(3);
  await db.query(
    "INSERT INTO search_rate_limits VALUES ('unchanged', now(), 1000, now() + interval '1 day')",
  );
  const { rows } = await db.query(
    "SELECT review_search_abuse($1, 'approved', 'Reviewed normal use', $2, false) AS count",
    [keys.slice(0, 2), userId],
  );
  assert.equal(rows[0].count, 2);
  const { rows: subjects } = await db.query(
    "SELECT * FROM search_abuse_subjects ORDER BY subject_key",
  );
  assert.equal(subjects[0].review_action, "approved");
  assert.equal(subjects[0].reviewed_by, userId);
  assert.ok(subjects[0].reviewed_at);
  assert.equal(subjects[0].blocked_until, null);
  assert.equal(subjects[0].denied_count, 0);
  assert.equal(subjects[2].review_action, null);
  const { rows: budgets } = await db.query("SELECT credits FROM search_rate_limits");
  assert.equal(budgets[0].credits, 1000);
  const { rows: events } = await db.query("SELECT * FROM search_abuse_events");
  assert.equal(events.length, 2);
  assert.equal(events[0].event_type, "admin_approve");
  assert.equal(events[0].evidence.adminId, userId);
});

test("dismiss all covers more than 50 pending subjects, keeps blocks, and skips old or reviewed subjects", async () => {
  await reset();
  const keys = await seedSubjects(54);
  await db.query(
    "UPDATE search_abuse_subjects SET review_action = 'approved', reviewed_at = now() WHERE subject_key = $1",
    [keys[0]],
  );
  await db.query(
    "UPDATE search_abuse_subjects SET last_seen_at = now() - interval '31 days' WHERE subject_key = $1",
    [keys[1]],
  );
  const { rows } = await db.query(
    "SELECT review_search_abuse('{}', 'dismissed', 'Dismiss reviewed warnings', $1, true) AS count",
    [userId],
  );
  assert.equal(rows[0].count, 52);
  const { rows: subjects } = await db.query(
    "SELECT * FROM search_abuse_subjects WHERE review_action = 'dismissed'",
  );
  assert.equal(subjects.length, 52);
  assert.ok(
    subjects.every((subject) => subject.blocked_until !== null && subject.denied_count === 8),
  );
  const { rows: events } = await db.query("SELECT * FROM search_abuse_events");
  assert.equal(events.length, 52);
  assert.equal(events[0].event_type, "admin_dismiss");
  assert.equal(events[0].evidence.allPending, true);
  const { rows: repeat } = await db.query(
    "SELECT review_search_abuse('{}', 'dismissed', 'Dismiss again', $1, true) AS count",
    [userId],
  );
  assert.equal(repeat[0].count, 0);
});

test("new quota incidents reopen a dismissed warning and keep its previous audit event", async () => {
  await reset();
  for (let i = 0; i < 41; i++) await consume();
  await db.query("SELECT review_search_abuse($1, 'dismissed', 'Reviewed warning', $2, false)", [
    [`guest:${ip}`],
    userId,
  ]);
  assert.equal((await consume()).allowed, false);
  const { rows } = await db.query(
    "SELECT review_action, reviewed_at, reviewed_by FROM search_abuse_subjects",
  );
  assert.deepEqual(rows[0], { review_action: null, reviewed_at: null, reviewed_by: null });
  const { rows: events } = await db.query(
    "SELECT event_type FROM search_abuse_events WHERE event_type = 'admin_dismiss'",
  );
  assert.equal(events.length, 1);
});

test("review rejects invalid keys, empty selections, missing admin, and approve-all", async () => {
  for (const [keys, action, admin, all] of [
    [[], "approved", userId, false],
    [["invalid"], "dismissed", userId, false],
    [[null], "dismissed", userId, false],
    [[`guest:${ip}`], "approved", null, false],
    [[], "approved", userId, true],
  ]) {
    await assert.rejects(
      db.query("SELECT review_search_abuse($1, $2, 'Reviewed', $3, $4)", [
        keys,
        action,
        admin,
        all,
      ]),
      /Invalid review parameters/,
    );
  }
});

test("reasons are optional and repeated reviews do not duplicate audit entries", async () => {
  await reset();
  const keys = await seedSubjects(2);
  for (const [key, action, reason] of [
    [keys[0], "approved", ""],
    [keys[1], "dismissed", null],
  ]) {
    const { rows } = await db.query("SELECT review_search_abuse($1, $2, $3, $4, false) AS count", [
      [key],
      action,
      reason,
      userId,
    ]);
    assert.equal(rows[0].count, 1);
    const { rows: repeat } = await db.query(
      "SELECT review_search_abuse($1, $2, $3, $4, false) AS count",
      [[key], action, reason, userId],
    );
    assert.equal(repeat[0].count, 0);
  }
  const { rows: events } = await db.query("SELECT evidence FROM search_abuse_events");
  assert.equal(events.length, 2);
  assert.ok(events.every((event) => event.evidence.reason === null));
  const { rows } = await db.query("SELECT set_search_abuse_block($1, 0, '', $2) AS success", [
    keys[1],
    userId,
  ]);
  assert.equal(rows[0].success, true);
});

test("bulk deletion hides selected warnings and evidence but preserves blocks, quota and audit", async () => {
  await reset();
  const keys = await seedSubjects(3);
  await db.query(
    "INSERT INTO search_rate_limits VALUES ('unchanged', now(), 1000, now() + interval '1 day')",
  );
  const { rows } = await db.query(
    "SELECT review_search_abuse($1, 'deleted', '', $2, false) AS count",
    [keys.slice(0, 2), userId],
  );
  assert.equal(rows[0].count, 2);
  const { rows: report } = await db.query("SELECT get_search_abuse_report(NULL) AS report");
  assert.equal(report[0].report.subjects.length, 1);
  assert.equal(report[0].report.subjects[0].subject_key, keys[2]);
  assert.equal(report[0].report.events.length, 0);
  const { rows: deleted } = await db.query(
    "SELECT * FROM search_abuse_subjects WHERE deleted_at IS NOT NULL",
  );
  assert.equal(deleted.length, 2);
  assert.ok(
    deleted.every((subject) => subject.blocked_until !== null && subject.denied_count === 8),
  );
  const { rows: budgets } = await db.query("SELECT credits FROM search_rate_limits");
  assert.equal(budgets[0].credits, 1000);
  const { rows: events } = await db.query("SELECT event_type FROM search_abuse_events");
  assert.equal(events.length, 2);
  assert.ok(events.every((event) => event.event_type === "admin_delete"));
  const { rows: repeat } = await db.query(
    "SELECT review_search_abuse($1, 'deleted', '', $2, false) AS count",
    [keys.slice(0, 2), userId],
  );
  assert.equal(repeat[0].count, 0);
});

test("a new quota incident restores an archived warning", async () => {
  await reset();
  for (let i = 0; i < 41; i++) await consume();
  await db.query("SELECT review_search_abuse($1, 'deleted', '', $2, false)", [
    [`guest:${ip}`],
    userId,
  ]);
  assert.equal((await consume()).allowed, false);
  const { rows } = await db.query("SELECT get_search_abuse_report(NULL) AS report");
  assert.equal(rows[0].report.subjects.length, 1);
  assert.equal(rows[0].report.subjects[0].deleted_at, null);
  assert.equal(rows[0].report.subjects[0].review_action, null);
  assert.ok(rows[0].report.events.some((event) => event.event_type === "admin_delete"));
});
