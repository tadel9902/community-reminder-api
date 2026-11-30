import test from "node:test";
import assert from "node:assert/strict";
import { questHarness } from "./helpers/quest-harness.mjs";

const id = "11111111-1111-4111-8111-111111111111";
const otherId = "22222222-2222-4222-8222-222222222222";
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};

function serverHarness({
  links = [{ player_id: id }],
  fetchPlayer,
  dbError = null,
  rankings = null,
} = {}) {
  let now = 1000;
  const calls = { database: 0, players: 0, fields: null, limit: null, orders: [] };
  const db = {
    in() {
      return db;
    },
    select(fields) {
      calls.fields = fields;
      return db;
    },
    order(field, options) {
      calls.orders.push([field, options.ascending]);
      return db;
    },
    limit(limit) {
      calls.limit = limit;
      return Promise.resolve({
        data: links.map((link) => ({ profile_music_tracks: null, ...link })),
        error: dbError,
      });
    },
  };
  const load = questHarness(
    {
      "@/lib/search/profile-showcase-ranking.server": {
        rankedVerifiedProfiles: async () => rankings,
      },
      "@/integrations/supabase/client.server": {
        supabaseAdmin: {
          from(table) {
            assert.equal(table, "profile_music_links");
            calls.database++;
            return db;
          },
        },
      },
      "@/lib/wov/server": {
        wovFetch: async (path) => {
          calls.players++;
          return fetchPlayer
            ? fetchPlayer(path)
            : { id: path.split("/")[1], username: "Player", privateField: "secret" };
        },
        toCard: (raw) => ({
          ...raw,
          avatarUrl: "https://example.com/avatar.png",
          profileImageUrl: null,
        }),
      },
    },
    { Date: { now: () => now }, AbortSignal },
  ).load("@/lib/search/search-showcase.server");
  return {
    ...load,
    calls,
    advance: (ms) => {
      now += ms;
    },
  };
}

test("verified source, bounded public projection and single-flight five-minute cache", async () => {
  const pending = deferred();
  const model = serverHarness({ fetchPlayer: () => pending.promise });
  const first = model.getVerifiedPosters();
  const second = model.getVerifiedPosters();
  assert.equal(first, second);
  pending.resolve({ id, username: "Player", user_id: "private-owner", token: "private" });
  const result = await first;
  assert.equal(model.calls.database, 1);
  assert.equal(model.calls.players, 1);
  assert.equal(model.calls.fields, "player_id, profile_music_tracks(track_id, title)");
  assert.equal(model.calls.limit, 6);
  assert.equal(model.calls.orders[0][0], "verified_at");
  assert.equal(model.calls.orders[0][1], false);
  assert.deepEqual(Object.keys(result[0]).sort(), ["id", "music", "username", "verified"]);
  assert.equal(result[0].verified, true);
  await model.getVerifiedPosters();
  model.advance(299999);
  await model.getVerifiedPosters();
  assert.equal(model.calls.players, 1);
  model.advance(1);
  await model.getVerifiedPosters();
  assert.equal(model.calls.database, 2);
  assert.equal(model.calls.players, 2);
});

test("empty verified list is cached and never fetches game profiles", async () => {
  const model = serverHarness({ links: [] });
  assert.equal((await model.getVerifiedPosters()).length, 0);
  await model.getVerifiedPosters();
  assert.equal(model.calls.database, 1);
  assert.equal(model.calls.players, 0);
});

test("ranking invalidation reuses the five-minute player identity cache", async () => {
  const model = serverHarness();
  await model.getVerifiedPosters();
  model.invalidateVerifiedPosters();
  await model.getVerifiedPosters();
  assert.equal(model.calls.database, 2);
  assert.equal(model.calls.players, 1);
});

test("server orders poster cards by the aggregate ranking instead of database return order", async () => {
  const model = serverHarness({
    links: [{ player_id: id }, { player_id: otherId }],
    rankings: [
      { playerId: otherId, rank: 1, visits7d: 12 },
      { playerId: id, rank: 2, visits7d: 3 },
    ],
  });
  const posters = await model.getVerifiedPosters();
  assert.equal(posters[0].id, otherId);
  assert.equal(posters[0].rank, 1);
  assert.equal(posters[0].visits7d, 12);
  assert.equal(posters[1].id, id);
});

test("failed profiles and mismatched IDs are excluded", async () => {
  const model = serverHarness({
    links: [{ player_id: id }, { player_id: otherId }],
    fetchPlayer: (path) =>
      path.endsWith(id) ? { id, username: "Good" } : { id: "wrong", username: "Wrong" },
  });
  const posters = await model.getVerifiedPosters();
  assert.equal(posters.length, 1);
  assert.equal(posters[0].id, id);
});

test("database and upstream failures back off and recover without caching stale verification", async () => {
  let failure = true;
  const model = serverHarness({
    fetchPlayer: () => {
      if (failure) throw new Error("upstream");
      return { id, username: "Recovered" };
    },
  });
  await assert.rejects(model.getVerifiedPosters());
  await assert.rejects(model.getVerifiedPosters());
  assert.equal(model.calls.database, 1);
  model.advance(30000);
  failure = false;
  assert.equal((await model.getVerifiedPosters())[0].username, "Recovered");
  const denied = serverHarness({ dbError: { message: "private database details" } });
  await assert.rejects(denied.getVerifiedPosters(), (error) => !error.message.includes("private"));
  assert.equal(denied.calls.players, 0);
});

function selectionHarness(fetchPlayer, schedule) {
  const results = [];
  const calls = [];
  const cleanups = [];
  const states = [];
  const model = questHarness(
    {
      react: {
        useState: (value) => [value, (next) => states.push(next)],
        useRef: (value) => ({ current: value }),
        useEffect: (effect) => {
          cleanups.push(effect());
        },
      },
      "@tanstack/react-query": {
        useQueryClient: () => ({ setQueryData() {} }),
        useQuery: () => ({ data: [], isPending: false }),
        useMutation: ({ mutationFn }) => ({ mutateAsync: mutationFn }),
      },
      "@/lib/search": {
        getPlayerById: ({ data }) => {
          calls.push(data.id);
          return fetchPlayer(data.id);
        },
      },
      "@/lib/errors": { publicErrorMessage: () => "Try again" },
    },
    {
      window: { matchMedia: () => ({ matches: true }) },
      AbortController,
      clearTimeout,
      setTimeout: schedule ?? ((fn, duration) => (duration === 15000 ? 0 : setTimeout(fn, 0))),
    },
  )
    .load("@/components/search/useVerifiedShowcase")
    .useVerifiedShowcase((result) => results.push(result));
  return {
    model,
    results,
    calls,
    states,
    unmount: () => cleanups.forEach((cleanup) => cleanup?.()),
  };
}

test("poster selection always fetches fresh and suppresses duplicate clicks", async () => {
  const request = deferred();
  const { model, calls, results } = selectionHarness(() => request.promise);
  const first = model.select(id);
  await model.select(id);
  assert.equal(calls.length, 1);
  request.resolve({ player: { id, username: "Fresh" } });
  await first;
  assert.equal(results.length, 1);
  model.reset();
  await model.select(id);
  assert.equal(calls.length, 2);
});

test("reset and unmount ignore late results; retry can recover", async () => {
  const pending = deferred();
  const { model, results, unmount } = selectionHarness(() => pending.promise);
  const first = model.select(id);
  model.reset();
  pending.resolve({ player: { id } });
  await first;
  assert.equal(results.length, 0);
  const next = model.select(id);
  unmount();
  await next;
  assert.equal(results.length, 0);
  let fails = true;
  const recovery = selectionHarness(async () => {
    if (fails) throw new Error("Network");
    return { player: { id } };
  });
  await recovery.model.select(id);
  assert.equal(recovery.results.length, 0);
  fails = false;
  await recovery.model.select(id);
  assert.equal(recovery.results.length, 1);
});

test("a hung profile request times out and its late result cannot open a card", async () => {
  const pending = deferred();
  let deadline;
  const { model, states, results } = selectionHarness(
    () => pending.promise,
    (fn, duration) => {
      if (duration === 15000) {
        deadline = fn;
        return 0;
      }
      return setTimeout(fn, 0);
    },
  );
  const opening = model.select(id);
  deadline();
  await opening;
  assert.ok(states.includes("Try again"));
  pending.resolve({ player: { id } });
  await Promise.resolve();
  assert.equal(results.length, 0);
});

test("public music projection handles both join shapes without account data or profile images", async () => {
  const track = { track_id: "1hPbWyZnUPaeAWbOSKwkXJ", title: "Song", user_id: "private" };
  for (const relation of [track, [track], null, []]) {
    const model = serverHarness({ links: [{ player_id: id, profile_music_tracks: relation }] });
    const [poster] = await model.getVerifiedPosters();
    assert.equal(
      poster.music?.trackId ?? null,
      relation === null || (Array.isArray(relation) && !relation.length) ? null : track.track_id,
    );
    assert.equal("avatarUrl" in poster, false);
    assert.equal("profileImageUrl" in poster, false);
    assert.equal("user_id" in (poster.music ?? {}), false);
  }
});
