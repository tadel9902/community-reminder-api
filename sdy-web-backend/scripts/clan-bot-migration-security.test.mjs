import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("migration enforces RLS, service-only secrets and atomic shared quota", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);",
    );
    await db.exec(
      await fs.readFile("supabase/migrations/20261013020000_custom_clan_bot.sql", "utf8"),
    );
    const policies = await db.query(
      "SELECT relname, relrowsecurity FROM pg_class WHERE relname IN ('custom_clan_bot_config', 'custom_clan_bot_quota')",
    );
    assert.ok(policies.rows.every((row) => row.relrowsecurity));
    const privileges = await db.query(
      "SELECT has_table_privilege('authenticated','public.custom_clan_bot_config','SELECT') AS can_read, has_function_privilege('anon','public.consume_custom_clan_bot_quota(text,integer)','EXECUTE') AS can_call",
    );
    assert.equal(privileges.rows[0].can_read, false);
    assert.equal(privileges.rows[0].can_call, false);
    const attempts = await Promise.all(
      Array.from({ length: 31 }, () =>
        db.query("SELECT public.consume_custom_clan_bot_quota('player:a', 30) AS allowed"),
      ),
    );
    assert.equal(attempts.filter((result) => result.rows[0].allowed).length, 30);
    assert.equal(
      (await db.query("SELECT public.consume_custom_clan_bot_quota('player:b',30) AS allowed"))
        .rows[0].allowed,
      true,
    );
    await db.query(
      "UPDATE public.custom_clan_bot_quota SET window_start = now() - interval '3 minutes' WHERE bucket='player:a'",
    );
    assert.equal(
      (await db.query("SELECT public.consume_custom_clan_bot_quota('player:a',30) AS allowed"))
        .rows[0].allowed,
      true,
    );
    for (let i = 0; i < 120; i++)
      assert.equal(
        (await db.query("SELECT public.consume_custom_clan_bot_quota('ip:a',120) AS allowed"))
          .rows[0].allowed,
        true,
      );
    assert.equal(
      (await db.query("SELECT public.consume_custom_clan_bot_quota('ip:a',120) AS allowed")).rows[0]
        .allowed,
      false,
    );
    await assert.rejects(db.query("SELECT public.consume_custom_clan_bot_quota('bad',999)"));
  } finally {
    await db.close();
  }
});
