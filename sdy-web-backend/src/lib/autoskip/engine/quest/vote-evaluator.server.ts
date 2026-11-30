/**
 * Vote Evaluator cho Autoskip Worker
 * Tính toán số vote hợp lệ, tích hợp VIP voters và luật tài chính/nợ.
 */

import type { ClanBotSettings } from "@/lib/autoskip/types";
import { parseBalance, checkAffordability } from "../economy/flair-parser.server";
import type { WovQuestItem, WovMemberItem } from "../core/wov-client.server";

export interface EvaluatedQuestCandidate {
  id: string;
  stt: number;
  purchasableWithGems: boolean;
  votes: number;
  voters: string[];
}

export function evaluateQuestVotes(
  availableQuests: WovQuestItem[],
  rawVotesMap: Record<string, string[]>,
  clanMembers: WovMemberItem[],
  settings: ClanBotSettings,
  leaderId?: string | null,
  processedQuestIds: string[] = [],
): EvaluatedQuestCandidate[] {
  const vipPlayers =
    settings.vipConfig && settings.vipConfig.enabled ? settings.vipConfig.players || [] : [];

  const candidates: EvaluatedQuestCandidate[] = availableQuests.map((q, index) => {
    const questId = String(q.id);
    const realVoterIds = rawVotesMap[questId] || [];
    const questType = q.purchasableWithGems ? "gem" : "gold";

    // Ghép các VIP voter hợp lệ
    const validVipIds = vipPlayers
      .filter((v) => v.type === "both" || v.type === questType)
      .map((v) => v.playerId)
      .filter((id): id is string => Boolean(id));

    const uniqueVoters = Array.from(new Set([...realVoterIds, ...validVipIds]));

    const price =
      settings.priceConfig && settings.priceConfig.enabled
        ? q.purchasableWithGems
          ? settings.priceConfig.gem || 0
          : settings.priceConfig.gold || 0
        : 0;

    let eligibleCount = 0;

    if (clanMembers.length > 0) {
      uniqueVoters.forEach((vid) => {
        if (!vid) return;
        const member = clanMembers.find(
          (m) => String(m.playerId) === String(vid) || String(m.id) === String(vid),
        );
        if (!member) return;

        // Leader luôn được miễn phí / hợp lệ
        if (leaderId && (member.playerId === leaderId || member.id === leaderId)) {
          eligibleCount++;
          return;
        }

        // Nếu giá = 0 thì luôn hợp lệ
        if (price <= 0) {
          eligibleCount++;
          return;
        }

        const bal = parseBalance(member.flair);
        const myBal = q.purchasableWithGems ? bal.gem : bal.gold;
        const check = checkAffordability(myBal, price, questType, settings);

        if (check.allowed) {
          eligibleCount++;
        }
      });
    } else {
      eligibleCount = uniqueVoters.length;
    }

    return {
      id: questId,
      stt: index + 1,
      purchasableWithGems: Boolean(q.purchasableWithGems),
      votes: eligibleCount,
      voters: uniqueVoters,
    };
  });

  // Lọc bỏ các quest đã hoàn thành và quest chưa đạt ngưỡng vote tối thiểu
  const validCandidates = candidates.filter((q) => {
    if (processedQuestIds.includes(q.id)) return false;

    const minVote = q.purchasableWithGems
      ? settings.voteConfig.minGem || 0
      : settings.voteConfig.minGold || 0;

    return q.votes >= minVote;
  });

  // Sắp xếp số vote giảm dần
  validCandidates.sort((a, b) => b.votes - a.votes);

  return validCandidates;
}
