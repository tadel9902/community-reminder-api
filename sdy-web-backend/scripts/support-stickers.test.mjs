import test from "node:test";
import assert from "node:assert/strict";
import * as fflate from "fflate";
import { questHarness } from "./helpers/quest-harness.mjs";

const codec = questHarness({ fflate }).load("@/components/ui/lottie-codec");
const good = { v: "5.12.2", w: 320, h: 320, fr: 30, ip: 0, op: 72, layers: [] };
const encode = (value) => fflate.strToU8(JSON.stringify(value));

test("a synthetic sticker preserves decoded vector data and timeline when packed", () => {
  const source = encode({ ...good, w: 700, h: 700 });
  const packed = codec.packLottie(source);
  assert.deepEqual(codec.readLottie(packed.bytes), codec.readLottie(source));
  assert.equal(packed.animation.fr, 30);
  assert.equal((packed.animation.op - packed.animation.ip) / packed.animation.fr, 2.4);
  assert.ok(packed.bytes.length < 512 * 1024);
  assert.equal(packed.width, 700);
  assert.equal(packed.height, 700);
});

for (const [name, data] of [
  ["PNG", new Uint8Array([137, 80, 78, 71])],
  ["oversized JSON", new Uint8Array(2 * 1024 * 1024 + 1)],
  ["invalid JSON", fflate.strToU8("not json")],
  ["remote asset", encode({ ...good, assets: [{ id: "image", p: "https://evil.invalid/a.png" }] })],
  ["external font", encode({ ...good, fonts: { list: [{ fPath: "https://evil.invalid/font" }] } })],
  [
    "code expression",
    encode({
      ...good,
      layers: [{ ty: 4, shapes: [{ ks: { x: "fetch('https://evil.invalid')" } }] }],
    }),
  ],
  ["long animation", encode({ ...good, op: 301 })],
  ["invalid frame rate", encode({ ...good, fr: 0 })],
  ["large canvas", encode({ ...good, w: 99999 })],
  [
    "parent cycle",
    encode({
      ...good,
      layers: [
        { ty: 3, ind: 1, parent: 2 },
        { ty: 3, ind: 2, parent: 1 },
      ],
    }),
  ],
  [
    "comp cycle",
    encode({
      ...good,
      layers: [{ ty: 0, refId: "loop" }],
      assets: [{ id: "loop", layers: [{ ty: 0, refId: "loop" }] }],
    }),
  ],
  ["image layer", encode({ ...good, layers: [{ ty: 2 }] })],
  [
    "prototype key",
    fflate.strToU8(JSON.stringify(good).replace('"layers":[]', '"layers":[],"__proto__":{}')),
  ],
])
  test(`rejects ${name} before rendering or storage`, () =>
    assert.throws(() => codec.packLottie(data)));

test("bounded ZIP rejects path traversal and expansion beyond the JSON budget", () => {
  for (const files of [
    { "../bad.json": encode(good) },
    { "animations/huge.json": new Uint8Array(2 * 1024 * 1024 + 1) },
    { "manifest.json": encode({ animations: [{ id: "a" }, { id: "b" }] }) },
  ])
    assert.throws(() => codec.packLottie(fflate.zipSync(files)));
});

test("JSON input is compressed into a valid single-animation dotLottie", () => {
  const packed = codec.packLottie(encode({ ...good, nm: "static vector ".repeat(100) }));
  assert.equal(packed.bytes[0], 0x50);
  assert.ok(packed.bytes.length < encode({ ...good, nm: "static vector ".repeat(100) }).length);
  assert.equal(codec.readLottie(packed.bytes).w, 320);
});

function libraryHarness(admin = false) {
  const state = { admin, calls: [], failInsert: false, failStorage: false };
  const adminMiddleware = {};
  const db = {
    from() {
      return {
        insert: async () => {
          state.calls.push("insert");
          return { error: state.failInsert ? {} : null };
        },
      };
    },
    storage: {
      from: () => ({
        upload: async (path, bytes, opts) => {
          state.calls.push(["upload", path, bytes, opts]);
          return { error: state.failStorage ? {} : null };
        },
        remove: async (paths) => {
          state.calls.push(["remove", paths]);
          return { error: null };
        },
      }),
    },
  };
  const engine = questHarness({
    fflate,
    "@/integrations/supabase/access-middleware": { requireAdminAccess: adminMiddleware },
    "@/integrations/supabase/client.server": { supabaseAdmin: db },
    "@tanstack/react-start": {
      createServerFn: () => ({
        validators: (x) => x,
        middlewares: [],
        middleware(items) {
          this.middlewares = items;
          return this;
        },
        validator(fn) {
          this.validators = fn;
          return this;
        },
        handler(fn) {
          return async ({ data } = {}) => {
            if (this.middlewares.includes(adminMiddleware) && !state.admin)
              throw new Error("403 Admin required");
            return fn({ data: this.validators(data) });
          };
        },
      }),
    },
  }).load("@/lib/chat/chat.sticker-library.functions");
  return { engine, state };
}
const uploadData = {
  data: {
    name: "Library sticker",
    image: {
      kind: "sticker",
      base64: Buffer.from(codec.packLottie(encode(good)).bytes).toString("base64"),
    },
  },
};

test("CRM upload and delete require the existing server admin middleware before database access", async () => {
  const { engine, state } = libraryHarness(false);
  await assert.rejects(engine.uploadLibrarySticker(uploadData), /403/);
  await assert.rejects(engine.deleteLibrarySticker({ data: { id: crypto.randomUUID() } }), /403/);
  assert.equal(state.calls.length, 0);
});

test("admin upload validates Lottie, sets derived dimensions/MIME and cleans storage on insert failure", async () => {
  const { engine, state } = libraryHarness(true);
  await engine.uploadLibrarySticker(uploadData);
  assert.equal(state.calls[0][0], "upload");
  assert.ok(state.calls[0][1].endsWith(".lottie"));
  assert.equal(state.calls[0][3].contentType, "application/zip");
  assert.equal(state.calls[1], "insert");
  state.calls.length = 0;
  state.failInsert = true;
  await assert.rejects(engine.uploadLibrarySticker(uploadData));
  assert.equal(state.calls.at(-1)[0], "remove");
  state.calls.length = 0;
  await assert.rejects(
    engine.uploadLibrarySticker({
      data: {
        name: "bad",
        image: { kind: "sticker", base64: Buffer.from("<svg/>").toString("base64") },
      },
    }),
  );
  assert.equal(state.calls.length, 0);
});
