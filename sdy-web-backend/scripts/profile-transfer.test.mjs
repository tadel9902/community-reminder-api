import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
test("fresh verified transfer, metadata clear, durable private notice, stale claim rejection", async () => {
  const db = new PGlite();
  await db.exec(
    "create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key)",
  );
  for (const file of [
    "20261018140000_profile_music.sql",
    "20261018150000_profile_colors.sql",
    "20261019010000_profile_transfer.sql",
  ])
    await db.exec(
      await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), "utf8"),
    );
  const a = "11111111-1111-4111-8111-111111111111",
    b = "22222222-2222-4222-8222-222222222222",
    c = "33333333-3333-4333-8333-333333333333",
    p = "44444444-4444-4444-8444-444444444444",
    q = "55555555-5555-4555-8555-555555555555";
  await db.query("insert into auth.users values($1),($2),($3)", [a, b, c]);
  await db.query("insert into profile_music_links(player_id,user_id) values($1,$2)", [p, a]);
  const cmd = async (action, user, player = p, payload = {}) =>
    (
      await db.query("select profile_music_command($1,$2,$3,$4) result", [
        action,
        user,
        player,
        JSON.stringify(payload),
      ])
    ).rows[0].result;
  const col = async (action, user, payload = {}) =>
    (
      await db.query("select profile_color_command($1,$2,$3,$4) result", [
        action,
        user,
        p,
        JSON.stringify(payload),
      ])
    ).rows[0].result;
  await cmd("save", a, p, { trackId: "6rqhFgbbKwnb9MLmUQDhG6", title: "old", thumbnailUrl: null });
  await col("save", a, { primary: "#112233", accent: "#445566" });
  await cmd("issue", b, p, { hash: "a".repeat(64) });
  assert.equal((await cmd("mine", a)).playerId, p);
  assert.equal((await cmd("read", null)).title, "old");
  await cmd("issue", c, p, { hash: "b".repeat(64) });
  const cb = await cmd("reserve", b);
  const cc = await cmd("reserve", c);
  await cmd("claim", b, p, { id: cb.id });
  assert.equal(await cmd("mine", a), null);
  assert.equal((await cmd("mine", b)).playerId, p);
  assert.equal(await cmd("read", null), null);
  assert.equal(await col("read", null), null);
  assert.equal(
    (await cmd("save", a, p, { trackId: "6rqhFgbbKwnb9MLmUQDhG6", title: "bad" })).error,
    "owner",
  );
  assert.equal((await col("save", a, { primary: "#112233", accent: "#445566" })).error, "owner");
  assert.equal((await cmd("claim", c, p, { id: cc.id })).error, "challenge");
  assert.equal((await cmd("issue", b, q, { hash: "c".repeat(64) })).error, "linked");
  const notices = await cmd("notices", a, null);
  assert.equal(notices.length, 1);
  assert.equal(notices[0].playerId, p);
  assert.deepEqual(await cmd("notices", b, null), []);
  await cmd("acknowledge", b, null, { id: notices[0].id });
  assert.equal((await cmd("notices", a, null)).length, 1);
  await cmd("acknowledge", a, null, { id: notices[0].id });
  assert.deepEqual(await cmd("notices", a, null), []);
  // Two previously reserved challenges cannot both succeed: first consumes all target challenges.
  await db.query("update profile_music_challenges set created_at=now()-interval '16 minutes'");
  await cmd("issue", a, p, { hash: "d".repeat(64) });
  await cmd("issue", c, p, { hash: "e".repeat(64) });
  const ca = await cmd("reserve", a),
    cc2 = await cmd("reserve", c);
  const claims = await Promise.all([
    cmd("claim", a, p, { id: ca.id }),
    cmd("claim", c, p, { id: cc2.id }),
  ]);
  assert.equal(claims.filter((r) => r.success).length, 1);
  assert.equal(claims.filter((r) => r.error === "challenge").length, 1);
  for (const role of ["anon", "authenticated"]) {
    await db.exec(`set role ${role}`);
    await assert.rejects(
      () => db.query("select * from profile_verification_notices"),
      /permission denied/,
    );
    await assert.rejects(() => cmd("notices", a, null), /permission denied/);
    await db.exec("reset role");
  }
  await db.close();
});
