import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import crypto from "node:crypto";
export const clanId = "11111111-1111-4111-8111-111111111111";
export function harness() {
  const keys = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const state = {
    config: null,
    calls: [],
    members: [{ playerId: "member-a", username: "Alice", status: "ACCEPTED" }],
    clans: [{ id: clanId, name: "xxxibgdrgn" }],
    upstreamStatus: 200,
    malformed: false,
    quota: true,
    dbError: false,
    writeCount: 0,
    admin: true,
    token: true,
    userId: "admin-a",
    ip: undefined,
    cf: false,
    now: 100,
  };
  const env = {
    XXXIBGDRGN_KEY_ENCRYPTION_SECRET: crypto.randomBytes(32).toString("base64"),
    XXXIBGDRGN_SIGNING_PRIVATE_KEY: keys.privateKey.export({ type: "pkcs8", format: "pem" }),
  };
  function builder() {
    return {
      dependencies: [],
      middleware(value) {
        this.dependencies = value;
        return this;
      },
      validator(value) {
        this.validate = value;
        return this;
      },
      server(value) {
        this.run = value;
        return this;
      },
      handler(value) {
        this.handle = value;
        return this;
      },
    };
  }
  const database = {
    from(table) {
      const filters = {};
      let operation = "read",
        values;
      const query = {
        select() {
          return this;
        },
        eq(key, value) {
          filters[key] = value;
          return this;
        },
        insert(value) {
          operation = "insert";
          values = value;
          return this;
        },
        update(value) {
          operation = "update";
          values = value;
          return this;
        },
        maybeSingle() {
          return this;
        },
        then(resolve) {
          if (state.dbError) return resolve({ data: null, error: { message: "database fault" } });
          if (table === "user_roles")
            return resolve({
              data: state.admin && filters.user_id === state.userId ? [{ role: "admin" }] : [],
            });
          if (operation !== "read") {
            if (
              (operation === "insert" && state.config) ||
              (operation === "update" && state.config?.revision !== filters.revision)
            ) {
              return resolve({ data: null, error: { message: "conflict" } });
            }
            state.writeCount++;
            state.config = { ...values };
          }
          resolve({ data: state.config && { ...state.config }, error: null });
        },
      };
      return query;
    },
    async rpc(_name, args) {
      state.calls.push({ quota: args });
      return { data: state.quota, error: state.dbError ? {} : null };
    },
  };
  const context = vm.createContext({
    Buffer,
    Request,
    Response,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    AbortSignal,
    Date,
    performance: { now: () => state.now },
    console,
    process: { env },
    fetch: async (url, init) => {
      state.calls.push({ url, init });
      await state.fetchHook?.(url);
      if (state.upstreamStatus === 0) throw new Error("timeout");
      const singleMember = url.includes("/members/");
      const requestedClan = url.match(/clans\/([^/]+)\/members/)?.[1];
      const members = state.membersByClan?.[requestedClan] ?? state.members;
      const member = members.find(
        (value) => value.playerId === decodeURIComponent(url.split("/").pop()),
      );
      const status =
        singleMember && state.upstreamStatus === 200 && !member && !state.malformed
          ? 204
          : state.upstreamStatus;
      return {
        ok: status === 200,
        status,
        json: async () =>
          state.malformed
            ? {}
            : singleMember
              ? (state.memberResponse ?? member)
              : url.endsWith("/members")
                ? members
                : url.endsWith("/authorized")
                  ? state.clans
                  : state.clans[0],
      };
    },
  });
  const cache = new Map();
  const mocks = {
    "@tanstack/react-router": { createFileRoute: () => (options) => options },
    "node:crypto": crypto,
    zod: { z },
    "@tanstack/react-start": { createMiddleware: builder, createServerFn: builder },
    "@tanstack/react-start/server": {
      getRequest: () =>
        Object.assign(
          new Request("https://example.invalid", {
            headers: state.ip ? { "CF-Connecting-IP": state.ip } : {},
          }),
          state.cf ? { cf: {} } : {},
        ),
    },
    "@/integrations/supabase/client.server": { supabaseAdmin: database },
    "@/integrations/supabase/auth-middleware": {
      requireSupabaseAuth: {
        dependencies: [],
        async run({ next }) {
          if (!state.token) throw new Error("401 Unauthorized");
          return next();
        },
      },
    },
  };
  function load(id, from = process.cwd()) {
    if (mocks[id]) return mocks[id];
    let file = id.startsWith("@/") ? path.resolve("src", id.slice(2)) : path.resolve(from, id);
    if (!path.extname(file)) file += ".ts";
    else if (!file.endsWith(".ts")) file += ".ts";
    if (cache.has(file)) return cache.get(file).exports;
    const module = { exports: {} };
    cache.set(file, module);
    const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText;
    context.__module = module;
    context.__require = (child) => load(child, path.dirname(file));
    vm.runInContext(
      `(function(module,exports,require){${code}\n})(__module,__module.exports,__require)`,
      context,
      { filename: file },
    );
    return module.exports;
  }
  async function invoke(fn, input) {
    const data = fn.validate ? fn.validate(input) : input;
    const call = async (guards, next) => {
      if (!guards.length) return next();
      const guard = guards[0];
      return call(guard.dependencies || [], () =>
        guard.run({
          data,
          context: { userId: state.userId },
          next: () => call(guards.slice(1), next),
        }),
      );
    };
    return call(fn.dependencies || [], () =>
      fn.handle({ data, context: { userId: state.userId } }),
    );
  }
  return { state, env, keys, load, invoke, mocks };
}
