import test from "node:test";
import assert from "node:assert/strict";
import { questHarness } from "./helpers/quest-harness.mjs";

const trackId = "0AAMnNeIc6CdnfNU85GwCH";
const url = `https://open.spotify.com/track/${trackId}?si=cc99e8d0917c43d6`;
function embed(entity = {}) {
  return `<script>alert('never execute')</script><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(
    {
      props: {
        pageProps: {
          state: {
            data: { entity: { type: "track", id: trackId, title: "Self Love", ...entity } },
          },
        },
      },
    },
  )}</script>`;
}
function service(fetch) {
  return questHarness({}, { URL, AbortSignal, TextDecoder, fetch }).load(
    "@/lib/profile-music/profile-music.spotify.server",
  );
}
for (const status of [403, 429, 503])
  test(`official embed metadata recovers from oEmbed HTTP ${status}`, async () => {
    const calls = [];
    const api = service(async (endpoint, options) => {
      calls.push(endpoint);
      assert.equal(options.redirect, "error");
      assert.ok(options.signal);
      return endpoint.includes("/oembed?")
        ? new Response("unavailable", { status })
        : new Response(
            embed({
              visualIdentity: {
                image: [{ url: "https://image-cdn-ak.spotifycdn.com/image/cover" }],
              },
            }),
          );
    });
    const music = await api.fetchSpotifyMusic(url);
    assert.equal(music.trackId, trackId);
    assert.equal(music.title, "Self Love");
    assert.equal(music.thumbnailUrl, "https://image-cdn-ak.spotifycdn.com/image/cover");
    assert.equal(calls.length, 2);
    assert.equal(calls[1], `https://open.spotify.com/embed/track/${trackId}`);
    assert.equal(music.html, undefined);
  });
test("network failure of oEmbed can use the official embed; null or malformed artwork does not reject a valid title", async () => {
  const api = service(async (endpoint) => {
    if (endpoint.includes("/oembed?")) throw new TypeError("fetch failed");
    return new Response(embed({ visualIdentity: { image: [{ url: "javascript:alert(1)" }] } }));
  });
  assert.equal((await api.fetchSpotifyMusic(url)).thumbnailUrl, null);
  let calls = 0;
  const noArtwork = service(async () => {
    calls++;
    return new Response(JSON.stringify({ title: "Song", thumbnail_url: null }));
  });
  assert.equal((await noArtwork.fetchSpotifyMusic(url)).thumbnailUrl, null);
  assert.equal(calls, 1);
});
for (const [name, html] of [
  ["wrong track ID", embed({ id: "4Q9Vi3NqzpmGHImi6EWR5M" })],
  ["album instead of track", embed({ type: "album" })],
  ["oversized response", "x".repeat(256 * 1024 + 1)],
])
  test(`fallback rejects ${name}`, async () => {
    const api = service(async (endpoint) =>
      endpoint.includes("/oembed?")
        ? new Response("unavailable", { status: 503 })
        : new Response(html),
    );
    await assert.rejects(api.fetchSpotifyMusic(url), /Chưa tải được bài hát/);
  });
test("invalid URLs never trigger either Spotify fetch", async () => {
  let calls = 0;
  const api = service(async () => {
    calls++;
    return new Response(embed());
  });
  await assert.rejects(
    api.fetchSpotifyMusic(`https://open.spotify.com.evil.test/track/${trackId}`),
  );
  assert.equal(calls, 0);
});

test("both metadata providers unavailable still return the requested track with a neutral label", async () => {
  const api = service(async () => new Response("blocked upstream", { status: 403 }));
  const music = await api.fetchSpotifyMusic(url);
  assert.equal(music.trackId, trackId);
  assert.equal(music.title, "Spotify");
  assert.equal(music.thumbnailUrl, null);
  assert.equal(music.metadataUnavailable, true);
});
test("hosting fetch errors from both sources do not prevent the official player preview", async () => {
  const api = service(async () => {
    throw new Error("Network connection lost.");
  });
  const music = await api.fetchSpotifyMusic(url);
  assert.equal(music.trackId, trackId);
  assert.equal(music.metadataUnavailable, true);
});
test("unusable upstream HTML is never rendered or treated as song metadata", async () => {
  const api = service(async (endpoint) =>
    endpoint.includes("/oembed?")
      ? new Response("blocked", { status: 403 })
      : new Response("<script>alert('bad')</script>"),
  );
  const music = await api.fetchSpotifyMusic(url);
  assert.equal(music.title, "Spotify");
  assert.equal(music.metadataUnavailable, true);
  assert.equal(music.html, undefined);
});
test("a confirmed 404 is not silently accepted as an available track", async () => {
  const api = service(async () => new Response("Not found", { status: 404 }));
  await assert.rejects(api.fetchSpotifyMusic(url), /Chưa tải được/);
});
