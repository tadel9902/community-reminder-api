/**
 * Thưởng Top XP và trừ tiền theo XP thiếu sau khi Quest kết thúc.
 * Dùng chung cho luồng Vote Quest và luồng Lịch hẹn Quest.
 */

import {
  DEFAULT_QUEST_RULE_OVERRIDES,
  type ClanBotSettings,
  type QuestRuleOverrides,
} from "@/lib/autoskip/types";
import { getQuestHistory } from "../core/wov-client.server";
import { sendBotNotification } from "../chat/notification-sender.server";
import { planQuestEffects, updateQuestRun, runPayloadSchema } from "../quest/quest-run.server";
import type { QuestRunRow } from "../core/quest-ledger-db.server";
import { processQuestEffects } from "../economy/quest-effects.server";
import { buildQuestXpPlan } from "./quest-xp-plan.server";
import { questHistoryFingerprint } from "../quest/quest-opening-journal.server";
import type { Json } from "@/integrations/supabase/types";

export interface QuestParticipantXp {
  playerId: string;
  username: string;
  xp: number;
}

/** Lấy danh sách người tham gia kèm XP của quest vừa kết thúc từ lịch sử quest */
export async function fetchFinishedQuestParticipants(
  clanId: string,
  apiKey: string,
  questId: string | null,
  expectedParticipants: string[],
  historyBaseline?: string,
): Promise<{ matched: boolean; participants: QuestParticipantXp[] }> {
  if (!questId) return { matched: false, participants: [] };

  let history: Awaited<ReturnType<typeof getQuestHistory>> = [];
  history = await getQuestHistory(clanId, apiKey, true);

  const latest = Array.isArray(history) ? history[0] : undefined;
  if (!latest || String(latest.quest?.id || "") !== String(questId)) {
    return { matched: false, participants: [] };
  }

  if (historyBaseline && (await questHistoryFingerprint(latest)) === historyBaseline)
    return { matched: false, participants: [] };

  const participants: QuestParticipantXp[] = (latest.participants || [])
    .filter((p) => Boolean(p?.playerId))
    .map((p) => ({
      playerId: String(p.playerId),
      username: String(p.username || ""),
      xp: Number(p.xp) || 0,
    }));

  // Khớp lỏng: nếu biết trước danh sách thì cần ít nhất một người trùng khớp
  if (expectedParticipants.length > 0) {
    const overlap = participants.some((p) => expectedParticipants.includes(p.playerId));
    if (!overlap) return { matched: false, participants };
  }

  return { matched: true, participants };
}

export async function settleQuestXp(
  clanId: string,
  apiKey: string,
  settings: ClanBotSettings,
  leaderId: string | null,
  participants: QuestParticipantXp[],
  overrides: QuestRuleOverrides | null | undefined,
  run: QuestRunRow,
  token: string,
): Promise<{ rewarded: number; penalized: number; complete: boolean }> {
  if (run.stage === "completed") return { rewarded: 0, penalized: 0, complete: true };
  const payload = runPayloadSchema.parse(run.payload);
  const plans =
    payload.settlementPlans ??
    buildQuestXpPlan(settings, leaderId, participants, overrides ?? DEFAULT_QUEST_RULE_OVERRIDES);
  if (!payload.settlementPlans) {
    payload.settlementPlans = plans;
    await updateQuestRun(run.id, { stage: "settling", payload: payload as unknown as Json });
  }
  await planQuestEffects(run, plans);
  const { complete, effects } = await processQuestEffects(run.id, apiKey, token);
  if (!complete) return { rewarded: 0, penalized: 0, complete: false };
  await updateQuestRun(run.id, { stage: "completed" });
  const rewarded = effects.filter((e) => e.kind === "reward" && e.status === "applied").length;
  const penalized = effects.filter((e) => e.kind === "penalty" && e.status === "applied").length;
  for (const e of effects.filter((e) => e.kind !== "fee" && e.status === "applied")) {
    await sendBotNotification(
      clanId,
      apiKey,
      settings.notificationConfig?.[e.kind === "reward" ? "reward" : "penalty"],
      {
        PlayerName: e.player_name,
        Amount: Math.abs(e.gold) + "💰",
        TopX: `Top ${plans.filter((plan) => plan.kind === "reward").findIndex((plan) => plan.player_id === e.player_id) + 1}`,
        XP: String(participants.find((p) => p.playerId === e.player_id)?.xp ?? "—"),
      },
    );
  }
  return { rewarded, penalized, complete: true };
}
