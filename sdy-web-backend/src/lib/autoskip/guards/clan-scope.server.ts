/** Kiểm tra quyền sở hữu Clan cho các hàm server của Autoskip */

import { supabaseAdmin } from "@/integrations/supabase/client.server";

export interface ClanScopeRow {
  clanId: string;
  apiKey: string | null;
  leaderId: string | null;
}

/** Trả về Clan đã xác minh thuộc user, hoặc null nếu không có quyền */
export async function getOwnedClan(userId: string, clanId: string): Promise<ClanScopeRow | null> {
  const { data } = await supabaseAdmin
    .from("clan_verifications")
    .select("clan_id, api_key, leader_id")
    .eq("user_id", userId)
    .eq("clan_id", clanId)
    .eq("verified", true)
    .maybeSingle();

  if (!data?.clan_id) return null;
  return { clanId: data.clan_id, apiKey: data.api_key, leaderId: data.leader_id };
}
