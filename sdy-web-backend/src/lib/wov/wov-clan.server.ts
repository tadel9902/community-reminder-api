import type { ClanLeaderDetails } from "./wov.types";
import { wovFetch } from "./wov-client.server";
import { fetchPlayerInfo } from "./wov-player.server";

/**
 * FUNCTION ANALYSIS
 * Location: src/lib/wov/wov-clan.server.ts
 * Responsibility: Tương tác với các endpoint clan của Wolvesville API (danh sách clan ủy quyền, leader, quest có sẵn và skip quest).
 * Reusability: Có, dùng cho Autoskip Bot setup và quản lý quest clan.
 * Performance: Xử lý fallback my-clan khi authorized không hỗ trợ, fetch POST trực tiếp không qua trung gian.
 */

/** Lấy danh sách các clan mà bot được cấp quyền/tham gia */
export async function fetchBotAuthorizedClans(apiKey: string, signal?: AbortSignal) {
  try {
    const data = await wovFetch("clans/authorized", apiKey, signal);
    return Array.isArray(data) ? data : [data];
  } catch {
    // Nếu endpoint authorized không hỗ trợ, thử lấy clan của bot qua /clans/my-clan
    try {
      const myClan = await wovFetch("clans/my-clan", apiKey, signal);
      return myClan ? [myClan] : [];
    } catch {
      return [];
    }
  }
}

/** Lấy thông tin leader và bio để xác thực mã Challenge */
export async function fetchClanLeaderDetails(
  leaderId: string,
  apiKey?: string,
): Promise<ClanLeaderDetails | null> {
  const player = await fetchPlayerInfo(leaderId, apiKey);
  if (!player) return null;
  return {
    id: String(player.id),
    username: String(player.username || ""),
    level: Number(player.level || 0),
    xp: Number(player.xp || 0),
    personalMessage: player.personalMessage ? String(player.personalMessage) : null,
  };
}

/** Lấy danh sách Quests hiện có của Clan */
export async function fetchClanAvailableQuests(clanId: string, apiKey: string) {
  return wovFetch(`clans/${clanId}/quests/available`, apiKey);
}

/** Bỏ qua thời gian chờ Quest Active (Auto Skip) */
export async function skipClanActiveQuest(clanId: string, apiKey: string) {
  const res = await fetch(
    `https://api.wolvesville.com/clans/${clanId}/quests/active/skipWaitingTime`,
    {
      method: "POST",
      headers: {
        Authorization: apiKey.startsWith("Bot ") ? apiKey : `Bot ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
    },
  );
  if (!res.ok) {
    throw new Error(`Skip quest failed with status ${res.status}`);
  }
  return res.status === 204 ? { success: true } : res.json();
}
