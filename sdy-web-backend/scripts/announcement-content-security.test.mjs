import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import { encode, decode } from "jpeg-js";

async function loadModules() {
  const context = vm.createContext({ URL, TextEncoder, Uint8Array, atob });
  const cache = new Map();
  async function load(name) {
    if (cache.has(name)) return cache.get(name);
    let module;
    const mocks = {
      zod: { z },
      "jpeg-js": { decode },
      "./announcement.db.server": { announcementDb: {} },
    };
    if (mocks[name])
      module = new vm.SyntheticModule(
        Object.keys(mocks[name]),
        function () {
          for (const [key, value] of Object.entries(mocks[name])) this.setExport(key, value);
        },
        { context },
      );
    else {
      const path =
        name === "dismissal"
          ? "src/components/announcement/announcement-dismissal.ts"
          : `src/lib/announcement/${name.replace("./", "")}.ts`;
      const source = ts.transpileModule(await readFile(path, "utf8"), {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
      }).outputText;
      module = new vm.SourceTextModule(source, { context });
    }
    cache.set(name, module);
    await module.link(load);
    return module;
  }
  const types = await load("./announcement.types");
  await types.evaluate();
  const image = await load("./announcement.images.server");
  await image.evaluate();
  const dismissal = await load("dismissal");
  await dismissal.evaluate();
  return {
    types: types.namespace,
    image: image.namespace,
    dismissal: dismissal.namespace,
    doc: cache.get("./announcement.document").namespace,
  };
}
const modules = await loadModules();
const doc = {
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: "Thông báo" }] }],
};
const payload = {
  title: "Cập nhật",
  document: doc,
  type: "info",
  showDismissButton: true,
  action: null,
};
test("headings H1-H6, formatting, lists and inline images are accepted", () => {
  for (const level of [1, 2, 3, 4, 5, 6])
    assert.equal(
      modules.types.announcementPayloadSchema.safeParse({
        ...payload,
        document: {
          type: "doc",
          content: [
            {
              type: "heading",
              attrs: { level },
              content: [
                {
                  type: "text",
                  text: "Heading",
                  marks: [{ type: "bold" }, { type: "italic" }, { type: "underline" }],
                },
              ],
            },
          ],
        },
      }).success,
      true,
    );
  assert.equal(
    modules.types.announcementDraftSchema.safeParse({ ...payload, title: "" }).success,
    true,
  );
});
test("unsafe links, arbitrary HTML, invalid trees and oversized content are rejected", () => {
  for (const url of [
    "javascript:alert(1)",
    "data:text/html,hi",
    "//evil.invalid",
    "/\\evil.invalid",
    "http://example.com",
  ])
    assert.equal(
      modules.types.announcementPayloadSchema.safeParse({
        ...payload,
        action: { label: "Mở", url },
      }).success,
      false,
    );
  for (const url of ["/about", "https://example.com/"])
    assert.equal(
      modules.types.announcementPayloadSchema.safeParse({
        ...payload,
        action: { label: "Mở", url },
      }).success,
      true,
    );
  for (const document of [
    { type: "doc", content: [{ type: "script", text: "alert(1)" }] },
    { type: "doc", content: [{ type: "text", text: "bad" }] },
    { type: "doc", content: [{ type: "paragraph", attrs: { onclick: "evil" } }] },
    {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "x".repeat(20001) }] }],
    },
  ])
    assert.equal(
      modules.types.announcementPayloadSchema.safeParse({ ...payload, document }).success,
      false,
    );
  const image = {
    type: "image",
    attrs: { assetId: "11111111-1111-4111-8111-111111111111", alt: "Ảnh", caption: "" },
  };
  assert.equal(
    modules.types.announcementPayloadSchema.safeParse({
      ...payload,
      document: { type: "doc", content: Array(6).fill(image) },
    }).success,
    false,
  );
});
test("actual JPEG pixels are decoded while spoofed, huge and corrupt images fail", () => {
  const jpeg = encode({ width: 4, height: 3, data: new Uint8Array(4 * 3 * 4).fill(255) }, 80).data;
  const result = modules.image.decodeAnnouncementImage(jpeg.toString("base64"));
  assert.equal(result.width, 4);
  assert.equal(result.height, 3);
  for (const bytes of [
    Buffer.from("<svg onload='evil'/>"),
    Buffer.from([255, 216, 255, 192, 0, 8, 8, 0, 3, 0, 4, 0, 255, 217]),
    Buffer.alloc(358401),
  ])
    assert.throws(() => modules.image.decodeAnnouncementImage(bytes.toString("base64")));
});
test("legacy dismissals survive migration, only new published versions reappear", () => {
  const version = {
    announcement_id: "old-id",
    version: 1,
    legacy_updated_at: "2026-10-13T12:00:00+00:00",
  };
  const storage = {
    getItem: (key) =>
      ({
        sdy_dismissed_announcement_id: "old-id",
        sdy_dismissed_announcement_updated_at: "2026-10-13T12:00:00.000Z",
      })[key] ?? null,
  };
  assert.equal(modules.dismissal.announcementWasDismissed(version, storage), true);
  assert.equal(
    modules.dismissal.announcementWasDismissed({ ...version, version: 2 }, storage),
    false,
  );
  assert.equal(
    modules.dismissal.announcementWasDismissed(version, {
      getItem: () => {
        throw new Error("disabled");
      },
    }),
    false,
  );
});

test("HeSai dismissal storage is independent from web and legacy dismissals", () => {
  const version = { announcement_id: "shared-test-id", version: 1, legacy_updated_at: null };
  const key = modules.dismissal.announcementKey(version);
  const web = { getItem: (name) => (name === "sdy_dismissed_announcement_version" ? key : null) };
  const hesai = {
    getItem: (name) => (name === "hesai_dismissed_announcement_version" ? key : null),
  };
  assert.equal(modules.dismissal.announcementWasDismissed(version, web, "web"), true);
  assert.equal(modules.dismissal.announcementWasDismissed(version, web, "hesai"), false);
  assert.equal(modules.dismissal.announcementWasDismissed(version, hesai, "hesai"), true);
  assert.equal(modules.dismissal.announcementWasDismissed(version, hesai, "web"), false);
});
