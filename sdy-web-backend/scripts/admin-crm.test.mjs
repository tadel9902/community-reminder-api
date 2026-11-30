import assert from "node:assert/strict";
import { sign } from "node:crypto";
import test from "node:test";
import { questHarness } from "./helpers/quest-harness.mjs";

test("HeSai CRM enriches records in bounded batches and keeps rows with failed lookups", async () => {
  const rows = Array.from({ length: 8 }, (_, index) => ({ player_id: `demo-${index}` }));
  let active = 0;
  let peak = 0;
  const harness = questHarness({
    "node:crypto": { sign },
    "@/integrations/supabase/client.server": {
      supabaseAdmin: { from(table) {
        assert.equal(table, "hesai_bot_users");
        return { select: () => ({ order: async () => ({ data: rows, error: null }) }) };
      } },
    },
    "@/lib/wov/wov-player.server": {
      async fetchPlayerInfo(playerId, _apiKey, signal) {
        assert.ok(signal instanceof AbortSignal);
        active++;
        peak = Math.max(active, peak);
        try {
          await Promise.resolve();
          if (playerId === "demo-3") throw new Error("Simulated upstream failure");
          return { username: `Player ${playerId}`, avatarUrl: null };
        } finally {
          active--;
        }
      },
    },
  }, { AbortSignal });

  const { getHesaiUsers } = harness.load("@/lib/hesai/hesai.server");
  const result = await getHesaiUsers();
  assert.equal(result.length, 8);
  assert.equal(peak, 5);
  assert.equal(result[0].player_name, "Player demo-0");
  assert.equal(result[3].player_name, "Unknown");
  assert.equal(result[3].player_id, "demo-3");
  assert.equal(result[7].player_name, "Player demo-7");
});

test("Admin CRM requires the authenticated user's admin role before running a handler", async () => {
  let roleRows = [];
  let ranHandler = false;
  const filters = [];
  const harness = questHarness({
    "@tanstack/react-start": { createMiddleware: () => ({ middleware() { return this; }, server(run) { return run; } }) },
    "@/integrations/supabase/auth-middleware": { requireSupabaseAuth: {} },
    "@/integrations/supabase/client.server": {
      supabaseAdmin: { from(table) {
        assert.equal(table, "user_roles");
        return { select() {
          const query = { eq(field, value) {
            filters.push([field, value]);
            return field === "role" ? Promise.resolve({ data: roleRows, error: null }) : query;
          } };
          return query;
        } };
      } },
    },
  });
  const { requireAdminAccess } = harness.load("@/integrations/supabase/access-middleware");
  const context = { userId: "fixture-user" };
  const next = () => { ranHandler = true; return "allowed"; };
  await assert.rejects(requireAdminAccess({ context, next }), /403 Forbidden/);
  assert.equal(ranHandler, false);
  assert.deepEqual(filters, [["user_id", "fixture-user"], ["role", "admin"]]);

  roleRows = [{ role: "admin" }];
  assert.equal(await requireAdminAccess({ context, next }), "allowed");
  assert.equal(ranHandler, true);
});
