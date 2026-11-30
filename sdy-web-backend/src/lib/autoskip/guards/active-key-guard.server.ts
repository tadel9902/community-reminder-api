/** Kiểm tra người dùng có Active Key còn hiệu lực hay không (chỉ chạy phía server) */
export async function hasValidActiveKey(userId: string): Promise<boolean> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const { data: row, error } = await supabaseAdmin
    .from("autoskip_keys")
    .select("expires_at")
    .eq("user_id", userId)
    .eq("is_used", true)
    .maybeSingle();

  if (error || !row) return false;
  if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) return false;

  return true;
}

export const NO_ACTIVE_KEY_MESSAGE =
  "Bạn cần kích hoạt Active Key trước khi thiết lập Bot cho Clan.";
