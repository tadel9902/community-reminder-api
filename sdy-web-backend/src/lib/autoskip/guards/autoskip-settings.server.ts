/**
 * Chuyển đổi dòng cấu hình Bot từ Supabase sang kiểu ClanBotSettings.
 * Dùng chung cho tiến trình nền và các server function.
 */

import type { Tables } from "@/integrations/supabase/types";
import type { ClanBotSettings } from "../types/autoskip.types";

export function buildBotSettingsFromRow(
  clanId: string,
  userId: string,
  raw: Tables<"clan_bot_settings"> | null | undefined,
): ClanBotSettings {
  const voteRaw = (raw?.vote_config as unknown as Record<string, unknown>) || {};

  return {
    clanId,
    userId,
    autoSkip: Boolean(raw?.auto_skip),
    autoFlair: Boolean(raw?.auto_flair),
    allowDebt: Boolean(raw?.allow_debt),
    debtConfig: (raw?.debt_config as unknown as ClanBotSettings["debtConfig"]) || {
      gold: { enabled: false, max: 0 },
      gem: { enabled: false, max: 0 },
    },
    vipConfig: (raw?.vip_config as unknown as ClanBotSettings["vipConfig"]) || {
      enabled: false,
      players: [],
    },
    voteConfig: (voteRaw as unknown as ClanBotSettings["voteConfig"]) || {
      time: { day: 0, hour: 0, minute: 0 },
      minGold: 0,
      minGem: 0,
      shuffleOnFail: false,
    },
    voteQuest: Boolean(voteRaw["voteQuest"]),
    openAllQuest: Boolean(voteRaw["openAllQuest"]),
    shuffleAfterOpen: Boolean(voteRaw["shuffleAfterOpen"]),
    priceConfig: (raw?.price_config as unknown as ClanBotSettings["priceConfig"]) || {
      enabled: false,
      gold: 0,
      gem: 0,
      xpSettings: { enabled: false, reqXp: 0, goldPenalty: 0, perXpRate: 0, maxPenalty: 0 },
    },
    topXpReward: (raw?.top_xp_reward as unknown as ClanBotSettings["topXpReward"]) || {
      enabled: false,
      top1: 0,
      top2: 0,
      top3: 0,
    },
    notificationConfig:
      (raw?.notification_config as unknown as ClanBotSettings["notificationConfig"]) || {},
    commandConfig: (raw?.command_config as unknown as ClanBotSettings["commandConfig"]) || {},
  };
}
