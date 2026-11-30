import { requireUserScope } from "@/integrations/supabase/access-middleware";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { QuestLifecycleStatus, ActiveQuestData } from "../types/autoskip.types";

export interface ClanLifecycleSnapshot {
  status: QuestLifecycleStatus | "UNKNOWN";
  phaseStartTime: string | null;
  voteTimerConsumed: boolean;
  lastTickAt: string | null;
  activeQuest: { stt: number | null; type: string | null; status: string | null } | null;
}

const clanScopeSchema = z.object({
  userId: z.string().uuid(),
  clanId: z.string().trim().min(1),
});

/** Xác minh người dùng sở hữu Clan đã xác minh */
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

/** Trạng thái vòng đời Quest hiện tại của Clan (đọc nhanh, không gọi API game) */
export const getClanQuestState = createServerFn({ method: "POST" })
  .middleware([requireUserScope])
  .validator((data) => clanScopeSchema.parse(data))
  .handler(async ({ data }): Promise<ClanLifecycleSnapshot | null> => {
    if (!(await assertClanOwner(data.userId, data.clanId))) return null;

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin
      .from("clan_quest_state")
      .select("status, phase_start_time, vote_timer_consumed, last_tick_at, active_quest")
      .eq("clan_id", data.clanId)
      .maybeSingle();

    if (!row) return null;

    const active = (row.active_quest as unknown as ActiveQuestData | null) || null;

    return {
      status: (row.status as QuestLifecycleStatus) || "UNKNOWN",
      phaseStartTime: row.phase_start_time,
      voteTimerConsumed: Boolean(row.vote_timer_consumed),
      lastTickAt: row.last_tick_at,
      activeQuest: active
        ? { stt: active.stt ?? null, type: active.type ?? null, status: active.status ?? null }
        : null,
    };
  });

/** Đặt lại đồng hồ vote: tính lại mốc thời gian từ hiện tại */
export const resetVoteTimer = createServerFn({ method: "POST" })
  .middleware([requireUserScope])
  .validator((data) => clanScopeSchema.parse(data))
  .handler(async ({ data }): Promise<{ success: boolean; message: string }> => {
    if (!(await assertClanOwner(data.userId, data.clanId))) {
      return { success: false, message: "Không có quyền thực thi cho Clan này." };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const nowIso = new Date().toISOString();

    const { withClanLock } = await import("../engine/core/clan-lock.server");
    return withClanLock(data.clanId, async () => {
      const { data: state, error: readError } = await supabaseAdmin
        .from("clan_quest_state")
        .select("status,active_quest")
        .eq("clan_id", data.clanId)
        .maybeSingle();
      const { unfinishedQuestRun } = await import("../engine/quest/quest-run.server");
      const active = state?.active_quest as unknown as ActiveQuestData | null;
      if (readError || !state)
        return { success: false, message: "Không đọc được trạng thái Quest." };
      if (state.status === "RUNNING" || active?.id || (await unfinishedQuestRun(data.clanId)))
        return {
          success: false,
          message: "Không đặt lại vote khi Quest hoặc quyết toán đang xử lý.",
        };

      const { error } = await supabaseAdmin
        .from("clan_quest_state")
        .update({
          status: "VOTING",
          phase_start_time: nowIso,
          vote_timer_consumed: false,
          vote_timer_key: null,
          updated_at: nowIso,
        })
        .eq("clan_id", data.clanId);

      if (error) return { success: false, message: error.message };
      return { success: true, message: "Đã đặt lại đồng hồ vote." };
    });
  });

export interface XpSnapshotOverview {
  recordedAt: string | null;
  memberCount: number;
  /** Số thành viên có XP tuần thấp hơn mức yêu cầu đã cài */
  lackingCount: number;
  requiredXp: number;
  topLacking: string[];
}

/** Ảnh chụp XP gần nhất của Clan để hiển thị tiến độ */
export const getXpSnapshotOverview = createServerFn({ method: "POST" })
  .middleware([requireUserScope])
  .validator((data) => clanScopeSchema.parse(data))
  .handler(async ({ data }): Promise<XpSnapshotOverview | null> => {
    if (!(await assertClanOwner(data.userId, data.clanId))) return null;

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [{ data: snapshots }, { data: settingsRow }] = await Promise.all([
      supabaseAdmin
        .from("clan_xp_snapshots")
        .select("player_id, username, xp_week, recorded_at")
        .eq("clan_id", data.clanId),
      supabaseAdmin
        .from("clan_bot_settings")
        .select("command_config")
        .eq("clan_id", data.clanId)
        .maybeSingle(),
    ]);

    const rows = snapshots || [];
    const recordedAt =
      rows
        .map((r) => r.recorded_at)
        .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0] ?? null;

    const commandConfig = (settingsRow?.command_config as Record<string, unknown> | null) || {};
    const warning = (commandConfig["warning"] as Record<string, unknown> | undefined) || {};
    const xpConf = (warning["xp"] as { amount?: number } | undefined) || {};
    const requiredXp = Number(xpConf.amount) || 0;

    const lacking =
      requiredXp > 0
        ? rows
            .filter((r) => r.xp_week < requiredXp)
            .map((r) => `${r.username || r.player_id} (${r.xp_week}/${requiredXp})`)
        : [];

    return {
      recordedAt,
      memberCount: rows.length,
      lackingCount: lacking.length,
      requiredXp,
      topLacking: lacking.slice(0, 5),
    };
  });

export interface TickHealthSnapshot {
  lastTickAt: string | null;
  totalClans: number;
  errorCount: number;
  /** Số khoản trừ tiền còn nợ của Clan, sẽ tự trừ bù ở nhịp sau */
  pendingCharges: number;
  reviewRequired: number;
  /** Nhịp chạy được coi là đã chết nếu quá 5 phút không có nhịp nào */
  isStalled: boolean;
}

/** Tình trạng nhịp chạy tự động + hàng đợi trừ bù của Clan */
export const getTickHealth = createServerFn({ method: "POST" })
  .middleware([requireUserScope])
  .validator((data) => clanScopeSchema.parse(data))
  .handler(async ({ data }): Promise<TickHealthSnapshot | null> => {
    if (!(await assertClanOwner(data.userId, data.clanId))) return null;

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: lastTick } = await supabaseAdmin
      .from("autoskip_tick_logs")
      .select("ran_at, total_clans, error_count")
      .order("ran_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const { count } = await supabaseAdmin
      .from("flair_charge_retries")
      .select("id", { count: "exact", head: true })
      .eq("clan_id", data.clanId)
      .eq("resolved", false);

    const lastTickAt = lastTick?.ran_at ?? null;
    const { questLedgerDb } = await import("../engine/core/quest-ledger-db.server");
    const [
      { count: pending, error: pendingError },
      { count: reviews, error: reviewError },
      { count: effectReviews, error: effectReviewError },
      { data: economy, error: economyError },
    ] = await Promise.all([
      questLedgerDb
        .from("clan_quest_effects")
        .select("id", { count: "exact", head: true })
        .eq("clan_id", data.clanId)
        .in("status", ["pending", "applying", "needs_review"]),
      questLedgerDb
        .from("clan_quest_runs")
        .select("id", { count: "exact", head: true })
        .eq("clan_id", data.clanId)
        .in("stage", ["claiming", "needs_review"]),
      questLedgerDb
        .from("clan_quest_effects")
        .select("id", { count: "exact", head: true })
        .eq("clan_id", data.clanId)
        .eq("status", "needs_review"),
      questLedgerDb
        .from("clan_economy_events")
        .select("status,delivery")
        .eq("clan_id", data.clanId)
        .in("delivery", ["pending", "sending", "needs_review"]),
    ]);
    if (pendingError || reviewError || effectReviewError || economyError)
      throw new Error("Không đọc được tình trạng giao dịch Quest.");
    const isStalled = !lastTickAt || Date.now() - new Date(lastTickAt).getTime() > 5 * 60 * 1000;

    return {
      lastTickAt,
      totalClans: lastTick?.total_clans ?? 0,
      errorCount: lastTick?.error_count ?? 0,
      pendingCharges: (pending ?? 0) + (economy ?? []).filter((e) => e.status !== "applied").length,
      reviewRequired:
        (reviews ?? 0) +
        (effectReviews ?? 0) +
        (count ?? 0) +
        (economy ?? []).filter((e) => e.status === "needs_review" || e.delivery === "needs_review")
          .length,
      isStalled,
    };
  });
