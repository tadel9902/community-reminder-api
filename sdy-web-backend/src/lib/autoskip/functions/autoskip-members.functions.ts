import { requireUserScope } from "@/integrations/supabase/access-middleware";
/** Hàm server cho bảng Thành viên và ảnh chụp XP thủ công */

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const clanScopeSchema = z.object({
  userId: z.string().uuid(),
  clanId: z.string().trim().min(1),
});

export interface ClanMemberOverviewRow {
  playerId: string;
  username: string;
  role: string;
  joinDate: string;
  gold: number;
  gem: number;
  xp: number;
  xpWeek: number;
  xpMonth: number;
  rank: number;
  questTotal: number;
  questGold: number;
  questGem: number;
  questWeek: number;
}

export interface ClanMembersOverview {
  members: ClanMemberOverviewRow[];
  snapshotRecordedAt: string | null;
  requiredXp: number;
  requiredQuests: number;
  error?: string;
}

/** Đọc mức XP/Quest yêu cầu đã cài trong cảnh báo của Clan */
async function readWarningThresholds(
  clanId: string,
): Promise<{ requiredXp: number; requiredQuests: number }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("clan_bot_settings")
    .select("command_config")
    .eq("clan_id", clanId)
    .maybeSingle();

  const config = (data?.command_config as Record<string, unknown> | null) || {};
  const warning = (config["warning"] as Record<string, unknown> | undefined) || {};
  const xpConf = (warning["xp"] as { amount?: number } | undefined) || {};
  const questConf = (warning["quest"] as { amount?: number } | undefined) || {};

  return {
    requiredXp: Number(xpConf.amount) || 0,
    requiredQuests: Number(questConf.amount) || 0,
  };
}

/** Toàn bộ thông tin thành viên Clan, đúng dữ liệu mà lệnh .check sử dụng */
export const getClanMembersOverview = createServerFn({ method: "POST" })
  .middleware([requireUserScope])
  .validator((data) => clanScopeSchema.parse(data))
  .handler(async ({ data }): Promise<ClanMembersOverview | null> => {
    const { getOwnedClan } = await import("../guards/clan-scope.server");
    const clan = await getOwnedClan(data.userId, data.clanId);
    if (!clan) return null;

    const thresholds = await readWarningThresholds(data.clanId);
    const empty: ClanMembersOverview = {
      members: [],
      snapshotRecordedAt: null,
      ...thresholds,
    };

    if (!clan.apiKey) return { ...empty, error: "Clan chưa có API Key bot." };

    const [
      { getClanMembers, getClanInfo, getQuestHistory },
      { getXpSnapshots },
      { buildMemberStats },
    ] = await Promise.all([
      import("../engine/core/wov-client.server"),
      import("../engine/xp/xp-snapshot.server"),
      import("../engine/chat/command-vars.server"),
    ]);

    const apiKey = clan.apiKey;
    const [membersRes, infoRes, historyRes, snapshots] = await Promise.all([
      getClanMembers(data.clanId, apiKey).catch(() => null),
      getClanInfo(data.clanId, apiKey).catch(() => null),
      getQuestHistory(data.clanId, apiKey).catch(() => []),
      getXpSnapshots(data.clanId),
    ]);

    if (!membersRes) {
      return { ...empty, error: "Không đọc được danh sách thành viên từ game." };
    }

    const leaderId = String(infoRes?.leaderId || "") || clan.leaderId;
    const snapshotRecordedAt =
      snapshots
        .map((s) => s.recordedAt)
        .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0] ?? null;

    const members: ClanMemberOverviewRow[] = membersRes.map((member) => {
      const stats = buildMemberStats({
        username: String(member.username || member.playerId || ""),
        member,
        leaderId,
        snapshots,
        history: historyRes,
      });

      return {
        playerId: stats.playerId,
        username: stats.username,
        role: stats.role,
        joinDate: stats.joinDate,
        gold: stats.gold,
        gem: stats.gem,
        xp: stats.xp,
        xpWeek: stats.xpWeek,
        xpMonth: stats.xpMonth,
        rank: stats.rank,
        questTotal: stats.quests.total,
        questGold: stats.quests.gold,
        questGem: stats.quests.gem,
        questWeek: stats.quests.week,
      };
    });

    return { members, snapshotRecordedAt, ...thresholds };
  });

/** Chụp lại ảnh XP ngay lập tức, bỏ qua điều kiện 7h sáng */
export const captureXpSnapshotNow = createServerFn({ method: "POST" })
  .middleware([requireUserScope])
  .validator((data) => clanScopeSchema.parse(data))
  .handler(async ({ data }): Promise<{ success: boolean; message: string }> => {
    const { getOwnedClan } = await import("../guards/clan-scope.server");
    const clan = await getOwnedClan(data.userId, data.clanId);
    if (!clan) return { success: false, message: "Không có quyền thực thi cho Clan này." };
    if (!clan.apiKey) return { success: false, message: "Clan chưa có API Key bot." };

    const { ensureDailyXpSnapshot } = await import("../engine/xp/xp-snapshot.server");
    const result = await ensureDailyXpSnapshot(data.clanId, clan.apiKey, true);

    if (!result.captured) {
      return { success: false, message: result.error || "Chưa chụp được ảnh XP." };
    }

    const removed = result.removed ? `, bỏ ${result.removed} người đã rời Clan` : "";
    return { success: true, message: `Đã chụp ${result.count} thành viên${removed}.` };
  });
