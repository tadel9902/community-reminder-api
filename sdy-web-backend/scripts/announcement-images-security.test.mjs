import test from "node:test";
import assert from "node:assert/strict";
import { encode, decode } from "jpeg-js";
import { questHarness } from "./helpers/quest-harness.mjs";

function fixture() {
  const assets = [];
  const uploads = [];
  const removals = [];
  const signed = [];
  const state = { failInsert: false, failUpload: false };
  const storage = {
    from: () => ({
      upload: async (path, bytes, options) => {
        uploads.push({ path, bytes, options });
        return { error: state.failUpload ? new Error("storage") : null };
      },
      remove: async (paths) => {
        removals.push(...paths);
        return { error: null };
      },
      createSignedUrls: async (paths, ttl) => {
        signed.push({ paths, ttl });
        return {
          error: null,
          data: paths.map((path) => ({ path, signedUrl: `https://storage.test/${path}` })),
        };
      },
    }),
  };
  const db = {
    storage,
    from: () => ({
      insert: async (row) => {
        if (state.failInsert) return { error: new Error("db") };
        assets.push(row);
        return { error: null };
      },
      select: () => ({
        in: async (_column, ids) => ({
          error: null,
          data: assets.filter((asset) => ids.includes(asset.id)),
        }),
      }),
    }),
  };
  const h = questHarness({
    "jpeg-js": { decode },
    "@/lib/announcement/announcement.db.server": { announcementDb: db },
  });
  return {
    engine: h.load("@/lib/announcement/announcement.images.server"),
    state,
    assets,
    uploads,
    removals,
    signed,
  };
}
const jpeg = encode({ width: 4, height: 3, data: new Uint8Array(48).fill(255) }, 80).data.toString(
  "base64",
);
test("uploads derive image metadata, preserve actor and sign only stored asset paths", async () => {
  const h = fixture();
  const asset = await h.engine.uploadAnnouncementAsset(jpeg, "verified-admin");
  assert.equal(asset.width, 4);
  assert.equal(asset.height, 3);
  assert.equal(h.assets[0].created_by, "verified-admin");
  assert.equal(h.uploads[0].options.contentType, "image/jpeg");
  assert.match(asset.path, /^[a-f0-9-]{36}\.jpg$/);
  assert.equal(h.signed[0].ttl, 86400);
  await h.engine.signAnnouncementAssets([asset.id]);
  assert.equal(h.signed[1].ttl, 3600);
  await assert.rejects(h.engine.signAnnouncementAssets(["missing"]), /không tồn tại/);
});
test("database failure removes the newly uploaded file and corrupt images never upload", async () => {
  const h = fixture();
  h.state.failInsert = true;
  await assert.rejects(h.engine.uploadAnnouncementAsset(jpeg, "verified-admin"));
  assert.equal(h.removals.length, 1);
  assert.equal(h.removals[0], h.uploads[0].path);
  const other = fixture();
  await assert.rejects(
    other.engine.uploadAnnouncementAsset(btoa("<script>bad</script>"), "verified-admin"),
  );
  assert.equal(other.uploads.length, 0);
});
