import type { SupabaseClient } from "@supabase/supabase-js";
import type { Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
export type QuestRunRow = {
  id: string;
  clan_id: string;
  quest_id: string;
  stage:
    "prepared" | "claiming" | "running" | "settling" | "completed" | "cancelled" | "needs_review";
  payload: Json;
  schedule_id: string | null;
  started_at: string;
  missing_since: string | null;
  last_error: string | null;
  updated_at: string;
};
export type QuestEffectRow = {
  id: string;
  run_id: string;
  clan_id: string;
  player_id: string;
  player_name: string;
  kind: "fee" | "reward" | "penalty";
  gold: number;
  gem: number;
  status: "pending" | "applying" | "applied" | "needs_review" | "skipped";
  before_flair: string | null;
  after_flair: string | null;
  attempts: number;
  last_error: string | null;
  created_at: string;
  updated_at: string;
};
type LedgerTable<Row, Required extends keyof Row> = {
  Row: Row;
  Insert: Partial<Row> & Pick<Row, Required>;
  Update: Partial<Row>;
  Relationships: [];
};
type LeaseArgs = { p_clan_id: string; p_token: string };
export type EconomyEvent = {
  id: string;
  clan_id: string;
  event_key: string;
  kind: "donate" | "bet" | "welcome";
  player_id: string | null;
  player_name: string;
  gold: number;
  gem: number;
  message: string;
  status: "pending" | "applying" | "applied" | "needs_review";
  before_flair: string | null;
  after_flair: string | null;
  delivery: "pending" | "sending" | "sent" | "needs_review";
  delivery_attempts: number;
  retry_after: string | null;
  created_at: string;
  updated_at: string;
};
type LedgerDatabase = {
  public: {
    Views: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
    Tables: {
      clan_bet_logs: LedgerTable<
        {
          id: string;
          event_id: string;
          clan_id: string;
          player_id: string;
          username: string;
          amount: number;
          result: string;
          balance_after: number;
        },
        "event_id" | "clan_id" | "player_id" | "amount" | "result" | "balance_after"
      >;
      clan_economy_events: LedgerTable<EconomyEvent, "clan_id" | "event_key" | "kind">;
      clan_quest_runs: LedgerTable<QuestRunRow, "clan_id" | "quest_id" | "stage" | "payload">;
      clan_quest_effects: LedgerTable<
        QuestEffectRow,
        "run_id" | "clan_id" | "player_id" | "player_name" | "kind"
      >;
    };
    Functions: {
      acquire_clan_execution_lease: { Args: LeaseArgs; Returns: boolean };
      renew_clan_execution_lease: { Args: LeaseArgs; Returns: boolean };
      release_clan_execution_lease: { Args: LeaseArgs; Returns: undefined };
    };
  };
};
export const questLedgerDb = supabaseAdmin as unknown as SupabaseClient<LedgerDatabase>;
