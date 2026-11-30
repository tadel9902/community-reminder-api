/**
 * Scheduled Quest Runner cho Autoskip Worker
 * Mở Quest theo lịch hẹn, tự thêm người vote mới, hoãn khi đang có Quest chạy.
 */

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  normalizeRuleOverrides,
  type ClanBotSettings,
  type ClanQuestState,
} from "@/lib/autoskip/types";
import {
  getQuestVotesMap,
  getClanMembers,
  sendClanChatMessage,
  type WovMemberItem,
} from "../core/wov-client.server";
import { openQuestForPlayers } from "./quest-opener.server";
import { resolveQuestParticipants } from "./quest-participants.server";

interface ScheduledPlayer {
  playerId?: string | null;
  name?: string;
  isValid?: boolean | undefined;
  isAutoAdded?: boolean | undefined;
}

function findMember(members: WovMemberItem[], playerId: string): WovMemberItem | undefined {
  return members.find(
    (m) => String(m.playerId) === String(playerId) || String(m.id) === String(playerId),
  );
}

/** Ghép thêm người vote mới vào danh sách lịch hẹn (autoAddNewVoters) */
async function mergeNewVoters(
  clanId: string,
  apiKey: string,
  questId: string,
  players: ScheduledPlayer[],
  excluded: string[],
): Promise<ScheduledPlayer[]> {
  let votesMap: Record<string, string[]> = {};
  let members: WovMemberItem[] = [];
  try {
    votesMap = await getQuestVotesMap(clanId, apiKey);
    members = await getClanMembers(clanId, apiKey);
  } catch (err) {
    void err;
    return players;
  }

  const voterIds = votesMap[String(questId)] || [];
  const existing = new Set(
    players.map((p) => String(p.playerId || "")).filter((id) => id.length > 0),
  );

  const added: ScheduledPlayer[] = [];
  for (const voterId of voterIds) {
    if (existing.has(voterId) || excluded.includes(voterId)) continue;
    const member = findMember(members, voterId);
    added.push({
      playerId: voterId,
      name: member?.username || voterId,
      isValid: true,
      isAutoAdded: true,
    });
    existing.add(voterId);
  }

  return added.length > 0 ? [...players, ...added] : players;
}

export async function processScheduledQuestsForClan(
  clanId: string,
  apiKey: string,
  settings: ClanBotSettings,
  leaderId: string | null,
  questState: ClanQuestState,
): Promise<number> {
  const nowIso = new Date().toISOString();

  // Xét theo thứ tự tới hạn: lịch cũ nhất được mở trước
  const { data: scheduledQuests, error } = await supabaseAdmin
    .from("clan_scheduled_quests")
    .select("*")
    .eq("clan_id", clanId)
    .eq("claimed", false)
    .not("scheduled_time", "is", null)
    .lte("scheduled_time", nowIso)
    .order("scheduled_time", { ascending: true });

  if (error || !scheduledQuests || scheduledQuests.length === 0) {
    return 0;
  }

  const isBusy = questState.status === "RUNNING" || Boolean(questState.activeQuest.id);
  let claimedCount = 0;

  for (const item of scheduledQuests) {
    // Đang có Quest khác chạy: hoãn lại (không hủy) và chỉ nhắc một lần mỗi đợt chờ
    if (isBusy) {
      if (!item.busy_notified_at) {
        try {
          await sendClanChatMessage(
            clanId,
            `⏳ Lịch hẹn Quest ${item.quest_number || ""} phải chờ vì Clan đang có Quest chạy. Bot sẽ mở ngay khi Quest hiện tại kết thúc.`,
            apiKey,
          );
        } catch (err) {
          void err;
        }
        await supabaseAdmin
          .from("clan_scheduled_quests")
          .update({
            notified_busy: true,
            busy_notified_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("id", item.id);
      }
      continue;
    }

    let players = (Array.isArray(item.players) ? item.players : []) as ScheduledPlayer[];
    if (players.some((p) => !p.playerId)) {
      players = resolveQuestParticipants(
        players.map((p) => ({ playerId: p.playerId ?? null, name: p.name ?? "" })),
        await getClanMembers(clanId, apiKey, true),
      );
    }

    if (item.auto_add_new_voters) {
      players = await mergeNewVoters(
        clanId,
        apiKey,
        item.quest_id,
        players,
        Array.isArray(item.excluded_player_ids)
          ? item.excluded_player_ids.filter((id): id is string => typeof id === "string")
          : [],
      );
    }

    const playerIds = players.map((p) => String(p.playerId || "")).filter((id) => id.length > 0);
    const overrides = normalizeRuleOverrides(item.rule_overrides);

    const result = await openQuestForPlayers({
      clanId,
      apiKey,
      settings,
      leaderId,
      questId: item.quest_id,
      questStt: item.quest_number,
      playerIds,
      overrides,
      lockToken: questState.executionToken!,
      scheduleId: item.id,
      scheduleVersion: item.updated_at,
      excludedPlayerIds: Array.isArray(item.excluded_player_ids)
        ? item.excluded_player_ids.filter((id): id is string => typeof id === "string")
        : [],
    });

    // Lỗi mạng: giữ lịch hẹn để thử lại nhịp sau
    if (!result.success && result.transient) continue;

    if (!result.success) {
      console.error("[scheduled-quest] open failed", {
        clanId,
        questId: item.quest_id,
        detail: result.detail,
      });
      try {
        await sendClanChatMessage(
          clanId,
          `⚠️ Không mở được lịch hẹn Quest ${item.quest_number || ""}: ${result.message}`,
          apiKey,
        );
      } catch (err) {
        void err;
      }
    }

    // Đánh dấu đã xử lý (thành công hoặc lỗi nghiệp vụ) thay vì xóa dòng
    await supabaseAdmin
      .from("clan_scheduled_quests")
      .update({
        claimed: true,
        claimed_at: new Date().toISOString(),
        players: players as unknown as never,
        notified_busy: false,
        busy_notified_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", item.id);

    if (result.success) {
      claimedCount++;
      questState.status = "RUNNING";
      questState.activeQuest = {
        id: item.quest_id,
        stt: result.questStt ?? item.quest_number,
        type: result.questType,
        status: "RUNNING",
        participants: result.participants,
        overrides,
        operationId: result.operationId,
      };
      questState.phaseStartTime = new Date().toISOString();
      break;
    }
  }

  return claimedCount;
}
