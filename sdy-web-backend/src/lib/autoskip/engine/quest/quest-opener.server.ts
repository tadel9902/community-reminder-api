import { assertEconomySettled } from "../economy/event-journal.server";
import { errorLog, failure } from "./quest-open-result.server";
/**
 * Luồng mở Quest dùng chung cho Vote Quest, Lịch hẹn Quest và nút "Mở ngay".
 * Gồm: chọn người đủ điều kiện, đặt lại cờ tham gia, mở quest, trừ tiền, thông báo.
 */

import {
  DEFAULT_QUEST_RULE_OVERRIDES,
  type ClanBotSettings,
  type QuestRuleOverrides,
} from "@/lib/autoskip/types";
import { classifyWovMessage, type QuestOpenDetail } from "@/lib/autoskip/types";
import {
  claimQuest,
  getAvailableQuests,
  getClanMembers,
  isTransientWovError,
  type WovMemberItem,
  type WovQuestItem,
} from "../core/wov-client.server";
import { applyQuestParticipation } from "./participation.server";
import { sendBotNotification } from "../chat/notification-sender.server";
import { appendVipPlayers, filterEligiblePlayers, memberOf } from "./quest-eligibility.server";
import { chargeQuestFee, describeChargeLine } from "../economy/flair-charge.server";
import { assertClanLease } from "../core/clan-lock.server";
import {
  createQuestRun,
  planQuestEffects,
  unfinishedQuestRun,
  updateQuestRun,
  runPayloadSchema,
} from "./quest-run.server";
import { currentHistoryBaseline, publishQuestRun } from "./quest-opening-journal.server";
import { getActiveQuest } from "../core/wov-client.server";

export interface OpenQuestResult {
  success: boolean;
  transient: boolean;
  message: string;
  questStt: number | null;
  questType: "GOLD" | "GEM";
  participants: string[];
  detail: QuestOpenDetail;
  operationId?: string;
}

export async function openQuestForPlayers(params: {
  clanId: string;
  apiKey: string;
  settings: ClanBotSettings;
  leaderId: string | null;
  questId: string;
  questStt?: number | null;
  playerIds: string[];
  overrides?: QuestRuleOverrides | null | undefined;
  lockToken: string;
  scheduleId?: string;
  scheduleVersion?: string;
  excludedPlayerIds?: string[];
}): Promise<OpenQuestResult> {
  const { clanId, apiKey, settings, leaderId, questId } = params;
  const overrides = params.overrides ?? DEFAULT_QUEST_RULE_OVERRIDES;
  await assertClanLease(clanId, params.lockToken);
  await assertEconomySettled(clanId);
  if (await unfinishedQuestRun(clanId))
    throw new Error("Clan còn giao dịch Quest chưa hoàn tất. Không mở thêm.");
  const active = await getActiveQuest(clanId, apiKey, true);
  if (active?.quest?.id)
    return failure({
      stage: "active-check",
      reason: "QUEST_ACTIVE",
      transient: false,
      questStt: null,
      questType: "GOLD",
    });

  let availableQuests: WovQuestItem[] = [];
  let members: WovMemberItem[] = [];
  try {
    availableQuests = await getAvailableQuests(clanId, apiKey);
    members = await getClanMembers(clanId, apiKey);
  } catch (err) {
    const transient = isTransientWovError(err);
    const rawMessage = err instanceof Error ? err.message : String(err);
    const status = (err as { status?: number } | null)?.status;
    const classified = classifyWovMessage(rawMessage, status);
    return failure({
      stage: "quests",
      reason: transient ? "CLAN_DATA_FAILED" : classified,
      transient,
      questStt: params.questStt ?? null,
      questType: "GOLD",
      log: errorLog("quests", err),
    });
  }

  const questIndex = availableQuests.findIndex((q) => String(q.id) === String(questId));
  const quest = questIndex >= 0 ? availableQuests[questIndex] : undefined;
  const isGem = Boolean(quest?.purchasableWithGems);
  const questStt = questIndex >= 0 ? questIndex + 1 : (params.questStt ?? null);
  const questType: "GOLD" | "GEM" = isGem ? "GEM" : "GOLD";

  if (!quest) {
    return failure({
      stage: "quests",
      reason: "QUEST_UNAVAILABLE",
      transient: false,
      questStt,
      questType,
    });
  }

  const price =
    overrides.usePrice && settings.priceConfig?.enabled
      ? isGem
        ? settings.priceConfig.gem || 0
        : settings.priceConfig.gold || 0
      : 0;

  const requestedIds = overrides.useVip
    ? appendVipPlayers(params.playerIds, settings, isGem, members)
    : params.playerIds;

  // Quest tắt "Cho ghi nợ" thì chỉ nhận người đủ tiền
  const affordSettings: ClanBotSettings = overrides.useDebt
    ? settings
    : { ...settings, allowDebt: false };

  const { eligible, skipped } = filterEligiblePlayers(
    members,
    requestedIds.filter((id) => !params.excludedPlayerIds?.includes(id)),
    price,
    isGem,
    affordSettings,
    leaderId,
  );

  if (eligible.length === 0) {
    return failure({
      stage: "members",
      reason: "NO_ELIGIBLE_PLAYER",
      transient: false,
      questStt,
      questType,
      skipped,
    });
  }

  const payload = runPayloadSchema.parse({
    questStt,
    questType,
    participants: eligible,
    price,
    leaderId,
    overrides,
    settings: { ...settings, commandConfig: settings.commandConfig ?? {} },
    historyBaseline: await currentHistoryBaseline(clanId, apiKey),
    scheduleVersion: params.scheduleVersion,
  });
  const run = await createQuestRun(clanId, questId, payload, params.scheduleId);
  await planQuestEffects(
    run,
    eligible
      .filter((id) => id !== leaderId && price > 0)
      .map((id) => ({
        player_id: id,
        player_name: memberOf(members, id)?.username || id,
        kind: "fee",
        gold: isGem ? 0 : -price,
        gem: isGem ? -price : 0,
      })),
  );
  // Đặt lại cờ tham gia đúng danh sách rồi mở quest
  try {
    await applyQuestParticipation(clanId, apiKey, members, eligible, () =>
      assertClanLease(clanId, params.lockToken),
    );
  } catch (err) {
    await updateQuestRun(run.id, { stage: "cancelled" });
    return failure({
      stage: "participation",
      reason: "PARTICIPATION_FAILED",
      transient: true,
      questStt,
      questType,
      skipped,
      log: errorLog("participation", err),
    });
  }

  try {
    await assertClanLease(clanId, params.lockToken);
    await updateQuestRun(run.id, { stage: "claiming" });
    await claimQuest(clanId, questId, apiKey);
  } catch (err) {
    const rawMessage = err instanceof Error ? err.message : String(err);
    const status = (err as { status?: number } | null)?.status;
    const transient = isTransientWovError(err);
    if (!transient) await updateQuestRun(run.id, { stage: "cancelled" });
    return failure({
      stage: "claim",
      reason: transient ? "OPEN_PENDING" : classifyWovMessage(rawMessage, status),
      transient,
      questStt,
      questType,
      participants: eligible,
      skipped,
      log: errorLog("claim", err),
    });
  }

  await updateQuestRun(run.id, { stage: "running" });
  await publishQuestRun(run, params.lockToken);
  await sendBotNotification(clanId, apiKey, settings.notificationConfig?.questOpen, {
    QuestStt: questStt ? `Quest ${questStt}` : "Quest",
  });

  // Trừ tiền vé tham gia (trưởng clan được miễn, đọc lại số dư mới nhất trước khi ghi)
  const charge = await chargeQuestFee({
    clanId,
    apiKey,
    playerIds: eligible,
    price,
    isGem,
    leaderId,
    runId: run.id,
    lockToken: params.lockToken,
  });

  const participantNames = eligible.map((id) => {
    const member = memberOf(members, id);
    return String(member?.username || id);
  });

  return {
    success: true,
    transient: false,
    message: "Đã mở Quest thành công.",
    questStt,
    questType,
    participants: eligible,
    operationId: run.id,
    detail: {
      stage: "claim",
      reason: "OK",
      questStt,
      questType,
      participantNames,
      skipped,
      chargedPrice: price,
      flairErrors: charge.failed.map((f) => `${f.name}: ${f.error}`),
      chargedLines: charge.charged.map(describeChargeLine),
      debtCount: charge.charged.filter((c) => c.isDebt).length,
      pendingChargeCount: charge.failed.length,
    },
  };
}
