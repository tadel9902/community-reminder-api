import { requireUserScope } from "@/integrations/supabase/access-middleware";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { UserAuthInfoResult } from "./account.types";

/**
 * FUNCTION ANALYSIS
 * Location: src/lib/account/account.profile.functions.ts
 * Responsibility: Lấy thông tin tài khoản (profile) và phân quyền (role) của người dùng hiện tại từ cơ sở dữ liệu.
 * Reusability: Có, dùng cho hook useAuth để xác thực người dùng và kiểm tra quyền admin.
 * Performance: Truy vấn song song trên bảng profiles và user_roles.
 */

/** Lấy thông tin profile và role của user đang đăng nhập qua userId */
export const getUserAuthInfo = createServerFn({ method: "POST" })
  .middleware([requireUserScope])
  .validator((data) => z.object({ userId: z.string().trim().min(1) }).parse(data))
  .handler(async ({ data }): Promise<UserAuthInfoResult> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const [profileResult, roleResult] = await Promise.all([
      supabaseAdmin
        .from("profiles")
        .select("id, username, email")
        .eq("id", data.userId)
        .maybeSingle(),
      supabaseAdmin.from("user_roles").select("role").eq("user_id", data.userId),
    ]);
    if (profileResult.error || roleResult.error)
      throw new Error("Không thể tải thông tin tài khoản. Vui lòng thử lại.");
    const prof = profileResult.data;
    const roleRows = roleResult.data;

    const hasAdmin = roleRows?.some((r) => r.role === "admin");
    const role = hasAdmin ? "admin" : (roleRows?.[0]?.role ?? "user");

    return {
      profile: prof ? { id: prof.id, username: prof.username, email: prof.email } : null,
      role,
    };
  });
