import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json, Tables } from "@/integrations/supabase/types";
import type { ClanBotSettings } from "../../types";
import { executeClanTick, type ClanTickResult } from "./autoskip-orchestrator.server";
import { executeChatOnlyTick } from "./autoskip-chat-tick.server";
import { ensureDailyXpSnapshot } from "../xp/xp-snapshot.server";
import { buildBotSettingsFromRow } from "../../guards/autoskip-settings.server";
import { hasPendingEconomy } from "../economy/event-journal.server";
import { runBasicClans } from "./autoskip-basic-tick.server";
async function requireXpSnapshot(clanId: string, apiKey: string) {
  const result = await ensureDailyXpSnapshot(clanId, apiKey);
  if (result?.error) throw new Error(result.error);
}
/** Clan có bật ít nhất một lệnh chat hay không */
function hasEnabledCommand(settings: ClanBotSettings): boolean {
  const c = settings.commandConfig;
  if (!c) return false;
  return Boolean(
    c.check?.enabled ||
    c.links?.enabled ||
    c.warning?.enabled ||
    c.bet?.enabled ||
    c.openQuest?.enabled,
  );
}

/** Ghi lại lịch sử nhịp chạy để theo dõi hệ thống có sống hay không */
async function writeTickLog(
  results: ClanTickResult[],
  startedAt: number,
  ranAt: string,
): Promise<void> {
  const { error: tickError } = await supabaseAdmin.from("autoskip_tick_logs").insert({
    ran_at: ranAt,
    total_clans: results.length,
    error_count: results.filter((r) => !r.success).length,
    duration_ms: Date.now() - startedAt,
    results: results as unknown as Json,
  });

  if (tickError) throw new Error("Không lưu được kết quả tick Autoskip.");

  // Tự động dọn dẹp tick logs cũ hơn 7 ngày định kỳ (xác suất 1/20 nhịp) để tránh đầy DB
  if (Math.random() < 0.05) {
    try {
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      await supabaseAdmin.from("autoskip_tick_logs").delete().lt("created_at", sevenDaysAgo);
    } catch {
      // Ignore
    }
  }
}

/** Chạy Autoskip Tick cho toàn bộ hệ thống */
export async function runAutoskipTick(): Promise<{
  timestamp: string;
  totalClans: number;
  results: ClanTickResult[];
}> {
  const nowIso = new Date().toISOString();
  const startedAt = Date.now();
  const premiumResults = await runPremiumClans(nowIso);
  const basicResults = await runBasicClans(new Set(premiumResults.map(({ clanId }) => clanId)));
  const results = [...premiumResults, ...basicResults];
  await writeTickLog(results, startedAt, nowIso);
  return { timestamp: nowIso, totalClans: results.length, results };
}

async function runPremiumClans(nowIso: string): Promise<ClanTickResult[]> {
  const { data: activeKeys, error: keysError } = await supabaseAdmin
    .from("autoskip_keys")
    .select("user_id")
    .eq("is_used", true)
    .or(`expires_at.is.null,expires_at.gt.${nowIso}`);
  if (keysError) throw new Error("Không đọc được key Autoskip; tick chưa thực hiện.");

  if (!activeKeys || activeKeys.length === 0) {
    return [];
  }

  const validUserIds = Array.from(
    new Set(activeKeys.map((k) => k.user_id).filter((uid): uid is string => Boolean(uid))),
  );

  const { data: verifications, error: verificationError } = await supabaseAdmin
    .from("clan_verifications")
    .select("clan_id, api_key, leader_id, user_id")
    .in("user_id", validUserIds)
    .eq("verified", true);

  if (verificationError) throw new Error("Không đọc được quyền Clan.");
  if (!verifications || verifications.length === 0) {
    return [];
  }

  const clanIds = verifications.map((v) => v.clan_id);
  const { data: settingsList, error: settingsError } = await supabaseAdmin
    .from("clan_bot_settings")
    .select("*")
    .in("clan_id", clanIds);

  if (settingsError) throw new Error("Không đọc được cấu hình Autoskip.");
  const settingsMap = new Map<string, Tables<"clan_bot_settings">>();
  (settingsList || []).forEach((s) => settingsMap.set(s.clan_id, s));

  const tasks = verifications.map(async (v) => {
    const rawSettings = settingsMap.get(v.clan_id);
    const pendingEconomy = await hasPendingEconomy(v.clan_id);
    if (!rawSettings && !pendingEconomy) {
      if (v.api_key) await requireXpSnapshot(v.clan_id, v.api_key);
      return { clanId: v.clan_id, success: true, status: "NO_SETTINGS" };
    }

    const settings = buildBotSettingsFromRow(v.clan_id, v.user_id, rawSettings);

    const { data: lifecycleRow, error: stateError } = await supabaseAdmin
      .from("clan_quest_state")
      .select("status")
      .eq("clan_id", v.clan_id)
      .maybeSingle();
    const { count: schedules, error: scheduleError } = await supabaseAdmin
      .from("clan_scheduled_quests")
      .select("id", { count: "exact", head: true })
      .eq("clan_id", v.clan_id)
      .eq("claimed", false)
      .not("scheduled_time", "is", null);
    if (stateError || scheduleError) throw new Error("Không đọc được công việc Quest đang chờ.");
    const { unfinishedQuestRun } = await import("../quest/quest-run.server");
    const needQuestWork =
      pendingEconomy ||
      settings.voteQuest ||
      schedules ||
      ["RUNNING", "RESTING"].includes(lifecycleRow?.status ?? "") ||
      (await unfinishedQuestRun(v.clan_id));
    if (!rawSettings?.auto_skip && !needQuestWork) {
      // Tắt Autoskip vẫn phục vụ lệnh chat nếu Clan có bật lệnh nào
      if (v.api_key && hasEnabledCommand(settings)) {
        return executeChatOnlyTick(v.clan_id, v.api_key, settings, v.leader_id);
      }
      if (v.api_key) await requireXpSnapshot(v.clan_id, v.api_key);
      return { clanId: v.clan_id, success: true, status: "AUTOSKIP_DISABLED" };
    }

    return executeClanTick(v, settings);
  });

  const settled = await Promise.allSettled(tasks);
  return settled.map((r, idx) => {
    if (r.status === "fulfilled") return r.value;
    const reasonMsg = r.reason instanceof Error ? r.reason.message : String(r.reason);
    return {
      clanId: verifications[idx]?.clan_id || "unknown",
      success: false,
      error: reasonMsg,
    };
  });
}
