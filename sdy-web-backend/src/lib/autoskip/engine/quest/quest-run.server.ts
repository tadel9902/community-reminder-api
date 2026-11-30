import { z } from "zod";
import type { Json } from "@/integrations/supabase/types";
import type { ClanBotSettings } from "../../types";
import { botSettingsSchema, questRulesSchema } from "../../types/quest-input.schemas";
import {
  questLedgerDb,
  type QuestRunRow,
  type QuestEffectRow,
} from "../core/quest-ledger-db.server";

export const runPayloadSchema = z.object({
  questStt: z.number().nullable(),
  questType: z.enum(["GOLD", "GEM"]),
  participants: z.array(z.string()),
  leaderId: z.string().nullable(),
  price: z.number().nonnegative(),
  overrides: questRulesSchema,
  settings: botSettingsSchema
    .extend({ clanId: z.string(), userId: z.string() })
    .transform((settings) => settings as ClanBotSettings),
  historyBaseline: z.string(),
  scheduleVersion: z.string().optional(),
  settlementPlans: z
    .array(
      z.object({
        player_id: z.string(),
        player_name: z.string(),
        kind: z.enum(["fee", "reward", "penalty"]),
        gold: z.number().int(),
        gem: z.number().int(),
      }),
    )
    .optional(),
});
export type QuestRunPayload = z.infer<typeof runPayloadSchema>;

export async function unfinishedQuestRun(clanId: string): Promise<QuestRunRow | null> {
  const { data, error } = await questLedgerDb
    .from("clan_quest_runs")
    .select("*")
    .eq("clan_id", clanId)
    .in("stage", ["prepared", "claiming", "running", "settling", "needs_review"])
    .maybeSingle();
  if (error) throw new Error("Không đọc được nhật ký Quest.");
  return data;
}
export async function createQuestRun(
  clanId: string,
  questId: string,
  payload: QuestRunPayload,
  scheduleId?: string,
): Promise<QuestRunRow> {
  const { data, error } = await questLedgerDb
    .from("clan_quest_runs")
    .insert({
      clan_id: clanId,
      quest_id: questId,
      stage: "prepared",
      payload: payload as unknown as Json,
      schedule_id: scheduleId ?? null,
    })
    .select("*")
    .single();
  if (error || !data)
    throw new Error("Không lưu được giao dịch mở Quest. Chưa gửi yêu cầu tới game.");
  return data;
}
export async function updateQuestRun(id: string, values: Partial<QuestRunRow>): Promise<void> {
  if (values.stage === "cancelled") {
    const { error: effectError } = await questLedgerDb
      .from("clan_quest_effects")
      .update({ status: "skipped", last_error: "Quest không được claim; không tính phí." })
      .eq("run_id", id)
      .eq("status", "pending");
    if (effectError) throw new Error("Không hủy được các khoản phí chưa thực hiện.");
  }
  const { error } = await questLedgerDb
    .from("clan_quest_runs")
    .update({ ...values, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error("Không lưu được tiến độ giao dịch Quest.");
}
export async function getQuestRun(id: string): Promise<QuestRunRow> {
  const { data, error } = await questLedgerDb
    .from("clan_quest_runs")
    .select("*")
    .eq("id", id)
    .single();
  if (error || !data) throw new Error("Không đọc được giao dịch Quest.");
  return data;
}
export type QuestEffectPlan = Pick<
  QuestEffectRow,
  "player_id" | "player_name" | "kind" | "gold" | "gem"
>;
export async function planQuestEffects(run: QuestRunRow, plans: QuestEffectPlan[]): Promise<void> {
  if (!plans.length) return;
  const { error } = await questLedgerDb.from("clan_quest_effects").upsert(
    plans.map((plan) => ({ ...plan, run_id: run.id, clan_id: run.clan_id })),
    { onConflict: "run_id,player_id,kind", ignoreDuplicates: true },
  );
  if (error) throw new Error("Không lưu được kế hoạch tính tiền Quest.");
}
