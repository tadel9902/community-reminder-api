import type { ClanBotSettings, QuestRuleOverrides } from "../../types";
import type { QuestEffectPlan } from "../quest/quest-run.server";
import type { QuestParticipantXp } from "./xp-reward.server";

export function buildQuestXpPlan(
  settings: ClanBotSettings,
  leaderId: string | null,
  participants: QuestParticipantXp[],
  rules: QuestRuleOverrides,
): QuestEffectPlan[] {
  const plans: QuestEffectPlan[] = [];
  const top = settings.topXpReward;
  if (rules.useTopXp && top?.enabled) {
    const ranked = [...new Map(participants.map((p) => [p.playerId, p])).values()]
      .filter((p) => p.playerId !== leaderId && p.xp > 10000)
      .sort((a, b) => b.xp - a.xp)
      .slice(0, 3);
    ranked.forEach((p, i) => {
      const gold = [top.top1, top.top2, top.top3][i] || 0;
      if (gold > 0)
        plans.push({
          player_id: p.playerId,
          player_name: p.username || p.playerId,
          kind: "reward",
          gold,
          gem: 0,
        });
    });
  }
  const xp = settings.priceConfig?.xpSettings;
  if (rules.usePenalty && xp?.enabled && xp.reqXp > 0 && xp.perXpRate > 0) {
    for (const p of new Map(participants.map((p) => [p.playerId, p])).values()) {
      if (p.playerId === leaderId || p.xp >= xp.reqXp) continue;
      const gold = Math.min(
        Math.floor((xp.reqXp - p.xp) * xp.perXpRate),
        xp.maxPenalty > 0 ? xp.maxPenalty : Infinity,
      );
      if (gold > 0)
        plans.push({
          player_id: p.playerId,
          player_name: p.username || p.playerId,
          kind: "penalty",
          gold: -gold,
          gem: 0,
        });
    }
  }
  return plans;
}
