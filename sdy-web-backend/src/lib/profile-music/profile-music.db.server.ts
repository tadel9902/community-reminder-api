import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

type ProfileDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Functions"> & {
    Functions: Omit<Database["public"]["Functions"], "profile_music_command"> & {
      profile_music_command: {
        Args: { p_action: string; p_user: string | null; p_player: string | null; p_payload: Json };
        Returns: Json;
      };
    };
  };
};
const db = supabaseAdmin as unknown as SupabaseClient<ProfileDatabase>;
const errors: Record<string, string> = {
  linked: "Hồ sơ đã được liên kết. Hãy liên hệ Live Support.",
  owner: "Bạn chưa liên kết hồ sơ này.",
  rate: "Bạn thao tác quá nhanh. Vui lòng thử lại sau.",
  challenge: "Mã xác minh đã hết hạn hoặc không còn hợp lệ.",
};
export async function command(
  action: string,
  userId: string | null,
  playerId: string | null,
  payload: Json = {},
): Promise<Json> {
  const { data, error } = await db.rpc("profile_music_command", {
    p_action: action,
    p_user: userId,
    p_player: playerId,
    p_payload: payload,
  });
  if (error) throw new Error("Chưa thực hiện được. Vui lòng thử lại.");
  if (data && typeof data === "object" && !Array.isArray(data) && typeof data["error"] === "string")
    throw new Error(errors[data["error"]] ?? "Chưa thực hiện được. Vui lòng thử lại.");
  return data;
}
export async function caller(): Promise<string> {
  const { getRequest } = await import("@tanstack/react-start/server");
  const authorization = getRequest().headers.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) throw new Error("Vui lòng đăng nhập để tiếp tục.");
  const { data, error } = await supabaseAdmin.auth.getUser(authorization.slice(7));
  if (error || !data.user) throw new Error("Vui lòng đăng nhập để tiếp tục.");
  return data.user.id;
}
