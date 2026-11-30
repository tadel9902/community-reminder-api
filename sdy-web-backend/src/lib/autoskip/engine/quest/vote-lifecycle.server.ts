import { buildVoteTimerKey, isVoteDeadlineReached } from "./vote-timer.server";
/**
 * Vote Lifecycle Engine cho Autoskip Worker
 * Vòng đời Vote Quest: VOTING -> PROCESSING -> RUNNING -> RESTING -> VOTING.
 * Hỗ trợ DUAL-MODE: Mốc Lịch Tuyệt Đối (scheduledDate) và Thời Lượng (duration).
 */

import type { ClanBotSettings, ClanQuestState } from "@/lib/autoskip/types";
import {
  getActiveQuest,
  getAvailableQuests,
  getClanMembers,
  getQuestVotesMap,
  isWovNotFound,
  shuffleQuests,
  type WovActiveQuestResponse,
  type WovMemberItem,
  type WovQuestItem,
} from "../core/wov-client.server";
import { evaluateQuestVotes } from "./vote-evaluator.server";
import { sendBotNotification } from "../chat/notification-sender.server";
import { openQuestForPlayers } from "./quest-opener.server";
import { processRunningQuest } from "./running-quest.server";

/** Thời gian nghỉ giữa hai Quest (giống bản cũ: 5 phút) */
export const REST_DURATION_MS = 5 * 60 * 1000;

const EMPTY_ACTIVE_QUEST = {
  id: null,
  stt: null,
  type: null,
  status: "WAITING" as const,
  participants: [] as string[],
};

function markProcessed(state: ClanQuestState, questId: string | null): void {
  if (!questId) return;
  state.processedQuestIds = Array.from(new Set([...state.processedQuestIds, questId]));
}

export async function processVoteCycle(
  clanId: string,
  apiKey: string,
  leaderId: string | null,
  settings: ClanBotSettings,
  state: ClanQuestState,
): Promise<ClanQuestState> {
  const updatedState: ClanQuestState = { ...state };

  // --- GIAI ĐOẠN 1: VOTING (Đang bình chọn) ---
  if (updatedState.status === "VOTING") {
    const timerKey = buildVoteTimerKey(settings.voteConfig);

    // Cấu hình hẹn giờ vừa đổi => reset bộ đếm và đếm lại từ bây giờ
    if (updatedState.voteTimerKey !== timerKey) {
      updatedState.voteTimerKey = timerKey;
      updatedState.voteTimerConsumed = false;
      updatedState.phaseStartTime = new Date().toISOString();
      return updatedState;
    }

    // Mốc hẹn giờ đã dùng xong => đứng chờ người dùng đặt mốc mới
    if (updatedState.voteTimerConsumed) return updatedState;

    if (isVoteDeadlineReached(settings.voteConfig, updatedState.phaseStartTime)) {
      updatedState.voteTimerConsumed = true;
      updatedState.status = "PROCESSING";
      updatedState.activeQuest = { ...EMPTY_ACTIVE_QUEST };
    }
    return updatedState;
  }

  // --- GIAI ĐOẠN NGHỈ: RESTING (5 phút giữa hai Quest) ---
  if (updatedState.status === "RESTING") {
    const startedAt = new Date(updatedState.phaseStartTime).getTime();
    if (!isNaN(startedAt) && Date.now() - startedAt < REST_DURATION_MS) {
      return updatedState;
    }

    if (settings.shuffleAfterOpen) {
      try {
        await shuffleQuests(clanId, apiKey);
        await sendBotNotification(clanId, apiKey, settings.notificationConfig?.questShuffle, {});
      } catch (err) {
        void err;
      }
    }

    // Bật "Mở tất cả quest": mở tiếp quest khả thi kế tiếp, không đếm giờ lại
    updatedState.status = settings.openAllQuest ? "PROCESSING" : "VOTING";
    updatedState.phaseStartTime = new Date().toISOString();
    updatedState.activeQuest = { ...EMPTY_ACTIVE_QUEST };
    return updatedState;
  }

  // --- GIAI ĐOẠN 2: PROCESSING (Chốt vote & kích hoạt quest) ---
  if (updatedState.status === "PROCESSING") {
    let realActiveData: WovActiveQuestResponse | null = null;
    try {
      realActiveData = await getActiveQuest(clanId, apiKey);
    } catch (err) {
      if (!isWovNotFound(err)) return updatedState;
    }

    if (realActiveData?.quest?.id) {
      const realParticipants = Array.isArray(realActiveData.participants)
        ? realActiveData.participants.map((p) => String(p.playerId))
        : [];

      updatedState.activeQuest = {
        id: String(realActiveData.quest.id),
        stt: updatedState.activeQuest.stt || 1,
        type: realActiveData.quest.purchasableWithGems ? "GEM" : "GOLD",
        status: "RUNNING",
        participants: realParticipants,
      };
      updatedState.status = "RUNNING";
      return updatedState;
    }

    let availableQuests: WovQuestItem[] = [];
    let clanMembers: WovMemberItem[] = [];
    let votesMap: Record<string, string[]> = {};
    try {
      availableQuests = await getAvailableQuests(clanId, apiKey);
      clanMembers = await getClanMembers(clanId, apiKey);
      votesMap = await getQuestVotesMap(clanId, apiKey);
    } catch {
      return updatedState;
    }

    const candidates = evaluateQuestVotes(
      availableQuests,
      votesMap,
      clanMembers,
      settings,
      leaderId,
      updatedState.processedQuestIds,
    );

    // Thử lần lượt các ứng viên: lỗi nghiệp vụ thì bỏ qua quest đó, lỗi mạng thì chờ nhịp sau
    for (const candidate of candidates) {
      const result = await openQuestForPlayers({
        clanId,
        apiKey,
        settings,
        leaderId,
        questId: candidate.id,
        questStt: candidate.stt,
        playerIds: candidate.voters,
        lockToken: updatedState.executionToken!,
      });

      if (result.success) {
        updatedState.activeQuest = {
          id: candidate.id,
          stt: result.questStt ?? candidate.stt,
          type: result.questType,
          status: "RUNNING",
          participants: result.participants,
          operationId: result.operationId,
        };
        updatedState.status = "RUNNING";
        return updatedState;
      }

      if (result.transient) return updatedState;
      markProcessed(updatedState, candidate.id);
    }

    // Hết Quest khả thi sau khi đã mở được ít nhất một Quest => thông báo "hết quest"
    if (candidates.length === 0 && updatedState.processedQuestIds.length > 0) {
      const targets = settings.notificationConfig?.questDone?.targets || [];
      const tagList = targets
        .map((tid) => {
          const found = clanMembers.find(
            (m) => String(m.playerId || m.id || "") === String(tid).trim(),
          );
          return found?.username ? `@${found.username}` : "";
        })
        .filter((name) => name !== "")
        .join(" ");

      await sendBotNotification(clanId, apiKey, settings.notificationConfig?.questDone, {
        PlayerName: tagList,
      });
    }

    // Không có quest nào mở được
    if (settings.voteConfig.shuffleOnFail) {
      try {
        await shuffleQuests(clanId, apiKey);
        await sendBotNotification(clanId, apiKey, settings.notificationConfig?.questShuffle, {});
      } catch (err) {
        void err;
      }
    }

    updatedState.status = "VOTING";
    updatedState.phaseStartTime = new Date().toISOString();
    return updatedState;
  }

  if (updatedState.status === "RUNNING")
    return processRunningQuest(clanId, apiKey, leaderId, settings, updatedState);
  return updatedState;
}
