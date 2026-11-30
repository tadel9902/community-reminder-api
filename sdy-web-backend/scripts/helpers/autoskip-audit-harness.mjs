import { auditRpc } from "./autoskip-audit-rpc.mjs";
import { questHarness } from "./quest-harness.mjs";

export const userId = "11111111-1111-4111-8111-111111111111";
export const otherId = "22222222-2222-4222-8222-222222222222";
export const input = { userId, clanId: "c" };

// An explicit in-memory PostgREST model, not proof of PostgreSQL/RLS behavior.
export function auditRoom() {
  const state = {
    userId,
    authenticated: true,
    fail: null,
    calls: [],
    rows: {
      autoskip_keys: [
        {
          id: "key",
          key_code: "ABC-DEF-GHI",
          duration: "1 tháng",
          user_id: userId,
          is_used: true,
          expires_at: "2099-01-01T00:00:00Z",
        },
      ],
      clan_verifications: [
        {
          id: "v",
          user_id: userId,
          clan_id: "c",
          verified: true,
          api_key: "fake-key",
          leader_id: "a",
        },
      ],
      clan_bot_settings: [{ clan_id: "c", user_id: userId, auto_skip: true }],
    },
    members: [
      { playerId: "a", username: "Alice", flair: "1000🪙", participateInClanQuests: true, xp: 100 },
    ],
    leader: { username: "Alice", personalMessage: "challenge" },
    active: {},
    ledger: [],
    chat: [],
    history: [],
    votes: { votes: { q: ["a"] } },
    available: [{ id: "q", tier: 1 }],
    leases: new Set(),
  };
  const db = {
    from(table) {
      let op = "select",
        values,
        single = false,
        fields = "*",
        order,
        limit = Infinity,
        conflict;
      const filters = [];
      const q = {
        select(f = "*") {
          fields = f;
          return this;
        },
        eq(k, v) {
          filters.push((r) => r[k] === v);
          return this;
        },
        or(expression) {
          if (!expression.startsWith("expires_at.is.null,expires_at.gt."))
            throw new Error("Unmodeled OR");
          const cutoff = expression.slice("expires_at.is.null,expires_at.gt.".length);
          filters.push((r) => r.expires_at == null || r.expires_at > cutoff);
          return this;
        },
        in(k, v) {
          filters.push((r) => v.includes(r[k]));
          return this;
        },
        gt(k, v) {
          filters.push((r) => r[k] != null && r[k] > v);
          return this;
        },
        lt(k, v) {
          filters.push((r) => r[k] != null && r[k] < v);
          return this;
        },
        lte(k, v) {
          filters.push((r) => r[k] != null && r[k] <= v);
          return this;
        },
        not(k, operator, v) {
          if (operator !== "is") throw new Error(`Unsupported not ${operator}`);
          filters.push((r) => r[k] != null && r[k] !== v);
          return this;
        },
        order(k, opts) {
          order = [k, opts?.ascending !== false];
          return this;
        },
        limit(n) {
          limit = n;
          return this;
        },
        maybeSingle() {
          single = true;
          return this;
        },
        single() {
          single = true;
          return this;
        },
        insert(v) {
          op = "insert";
          values = v;
          return this;
        },
        upsert(v, opts) {
          op = "upsert";
          values = v;
          conflict = opts?.onConflict;
          return this;
        },
        update(v) {
          op = "update";
          values = v;
          return this;
        },
        delete() {
          op = "delete";
          return this;
        },
        then(resolve, reject) {
          return Promise.resolve()
            .then(() => {
              state.calls.push({ db: table, op });
              if (state.fail === `${table}:${op}`)
                return { data: null, count: null, error: { message: "injected DB fault" } };
              const rows = (state.rows[table] ??= []);
              let found = rows.filter((r) => filters.every((f) => f(r)));
              if (op === "insert" || op === "upsert") {
                found = (Array.isArray(values) ? values : [values]).map((value) => {
                  const keys = conflict?.split(",");
                  const existing = keys && rows.find((r) => keys.every((k) => r[k] === value[k]));
                  if (existing) return Object.assign(existing, structuredClone(value));
                  const row = {
                    id: crypto.randomUUID(),
                    created_at: new Date().toISOString(),
                    ...structuredClone(value),
                  };
                  rows.push(row);
                  return row;
                });
              } else if (op === "update")
                found.forEach((r) => Object.assign(r, structuredClone(values)));
              else if (op === "delete") state.rows[table] = rows.filter((r) => !found.includes(r));
              if (order)
                found.sort(
                  (a, b) =>
                    (a[order[0]] > b[order[0]] ? 1 : a[order[0]] < b[order[0]] ? -1 : 0) *
                    (order[1] ? 1 : -1),
                );
              const count = found.length;
              found = found
                .slice(0, limit)
                .map((r) =>
                  fields === "*"
                    ? r
                    : Object.fromEntries(fields.split(",").map((k) => [k.trim(), r[k.trim()]])),
                );
              if (single && found.length > 1)
                return { data: null, count, error: { message: "multiple rows" } };
              return {
                data: structuredClone(single ? (found[0] ?? null) : found),
                count,
                error: null,
              };
            })
            .then(resolve, reject);
        },
      };
      return q;
    },
    rpc: (name, args) => auditRpc(state, name, args),
  };
  function builder() {
    return {
      dependencies: [],
      middleware(v) {
        this.dependencies = v;
        return this;
      },
      validator(v) {
        this.validate = v;
        return this;
      },
      handler(v) {
        this.handle = v;
        return this;
      },
      server(v) {
        this.run = v;
        return this;
      },
    };
  }
  async function fetchFake(url, options = {}) {
    const call = { url: String(url), method: options.method ?? "GET", body: options.body };
    state.calls.push(call);
    if (state.httpHook) {
      const result = await state.httpHook(call);
      if (result) return result;
    }
    if (state.httpStatus)
      return Response.json({ message: "injected HTTP fault" }, { status: state.httpStatus });
    const p = new URL(url).pathname;
    if (call.method === "PUT" && p.endsWith("/participateInQuests")) {
      const id = p.split("/").at(-2);
      state.members.find((m) => m.playerId === id).participateInClanQuests = JSON.parse(
        options.body,
      ).participateInQuests;
      return Response.json({});
    }
    if (call.method === "PUT" && p.endsWith("/flair")) {
      const id = p.split("/").at(-2);
      state.members.find((m) => m.playerId === id).flair = JSON.parse(options.body).flair;
      return Response.json({});
    }
    if (call.method === "POST") return Response.json({});
    if (p.endsWith("/quests/active")) return Response.json(state.active);
    if (p.endsWith("/quests/available")) return Response.json(state.available);
    if (p.endsWith("/quests/votes")) return Response.json(state.votes);
    if (p.endsWith("/quests/history")) return Response.json(state.history);
    if (p.endsWith("/members") || p.endsWith("/members/detailed"))
      return Response.json(state.members);
    if (p.endsWith("/ledger")) return Response.json(state.ledger);
    if (p.endsWith("/chat")) return Response.json(state.chat);
    if (p === "/clans/c") return Response.json({ leaderId: "a" });
    throw new Error(`Unmodeled route ${p}`);
  }
  const mocks = {
    "@tanstack/react-start": { createServerFn: builder, createMiddleware: builder },
    "@tanstack/react-router": { createFileRoute: () => (v) => v },
    "@/integrations/supabase/auth-middleware": {
      requireSupabaseAuth: {
        dependencies: [],
        run: ({ next }) => {
          if (!state.authenticated) throw new Error("401");
          return next();
        },
      },
    },
    "@/integrations/supabase/client.server": { supabaseAdmin: db },
    "@/lib/autoskip/engine/core/quest-ledger-db.server": { questLedgerDb: db },
    "@/lib/wov/server": {
      fetchBotAuthorizedClans: async () => {
        state.calls.push({ wov: "authorized" });
        if (state.httpStatus) throw new Error("HTTP fault");
        return [{ id: "c", leaderId: "a", name: "Clan" }];
      },
      fetchClanLeaderDetails: async (id) => {
        state.calls.push({ wov: "leader", id });
        return state.leader;
      },
    },
    "@/lib/wov/wov-clan.server": {
      fetchClanAvailableQuests: async () => {
        if (state.httpStatus) throw new Error("HTTP fault");
        return state.available;
      },
    },
    "@/lib/wov/wov-client.server": {
      wovFetch: async (p) =>
        (await fetchFake(`https://fake.invalid/${p}`)).json().then((v) => {
          if (state.httpStatus) throw new Error("HTTP fault");
          return v;
        }),
    },
  };
  const h = questHarness(mocks, {
    fetch: fetchFake,
    Response,
    Request,
    AbortSignal,
    process: { env: {} },
    setInterval: () => 0,
    clearInterval() {},
  });
  async function invoke(fn, raw) {
    const data = fn.validate ? fn.validate(raw) : raw;
    async function run(guards, next) {
      if (!guards.length) return next();
      const [g, ...rest] = guards;
      return run(g.dependencies ?? [], () =>
        g.run({ data, context: { userId: state.userId }, next: () => run(rest, next) }),
      );
    }
    return run(fn.dependencies, () => fn.handle({ data, context: { userId: state.userId } }));
  }
  return { state, db, h, invoke, mocks };
}
