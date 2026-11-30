import type { ClanBotSettings, QuestOpenSkipped } from "../../types";
import type { WovMemberItem } from "../core/wov-client.server";
import { checkAffordability, parseBalance } from "../economy/flair-parser.server";
/** Ghép thêm VIP player đúng loại Quest vào danh sách tham gia */
export function appendVipPlayers(
  playerIds: string[],
  settings: ClanBotSettings,
  isGem: boolean,
  members: WovMemberItem[],
): string[] {
  if (!settings.vipConfig?.enabled) return playerIds;
  const questType = isGem ? "gem" : "gold";
  const vipList = (settings.vipConfig.players || []).filter(
    (v) => v.type === "both" || v.type === questType,
  );
  const vipIds: string[] = [];
  for (const v of vipList) {
    if (v.playerId) {
      vipIds.push(v.playerId);
    } else if (v.name) {
      const found = members.find(
        (m) =>
          (m.username && m.username.toLowerCase() === v.name.toLowerCase()) ||
          (m.id && String(m.id) === v.name) ||
          (m.playerId && String(m.playerId) === v.name),
      );
      if (found) {
        vipIds.push(String(found.playerId || found.id));
      }
    }
  }
  return Array.from(new Set([...playerIds, ...vipIds]));
}

export function memberOf(members: WovMemberItem[], playerId: string): WovMemberItem | undefined {
  return members.find(
    (m) => String(m.playerId) === String(playerId) || String(m.id) === String(playerId),
  );
}

/** Lọc ra những người chơi đủ tiền (hoặc đủ hạn nợ) để tham gia quest */
export function filterEligiblePlayers(
  members: WovMemberItem[],
  playerIds: string[],
  price: number,
  isGem: boolean,
  settings: ClanBotSettings,
  leaderId: string | null,
): { eligible: string[]; skipped: QuestOpenSkipped[] } {
  const type = isGem ? "gem" : "gold";
  const eligible: string[] = [];
  const skipped: QuestOpenSkipped[] = [];

  for (const rawId of new Set(playerIds)) {
    const playerId = String(rawId || "");
    if (!playerId) continue;

    const member = memberOf(members, playerId);
    if (!member) {
      skipped.push({ playerId, name: playerId, reason: "Không còn trong Clan" });
      continue;
    }

    const name = String(member.username || playerId);

    if ((leaderId && playerId === leaderId) || price <= 0) {
      eligible.push(playerId);
      continue;
    }

    const bal = parseBalance(member.flair);
    const myBal = isGem ? bal.gem : bal.gold;
    if (checkAffordability(myBal, price, type, settings).allowed) {
      eligible.push(playerId);
    } else {
      skipped.push({ playerId, name, reason: isGem ? "Không đủ Gems" : "Không đủ Gold" });
    }
  }

  return { eligible, skipped };
}
