import type { Json } from "@/integrations/supabase/types";
import { normalizeRuleOverrides } from "../../types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { BuyQuestNowResult } from "../../functions/quest/quest-buy.functions";
import type { QuestRuleOverrides, ScheduledQuestParticipant } from "../../types";
import { getClanMembers, getClanInfo } from "../core/wov-client.server";
import { buildBotSettingsFromRow } from "../../guards/autoskip-settings.server";
import { resolveQuestParticipants } from "./quest-participants.server";
import { openQuestForPlayers } from "./quest-opener.server";
import { recoverQuestOpening } from "./quest-opening-journal.server";

export async function buyQuestForClan(
  data: {
    userId: string;
    clanId: string;
    questId: string;
    players: ScheduledQuestParticipant[];
    ruleOverrides?: QuestRuleOverrides | undefined;
    excludedPlayerIds: string[];
  },
  token: string,
): Promise<BuyQuestNowResult> {
  const { data: verification, error } = await supabaseAdmin
    .from("clan_verifications")
    .select("api_key,leader_id")
    .eq("clan_id", data.clanId)
    .eq("user_id", data.userId)
    .eq("verified", true)
    .maybeSingle();
  if (error || !verification?.api_key)
    throw new Error("Clan chưa được xác minh hoặc thiếu Bot API Key.");
  await recoverQuestOpening(data.clanId, verification.api_key, token);
  const { data: row, error: settingsError } = await supabaseAdmin
    .from("clan_bot_settings")
    .select("*")
    .eq("clan_id", data.clanId)
    .maybeSingle();
  if (settingsError) throw new Error("Không đọc được cấu hình Clan.");
  const settings = buildBotSettingsFromRow(data.clanId, data.userId, row);
  const members = await getClanMembers(data.clanId, verification.api_key, true);
  const players = resolveQuestParticipants(data.players, members);
  const clan = await getClanInfo(data.clanId, verification.api_key);
  const result = await openQuestForPlayers({
    clanId: data.clanId,
    apiKey: verification.api_key,
    questId: data.questId,
    settings,
    leaderId: String(clan.leaderId || verification.leader_id || "") || null,
    playerIds: players.map((p) => p.playerId!),
    overrides: data.ruleOverrides,
    excludedPlayerIds: data.excludedPlayerIds,
    lockToken: token,
  });
  if (result.success) {
    const { error: saveError } = await supabaseAdmin.from("clan_scheduled_quests").upsert(
      {
        clan_id: data.clanId,
        quest_id: data.questId,
        quest_number: result.questStt,
        scheduled_time: null,
        players: players as unknown as Json,
        rule_overrides: normalizeRuleOverrides(data.ruleOverrides) as unknown as Json,
        claimed: true,
        claimed_at: new Date().toISOString(),
        notified_busy: false,
        busy_notified_at: null,
      },
      { onConflict: "clan_id,quest_id" },
    );
    if (saveError)
      return {
        success: true,
        message: "Quest đã mở; chưa lưu được danh sách dùng gần nhất.",
        detail: result.detail,
      };
  }
  return { success: result.success, message: result.message, detail: result.detail };
}
