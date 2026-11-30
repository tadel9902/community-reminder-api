import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { questHarness } from "./helpers/quest-harness.mjs";
const { spotifyTrackId, bioContainsCode, hashProfileCode } = questHarness({}, { URL }).load(
  "@/lib/profile-music/profile-music.types",
);
test("Spotify URL exact allowlist and complete bio line", async () => {
  const id = "6rqhFgbbKwnb9MLmUQDhG6";
  assert.equal(spotifyTrackId(`https://open.spotify.com/track/${id}?si=abc`), id);
  for (const url of [
    `http://open.spotify.com/track/${id}`,
    `https://open.spotify.com.evil.test/track/${id}`,
    `https://evil@open.spotify.com/track/${id}`,
    `https://open.spotify.com/album/${id}`,
    `https://open.spotify.com/track/${id}#x`,
    "<iframe>",
  ])
    assert.throws(() => spotifyTrackId(url));
  const code = "SDY-1234567890ABCDEF12345678";
  const hash = await hashProfileCode(code);
  assert.equal(await bioContainsCode(`hello\n${code}\nworld`, hash), true);
  assert.equal(await bioContainsCode(`hello ${code}`, hash), false);
  assert.equal(await bioContainsCode(` ${code}`, hash), false);
});
test("migration transactions, quotas, ownership and service role boundaries", async () => {
  const db = new PGlite();
  await db.exec(
    "create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users(id uuid primary key)",
  );
  await db.exec(
    await readFile(
      new URL("../supabase/migrations/20261018140000_profile_music.sql", import.meta.url),
      "utf8",
    ),
  );
  const u = "11111111-1111-4111-8111-111111111111",
    other = "22222222-2222-4222-8222-222222222222",
    p = "33333333-3333-4333-8333-333333333333";
  await db.query("insert into auth.users values($1),($2)", [u, other]);
  const cmd = async (a, user = u, player = p, payload = {}) =>
    (
      await db.query("select public.profile_music_command($1,$2,$3,$4) as result", [
        a,
        user,
        player,
        JSON.stringify(payload),
      ])
    ).rows[0].result;
  assert.equal(await cmd("read", null), null);
  assert.equal(await cmd("verified", null), false);
  assert.equal((await cmd("save", other, p, {})).error, "owner");
  assert.ok((await cmd("issue", u, p, { hash: "a".repeat(64) })).expiresAt);
  const old = await cmd("reserve");
  assert.ok(old.id);
  assert.equal((await cmd("reserve")).error, "rate");
  await cmd("issue", u, p, { hash: "b".repeat(64) });
  assert.equal((await cmd("claim", u, p, { id: old.id })).error, "challenge");
  const current = await cmd("reserve");
  assert.equal((await cmd("claim", other, p, { id: current.id })).error, "challenge");
  assert.equal((await cmd("claim", u, p, { id: current.id })).success, true);
  assert.equal((await cmd("issue", other, p, { hash: "c".repeat(64) })).error, "linked");
  assert.equal((await cmd("mine")).playerId, p);
  assert.equal(await cmd("verified", null), true);
  await cmd("save", u, p, {
    trackId: "6rqhFgbbKwnb9MLmUQDhG6",
    title: "Track",
    thumbnailUrl: null,
  });
  assert.deepEqual(await cmd("read", null), {
    trackId: "6rqhFgbbKwnb9MLmUQDhG6",
    title: "Track",
    thumbnailUrl: null,
  });
  assert.equal((await cmd("unlink", other)).error, "owner");
  for (let i = 0; i < 10; i++) assert.equal((await cmd("preview")).success, true);
  assert.equal((await cmd("preview")).error, "rate");
  await cmd("unlink");
  assert.equal(await cmd("verified", null), false);
  assert.equal(await cmd("read", null), null);
  await cmd("issue", u, p, { hash: "d".repeat(64) });
  assert.equal((await cmd("issue", u, p, { hash: "e".repeat(64) })).error, "rate");
  const challenge = await cmd("reserve");
  for (let i = 1; i < 5; i++) {
    await db.query(
      "update profile_music_challenges set last_attempt_at=now()-interval '11 seconds' where id=$1",
      [challenge.id],
    );
    assert.ok((await cmd("reserve")).id);
  }
  await db.query(
    "update profile_music_challenges set last_attempt_at=now()-interval '11 seconds' where id=$1",
    [challenge.id],
  );
  assert.equal((await cmd("reserve")).error, "challenge");
  await db.exec("set role authenticated");
  await assert.rejects(
    () => db.query("select * from profile_music_challenges"),
    /permission denied/,
  );
  await assert.rejects(() => cmd("issue", u, p, { hash: "f".repeat(64) }), /permission denied/);
  await db.exec("reset role");
  await db.exec("set role anon");
  await assert.rejects(() => cmd("read", null), /permission denied/);
  await db.exec("reset role");
  const u3 = "44444444-4444-4444-8444-444444444444";
  const u4 = "55555555-5555-4555-8555-555555555555";
  const p2 = "66666666-6666-4666-8666-666666666666";
  await db.query("insert into auth.users values($1),($2)", [u3, u4]);
  await cmd("issue", u3, p2, { hash: "a".repeat(64) });
  await cmd("issue", u4, p2, { hash: "b".repeat(64) });
  const c3 = await cmd("reserve", u3, p2);
  const c4 = await cmd("reserve", u4, p2);
  const claims = await Promise.all([
    cmd("claim", u3, p2, { id: c3.id }),
    cmd("claim", u4, p2, { id: c4.id }),
  ]);
  assert.equal(claims.filter((r) => r.success).length, 1);
  assert.equal(claims.filter((r) => r.error === "linked").length, 1);
  const losingUser = claims[0].success ? u4 : u3;
  const p3 = "77777777-7777-4777-8777-777777777777";
  await cmd("issue", losingUser, p3, { hash: "c".repeat(64) });
  await db.query(
    "update profile_music_challenges set expires_at=now()-interval '1 second' where user_id=$1",
    [losingUser],
  );
  assert.equal((await cmd("reserve", losingUser, p3)).error, "challenge");
  const rls = await db.query(
    "select relrowsecurity from pg_class where relname like 'profile_music_%' and relkind='r'",
  );
  assert.equal(rls.rows.length, 4);
  assert.ok(rls.rows.every((r) => r.relrowsecurity));
  await db.close();
});

test("Spotify metadata uses bounded official endpoint and ignores supplied embed HTML", async () => {
  const calls = [];
  const { fetchSpotifyMusic } = questHarness(
    {},
    {
      URL,
      AbortSignal,
      TextDecoder,
      fetch: async (url, init) => {
        calls.push({ url, init });
        return new Response(
          JSON.stringify({
            title: "Sample song",
            thumbnail_url: "https://i.scdn.co/image/sample",
            html: "<script>bad()</script>",
          }),
        );
      },
    },
  ).load("@/lib/profile-music/profile-music.spotify.server");
  const music = await fetchSpotifyMusic("https://open.spotify.com/track/6rqhFgbbKwnb9MLmUQDhG6");
  assert.equal(music.title, "Sample song");
  assert.equal(music.html, undefined);
  assert.match(calls[0].url, /^https:\/\/open.spotify.com\/oembed\?/);
  assert.equal(calls[0].init.redirect, "error");
  assert.ok(calls[0].init.signal);
  for (const [thumbnail, allowed] of [
    ["https://image-cdn-fa.spotifycdn.com/image/sample", true],
    ["https://spotifycdn.com.evil.test/image/sample", false],
    ["https://i.scdn.co.evil.test/image/sample", false],
  ]) {
    const service = questHarness(
      {},
      {
        URL,
        AbortSignal,
        TextDecoder,
        fetch: async () =>
          new Response(JSON.stringify({ title: "Song", thumbnail_url: thumbnail })),
      },
    ).load("@/lib/profile-music/profile-music.spotify.server");
    const result = await service.fetchSpotifyMusic(
      "https://open.spotify.com/track/6rqhFgbbKwnb9MLmUQDhG6",
    );
    assert.equal(result.thumbnailUrl, allowed ? thumbnail : null);
  }
  const failed = questHarness(
    {},
    { URL, AbortSignal, TextDecoder, fetch: async () => new Response("x".repeat(70000)) },
  ).load("@/lib/profile-music/profile-music.spotify.server");
  await assert.rejects(
    () => failed.fetchSpotifyMusic("https://open.spotify.com/track/6rqhFgbbKwnb9MLmUQDhG6"),
    /Chưa tải được/,
  );
});

test("verification checks a fresh UUID-bound game response and never claims an unmatched bio", async () => {
  const playerId = "33333333-3333-4333-8333-333333333333";
  const code = "SDY-1234567890ABCDEF12345678";
  const hash = await hashProfileCode(code);
  const calls = [];
  let remote = { id: playerId, personalMessage: code };
  const api = questHarness(
    {
      "@tanstack/react-start": {
        createServerFn: () => {
          let validate = (v) => v;
          return {
            validator(fn) {
              validate = fn;
              return this;
            },
            handler(fn) {
              return (options) => fn({ data: validate(options?.data) });
            },
          };
        },
      },
      "@/lib/profile-music/profile-music.db.server": {
        caller: async () => "session-user",
        command: async (action, userId, id, payload) => {
          calls.push({ action, userId, id, payload });
          return action === "reserve" ? { id: "reservation", hash } : { success: true };
        },
      },
      "@/lib/wov/wov-client.server": {
        wovFetch: async (path, key, signal) => {
          assert.equal(path, `players/${playerId}`);
          assert.equal(key, undefined);
          assert.ok(signal);
          return remote;
        },
      },
    },
    { AbortSignal },
  ).load("@/lib/profile-music");
  assert.equal(
    (await api.verifyProfileChallenge({ data: { playerId, userId: "forged" } })).success,
    true,
  );
  assert.equal(calls[1].action, "claim");
  assert.equal(calls[1].userId, "session-user");
  calls.length = 0;
  remote = { id: playerId, personalMessage: `prefix ${code}` };
  assert.equal((await api.verifyProfileChallenge({ data: { playerId } })).success, false);
  assert.equal(calls.length, 1);
  remote = { id: "44444444-4444-4444-8444-444444444444", personalMessage: code };
  assert.equal((await api.verifyProfileChallenge({ data: { playerId } })).success, false);
});
