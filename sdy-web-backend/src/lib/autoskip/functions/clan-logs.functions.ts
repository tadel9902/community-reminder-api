import { requireUserScope } from "@/integrations/supabase/access-middleware";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export type ClanLogCategory = "all" | "quests" | "bets" | "flair";

export interface ClanLogItem {
  id: string;
  category: "quests" | "bets" | "flair";
  timestamp: string;
  title: string;
  description: string;
  status: "success" | "warning" | "danger" | "info" | "neutral";
}

export interface ClanLogsResponse {
  items: ClanLogItem[];
  counts: {
    all: number;
    quests: number;
    bets: number;
    flair: number;
  };
}

const clanLogsSchema = z.object({
  userId: z.string().uuid(),
  clanId: z.string().trim().min(1),
  category: z.enum(["all", "quests", "bets", "flair"]).optional().default("all"),
  limit: z.number().min(1).max(200).optional().default(100),
});

/** Xác minh quyền Clan */
async function assertClanOwner(userId: string, clanId: string): Promise<boolean> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("clan_verifications")
    .select("clan_id")
    .eq("user_id", userId)
    .eq("clan_id", clanId)
    .eq("verified", true)
    .maybeSingle();
  return Boolean(data?.clan_id);
}

export const getClanActivityLogs = createServerFn({ method: "POST" })
  .middleware([requireUserScope])
  .validator((data) => clanLogsSchema.parse(data))
  .handler(async ({ data }): Promise<ClanLogsResponse> => {
    if (!(await assertClanOwner(data.userId, data.clanId))) {
      return {
        items: [],
        counts: { all: 0, quests: 0, bets: 0, flair: 0 },
      };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { clanId, category, limit } = data;

    const items: ClanLogItem[] = [];

    // 1. Quests Logs (Từ clan_scheduled_quests)
    const { data: questRows } = await supabaseAdmin
      .from("clan_scheduled_quests")
      .select(
        "id, quest_id, quest_number, scheduled_time, claimed, claimed_at, players, updated_at",
      )
      .eq("clan_id", clanId)
      .order("updated_at", { ascending: false })
      .limit(limit);

    const questLogs: ClanLogItem[] = (questRows || []).map((q) => {
      const players = Array.isArray(q.players) ? q.players : [];
      const isClaimed = Boolean(q.claimed);
      return {
        id: `quest-${q.id}`,
        category: "quests",
        timestamp: q.claimed_at || q.updated_at || q.scheduled_time || new Date().toISOString(),
        title: isClaimed
          ? `Đã mở Quest ${q.quest_number ?? ""}`
          : `Lịch hẹn mở Quest ${q.quest_number ?? ""}`,
        description: isClaimed
          ? `Mở thành công cho ${players.length} người tham gia.`
          : `Đã lên lịch mở vào ${q.scheduled_time ? new Date(q.scheduled_time).toLocaleString("vi-VN") : "Chưa đặt giờ"} (${players.length} người).`,
        status: isClaimed ? "success" : "info",
      };
    });

    // 2. Mini-game .bet Logs (Từ clan_bet_logs)
    const { data: betRows } = await supabaseAdmin
      .from("clan_bet_logs")
      .select("id, player_id, username, amount, result, balance_after, created_at")
      .eq("clan_id", clanId)
      .order("created_at", { ascending: false })
      .limit(limit);

    const betLogs: ClanLogItem[] = (betRows || []).map((b) => {
      const isWin = b.result === "win";
      return {
        id: `bet-${b.id}`,
        category: "bets",
        timestamp: b.created_at,
        title: `${b.username || b.player_id} chơi .bet ${b.amount.toLocaleString("vi-VN")}🪙`,
        description: isWin
          ? `Kết quả: Thắng! Số dư hiện tại: ${b.balance_after.toLocaleString("vi-VN")}🪙`
          : `Kết quả: Thua. Số dư hiện tại: ${b.balance_after.toLocaleString("vi-VN")}🪙`,
        status: isWin ? "success" : "neutral",
      };
    });

    // 3. Tài chính & Nợ Flair (Từ flair_charge_retries)
    const { data: flairRows } = await supabaseAdmin
      .from("flair_charge_retries")
      .select(
        "id, player_name, player_id, gold, gem, attempts, last_error, resolved, resolved_at, created_at",
      )
      .eq("clan_id", clanId)
      .order("created_at", { ascending: false })
      .limit(limit);

    const flairLogs: ClanLogItem[] = (flairRows || []).map((f) => {
      const currency = f.gem > 0 ? `${f.gem}💎` : `${f.gold}🪙`;
      return {
        id: `flair-${f.id}`,
        category: "flair",
        timestamp: f.resolved_at || f.created_at,
        title: f.resolved ? `Đã thu bù phí: ${f.player_name}` : `Ghi nợ phí: ${f.player_name}`,
        description: f.resolved
          ? `Đã hoàn tất trừ bù ${currency} sau ${f.attempts} lần thử.`
          : `Chờ trừ bù ${currency} (đã thử ${f.attempts} lần${f.last_error ? `: ${f.last_error}` : ""}).`,
        status: f.resolved ? "success" : "warning",
      };
    });

    const counts = {
      all: questLogs.length + betLogs.length + flairLogs.length,
      quests: questLogs.length,
      bets: betLogs.length,
      flair: flairLogs.length,
    };

    let selectedLogs: ClanLogItem[] = [];
    if (category === "quests") selectedLogs = questLogs;
    else if (category === "bets") selectedLogs = betLogs;
    else if (category === "flair") selectedLogs = flairLogs;
    else {
      selectedLogs = [...questLogs, ...betLogs, ...flairLogs];
    }

    // Sắp xếp thời gian giảm dần (mới nhất lên đầu)
    selectedLogs.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    return {
      items: selectedLogs.slice(0, limit),
      counts,
    };
  });

export interface ClanLogsCleanupResponse {
  success: boolean;
  message: string;
  deletedQuests: number;
  deletedBets: number;
  deletedFlair: number;
  totalDeleted: number;
}

const cleanupLogsSchema = z.object({
  userId: z.string().uuid(),
  clanId: z.string().trim().min(1),
  olderThanDays: z.number().min(0).max(90).optional().default(7),
});

/** Dọn dẹp logs cũ của Clan và nhịp bot hệ thống để giải phóng bộ nhớ DB */
export const cleanupClanLogs = createServerFn({ method: "POST" })
  .middleware([requireUserScope])
  .validator((data) => cleanupLogsSchema.parse(data))
  .handler(async ({ data }): Promise<ClanLogsCleanupResponse> => {
    if (!(await assertClanOwner(data.userId, data.clanId))) {
      throw new Error("Không có quyền quản trị Clan này.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { clanId, olderThanDays } = data;
    const thresholdIso = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000).toISOString();

    // 1. Xóa quest đã claimed cũ hơn threshold
    const { count: questCount, error: questError } = await supabaseAdmin
      .from("clan_scheduled_quests")
      .delete({ count: "exact" })
      .eq("clan_id", clanId)
      .eq("claimed", true)
      .lt("created_at", thresholdIso);

    // 2. Xóa các ván cược .bet cũ hơn threshold
    const { count: betCount, error: betError } = await supabaseAdmin
      .from("clan_bet_logs")
      .delete({ count: "exact" })
      .eq("clan_id", clanId)
      .lt("created_at", thresholdIso);

    // 3. Xóa các lần truy thu phí flair đã giải quyết (resolved) cũ hơn threshold
    const { count: flairCount, error: flairError } = await supabaseAdmin
      .from("flair_charge_retries")
      .delete({ count: "exact" })
      .eq("clan_id", clanId)
      .eq("resolved", true)
      .lt("created_at", thresholdIso);

    // 4. Dọn dẹp nhịp bot tick_logs hệ thống cũ hơn 7 ngày
    try {
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      await supabaseAdmin.from("autoskip_tick_logs").delete().lt("created_at", sevenDaysAgo);
    } catch {
      // Bỏ qua nếu bảng không có quyền hoặc gặp lỗi mạng tạm thời
    }

    const total = (questCount || 0) + (betCount || 0) + (flairCount || 0);

    return {
      success: !(questError || betError || flairError),
      message:
        questError || betError || flairError
          ? "Một phần nhật ký chưa xóa được. Vui lòng thử lại."
          : `Đã dọn dẹp ${total} bản ghi nhật ký (cũ hơn ${olderThanDays} ngày). Bộ nhớ đã được tối ưu hóa.`,
      deletedQuests: questCount || 0,
      deletedBets: betCount || 0,
      deletedFlair: flairCount || 0,
      totalDeleted: total,
    };
  });
