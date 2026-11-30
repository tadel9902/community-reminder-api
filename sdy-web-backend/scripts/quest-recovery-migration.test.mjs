import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("quest recovery migration: lease ownership, expiry, RLS, uniqueness and schedule collisions", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE TABLE public.clan_quest_state(clan_id text PRIMARY KEY,locked_at timestamptz); CREATE TABLE public.clan_scheduled_quests(id uuid DEFAULT gen_random_uuid(),clan_id text,quest_id text,scheduled_time timestamptz,claimed boolean DEFAULT false);",
    );
    await db.exec(
      await fs.readFile("supabase/migrations/20261013120000_quest_recovery.sql", "utf8"),
    );
    const tokens = Array.from({ length: 20 }, () => crypto.randomUUID());
    const attempts = await Promise.all(
      tokens.map((token) =>
        db.query("SELECT acquire_clan_execution_lease('c',$1) AS allowed", [token]),
      ),
    );
    assert.equal(attempts.filter((r) => r.rows[0].allowed).length, 1);
    const owner = tokens[attempts.findIndex((r) => r.rows[0].allowed)];
    const other = crypto.randomUUID();
    await db.query("SELECT release_clan_execution_lease('c',$1)", [other]);
    assert.equal((await db.query("SELECT count(*) AS n FROM clan_execution_leases")).rows[0].n, 1);
    assert.equal(
      (await db.query("SELECT renew_clan_execution_lease('c',$1) AS allowed", [other])).rows[0]
        .allowed,
      false,
    );
    await db.query("UPDATE clan_execution_leases SET expires_at=now()-interval '1 second'");
    await db.query("UPDATE clan_quest_state SET locked_at=now()-interval '3 minutes'");
    assert.equal(
      (await db.query("SELECT renew_clan_execution_lease('c',$1) AS allowed", [owner])).rows[0]
        .allowed,
      false,
    );
    assert.equal(
      (await db.query("SELECT acquire_clan_execution_lease('c',$1) AS allowed", [other])).rows[0]
        .allowed,
      true,
    );
    await db.query("SELECT release_clan_execution_lease('c',$1)", [owner]);
    assert.equal((await db.query("SELECT token FROM clan_execution_leases")).rows[0].token, other);
    for (const table of ["clan_quest_runs", "clan_quest_effects", "clan_execution_leases"]) {
      assert.equal(
        (
          await db.query("SELECT has_table_privilege('authenticated',$1,'SELECT') AS allowed", [
            `public.${table}`,
          ])
        ).rows[0].allowed,
        false,
      );
      assert.equal(
        (await db.query("SELECT relrowsecurity FROM pg_class WHERE relname=$1", [table])).rows[0]
          .relrowsecurity,
        true,
      );
    }
    assert.equal(
      (
        await db.query(
          "SELECT has_function_privilege('anon','acquire_clan_execution_lease(text,uuid)','EXECUTE') AS allowed",
        )
      ).rows[0].allowed,
      false,
    );
    const run = (
      await db.query(
        "INSERT INTO clan_quest_runs(clan_id,quest_id,stage,payload) VALUES('c','q','prepared','{}') RETURNING id",
      )
    ).rows[0].id;
    await assert.rejects(
      db.query(
        "INSERT INTO clan_quest_runs(clan_id,quest_id,stage,payload) VALUES('c','q2','claiming','{}')",
      ),
    );
    await db.query(
      "INSERT INTO clan_quest_effects(run_id,clan_id,player_id,player_name,kind,gold) VALUES($1,'c','a','Alice','fee',-100)",
      [run],
    );
    await assert.rejects(
      db.query(
        "INSERT INTO clan_quest_effects(run_id,clan_id,player_id,player_name,kind,gold) VALUES($1,'c','a','Alice','fee',-100)",
        [run],
      ),
    );
    await db.query(
      "INSERT INTO clan_scheduled_quests(clan_id,quest_id,scheduled_time) VALUES('c','q','2027-01-01T00:00:00Z')",
    );
    await assert.rejects(
      db.query(
        "INSERT INTO clan_scheduled_quests(clan_id,quest_id,scheduled_time) VALUES('c','q2','2027-01-01T07:00:00+07:00')",
      ),
    );
    await db.query(
      "INSERT INTO clan_scheduled_quests(clan_id,quest_id,scheduled_time) VALUES('other','q2','2027-01-01T00:00:00Z')",
    );
    await db.query("UPDATE clan_scheduled_quests SET claimed=true WHERE clan_id='c'");
    await db.query(
      "INSERT INTO clan_scheduled_quests(clan_id,quest_id,scheduled_time) VALUES('c','q2','2027-01-01T00:00:00Z')",
    );
  } finally {
    await db.close();
  }
});
