import { requireUserScope } from "@/integrations/supabase/access-middleware";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { fetchClanAvailableQuests } from "@/lib/wov/wov-clan.server";
import { wovFetch } from "@/lib/wov/wov-client.server";
import { normalizeRuleOverrides } from "../../types";
import type {
  ClanBotSettings,
  ClanScheduledQuest,
  WovAvailableQuest,
  ScheduledQuestParticipant,
  RawWovQuestItem,
} from "../../types";

export interface QuestVoterItem {
  playerId: string;
  name: string;
}

/** Lấy thông tin Quest và Settings của một Clan */
export const getClanQuestsData = createServerFn({ method: "POST" })
  .middleware([requireUserScope])
  .validator((data) =>
    z
      .object({
        userId: z.string().uuid(),
        clanId: z.string().trim().min(1),
      })
      .parse(data),
  )
  .handler(
    async ({
      data,
    }): Promise<{
      quests: WovAvailableQuest[];
      settings: ClanBotSettings | null;
      scheduledQuests: ClanScheduledQuest[];
    }> => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      // 1. Lấy API key của clan từ verifications
      const { data: verification } = await supabaseAdmin
        .from("clan_verifications")
        .select("api_key, verified")
        .eq("user_id", data.userId)
        .eq("clan_id", data.clanId)
        .eq("verified", true)
        .maybeSingle();

      if (!verification || !verification.api_key) {
        throw new Error("Clan chưa được xác thực hoặc không thuộc quyền quản lý của bạn.");
      }

      // 2. Fetch song song Quests, Votes từ WOV và Settings/ScheduledQuests từ Supabase
      const questsPromise = fetchClanAvailableQuests(data.clanId, verification.api_key);
      const votesPromise = wovFetch(`clans/${data.clanId}/quests/votes`, verification.api_key);
      const settingsPromise = supabaseAdmin
        .from("clan_bot_settings")
        .select("*")
        .eq("clan_id", data.clanId)
        .maybeSingle();
      const scheduledPromise = supabaseAdmin
        .from("clan_scheduled_quests")
        .select("*")
        .eq("clan_id", data.clanId);

      const [rawQuests, votesRes, settingsRes, scheduledRes] = await Promise.all([
        questsPromise,
        votesPromise,
        settingsPromise,
        scheduledPromise,
      ]);

      if (settingsRes.error || scheduledRes.error)
        throw new Error("Không đọc được cấu hình/lịch Quest.");
      const votesData =
        votesRes && typeof votesRes === "object" && "votes" in votesRes
          ? (votesRes as { votes?: Record<string, unknown[]> }).votes || {}
          : {};

      const quests: WovAvailableQuest[] = (Array.isArray(rawQuests) ? rawQuests : []).map(
        (q: RawWovQuestItem) => {
          const isGem = Boolean(q.purchasableWithGems || q.type === "GEM");
          const questVotes = Array.isArray(votesData[String(q.id)])
            ? votesData[String(q.id)]!.length
            : Number(q.votesCount || 0);
          const calculatedCost = isGem ? 350 + 135 * questVotes : 2000 + 400 * questVotes;

          return {
            id: String(q.id),
            tier: Number(q.tier || 1),
            type: isGem ? "GEM" : "GOLD",
            cost: calculatedCost,
            title: q.title || q.name || (isGem ? "Gem Quest" : "Gold Quest"),
            iconUrl: q.iconUrl ? String(q.iconUrl) : undefined,
            bannerUrl: q.bannerUrl ? String(q.bannerUrl) : undefined,
            promoImageUrl: q.promoImageUrl
              ? String(q.promoImageUrl)
              : "https://i.imgur.com/vW8l8F3.png",
            purchasableWithGems: isGem,
            votesCount: questVotes,
          };
        },
      );

      const row = settingsRes.data;
      const { buildBotSettingsFromRow } = await import("../../guards/autoskip-settings.server");
      const settings: ClanBotSettings | null = row
        ? {
            ...buildBotSettingsFromRow(data.clanId, data.userId, row),
            id: row.id,
            updatedAt: row.updated_at,
          }
        : null;

      const scheduledQuests: ClanScheduledQuest[] = (scheduledRes.data || []).map((s) => ({
        id: s.id,
        clanId: s.clan_id,
        questId: s.quest_id,
        questNumber: s.quest_number,
        scheduledTime: s.scheduled_time,
        autoAddNewVoters: s.auto_add_new_voters,
        players: (s.players as unknown as ScheduledQuestParticipant[]) || [],
        ruleOverrides: normalizeRuleOverrides(s.rule_overrides),
        claimed: s.claimed,
        claimedAt: s.claimed_at,
        excludedPlayerIds: Array.isArray(s.excluded_player_ids)
          ? s.excluded_player_ids.filter((id): id is string => typeof id === "string")
          : [],
      }));

      return { quests, settings, scheduledQuests };
    },
  );

/** Lấy danh sách lượt vote của Quest */
export const getQuestVotes = createServerFn({ method: "POST" })
  .middleware([requireUserScope])
  .validator((data) =>
    z
      .object({
        userId: z.string().uuid(),
        clanId: z.string().trim().min(1),
      })
      .parse(data),
  )
  .handler(
    async ({ data }): Promise<{ votes: Record<string, string[]>; shuffleVotes: string[] }> => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      const { data: v } = await supabaseAdmin
        .from("clan_verifications")
        .select("api_key")
        .eq("user_id", data.userId)
        .eq("clan_id", data.clanId)
        .eq("verified", true)
        .maybeSingle();

      if (!v?.api_key) throw new Error("Không có quyền thực thi cho clan này.");

      try {
        const res = await wovFetch(`clans/${data.clanId}/quests/votes`, v.api_key);
        return (res || { votes: {}, shuffleVotes: [] }) as {
          votes: Record<string, string[]>;
          shuffleVotes: string[];
        };
      } catch {
        throw new Error("Không tải được lượt vote từ game. Vui lòng thử lại.");
      }
    },
  );

/** Lấy danh sách thành viên clan */
export const getClanMembers = createServerFn({ method: "POST" })
  .middleware([requireUserScope])
  .validator((data) =>
    z
      .object({
        userId: z.string().uuid(),
        clanId: z.string().trim().min(1),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<{ id: string; name: string }[]> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: v } = await supabaseAdmin
      .from("clan_verifications")
      .select("api_key")
      .eq("user_id", data.userId)
      .eq("clan_id", data.clanId)
      .eq("verified", true)
      .maybeSingle();

    if (!v?.api_key) throw new Error("Không có quyền thực thi cho clan này.");

    try {
      const res = await wovFetch(`clans/${data.clanId}/members`, v.api_key);
      if (Array.isArray(res)) {
        return (res as Array<{ playerId: string; username: string }>).map((m) => ({
          id: String(m.playerId),
          name: String(m.username),
        }));
      }
      return [];
    } catch {
      throw new Error("Không tải được thành viên từ game. Vui lòng thử lại.");
    }
  });

/** Lấy danh sách người đang vote từng Quest (kèm tên hiện tại trong Clan) */
export const getQuestVotersMap = createServerFn({ method: "POST" })
  .middleware([requireUserScope])
  .validator((data) =>
    z
      .object({
        userId: z.string().uuid(),
        clanId: z.string().trim().min(1),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<Record<string, QuestVoterItem[]>> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: v } = await supabaseAdmin
      .from("clan_verifications")
      .select("api_key")
      .eq("user_id", data.userId)
      .eq("clan_id", data.clanId)
      .eq("verified", true)
      .maybeSingle();

    if (!v?.api_key) return {};

    const { getQuestVotesMap: fetchVotesMap, getClanMembers: fetchMembers } =
      await import("../../engine/core/wov-client.server");

    try {
      const [votesMap, members] = await Promise.all([
        fetchVotesMap(data.clanId, v.api_key),
        fetchMembers(data.clanId, v.api_key),
      ]);

      const nameById = new Map<string, string>();
      members.forEach((m) => {
        const id = String(m.playerId || m.id || "");
        if (id) nameById.set(id, String(m.username || id));
      });

      const out: Record<string, QuestVoterItem[]> = {};
      Object.entries(votesMap).forEach(([questId, voterIds]) => {
        out[questId] = voterIds
          .filter((id) => id.length > 0)
          .map((id) => ({ playerId: id, name: nameById.get(id) || id }));
      });
      return out;
    } catch {
      throw new Error("Không tải được người vote từ game. Vui lòng thử lại.");
    }
  });
