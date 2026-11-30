import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";

const MAX_JSON = 2 * 1024 * 1024;
const MAX_FILE = 512 * 1024;
const invalid = () =>
  new Error("Chọn sticker Lottie vector hợp lệ, tối đa 10 giây và 512 KB sau nén.");
type JsonObject = Record<string, unknown>;
function object(value: unknown): value is JsonObject {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function validateAnimation(value: unknown): JsonObject {
  if (!object(value)) throw invalid();
  const { w, h, fr, ip, op } = value;
  if (
    ![w, h, fr, ip, op].every((n) => typeof n === "number" && Number.isFinite(n)) ||
    typeof w !== "number" ||
    typeof h !== "number" ||
    typeof fr !== "number" ||
    typeof ip !== "number" ||
    typeof op !== "number" ||
    w <= 0 ||
    h <= 0 ||
    w > 2048 ||
    h > 2048 ||
    fr < 1 ||
    fr > 120 ||
    ip < 0 ||
    op <= ip ||
    (op - ip) / fr > 10 ||
    !Array.isArray(value["layers"])
  )
    throw invalid();
  // Bake only the declarative path aliases used by Bodymovin exports. Never evaluate JS.
  function bakeLayers(items: unknown[]) {
    for (const item of items) {
      if (!object(item)) throw invalid();
      const shapes = Array.isArray(item["shapes"]) ? item["shapes"] : [];
      const aliases = new Set<JsonObject>();
      function bake(node: unknown, depth = 0): void {
        if (depth > 60) throw invalid();
        if (Array.isArray(node)) {
          node.forEach((child) => bake(child, depth + 1));
          return;
        }
        if (!object(node)) return;
        if (typeof node["x"] === "string") {
          const match =
            /^\s*var \$bm_rt;\s*\$bm_rt\s*=\s*content\('([^']+)'\)\.content\('([^']+)'\)\.path;?\s*$/.exec(
              node["x"],
            );
          if (!match || aliases.has(node)) throw invalid();
          aliases.add(node);
          const group = shapes.find((shape) => object(shape) && shape["nm"] === match[1]);
          const contents = object(group) && Array.isArray(group["it"]) ? group["it"] : [];
          const path = contents.find(
            (shape) => object(shape) && shape["nm"] === match[2] && shape["ty"] === "sh",
          );
          const property = object(path) ? path["ks"] : null;
          // Some exports retain an alias to a deleted group; the player uses baked keyframes.
          if (!object(property)) {
            delete node["x"];
            aliases.delete(node);
            return;
          }
          if (property === node) {
            delete node["x"];
            aliases.delete(node);
            return;
          }
          bake(property, depth + 1);
          node["a"] = property["a"];
          node["k"] = JSON.parse(JSON.stringify(property["k"]));
          delete node["x"];
          aliases.delete(node);
        }
        for (const child of Object.values(node)) bake(child, depth + 1);
      }
      bake(shapes);
    }
  }
  bakeLayers(value["layers"]);
  if (Array.isArray(value["assets"])) {
    for (const asset of value["assets"]) {
      if (object(asset) && Array.isArray(asset["layers"])) bakeLayers(asset["layers"]);
    }
  }
  let nodes = 0;
  function inspect(item: unknown, depth = 0) {
    if (++nodes > 200_000 || depth > 60) throw invalid();
    if (Array.isArray(item)) {
      for (const child of item) inspect(child, depth + 1);
      return;
    }
    if (!object(item)) return;
    for (const [key, child] of Object.entries(item)) {
      if (
        ["__proto__", "prototype", "constructor", "fonts", "chars", "segments"].includes(key) ||
        (typeof child === "string" && ["x", "p", "u", "fPath"].includes(key))
      )
        throw invalid();
      inspect(child, depth + 1);
    }
  }
  inspect(value);
  const assets = Array.isArray(value["assets"]) ? value["assets"] : [];
  if (assets.length > 100) throw invalid();
  const comps = new Map<string, unknown[]>();
  for (const asset of assets) {
    if (
      !object(asset) ||
      typeof asset["id"] !== "string" ||
      !Array.isArray(asset["layers"]) ||
      comps.has(asset["id"])
    )
      throw invalid();
    comps.set(asset["id"], asset["layers"]);
  }
  let layerCount = 0;
  function layers(items: unknown[], trail: string[], depth: number) {
    if (depth > 20) throw invalid();
    const parents = new Map<number, number>();
    for (const layer of items) {
      if (++layerCount > 2000 || !object(layer) || ![0, 1, 3, 4].includes(layer["ty"] as number))
        throw invalid();
      if (typeof layer["ind"] === "number" && typeof layer["parent"] === "number")
        parents.set(layer["ind"], layer["parent"]);
      if (layer["ty"] === 0) {
        if (typeof layer["refId"] !== "string" || trail.includes(layer["refId"])) throw invalid();
        const children = comps.get(layer["refId"]);
        if (!children) throw invalid();
        layers(children, [...trail, layer["refId"]], depth + 1);
      }
    }
    for (const index of parents.keys()) {
      const seen = new Set<number>();
      let current: number | undefined = index;
      while (current !== undefined) {
        if (seen.has(current)) throw invalid();
        seen.add(current);
        current = parents.get(current);
      }
    }
  }
  layers(value["layers"], [], 0);
  // Validate even unused compositions; only bounded vector data reaches the player.
  for (const [id, children] of comps) layers(children, [id], 0);
  return value;
}

/** Read a single vector animation, without expressions, external resources or executable data. */
export function readLottie(bytes: Uint8Array): JsonObject {
  if (!bytes.length || bytes.length > MAX_JSON) throw invalid();
  let json = bytes;
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    let total = 0,
      entries = 0;
    const seen = new Set<string>();
    const files = unzipSync(bytes, {
      filter: (file) => {
        total += file.originalSize;
        entries++;
        if (
          entries > 3 ||
          total > MAX_JSON ||
          file.originalSize > MAX_JSON ||
          seen.has(file.name) ||
          !/^(manifest\.json|(?:animations|a)\/[\w-]+\.json)$/.test(file.name)
        )
          throw invalid();
        seen.add(file.name);
        return true;
      },
    });
    const manifestBytes = files["manifest.json"];
    if (!manifestBytes) throw invalid();
    const manifest: unknown = JSON.parse(strFromU8(manifestBytes));
    if (
      !object(manifest) ||
      !Array.isArray(manifest["animations"]) ||
      manifest["animations"].length !== 1
    )
      throw invalid();
    const entry: unknown = manifest["animations"][0];
    if (!object(entry) || typeof entry["id"] !== "string" || !/^[\w-]+$/.test(entry["id"]))
      throw invalid();
    const animation = files[`animations/${entry["id"]}.json`] ?? files[`a/${entry["id"]}.json`];
    if (!animation || Object.keys(files).length !== 2) throw invalid();
    json = animation;
  }
  return validateAnimation(JSON.parse(strFromU8(json)));
}

/** Repack JSON without whitespace; preserve every animation value and its original timeline. */
export function packLottie(bytes: Uint8Array) {
  const animation = readLottie(bytes);
  const packed = zipSync(
    {
      "manifest.json": strToU8(
        JSON.stringify({
          version: "1.0",
          animations: [{ id: "sticker", loop: true, autoplay: true }],
        }),
      ),
      "animations/sticker.json": strToU8(JSON.stringify(animation)),
    },
    { level: 9 },
  );
  const output =
    bytes[0] === 0x50 && bytes[1] === 0x4b && bytes.length < packed.length ? bytes : packed;
  if (output.length > MAX_FILE) throw invalid();
  return {
    bytes: output,
    width: Number(animation["w"]),
    height: Number(animation["h"]),
    animation,
  };
}
