import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";

// Run real middleware code with fake Supabase responses; never contact production.
const context = vm.createContext({
  Headers,
  Request,
  fetch,
  console,
  process: { env: { SUPABASE_URL: "https://example.invalid", SUPABASE_PUBLISHABLE_KEY: "test" } },
});
let token;
let owner = "user-a";
let databaseReads = 0;
let reachedHandler = false;
const modules = new Map();
function builder() {
  return {
    dependencies: [],
    middleware(dependencies) {
      this.dependencies = dependencies;
      return this;
    },
    server(handler) {
      this.handler = handler;
      return this;
    },
  };
}
function serverFunction() {
  return {
    validator(validate) {
      this.validate = validate;
      return this;
    },
    handler(handler) {
      return (data) => handler({ data: this.validate(data) });
    },
  };
}
const supabaseAdmin = {
  from(table) {
    databaseReads++;
    const filters = {};
    return {
      select() {
        return this;
      },
      eq(key, value) {
        filters[key] = value;
        return this;
      },
      ilike(key, value) {
        filters[key] = value;
        return this;
      },
      async maybeSingle() {
        if (table === "profiles") {
          return {
            data: filters.username === "known-user" ? { email: "private@example.invalid" } : null,
          };
        }
        return { data: filters.user_id === owner ? { clan_id: filters.clan_id } : null };
      },
      then(resolve) {
        resolve({
          data: table === "user_roles" && filters.user_id === "admin-a" ? [{ role: "admin" }] : [],
        });
      },
    };
  },
};
async function load(identifier) {
  if (modules.has(identifier)) return modules.get(identifier);
  const mocks = {
    "@/integrations/supabase/bounded-fetch": { createBoundedFetch: (fetcher) => fetcher },
    "@tanstack/react-start": { createMiddleware: builder, createServerFn: serverFunction },
    "@tanstack/react-start/server": {
      getRequest: () => ({
        headers: new Headers(token ? { authorization: `Bearer ${token}` } : {}),
      }),
    },
    "@supabase/supabase-js": {
      createClient: () => ({
        auth: {
          async signInWithPassword({ email, password }) {
            if (email !== "private@example.invalid" || password !== "correct-password") {
              return { error: new Error("Invalid credentials"), data: {} };
            }
            return { data: { session: { access_token: "access", refresh_token: "refresh" } } };
          },
          async getClaims(value) {
            return {
              data:
                value === "valid.user.jwt"
                  ? { claims: { sub: "user-a" } }
                  : value === "valid.admin.jwt"
                    ? { claims: { sub: "admin-a" } }
                    : null,
            };
          },
        },
      }),
    },
    "@/integrations/supabase/client.server": { supabaseAdmin },
    zod: { z },
  };
  let module;
  if (mocks[identifier]) {
    const exports = mocks[identifier];
    module = new vm.SyntheticModule(
      Object.keys(exports),
      function () {
        for (const [key, value] of Object.entries(exports)) this.setExport(key, value);
      },
      { context, identifier },
    );
  } else {
    const filename = path.resolve(identifier);
    const source = await readFile(filename, "utf8");
    const compiled = ts.transpileModule(source, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    }).outputText;
    module = new vm.SourceTextModule(compiled, {
      context,
      identifier: filename,
      importModuleDynamically: async (specifier) => {
        const imported = await load(specifier);
        if (imported.status === "linked") await imported.evaluate();
        return imported;
      },
    });
  }
  modules.set(identifier, module);
  await module.link((specifier, referencing) => {
    if (specifier === "@/integrations/supabase/auth-middleware") {
      return load("src/integrations/supabase/auth-middleware.ts");
    }
    if (specifier.startsWith(".")) {
      return load(path.resolve(path.dirname(referencing.identifier), `${specifier}.ts`));
    }
    return load(specifier);
  });
  return module;
}
const access = await load("src/integrations/supabase/access-middleware.ts");
await access.evaluate();
async function invoke(name, data) {
  reachedHandler = false;
  databaseReads = 0;
  const chain = [];
  const flatten = (middleware) => {
    middleware.dependencies.forEach(flatten);
    chain.push(middleware);
  };
  flatten(access.namespace[name]);
  async function step(index, state) {
    if (index === chain.length) {
      reachedHandler = true;
      return;
    }
    return chain[index].handler({
      ...state,
      next: (update = {}) =>
        step(index + 1, { ...state, context: { ...state.context, ...update.context } }),
    });
  }
  return step(0, { data, context: {} });
}
test("missing and forged tokens stop before database access", async () => {
  for (const value of [undefined, "forged", "forged.token.jwt"]) {
    token = value;
    await assert.rejects(invoke("requireAdminAccess", { userId: "admin-a" }));
    assert.equal(reachedHandler, false);
    assert.equal(databaseReads, 0);
  }
});
test("ordinary users cannot supply an admin or another user's ID", async () => {
  token = "valid.user.jwt";
  for (const name of ["requireUserScope", "requireAdminAccess", "requireClanAccess"]) {
    await assert.rejects(invoke(name, { userId: "admin-a", clanId: "clan-a" }));
    assert.equal(reachedHandler, false);
    assert.equal(databaseReads, 0);
  }
});
test("own identity still cannot pass admin authorization", async () => {
  token = "valid.user.jwt";
  await assert.rejects(invoke("requireAdminAccess", { userId: "user-a" }));
  assert.equal(reachedHandler, false);
});
test("valid admin and own-user requests pass", async () => {
  token = "valid.admin.jwt";
  await invoke("requireAdminAccess", undefined);
  assert.equal(reachedHandler, true);
  token = "valid.user.jwt";
  await invoke("requireUserScope", { userId: "user-a" });
  assert.equal(reachedHandler, true);
});
test("clan operations reject other owners and accept verified ownership", async () => {
  token = "valid.user.jwt";
  owner = "other-user";
  await assert.rejects(invoke("requireClanAccess", { userId: "user-a", clanId: "clan-a" }));
  assert.equal(reachedHandler, false);
  owner = "user-a";
  await invoke("requireClanAccess", { userId: "user-a", clanId: "clan-a" });
  assert.equal(reachedHandler, true);
});

test("login never returns a resolved email before password verification", async () => {
  const auth = await load("src/lib/account/account.auth.functions.ts");
  await auth.evaluate();
  assert.equal("resolveIdentifier" in auth.namespace, false);
  for (const identifier of ["known-user", "unknown-user"]) {
    await assert.rejects(auth.namespace.loginWithIdentifier({ identifier, password: "wrong" }));
  }
  const session = await auth.namespace.loginWithIdentifier({
    identifier: "known-user",
    password: "correct-password",
  });
  assert.deepEqual(Object.keys(session).sort(), ["access_token", "refresh_token"]);
});

test("all sensitive server functions have an authorization middleware", async () => {
  const files = [
    "search-protection/search-protection.functions.ts",
    "admin/admin-keys.functions.ts",
    "admin/admin-names.functions.ts",
    "admin/admin-sync.functions.ts",
    "account/account.profile.functions.ts",
    "announcement/announcement.admin.functions.ts",
    "autoskip/functions/autoskip-key.functions.ts",
    "autoskip/functions/autoskip-setup.functions.ts",
    "autoskip/functions/autoskip-lifecycle.functions.ts",
    "autoskip/functions/autoskip-members.functions.ts",
    "autoskip/functions/clan-logs.functions.ts",
    "autoskip/functions/quest/quest-buy.functions.ts",
    "autoskip/functions/quest/quest-schedule.functions.ts",
    "autoskip/functions/quest/quest-shuffle.functions.ts",
    "autoskip/functions/quest/quest-queries.functions.ts",
    "autoskip/functions/quest/quest-settings.functions.ts",
  ];
  for (const file of files) {
    const source = await readFile(`src/lib/${file}`, "utf8");
    const functions = source.split(/export const \w+ = createServerFn/).slice(1);
    assert.ok(functions.length > 0, file);
    for (const fn of functions) {
      assert.match(
        fn.split(".handler")[0],
        /\.middleware\(\[require(?:AdminAccess|UserScope|ClanAccess)\]\)/,
        file,
      );
    }
  }
});
