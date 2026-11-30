import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import type { QuestRunRow } from "../core/quest-ledger-db.server";
import { getActiveQuest, getQuestHistory } from "../core/wov-client.server";
import { assertClanLease } from "../core/clan-lock.server";
import { runPayloadSchema, unfinishedQuestRun, updateQuestRun } from "./quest-run.server";
import { processQuestEffects } from "../economy/quest-effects.server";
import type { ClanQuestState } from "../../types";

export async function questHistoryFingerprint(value: unknown): Promise<string> {
  const canonical = (input: unknown): unknown => {
    if (Array.isArray(input))
      return input
        .map(canonical)
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    if (input && typeof input === "object")
      return Object.fromEntries(
        Object.entries(input)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, child]) => [key, canonical(child)]),
      );
    return input;
  };
  const bytes = new TextEncoder().encode(JSON.stringify(canonical(value ?? null)));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
export function activeQuestForRun(run: QuestRunRow) {
  const payload = runPayloadSchema.parse(run.payload);
  return {
    id: run.quest_id,
    stt: payload.questStt,
    type: payload.questType,
    status: "RUNNING" as const,
    participants: payload.participants,
    overrides: payload.overrides,
    operationId: run.id,
  };
}
export async function publishQuestRun(run: QuestRunRow, token: string): Promise<void> {
  await assertClanLease(run.clan_id, token);
  const { error } = await supabaseAdmin.from("clan_quest_state").upsert(
    {
      clan_id: run.clan_id,
      status: "RUNNING",
      phase_start_time: run.started_at,
      active_quest: activeQuestForRun(run) as unknown as Json,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "clan_id" },
  );
  if (error) throw new Error("Quest đã mở; đang chờ phục hồi trạng thái. Không gửi mở lại.");
  if (run.schedule_id) {
    const payload = runPayloadSchema.parse(run.payload);
    let query = supabaseAdmin
      .from("clan_scheduled_quests")
      .update({
        claimed: true,
        claimed_at: new Date().toISOString(),
        notified_busy: false,
        busy_notified_at: null,
      })
      .eq("id", run.schedule_id);
    if (payload.scheduleVersion) query = query.eq("updated_at", payload.scheduleVersion);
    const { error: scheduleError } = await query;
    if (scheduleError) throw new Error("Quest đã mở; lịch hẹn đang chờ đồng bộ.");
  }
}
/** Called under the clan lease before any new opening. */
export async function recoverQuestOpening(
  clanId: string,
  apiKey: string,
  token: string,
  state?: ClanQuestState,
): Promise<void> {
  const run = await unfinishedQuestRun(clanId);
  if (!run) return;
  if (run.stage === "prepared") {
    await updateQuestRun(run.id, {
      stage: "cancelled",
      last_error: "Dừng trước bước claim; chưa gửi yêu cầu mở game.",
    });
    return;
  }
  if (run.stage === "claiming") {
    const active = await getActiveQuest(clanId, apiKey, true);
    const payload = runPayloadSchema.parse(run.payload);
    const ids = new Set(active?.participants?.map((p) => String(p.playerId)) ?? []);
    if (
      String(active?.quest?.id ?? "") !== run.quest_id ||
      !payload.participants.every((id) => ids.has(id))
    ) {
      if (Date.now() - Date.parse(run.started_at) > 30 * 60_000)
        await updateQuestRun(run.id, {
          stage: "needs_review",
          last_error: "Không xác định được kết quả claim. Cần đối chiếu game; không tự claim lại.",
        });
      throw new Error("Đang đối chiếu lần mở Quest trước. Không gửi mở lại để tránh mất quỹ.");
    }
    await updateQuestRun(run.id, { stage: "running" });
    run.stage = "running";
  }
  if (run.stage === "needs_review")
    throw new Error("Quest có giao dịch cần đối chiếu thủ công. Tạm dừng mở mới.");
  if (run.stage === "running") {
    await publishQuestRun(run, token);
    if (state) {
      state.status = "RUNNING";
      state.activeQuest = activeQuestForRun(run);
      state.phaseStartTime = run.started_at;
    }
    const effects = await processQuestEffects(run.id, apiKey, token);
    if (!effects.complete)
      throw new Error("Khoản phí Quest đang chờ đối chiếu; tạm dừng thao tác số dư khác.");
  }
}
export async function currentHistoryBaseline(clanId: string, apiKey: string): Promise<string> {
  const history = await getQuestHistory(clanId, apiKey, true);
  return questHistoryFingerprint(history[0]);
}
