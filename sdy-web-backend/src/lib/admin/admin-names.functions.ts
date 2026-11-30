import { requireAdminAccess } from "@/integrations/supabase/access-middleware";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * FUNCTION ANALYSIS
 * Location: src/lib/admin/admin-names.functions.ts
 * Responsibility: Quản lý lịch sử tên người chơi trong cơ sở dữ liệu (xóa tên cũ không hợp lệ hoặc theo yêu cầu).
 * Reusability: Có, cung cấp Server Function cho Admin và PlayerCardView.
 * Performance: Thao tác delete trực tiếp theo indexed (player_id, username).
 */

/** Admin: Xóa 1 tên cũ khỏi lịch sử của người chơi */
export const deleteOldUsername = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) =>
    z
      .object({
        playerId: z.string().trim().min(1),
        oldUsername: z.string().trim().min(1),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<{ success: boolean }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { error } = await supabaseAdmin
      .from("player_names")
      .delete()
      .eq("player_id", data.playerId)
      .ilike("username", data.oldUsername);

    if (error) {
      throw new Error(`Lỗi xóa tên cũ: ${error.message}`);
    }

    return { success: true };
  });
