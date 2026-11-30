import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import type { ActiveQuestData, ClanQuestState, QuestLifecycleStatus } from "../../types";
import { getClanInfo } from "./wov-client.server";
const EMPTY_ACTIVE_QUEST: ActiveQuestData = {
  id: null,
  stt: null,
  type: null,
  status: "WAITING",
  participants: [],
};

/** Lấy hoặc khởi tạo trạng thái vòng đời Quest của Clan */
export async function loadQuestState(clanId: string): Promise<ClanQuestState> {
  const { data: stateRows, error: readError } = await supabaseAdmin
    .from("clan_quest_state")
    .select("*")
    .eq("clan_id", clanId)
    .limit(1);
  if (readError) throw new Error("Không đọc được trạng thái Quest.");

  const row = stateRows?.[0];
  if (!row) {
    const fresh: ClanQuestState = {
      clanId,
      status: "VOTING",
      phaseStartTime: new Date().toISOString(),
      processedQuestIds: [],
      activeQuest: { ...EMPTY_ACTIVE_QUEST },
    };

    const { error: insertError } = await supabaseAdmin.from("clan_quest_state").insert({
      clan_id: clanId,
      status: fresh.status,
      phase_start_time: fresh.phaseStartTime,
      processed_quest_ids: [],
      active_quest: fresh.activeQuest as unknown as Json,
    });
    if (insertError) throw new Error("Không khởi tạo được trạng thái Quest.");

    return fresh;
  }

  return {
    id: row.id,
    clanId: row.clan_id,
    status: row.status as QuestLifecycleStatus,
    phaseStartTime: row.phase_start_time,
    processedQuestIds: Array.isArray(row.processed_quest_ids)
      ? (row.processed_quest_ids as string[])
      : [],
    activeQuest: (row.active_quest as unknown as ActiveQuestData) || { ...EMPTY_ACTIVE_QUEST },
    donateCursorAt: row.donate_cursor_at,
    welcomeCursorAt: row.welcome_cursor_at,
    chatCursorAt: row.chat_cursor_at,
    voteTimerConsumed: Boolean(row.vote_timer_consumed),
    voteTimerKey: row.vote_timer_key,
  };
}

export async function saveQuestState(state: ClanQuestState): Promise<void> {
  const nowIso = new Date().toISOString();
  const { error } = await supabaseAdmin
    .from("clan_quest_state")
    .update({
      status: state.status,
      phase_start_time: state.phaseStartTime,
      processed_quest_ids: state.processedQuestIds as unknown as Json,
      active_quest: state.activeQuest as unknown as Json,
      donate_cursor_at: state.donateCursorAt ?? null,
      welcome_cursor_at: state.welcomeCursorAt ?? null,
      chat_cursor_at: state.chatCursorAt ?? null,
      vote_timer_consumed: Boolean(state.voteTimerConsumed),
      vote_timer_key: state.voteTimerKey ?? null,
      last_tick_at: nowIso,
      updated_at: nowIso,
    })
    .eq("clan_id", state.clanId);
  if (error) throw new Error("Không lưu được trạng thái Quest.");
}

/**
 * Trưởng Clan hiện tại lấy trực tiếp từ game; ID lưu lúc xác minh chỉ là dự phòng
 * khi gọi game thất bại (giống bản cũ).
 */
export async function resolveLeaderId(
  clanId: string,
  apiKey: string,
  storedLeaderId: string | null,
): Promise<string | null> {
  try {
    const info = await getClanInfo(clanId, apiKey);
    const liveLeaderId = String(info?.leaderId || "");
    if (liveLeaderId) return liveLeaderId;
  } catch (err) {
    void err;
  }
  return storedLeaderId;
}
