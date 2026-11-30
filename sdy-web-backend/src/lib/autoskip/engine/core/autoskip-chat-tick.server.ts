import { recoverEconomyEvents } from "../economy/event-journal.server";
import type { ClanBotSettings } from "../../types";
import type { ClanTickResult } from "./autoskip-orchestrator.server";
import {
  acquireClanTickLock,
  releaseClanTickLock,
  keepClanLeaseAlive,
  assertClanLease,
} from "./clan-lock.server";
import { loadQuestState, saveQuestState, resolveLeaderId } from "./quest-state.server";
import { recoverQuestOpening } from "../quest/quest-opening-journal.server";
import { processChatCommands } from "../chat/command-handler.server";
import { ensureDailyXpSnapshot } from "../xp/xp-snapshot.server";
/**
 * Nhịp rút gọn cho Clan tắt Autoskip: chỉ đọc lệnh chat và chụp XP,
 * không vote, không mở Quest, không trừ tiền.
 */
export async function executeChatOnlyTick(
  clanId: string,
  apiKey: string,
  settings: ClanBotSettings,
  storedLeaderId: string | null,
): Promise<ClanTickResult> {
  const locked = await acquireClanTickLock(clanId);
  if (!locked) return { clanId, success: true, status: "LOCKED" };

  const stopLease = keepClanLeaseAlive(clanId, locked);
  try {
    const leaderId = await resolveLeaderId(clanId, apiKey, storedLeaderId);
    const state = await loadQuestState(clanId);
    state.executionToken = locked;
    const deliveryErrors = await recoverEconomyEvents(clanId, apiKey, locked);
    await recoverQuestOpening(clanId, apiKey, locked, state);

    const chatRes = await processChatCommands(
      clanId,
      apiKey,
      settings,
      state,
      leaderId,
      state.chatCursorAt,
    );
    state.chatCursorAt = chatRes.newChatTime;

    const xp = await ensureDailyXpSnapshot(clanId, apiKey);
    if (xp?.error) throw new Error(xp.error);
    await assertClanLease(clanId, locked);
    await saveQuestState(state);

    const sendErrors = [...deliveryErrors, ...chatRes.sendErrors];
    return {
      clanId,
      success: sendErrors.length === 0,
      status: "CHAT_ONLY",
      ...(sendErrors.length > 0
        ? { chatSendErrors: sendErrors, error: "Một số thông báo chưa được xác nhận gửi." }
        : {}),
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { clanId, success: false, error: message };
  } finally {
    stopLease();
    await releaseClanTickLock(clanId, locked);
  }
}
