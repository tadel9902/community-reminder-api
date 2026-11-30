import type { ClanBotSettings, ClanQuestState } from "../../types";
import { getActiveQuest } from "../core/wov-client.server";
import { createQuestRun, getQuestRun, updateQuestRun, runPayloadSchema } from "./quest-run.server";
import { currentHistoryBaseline, publishQuestRun } from "./quest-opening-journal.server";
import { fetchFinishedQuestParticipants, settleQuestXp } from "../xp/xp-reward.server";
import { sendBotNotification } from "../chat/notification-sender.server";

export async function processRunningQuest(
  clanId: string,
  apiKey: string,
  leaderId: string | null,
  settings: ClanBotSettings,
  state: ClanQuestState,
): Promise<ClanQuestState> {
  const token = state.executionToken;
  if (!token) throw new Error("Thiếu khóa xử lý Quest.");
  const active = await getActiveQuest(clanId, apiKey, true);
  let operationId = state.activeQuest.operationId;
  if (!operationId) {
    // Existing/external quests are adopted without charging admission a second time.
    const payload = runPayloadSchema.parse({
      questStt: state.activeQuest.stt ?? null,
      questType: state.activeQuest.type ?? "GOLD",
      participants: state.activeQuest.participants,
      leaderId,
      price: 0,
      overrides: state.activeQuest.overrides ?? {
        usePrice: true,
        useTopXp: true,
        usePenalty: true,
        useVip: true,
        useDebt: true,
      },
      settings: { ...settings, commandConfig: settings.commandConfig ?? {} },
      historyBaseline: await currentHistoryBaseline(clanId, apiKey),
    });
    const run = await createQuestRun(clanId, state.activeQuest.id!, payload);
    if (String(active?.quest?.id ?? "") !== state.activeQuest.id) {
      await updateQuestRun(run.id, {
        stage: "needs_review",
        last_error:
          "Quest cũ kết thúc trước khi có nhật ký chống lặp. Cần đối chiếu quyết toán cũ.",
      });
      throw new Error("Quest cũ cần đối chiếu quyết toán; không tự thưởng/phạt lại.");
    }
    await updateQuestRun(run.id, { stage: "running" });
    await publishQuestRun(run, token);
    operationId = run.id;
    state.activeQuest.operationId = operationId;
  }
  const run = await getQuestRun(operationId);
  const payload = runPayloadSchema.parse(run.payload);
  if (run.stage === "needs_review") throw new Error("Giao dịch Quest cần đối chiếu thủ công.");
  if (
    run.stage !== "settling" &&
    run.stage !== "completed" &&
    String(active?.quest?.id ?? "") === run.quest_id
  )
    return state;
  let participants: Awaited<ReturnType<typeof fetchFinishedQuestParticipants>>["participants"] = [];
  if (run.stage !== "settling" && run.stage !== "completed") {
    const finished = await fetchFinishedQuestParticipants(
      clanId,
      apiKey,
      run.quest_id,
      payload.participants,
      payload.historyBaseline,
    );
    if (!finished.matched) {
      const missing = run.missing_since ?? new Date().toISOString();
      await updateQuestRun(run.id, { missing_since: missing });
      if (Date.now() - Date.parse(missing) > 30 * 60_000)
        await updateQuestRun(run.id, {
          stage: "needs_review",
          last_error:
            "Lịch sử chưa xác nhận Quest hoàn tất/hủy. Không bỏ quyết toán hoặc tự tính tiền.",
        });
      return state;
    }
    participants = finished.participants;
  }
  const settlement = await settleQuestXp(
    clanId,
    apiKey,
    payload.settings,
    payload.leaderId,
    participants,
    payload.overrides,
    run,
    token,
  );
  if (!settlement.complete)
    throw new Error("Quyết toán Quest chưa xác nhận xong; tạm dừng thao tác số dư khác.");
  if (run.stage !== "completed")
    await sendBotNotification(clanId, apiKey, payload.settings.notificationConfig?.questClose, {
      QuestStt: `Quest ${payload.questStt ?? ""}`,
    });
  return {
    ...state,
    status: "RESTING",
    phaseStartTime: new Date().toISOString(),
    processedQuestIds: Array.from(new Set([...state.processedQuestIds, run.quest_id])),
    activeQuest: { id: null, status: "WAITING", participants: [] },
  };
}
