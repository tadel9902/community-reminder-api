import { questHarness, core, notifications } from "./quest-harness.mjs";

export const fullSettings = () => ({
  clanId: "c",
  userId: "u",
  autoSkip: true,
  autoFlair: false,
  allowDebt: false,
  debtConfig: { gold: { enabled: false, max: 0 }, gem: { enabled: false, max: 0 } },
  vipConfig: { enabled: false, players: [] },
  voteConfig: { time: { day: 0, hour: 0, minute: 1 }, minGold: 1, minGem: 1, shuffleOnFail: false },
  voteQuest: true,
  openAllQuest: false,
  shuffleAfterOpen: false,
  priceConfig: {
    enabled: true,
    gold: 100,
    gem: 10,
    xpSettings: { enabled: true, reqXp: 12000, goldPenalty: 0, perXpRate: 0.1, maxPenalty: 0 },
  },
  topXpReward: { enabled: true, top1: 100, top2: 50, top3: 25 },
  notificationConfig: {},
  commandConfig: {},
});
export function ledgerHarness() {
  const state = {
    rows: {
      clan_quest_runs: [],
      clan_quest_effects: [],
      clan_quest_state: [],
      clan_scheduled_quests: [],
    },
    fail: null,
    failAfterCommit: null,
    writes: [],
    claims: 0,
    validLease: true,
    uploadError: false,
    lostReply: false,
    flair: "1000🪙",
    active: {},
    history: [],
    notifications: [],
    activity: [],
  };
  const db = {
    from(table) {
      let operation = "select",
        values,
        ignoreDuplicates = false,
        single = false;
      const filters = [];
      const query = {
        select() {
          return this;
        },
        eq(key, value) {
          filters.push((row) => row[key] === value);
          return this;
        },
        in(key, values) {
          filters.push((row) => values.includes(row[key]));
          return this;
        },
        order() {
          return this;
        },
        limit() {
          return this;
        },
        not(key, _operator, value) {
          filters.push((row) => row[key] !== value);
          return this;
        },
        lte(key, value) {
          filters.push((row) => row[key] <= value);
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
        upsert(value, options) {
          operation = "upsert";
          values = value;
          ignoreDuplicates = options?.ignoreDuplicates;
          return this;
        },
        then(resolve) {
          state.activity.push(`db:${table}:${operation}`);
          const key = `${table}:${operation}`;
          if (state.fail === key) return resolve({ data: null, error: {} });
          const rows = (state.rows[table] ??= []);
          let result = rows.filter((row) => filters.every((filter) => filter(row)));
          if (operation === "insert" || operation === "upsert") {
            result = [];
            for (const value of Array.isArray(values) ? values : [values]) {
              const existing = rows.find((row) =>
                table === "clan_quest_effects"
                  ? row.run_id === value.run_id &&
                    row.player_id === value.player_id &&
                    row.kind === value.kind
                  : table === "clan_quest_state"
                    ? row.clan_id === value.clan_id
                    : false,
              );
              if (existing) {
                if (!ignoreDuplicates) Object.assign(existing, value);
                result.push(existing);
                continue;
              }
              const row = {
                id: crypto.randomUUID(),
                stage: "prepared",
                status: "pending",
                attempts: 0,
                before_flair: null,
                after_flair: null,
                started_at: new Date().toISOString(),
                missing_since: null,
                created_at: new Date().toISOString(),
                ...value,
              };
              rows.push(row);
              result.push(row);
            }
          } else if (operation === "update") result.forEach((row) => Object.assign(row, values));
          if (state.failAfterCommit === key) return resolve({ data: null, error: {} });
          resolve({
            data: single ? structuredClone(result[0] ?? null) : structuredClone(result),
            error: null,
          });
        },
      };
      return query;
    },
    async rpc(name) {
      state.activity.push(`rpc:${name}`);
      return { data: state.validLease, error: null };
    },
  };
  const mocks = {
    "@/integrations/supabase/client.server": { supabaseAdmin: db },
    "@/lib/autoskip/engine/core/quest-ledger-db.server": { questLedgerDb: db },
    [core]: {
      isWovNotFound: (err) => err.status === 404,
      isTransientWovError: (err) => !err.status || err.status >= 500,
      getActiveQuest: async () => {
        if (state.activeError)
          throw Object.assign(new Error("active error"), { status: state.activeError });
        return state.active;
      },
      getAvailableQuests: async () => [{ id: "q" }],
      getQuestHistory: async () => {
        if (state.historyError) throw new Error("history network");
        return state.history;
      },
      getClanMembers: async () => [
        { playerId: "a", username: "Alice", flair: state.flair, participateInClanQuests: true },
      ],
      setParticipateInQuests: async () => {
        if (state.flagsError) throw new Error("flags");
      },
      claimQuest: async () => {
        state.claims++;
        state.active = { quest: { id: "q" }, participants: [{ playerId: "a" }] };
        if (state.claimError) throw new Error("claim network");
      },
      updateMemberFlair: async (_c, _id, flair) => {
        state.writes.push(flair);
        if (state.uploadError) throw new Error("network");
        state.flair = flair;
        if (state.lostReply) throw new Error("reply lost");
      },
    },
    [notifications]: {
      sendBotNotification: async (...args) => {
        state.notifications.push(args);
      },
    },
  };
  return {
    state,
    db,
    mocks,
    harness: questHarness(mocks, { setInterval: () => 0, clearInterval() {} }),
  };
}
