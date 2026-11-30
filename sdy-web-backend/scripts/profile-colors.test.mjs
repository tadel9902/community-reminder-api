import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { questHarness } from "./helpers/quest-harness.mjs";
const types = questHarness().load("@/lib/profile-music/profile-colors.types");
test("custom colors strict canonical hex; game color wins when either valid", () => {
  assert.deepEqual(
    {
      ...types.profileColorsInput.parse({
        playerId: "11111111-1111-4111-8111-111111111111",
        primary: "#abcDEF",
        accent: "#123456",
      }),
    },
    { playerId: "11111111-1111-4111-8111-111111111111", primary: "#ABCDEF", accent: "#123456" },
  );
  for (const primary of ["red", "abcDEF", "#abc", "url(x)", "#12345678"])
    assert.equal(
      types.profileColorsSchema.safeParse({ primary, accent: "#123456" }).success,
      false,
    );
  for (const color of ["#abc", "#abcd", "abc", "#ABCDEF", "ABCDEF", "#12345678"])
    assert.equal(types.hasGameProfileColor(null, color), true);
  for (const color of ["", null, "invalid", "#zzzzzz"])
    assert.equal(types.hasGameProfileColor(color, null), false);
});
test("fresh game precedence rejects before write, requires UUID match and bounded upstream", async () => {
  let writes = 0;
  const playerId = "11111111-1111-4111-8111-111111111111";
  let game = { id: playerId, profileBackgroundPrimaryColor: "#123456" };
  const module = questHarness(
    {
      "@/integrations/supabase/client.server": {
        supabaseAdmin: {
          rpc: async (name, args) => {
            if (args.p_action === "save") writes++;
            return { data: { success: true }, error: null };
          },
        },
      },
      "@/lib/wov/wov-client.server": {
        wovFetch: async (path, key, signal) => {
          assert.equal(path, `players/${playerId}`);
          assert.ok(signal);
          return game;
        },
      },
    },
    { AbortSignal },
  ).load("@/lib/profile-music/profile-colors.server");
  await assert.rejects(
    () => module.saveFallbackColors("user", playerId, { primary: "#112233", accent: "#445566" }),
    /Hồ sơ đang dùng màu/,
  );
  assert.equal(writes, 0);
  game = { id: playerId };
  await module.saveFallbackColors("user", playerId, { primary: "#112233", accent: "#445566" });
  assert.equal(writes, 1);
  game = { id: "22222222-2222-4222-8222-222222222222" };
  await assert.rejects(
    () => module.saveFallbackColors("user", playerId, { primary: "#112233", accent: "#445566" }),
    /Chưa kiểm tra/,
  );
  assert.equal(writes, 1);
});
test("additive color SQL ownership, validation, cascade and access control", async () => {
  const db = new PGlite();
  await db.exec(
    "create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key)",
  );
  for (const file of ["20261018140000_profile_music.sql", "20261018150000_profile_colors.sql"])
    await db.exec(
      await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), "utf8"),
    );
  const u = "11111111-1111-4111-8111-111111111111",
    p = "22222222-2222-4222-8222-222222222222",
    other = "33333333-3333-4333-8333-333333333333";
  await db.query("insert into auth.users values($1),($2)", [u, other]);
  await db.query("insert into profile_music_links(player_id,user_id) values($1,$2)", [p, u]);
  const cmd = async (a, user = u, payload = {}) =>
    (
      await db.query("select profile_color_command($1,$2,$3,$4) result", [
        a,
        user,
        p,
        JSON.stringify(payload),
      ])
    ).rows[0].result;
  assert.equal(await cmd("read", null), null);
  assert.equal(
    (await cmd("save", other, { primary: "#112233", accent: "#445566" })).error,
    "owner",
  );
  await cmd("save", u, { primary: "#aabbcc", accent: "#ddeeff" });
  assert.deepEqual(await cmd("read", null), { primary: "#AABBCC", accent: "#DDEEFF" });
  await assert.rejects(
    () => cmd("save", u, { primary: "red", accent: "#445566" }),
    /check constraint/,
  );
  assert.equal((await cmd("delete", other)).error, "owner");
  await cmd("delete");
  assert.equal(await cmd("read", null), null);
  await cmd("save", u, { primary: "#112233", accent: "#445566" });
  await db.query("delete from profile_music_links where user_id=$1", [u]);
  assert.equal(await cmd("read", null), null);
  for (const role of ["anon", "authenticated"]) {
    await db.exec(`set role ${role}`);
    await assert.rejects(() => cmd("read", null), /permission denied/);
    await assert.rejects(
      () => db.query("select * from profile_custom_colors"),
      /permission denied/,
    );
    await db.exec("reset role");
  }
  assert.equal(
    (await db.query("select relrowsecurity from pg_class where relname='profile_custom_colors'"))
      .rows[0].relrowsecurity,
    true,
  );
  await db.close();
});
