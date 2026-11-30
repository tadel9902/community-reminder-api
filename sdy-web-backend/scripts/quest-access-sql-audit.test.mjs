import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { userId, otherId } from "./helpers/autoskip-audit-harness.mjs";

test("SQL audit: mutation revocation, license NULL filter, unverified-clan reads", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
      $$;
      GRANT USAGE ON SCHEMA auth TO authenticated;
      CREATE TABLE public.clan_quest_state(clan_id text PRIMARY KEY);
      CREATE TABLE public.sync_cron_state(id int);
      CREATE PUBLICATION supabase_realtime;
      CREATE FUNCTION public.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
    `);
    for (const file of [
      "20260918103000_autoskip_schema.sql",
      "20260918143703_6b992c31-4e1a-4931-b26e-18eda18bf2fb.sql",
      "20260919020521_f5e032f2-c61c-4fe0-a326-eaafd1c796e6.sql",
      "20260919024459_4345c370-fb05-438e-871b-7a56015bbf8e.sql",
      "20261011070000_security_hotfix.sql",
    ])
      await db.exec(await fs.readFile(`supabase/migrations/${file}`, "utf8"));
    for (const table of ["clan_verifications", "clan_bot_settings", "clan_scheduled_quests"]) {
      const q = await db.query(
        "SELECT has_table_privilege('authenticated',$1,'UPDATE') AS allowed",
        [table],
      );
      assert.equal(q.rows[0].allowed, false);
    }
    await db.query("INSERT INTO auth.users VALUES ($1),($2)", [userId, otherId]);
    await db.query(
      "INSERT INTO autoskip_keys(key_code,user_id,is_used,expires_at) VALUES ('PERMANENT',$1,true,null)",
      [userId],
    );
    assert.equal(
      (await db.query("SELECT * FROM autoskip_keys WHERE is_used=true AND expires_at>now()")).rows
        .length,
      0,
    );
    await db.query(
      "INSERT INTO clan_verifications(user_id,clan_id,verified) VALUES ($1,'victim',false),($2,'victim',true)",
      [userId, otherId],
    );
    await db.exec(
      "INSERT INTO clan_scheduled_quests(clan_id,quest_id) VALUES ('victim','private-quest'); INSERT INTO clan_xp_snapshots(clan_id,player_id) VALUES ('victim','private-player');",
    );
    await db.exec(
      "INSERT INTO flair_charge_retries(clan_id,player_id) VALUES ('victim','private-player'); INSERT INTO clan_bet_logs(clan_id,player_id) VALUES ('victim','private-player');",
    );
    await db.exec(
      await fs.readFile("supabase/migrations/20261112090000_autoskip_integrity.sql", "utf8"),
    );
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [userId]);
    await db.exec("SET ROLE authenticated");
    for (const table of [
      "clan_scheduled_quests",
      "clan_xp_snapshots",
      "flair_charge_retries",
      "clan_bet_logs",
    ])
      assert.equal((await db.query(`SELECT * FROM ${table}`)).rows.length, 0);
    await assert.rejects(db.query("SELECT autoskip_remove_key($1)", [userId]), /permission denied/);
    await db.exec("RESET ROLE");
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [otherId]);
    await db.exec("SET ROLE authenticated");
    assert.equal((await db.query("SELECT * FROM clan_scheduled_quests")).rows.length, 1);
    await db.exec("RESET ROLE");
    // Service-only RPCs serialize ownership, bind credential and consume challenges atomically.
    await db.query("SELECT autoskip_challenge($1,'own','leader','hash','code')", [userId]);
    await assert.rejects(
      db.query("SELECT autoskip_challenge($1,'own','leader','wrong','code',true,'key')", [userId]),
    );
    await db.query("SELECT autoskip_challenge($1,'own','leader','hash','code',true,'key')", [
      userId,
    ]);
    await assert.rejects(
      db.query("SELECT autoskip_challenge($1,'own','leader','hash','code',true,'key')", [userId]),
    );
    assert.equal(
      (await db.query("SELECT user_id FROM clan_bot_settings WHERE clan_id='own'")).rows[0].user_id,
      userId,
    );
    await db.exec(`CREATE FUNCTION fail_verification_write() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected'; END $$;
      CREATE TRIGGER fail_verification_write BEFORE UPDATE ON clan_verifications FOR EACH ROW EXECUTE FUNCTION fail_verification_write();`);
    await assert.rejects(db.query("SELECT autoskip_remove_key($1)", [userId]), /injected/);
    assert.equal(
      (await db.query("SELECT is_used FROM autoskip_keys WHERE key_code='PERMANENT'")).rows[0]
        .is_used,
      true,
    );
    await db.exec("DROP TRIGGER fail_verification_write ON clan_verifications");
    // A second verified owner is prohibited by the database as well as the RPC.
    await assert.rejects(
      db.query("INSERT INTO clan_verifications(user_id,clan_id,verified) VALUES($1,'own',true)", [
        otherId,
      ]),
      /unique/,
    );
    assert.equal(
      (
        await db.query(
          "SELECT has_table_privilege('authenticated','clan_economy_events','SELECT') AS allowed",
        )
      ).rows[0].allowed,
      false,
    );
    await db.query("SELECT autoskip_remove_key($1)", [userId]);
    assert.equal(
      (await db.query("SELECT is_used FROM autoskip_keys WHERE key_code='PERMANENT'")).rows[0]
        .is_used,
      false,
    );
    assert.equal(
      (await db.query("SELECT verified FROM clan_verifications WHERE clan_id='own'")).rows[0]
        .verified,
      false,
    );
  } finally {
    await db.close();
  }
});
