import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { skipCompletedQuestTier } from "../quest/tier-skipper.server";
import { assertClanLease, withClanLock } from "./clan-lock.server";
import type { ClanTickResult } from "./autoskip-orchestrator.server";

export async function runBasicClans(premiumClanIds: Set<string>): Promise<ClanTickResult[]> {
  const { data, error } = await supabaseAdmin
    .from("autoskip_basic_clans")
    .select("clan_id, user_id")
    .eq("enabled", true);
  if (error) throw new Error("Không đọc được cấu hình AutoSkip Basic.");
  const candidates = data.filter(({ clan_id }) => !premiumClanIds.has(clan_id));
  if (!candidates.length) return [];

  const { data: admins, error: rolesError } = await supabaseAdmin
    .from("user_roles")
    .select("user_id")
    .eq("role", "admin")
    .in("user_id", [...new Set(candidates.map(({ user_id }) => user_id))]);
  if (rolesError) throw new Error("Không kiểm tra được quyền quản trị AutoSkip Basic.");
  const adminIds = new Set(admins.map(({ user_id }) => user_id));

  return Promise.all(
    candidates
      .filter(({ user_id }) => adminIds.has(user_id))
      .map(async ({ clan_id: clanId, user_id: userId }) => {
        try {
          return await withClanLock(clanId, async (token) => {
            const { data: clan, error: clanError } = await supabaseAdmin
              .from("autoskip_basic_clans")
              .select("api_key")
              .eq("clan_id", clanId)
              .eq("user_id", userId)
              .eq("enabled", true)
              .maybeSingle();
            if (clanError) throw new Error("Không đọc được API key.");
            if (!clan) return { clanId, success: true, status: "BASIC_DISABLED" };

            const skipped = await skipCompletedQuestTier(clanId, clan.api_key, async () => {
              await assertClanLease(clanId, token);
            });
            return { clanId, success: true, status: skipped ? "BASIC_SKIPPED" : "BASIC_WAITING" };
          });
        } catch {
          return {
            clanId,
            success: false,
            status: "BASIC_ERROR",
            error: "AutoSkip Basic không xử lý được clan.",
          };
        }
      }),
  );
}
