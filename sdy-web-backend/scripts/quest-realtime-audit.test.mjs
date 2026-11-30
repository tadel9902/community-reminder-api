import test from "node:test";
import assert from "node:assert/strict";
import { questHarness } from "./helpers/quest-harness.mjs";
import { auditRoom, userId } from "./helpers/autoskip-audit-harness.mjs";

test("realtime hook filters clan, invalidates exact query and removes channel (no socket)", () => {
  let cleanup,
    callback,
    filter,
    removed = 0;
  const invalidations = [];
  const channel = {
    on(_event, f, cb) {
      filter = f;
      callback = cb;
      return this;
    },
    subscribe() {
      return this;
    },
  };
  const h = questHarness({
    react: {
      useEffect: (effect) => {
        cleanup = effect();
      },
    },
    "@tanstack/react-query": {
      useQueryClient: () => ({ invalidateQueries: (q) => invalidations.push(q) }),
    },
    "@/integrations/supabase/client": {
      supabase: {
        channel: () => channel,
        removeChannel: (c) => {
          assert.equal(c, channel);
          removed++;
        },
      },
    },
  });
  const hook = h.load("@/hooks/useRealtimeClanTable").useRealtimeClanTable;
  hook("clan_quest_state", "c", ["state", "u", "c"]);
  assert.equal(filter.filter, "clan_id=eq.c");
  callback();
  assert.equal(JSON.stringify(invalidations[0].queryKey), '["state","u","c"]');
  cleanup();
  assert.equal(removed, 1);
  hook("clan_quest_state", null, [], true);
  assert.equal(cleanup, undefined);
  hook("clan_quest_state", "c", [], false);
  assert.equal(cleanup, undefined);
});
test("voter polling uses user/clan scoped keys, 5s fallback and disabled guard", () => {
  let config;
  const h = questHarness({
    "@tanstack/react-query": {
      keepPreviousData: (d) => d,
      useQuery: (options) => {
        config = options;
        return {};
      },
    },
    "@/hooks/useAuth": { useAuth: () => ({ user: { id: "u" } }) },
    "@/lib/autoskip/functions": {},
  });
  const hook = h.load("@/hooks/useQuestVoters").useQuestVoters;
  hook("c");
  assert.equal(config.refetchInterval, 5000);
  assert.equal(JSON.stringify(config.queryKey), '["quest-voters","u","c"]');
  hook("other", false);
  assert.equal(config.enabled, false);
});
test("public demo endpoint returns only safe artwork fields", async () => {
  const r = auditRoom();
  r.state.rows.user_roles = [{ user_id: userId, role: "admin" }];
  r.state.available = [
    {
      id: "private-quest",
      votes: ["private-player"],
      promoImageUrl: "https://safe.invalid/art.png",
      iconUrl: "javascript:alert(1)",
      bannerUrl: "https://user:pass@unsafe.invalid/a",
    },
  ];
  // URL must be available in the isolated VM to exercise the URL validator.
  const h = questHarness(r.mocks, { URL });
  const result = await h
    .load("@/lib/autoskip/functions/quest/demo-quest-images.functions")
    .getDemoQuestImages.handle();
  assert.equal(result.length, 1);
  assert.equal(result[0].promoImageUrl, "https://safe.invalid/art.png");
  assert.equal(result[0].iconUrl, undefined);
  assert.equal(result[0].bannerUrl, undefined);
  assert.equal(JSON.stringify(result).includes("private"), false);
});
