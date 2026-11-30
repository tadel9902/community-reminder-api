import { recoverEconomyEvents } from "../economy/event-journal.server";
import { loadQuestState, saveQuestState, resolveLeaderId } from "./quest-state.server";
import { assertQuestFinancesSettled } from "../economy/quest-effects.server";
/**
 * Autoskip Orchestrator
 * Điều phối toàn bộ quy trình chạy nền mỗi tick cho các clan có bot active và key còn hạn.
 */

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { ClanBotSettings } from "@/lib/autoskip/types";
import { processVoteCycle } from "../quest/vote-lifecycle.server";
import { handleAutoSkipTier } from "../quest/tier-skipper.server";
import { processScheduledQuestsForClan } from "../quest/scheduled-quest-runner.server";
import { processClanDonations } from "../economy/donate-scanner.server";
import { processClanWelcome } from "../chat/welcome-scanner.server";
import { processChatCommands } from "../chat/command-handler.server";
import {
  acquireClanTickLock,
  releaseClanTickLock,
  keepClanLeaseAlive,
  assertClanLease,
} from "./clan-lock.server";
import { ensureDailyXpSnapshot } from "../xp/xp-snapshot.server";
import { buildBotSettingsFromRow } from "../../guards/autoskip-settings.server";
import { recoverQuestOpening } from "../quest/quest-opening-journal.server";

async function requireXpSnapshot(clanId: string, apiKey: string) {
  const result = await ensureDailyXpSnapshot(clanId, apiKey);
  if (result?.error) throw new Error(result.error);
}

export interface ClanTickResult {
  clanId: string;
  success: boolean;
  status?: string;
  error?: string;
  scheduledQuestsClaimed?: number;
  donationsHandled?: number;
  chatSendErrors?: string[];
}

/** Chạy một tick đơn lẻ cho một Clan */
export async function executeClanTick(
  clanVerification: {
    clan_id: string;
    api_key: string | null;
    leader_id: string | null;
    user_id: string;
  },
  botSettings: ClanBotSettings,
): Promise<ClanTickResult> {
  const clanId = clanVerification.clan_id;
  const apiKey = clanVerification.api_key;

  if (!apiKey) {
    return { clanId, success: false, error: "Chưa cấu hình API Key" };
  }

  // Chốt chống chạy chồng: bỏ qua nếu clan đang được xử lý bởi nhịp khác
  const locked = await acquireClanTickLock(clanId);
  if (!locked) {
    return { clanId, success: true, status: "LOCKED" };
  }

  const stopLease = keepClanLeaseAlive(clanId, locked);
  try {
    const leaderId = await resolveLeaderId(clanId, apiKey, clanVerification.leader_id);
    let state = await loadQuestState(clanId);
    state.executionToken = locked;
    const { data: latestSettings, error: settingsError } = await supabaseAdmin
      .from("clan_bot_settings")
      .select("*")
      .eq("clan_id", clanId)
      .maybeSingle();
    if (settingsError) throw new Error("Không đọc được cấu hình mới nhất.");
    botSettings = buildBotSettingsFromRow(clanId, clanVerification.user_id, latestSettings);
    const deliveryErrors = await recoverEconomyEvents(clanId, apiKey, locked);
    await recoverQuestOpening(clanId, apiKey, locked, state);

    // 1. Vòng đời Vote Quest (vẫn chạy khi đang RUNNING/RESTING để quyết toán)
    const needLifecycle =
      botSettings.voteQuest || state.status === "RUNNING" || state.status === "RESTING";

    if (needLifecycle) {
      state = await processVoteCycle(clanId, apiKey, leaderId, botSettings, state);
    }

    // 1.5. Auto Skip Tier: Tự động bỏ qua thời gian chờ khi hoàn thành tier
    if (botSettings.autoSkip) {
      await handleAutoSkipTier(clanId, apiKey, botSettings);
    }

    // 2. Lịch hẹn mở Quest
    const claimedCount = await processScheduledQuestsForClan(
      clanId,
      apiKey,
      botSettings,
      leaderId,
      state,
    );

    // 3. Donate & Welcome (dùng mốc đã đọc lưu trong DB để không xử lý trùng)
    await assertQuestFinancesSettled(clanId);
    const donateRes = await processClanDonations(
      clanId,
      apiKey,
      botSettings,
      state.donateCursorAt,
      locked,
    );
    state.donateCursorAt = donateRes.newCheckTime;

    const welcomeRes = await processClanWelcome(
      clanId,
      apiKey,
      botSettings,
      state.welcomeCursorAt,
      locked,
    );
    state.welcomeCursorAt = welcomeRes.newCheckTime;

    // 4. Lệnh chat Clan
    const chatRes = await processChatCommands(
      clanId,
      apiKey,
      botSettings,
      state,
      leaderId,
      state.chatCursorAt,
    );
    state.chatCursorAt = chatRes.newChatTime;

    // 5. Ảnh chụp XP hằng ngày
    await requireXpSnapshot(clanId, apiKey);

    await assertClanLease(clanId, locked);
    await saveQuestState(state);

    const sendErrors = [
      ...deliveryErrors,
      ...(donateRes.sendErrors ?? []),
      ...(welcomeRes.sendErrors ?? []),
      ...chatRes.sendErrors,
    ];
    return {
      clanId,
      success: sendErrors.length === 0,
      status: state.status,
      scheduledQuestsClaimed: claimedCount,
      donationsHandled: donateRes.donationCount,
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
