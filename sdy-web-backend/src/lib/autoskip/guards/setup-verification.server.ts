import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { fetchBotAuthorizedClans, fetchClanLeaderDetails } from "@/lib/wov/server";
import { getClanInfo } from "../engine/core/wov-client.server";

type SetupArgs = {
  p_user: string;
  p_clan: string;
  p_leader: string;
  p_hash: string;
  p_code: string;
  p_confirm?: boolean;
  p_api_key?: string;
  p_name?: string;
  p_leader_name?: string;
};
type SetupDatabase = {
  public: {
    Tables: Record<string, never>;
    Views: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
    Functions: {
      autoskip_challenge: { Args: SetupArgs; Returns: boolean };
      autoskip_remove_key: { Args: { p_user: string }; Returns: boolean };
    };
  };
};
export const setupDb = supabaseAdmin as unknown as SupabaseClient<SetupDatabase>;
export async function credentialHash(key: string): Promise<string> {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(key.trim().replace(/^Bot /, "")),
  );
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}
async function liveClan(clanId: string, apiKey: string, leaderId: string) {
  const clans = await fetchBotAuthorizedClans(apiKey);
  const clan = clans.find((c) => String(c.id) === clanId);
  const current = clan ? await getClanInfo(clanId, apiKey, true) : null;
  if (!clan || !current?.leaderId || current.leaderId !== leaderId)
    throw new Error("Bot hoặc Leader không khớp Clan hiện tại. Vui lòng chọn lại Clan.");
  return clan;
}
export async function startChallenge(data: {
  userId: string;
  clanId: string;
  leaderId: string;
  apiKey: string;
}) {
  await liveClan(data.clanId, data.apiKey, data.leaderId);
  const code = crypto.randomUUID().replace(/-/g, "");
  const { data: saved, error } = await setupDb.rpc("autoskip_challenge", {
    p_user: data.userId,
    p_clan: data.clanId,
    p_leader: data.leaderId,
    p_hash: await credentialHash(data.apiKey),
    p_code: code,
  });
  if (error || !saved) throw new Error("Không tạo được mã xác minh hoặc Clan đã có chủ khác.");
  return { success: true, verificationCode: code };
}
export async function finishChallenge(data: {
  userId: string;
  clanId: string;
  leaderId: string;
  apiKey: string;
}) {
  const clan = await liveClan(data.clanId, data.apiKey, data.leaderId);
  const { data: record, error } = await supabaseAdmin
    .from("clan_verifications")
    .select("verification_code,verification_expires_at,leader_id")
    .eq("user_id", data.userId)
    .eq("clan_id", data.clanId)
    .maybeSingle();
  if (
    error ||
    !record?.verification_code ||
    record.leader_id !== data.leaderId ||
    !record.verification_expires_at ||
    Date.parse(record.verification_expires_at) <= Date.now()
  )
    throw new Error("Phiên xác minh không hợp lệ hoặc đã hết hạn.");
  const leader = await fetchClanLeaderDetails(record.leader_id);
  if (!leader || String(leader.personalMessage || "").trim() !== record.verification_code)
    throw new Error("Bio của Leader chưa khớp mã xác minh.");
  const { data: saved, error: saveError } = await setupDb.rpc("autoskip_challenge", {
    p_user: data.userId,
    p_clan: data.clanId,
    p_leader: record.leader_id,
    p_hash: await credentialHash(data.apiKey),
    p_code: record.verification_code,
    p_confirm: true,
    p_api_key: data.apiKey,
    p_name: String(clan.name || ""),
    p_leader_name: leader.username,
  });
  if (saveError || !saved)
    throw new Error("Không lưu được xác minh; mã đã dùng hoặc quyền Clan đã đổi.");
  return { success: true, message: "Xác thực Clan Leader thành công!" };
}
