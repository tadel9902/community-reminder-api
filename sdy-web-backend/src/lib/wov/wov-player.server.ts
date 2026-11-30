import type { PlayerCard, WovLookupResult, WovPlayer } from "./wov.types";
import { formatAvatarUrl, isUuid, wovFetch } from "./wov-client.server";

/**
 * FUNCTION ANALYSIS
 * Location: src/lib/wov/wov-player.server.ts
 * Responsibility: Tra cứu chi tiết người chơi từ Wolvesville API, chuẩn hóa PlayerCard và đồng bộ lịch sử tên vào Supabase.
 * Reusability: Có, dùng cho search module, admin sync engine và PlayerCardView.
 * Performance: Phân loại mã lỗi API (404, 429, 401) và chỉ ghi DB khi phát hiện đổi tên.
 */

function num(value: unknown): number | null {
  return typeof value === "number" && value >= 0 ? value : null;
}

export function toCard(p: WovPlayer): PlayerCard {
  const rawAvatar = p.equippedAvatar?.url ?? p.avatarUrl ?? null;
  return {
    id: String(p.id),
    username: String(p.username ?? ""),
    level: num(p.level),
    status: p.status ?? null,
    receivedRosesCount: num(p.receivedRosesCount),
    lastOnline: p.lastOnline ?? null,
    rankedSeasonSkill: num(p.rankedSeasonSkill),
    rankedSeasonMaxSkill: num(p.rankedSeasonMaxSkill),
    avatarUrl: formatAvatarUrl(rawAvatar),
    profileImageUrl: p.profileImageUrl ?? null,
    profileBackgroundPrimaryColor: p.profileBackgroundPrimaryColor ?? null,
    profileBackgroundAccentColor: p.profileBackgroundAccentColor ?? null,
    personalMessage: p.personalMessage ?? null,
    clanName: p.clanName ?? p.clan?.name ?? null,
  };
}

/** Tìm người chơi với kết quả chi tiết phân biệt 404 Not Found, 429 Rate Limit, 401/403 */
export async function fetchPlayerInfoDetailed(
  query: string,
  customApiKey?: string,
  signal?: AbortSignal,
): Promise<WovLookupResult> {
  try {
    let player: WovPlayer | null = null;
    if (isUuid(query)) {
      player = await wovFetch(`players/${query}`, customApiKey, signal);
    } else {
      const searchRes = await wovFetch(
        `players/search?username=${encodeURIComponent(query)}`,
        customApiKey,
        signal,
      );
      const matched = Array.isArray(searchRes) ? searchRes[0] : searchRes;
      if (matched?.id) {
        try {
          const detail = await wovFetch(`players/${matched.id}`, customApiKey, signal);
          player = detail?.id ? detail : matched;
        } catch {
          player = matched;
        }
      } else {
        player = matched ?? null;
      }
    }
    if (player?.id) {
      return { success: true, player };
    }
    return { success: false, notFound: true };
  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (status === 404) {
      return { success: false, notFound: true };
    }
    if (status === 429) {
      return { success: false, rateLimited: true };
    }
    if (status === 401 || status === 403) {
      return { success: false, unauthorized: true };
    }
    return { success: false, error: (err as Error).message || "Unknown error" };
  }
}

/** Tìm người chơi trực tiếp trên API (theo id hoặc username). */
export async function fetchPlayerInfo(
  query: string,
  customApiKey?: string,
  signal?: AbortSignal,
): Promise<WovPlayer | null> {
  const res = await fetchPlayerInfoDetailed(query, customApiKey, signal);
  return res.success ? res.player : null;
}

/** Lưu người chơi, ghi tên cũ khi phát hiện đổi tên. Trả về chuỗi tên cũ. */
export async function checkAndUpdateUserName(card: PlayerCard): Promise<string> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const { data: existing } = await supabaseAdmin
    .from("players")
    .select("id, username")
    .eq("id", card.id)
    .maybeSingle();

  if (existing && existing.username && existing.username !== card.username) {
    await supabaseAdmin
      .from("player_names")
      .upsert(
        { player_id: card.id, username: existing.username },
        { onConflict: "player_id,username", ignoreDuplicates: true },
      );
  }

  // Chỉ lưu tên; mọi dữ liệu khác lấy trực tiếp từ API game mỗi lần tra cứu.
  await supabaseAdmin.from("players").upsert({
    id: card.id,
    username: card.username,
    last_checked_at: new Date().toISOString(),
  });

  return getOldUsernames(card.id);
}

export async function getOldUsernames(playerId: string): Promise<string> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("player_names")
    .select("username, recorded_at")
    .eq("player_id", playerId)
    .order("recorded_at", { ascending: false })
    .limit(50);
  return (data ?? []).map((r) => r.username as string).join(", ");
}
