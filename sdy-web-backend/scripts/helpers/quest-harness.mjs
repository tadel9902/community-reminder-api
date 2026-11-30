import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";

// Executes the actual TypeScript modules with isolated, explicitly supplied dependencies.
// No environment secrets, network, or production database are exposed to this context.
export function questHarness(mocks = {}, globals = {}) {
  const cache = new Map();
  const context = vm.createContext({
    Date,
    atob,
    crypto: globalThis.crypto,
    TextEncoder,
    console: { error() {}, warn() {} },
    setTimeout: (fn) => {
      fn();
      return 0;
    },
    ...globals,
  });
  function resolve(id, base) {
    let file = id.startsWith("@/") ? path.resolve("src", id.slice(2)) : path.resolve(base, id);
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.ts");
    else if (!file.endsWith(".ts") && !file.endsWith(".tsx"))
      file += fs.existsSync(`${file}.ts`) ? ".ts" : ".tsx";
    return file;
  }
  const normalizedMocks = new Map(
    Object.entries(mocks).map(([id, value]) => [resolve(id, process.cwd()), value]),
  );
  function load(id, base = process.cwd()) {
    if (Object.hasOwn(mocks, id)) return mocks[id];
    if (id === "zod") return { z };
    const file = resolve(id, base);
    if (normalizedMocks.has(file)) return normalizedMocks.get(file);
    if (cache.has(file)) return cache.get(file).exports;
    const module = { exports: {} };
    cache.set(file, module);
    // Mirror Vite's production replacement when executing app modules in Node's VM.
    const source = fs.readFileSync(file, "utf8").replace(/\bimport\.meta\.env\.DEV\b/g, "false");
    const code = ts.transpileModule(source, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText;
    const wrapper = vm.runInContext(`(function(module,exports,require){${code}\n})`, context, {
      filename: file,
    });
    wrapper(module, module.exports, (child) => load(child, path.dirname(file)));
    return module.exports;
  }
  return { load };
}

export const core = "@/lib/autoskip/engine/core/wov-client.server";
export const notifications = "@/lib/autoskip/engine/chat/notification-sender.server";
export const settings = () => ({
  voteConfig: { minGold: 2, minGem: 1, timeMode: "duration", time: { minute: 1 } },
  priceConfig: { enabled: true, gold: 100, gem: 10 },
  vipConfig: { enabled: false, players: [] },
  allowDebt: false,
  notificationConfig: {},
});
export const state = (status = "VOTING") => ({
  executionToken: "test-token",
  status,
  clanId: "clan-a",
  phaseStartTime: new Date(Date.now() - 60000).toISOString(),
  processedQuestIds: [],
  activeQuest: { id: null, participants: [], operationId: "run" },
});
