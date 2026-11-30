import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { wovFetch } from "../wov/wov-client.server";
import { z } from "zod";
import { hasGameProfileColor, type ProfileColors } from "./profile-colors.types";
type ColorDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Functions"> & {
    Functions: Omit<Database["public"]["Functions"], "profile_color_command"> & {
      profile_color_command: {
        Args: { p_action: string; p_user: string | null; p_player: string; p_payload: Json };
        Returns: Json;
      };
    };
  };
};
const db = supabaseAdmin as unknown as SupabaseClient<ColorDatabase>;
export async function colorCommand(
  action: string,
  user: string | null,
  player: string,
  payload: Json = {},
): Promise<Json> {
  const { data, error } = await db.rpc("profile_color_command", {
    p_action: action,
    p_user: user,
    p_player: player,
    p_payload: payload,
  });
  if (error) throw new Error("Chưa thực hiện được. Vui lòng thử lại.");
  if (data && typeof data === "object" && !Array.isArray(data) && data["error"])
    throw new Error("Bạn chưa liên kết hồ sơ này.");
  return data;
}
export async function saveFallbackColors(
  user: string,
  playerId: string,
  colors: ProfileColors,
): Promise<ProfileColors> {
  // Ownership checked before upstream, then again atomically at write to defeat unlink races.
  await colorCommand("authorize", user, playerId);
  try {
    const player = z
      .object({
        id: z.string().uuid(),
        profileBackgroundPrimaryColor: z.string().nullish(),
        profileBackgroundAccentColor: z.string().nullish(),
      })
      .parse(await wovFetch(`players/${playerId}`, undefined, AbortSignal.timeout(8000)));
    if (player.id.toLowerCase() !== playerId.toLowerCase()) throw new Error();
    if (
      hasGameProfileColor(player.profileBackgroundPrimaryColor, player.profileBackgroundAccentColor)
    )
      throw new Error("Hồ sơ đang dùng màu trong game.");
  } catch (error) {
    if (error instanceof Error && error.message === "Hồ sơ đang dùng màu trong game.") throw error;
    throw new Error("Chưa kiểm tra được hồ sơ game. Vui lòng thử lại sau.");
  }
  await colorCommand("save", user, playerId, colors);
  return colors;
}
