import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import { toJSONAsync, fromJSON } from "seroval";

async function fixture(timeZone) {
  const notifications = [];
  const context = vm.createContext({
    ...(timeZone
      ? {
          Intl: {
            DateTimeFormat: class extends Intl.DateTimeFormat {
              constructor(locale, options) {
                super(locale, { ...options, timeZone });
              }
            },
          },
        }
      : {}),
    window: { dispatchEvent: (event) => notifications.push(event.detail) },
    CustomEvent: class {
      constructor(type, options) {
        this.type = type;
        this.detail = options.detail;
      }
    },
  });
  const modules = new Map();
  let account = null;
  const exports = {
    zod: { z },
    "@tanstack/react-start": {
      createMiddleware: () => ({
        client(handler) {
          this.clientHandler = handler;
          return this;
        },
        server(handler) {
          this.serverHandler = handler;
          return this;
        },
      }),
    },
    "./client": {
      supabase: {
        auth: {
          getSession: async () => ({
            data: { session: account ? { user: { id: account } } : null },
          }),
        },
      },
    },
  };
  async function load(name) {
    if (modules.has(name)) return modules.get(name);
    let module;
    if (exports[name]) {
      module = new vm.SyntheticModule(
        Object.keys(exports[name]),
        function () {
          for (const [key, value] of Object.entries(exports[name])) this.setExport(key, value);
        },
        { context },
      );
    } else {
      const source = await readFile(
        `src/integrations/supabase/${name.replace("./", "")}.ts`,
        "utf8",
      );
      const code = ts.transpileModule(source, {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
      }).outputText;
      module = new vm.SourceTextModule(code, {
        context,
        importModuleDynamically: async (specifier) => {
          const imported = await load(specifier);
          if (imported.status === "linked") await imported.evaluate();
          return imported;
        },
      });
    }
    modules.set(name, module);
    await module.link(load);
    return module;
  }
  const root = await load("./search-access-middleware");
  await root.evaluate();
  const client = await load("./search-limit-client");
  if (client.status === "linked") await client.evaluate();
  const helpers = modules.get("./search-limit").namespace;
  return {
    middleware: root.namespace.searchAccess(5, "searchUsername"),
    helpers,
    client: client.namespace,
    notifications,
    setAccount: (id) => {
      account = id;
    },
  };
}

test("limit deadline and block status survive server error serialization", async () => {
  const { helpers } = await fixture();
  for (const blocked of [false, true]) {
    const limit = { retryAt: Date.now() + 30_000, blocked };
    const transported = fromJSON(await toJSONAsync(new Error(helpers.searchLimitMessage(limit))));
    const parsed = helpers.parseSearchLimit(transported);
    assert.equal(parsed.retryAt, limit.retryAt);
    assert.equal(parsed.blocked, blocked);
  }
});

test("countdown supports minute, daily and expired limits without negative time", async () => {
  const { helpers } = await fixture();
  assert.equal(helpers.searchLimitRemaining({ retryAt: 60_001, blocked: false }, 1000), 60);
  assert.equal(helpers.searchLimitRemaining({ retryAt: 60_001, blocked: false }, 60_001), 0);
  assert.equal(helpers.searchLimitRemaining({ retryAt: 60_001, blocked: false }, 90_000), 0);
  assert.equal(helpers.formatSearchLimitWait(90_061), "25 giờ 1 phút 1 giây");
  assert.equal(helpers.formatSearchLimitWait(60), "1 phút 0 giây");
  assert.equal(helpers.parseSearchLimit(new Error("Network error")), null);
  assert.equal(
    helpers.parseSearchLimit({ message: "[SDY_SEARCH_LIMIT:99999999999999999999:0]" }),
    null,
  );
});

test("retry time uses the viewer's time zone instead of Vietnam time", async () => {
  const retryAt = Date.UTC(2026, 9, 14, 12, 30);
  const labels = [];
  for (const timeZone of ["America/New_York", "Europe/Paris", "Asia/Ho_Chi_Minh"]) {
    const { helpers } = await fixture(timeZone);
    const expected = new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "long",
      timeZone,
    }).format(new Date(retryAt));
    const actual = helpers.formatSearchLimitDate(retryAt);
    assert.equal(actual, expected);
    labels.push(actual);
  }
  assert.equal(new Set(labels).size, 3);
});

test("search middleware notifies the modal and suppresses repeated requests during cooldown", async () => {
  const { middleware, helpers, notifications } = await fixture();
  let requests = 0;
  const next = async () => {
    requests++;
    throw new Error(helpers.searchLimitMessage({ retryAt: Date.now() + 60_000, blocked: false }));
  };
  await assert.rejects(middleware.clientHandler({ next }), /hết credit/);
  assert.equal(requests, 1);
  assert.equal(notifications.length, 1);
  await assert.rejects(middleware.clientHandler({ next }), /hết credit/);
  assert.equal(requests, 1);
  assert.equal(notifications.length, 2);
});

test("changing guest/account scope and expired cooldowns allow requests again", async () => {
  const { middleware, helpers, client, setAccount } = await fixture();
  await assert.rejects(
    middleware.clientHandler({
      next: async () => {
        throw new Error(
          helpers.searchLimitMessage({ retryAt: Date.now() + 60_000, blocked: true }),
        );
      },
    }),
  );
  setAccount("new-account");
  assert.equal(await middleware.clientHandler({ next: async () => "success" }), "success");
  client.notifySearchLimit(
    new Error(helpers.searchLimitMessage({ retryAt: Date.now() - 1000, blocked: false })),
    "new-account",
  );
  assert.equal(await middleware.clientHandler({ next: async () => "expired" }), "expired");
});

test("ordinary failures do not trigger a quota modal or replace their error", async () => {
  const { middleware, notifications } = await fixture();
  const original = new Error("Không tìm thấy người dùng.");
  await assert.rejects(
    middleware.clientHandler({
      next: async () => {
        throw original;
      },
    }),
    (error) => error === original,
  );
  assert.equal(notifications.length, 0);
});
