import { requireAdminAccess } from "@/integrations/supabase/access-middleware";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { AdminKeyItem, AdminKeyStats } from "../autoskip/types";
import {
  extendExpirationDate,
  addKeyDuration,
  calculateKeyExpirationDate,
} from "../autoskip/types";

/**
 * FUNCTION ANALYSIS
 * Location: src/lib/admin/admin-keys.functions.ts
 * Responsibility: Xác minh người dùng hiện tại có vai trò 'admin' trong bảng user_roles.
 * Reusability: Có, dùng nội bộ cho tất cả các Server Functions của Admin CRM.
 * Performance: Truy vấn nhanh trên index user_id của user_roles.
 */

/** Helper sinh mã key ngẫu nhiên XXX-XXX-XXX */
function generateSingleKeyCode(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let key = "";
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      key += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    if (i < 2) key += "-";
  }
  return key;
}

/** Lấy số liệu thống kê tổng quan của toàn bộ Keys */
export const getAdminKeyStats = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) => z.object({ userId: z.string().uuid() }).parse(data))
  .handler(async ({ data }): Promise<AdminKeyStats> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: rows, error } = await supabaseAdmin
      .from("autoskip_keys")
      .select("id, is_used, expires_at");

    if (error || !rows) {
      return { total: 0, available: 0, active: 0, expired: 0 };
    }

    const now = Date.now();
    let available = 0;
    let active = 0;
    let expired = 0;

    for (const r of rows) {
      if (!r.is_used) {
        available++;
      } else {
        if (!r.expires_at) {
          active++; // Vĩnh viễn
        } else if (new Date(r.expires_at).getTime() > now) {
          active++;
        } else {
          expired++;
        }
      }
    }

    return {
      total: rows.length,
      available,
      active,
      expired,
    };
  });

/** Lấy danh sách Keys kèm tìm kiếm, bộ lọc và phân trang */
export const getAdminKeysList = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) =>
    z
      .object({
        userId: z.string().uuid(),
        search: z.string().optional().default(""),
        status: z.enum(["all", "available", "active", "expired"]).optional().default("all"),
        duration: z.string().optional().default("all"),
        page: z.number().int().min(1).optional().default(1),
        pageSize: z.number().int().min(5).max(100).optional().default(20),
      })
      .parse(data),
  )
  .handler(
    async ({
      data,
    }): Promise<{
      keys: AdminKeyItem[];
      totalCount: number;
      page: number;
      pageSize: number;
    }> => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      let query = supabaseAdmin
        .from("autoskip_keys")
        .select("*", { count: "exact" })
        .order("created_at", { ascending: false });

      if (data.duration && data.duration !== "all") {
        query = query.eq("duration", data.duration);
      }

      if (data.status === "available") {
        query = query.eq("is_used", false);
      } else if (data.status === "active") {
        query = query.eq("is_used", true);
      }

      const { data: rows, count, error } = await query;
      if (error || !rows) {
        return { keys: [], totalCount: 0, page: data.page, pageSize: data.pageSize };
      }

      // Lấy danh sách user_id để nạp profiles
      const userIds = Array.from(new Set(rows.map((r) => r.user_id).filter(Boolean))) as string[];
      const profileMap = new Map<string, { username: string; email: string }>();

      if (userIds.length > 0) {
        const { data: profiles } = await supabaseAdmin
          .from("profiles")
          .select("id, username, email")
          .in("id", userIds);

        if (profiles) {
          for (const p of profiles) {
            profileMap.set(p.id, { username: p.username, email: p.email });
          }
        }
      }

      const now = Date.now();
      let mapped: AdminKeyItem[] = rows.map((r) => {
        const prof = r.user_id ? profileMap.get(r.user_id) : undefined;
        let expiresAt = r.expires_at;
        let duration = r.duration;

        // Tự động sửa key di sản bị lỗi hạn sang tháng 12
        if (duration.includes("+30 ngày (1 tháng)") && r.activated_at) {
          const correct = calculateKeyExpirationDate(new Date(r.activated_at), "2 tháng");
          if (correct) {
            expiresAt = correct.toISOString();
            duration = "2 tháng";
            void supabaseAdmin
              .from("autoskip_keys")
              .update({ expires_at: expiresAt, duration: "2 tháng" })
              .eq("id", r.id);
          }
        }

        return {
          id: r.id,
          keyCode: r.key_code,
          duration,
          isUsed: r.is_used,
          userId: r.user_id,
          activatedAt: r.activated_at,
          expiresAt,
          originalActivatedAt: r.original_activated_at,
          createdAt: r.created_at,
          username: prof?.username ?? null,
          userEmail: prof?.email ?? null,
        };
      });

      // Lọc client-side cho trạng thái expired / active theo date và search query
      if (data.status === "expired") {
        mapped = mapped.filter(
          (k) => k.isUsed && k.expiresAt !== null && new Date(k.expiresAt).getTime() <= now,
        );
      } else if (data.status === "active") {
        mapped = mapped.filter(
          (k) => k.isUsed && (k.expiresAt === null || new Date(k.expiresAt).getTime() > now),
        );
      }

      if (data.search.trim()) {
        const q = data.search.trim().toLowerCase();
        mapped = mapped.filter(
          (k) =>
            k.keyCode.toLowerCase().includes(q) ||
            (k.username && k.username.toLowerCase().includes(q)) ||
            (k.userEmail && k.userEmail.toLowerCase().includes(q)) ||
            (k.userId && k.userId.toLowerCase().includes(q)),
        );
      }

      const totalFiltered = mapped.length;
      const startIdx = (data.page - 1) * data.pageSize;
      const paginated = mapped.slice(startIdx, startIdx + data.pageSize);

      return {
        keys: paginated,
        totalCount: totalFiltered,
        page: data.page,
        pageSize: data.pageSize,
      };
    },
  );

/** Sinh hàng loạt Key mới */
export const generateAdminKeys = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) =>
    z
      .object({
        userId: z.string().uuid(),
        quantity: z.number().int().min(1).max(50).default(1),
        duration: z.string().min(1).default("1 tháng"),
      })
      .parse(data),
  )
  .handler(
    async ({
      data,
    }): Promise<{
      success: boolean;
      generatedKeys: string[];
      message: string;
    }> => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      const newKeys: string[] = [];
      const recordsToInsert = [];

      for (let i = 0; i < data.quantity; i++) {
        const code = generateSingleKeyCode();
        newKeys.push(code);
        recordsToInsert.push({
          key_code: code,
          duration: data.duration,
          is_used: false,
          user_id: null,
          activated_at: null,
          expires_at: null,
          original_activated_at: null,
        });
      }

      const { error } = await supabaseAdmin.from("autoskip_keys").insert(recordsToInsert);

      if (error) {
        return {
          success: false,
          generatedKeys: [],
          message: `Không thể tạo key: ${error.message}`,
        };
      }

      return {
        success: true,
        generatedKeys: newKeys,
        message: `Đã tạo thành công ${newKeys.length} key mới với thời hạn ${data.duration}!`,
      };
    },
  );

/** Gia hạn thời gian sử dụng cho Key */
export const extendAdminKey = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) =>
    z
      .object({
        userId: z.string().uuid(),
        keyId: z.string().uuid(),
        extensionType: z.enum(["days", "permanent"]),
        days: z.number().int().min(1).max(3650).optional(),
      })
      .parse(data),
  )
  .handler(
    async ({
      data,
    }): Promise<{
      success: boolean;
      newExpiresAt: string | null;
      message: string;
    }> => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      const { data: keyRow, error: fetchErr } = await supabaseAdmin
        .from("autoskip_keys")
        .select("*")
        .eq("id", data.keyId)
        .maybeSingle();

      if (fetchErr || !keyRow) {
        return { success: false, newExpiresAt: null, message: "Không tìm thấy key cần gia hạn" };
      }

      const newDuration = addKeyDuration(keyRow.duration, {
        type: data.extensionType,
        days: data.days,
      });

      let newExpiresAt: string | null = null;
      if (data.extensionType === "permanent") {
        newExpiresAt = null;
      } else if (keyRow.is_used && keyRow.activated_at) {
        // Key ĐÃ kích hoạt: gia hạn thêm tính từ mốc hết hạn hiện tại (hoặc now nếu đã hết hạn)
        const extDate = extendExpirationDate(keyRow.expires_at, {
          type: data.extensionType,
          days: data.days,
        });
        newExpiresAt = extDate ? extDate.toISOString() : null;
      } else {
        // Key CHƯA kích hoạt: chưa bắt đầu tính giờ, expires_at giữ nguyên là null
        newExpiresAt = null;
      }

      const { error: updateErr } = await supabaseAdmin
        .from("autoskip_keys")
        .update({
          expires_at: newExpiresAt,
          duration: newDuration,
        })
        .eq("id", data.keyId);

      if (updateErr) {
        return {
          success: false,
          newExpiresAt: null,
          message: `Lỗi gia hạn: ${updateErr.message}`,
        };
      }

      return {
        success: true,
        newExpiresAt,
        message:
          data.extensionType === "permanent"
            ? "Đã chuyển key sang gói Vĩnh Viễn!"
            : `Đã gia hạn thành công thêm ${data.days} ngày!`,
      };
    },
  );

/** Thu hồi / Reset Key về trạng thái chưa kích hoạt */
export const revokeAdminKey = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) =>
    z
      .object({
        userId: z.string().uuid(),
        keyId: z.string().uuid(),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<{ success: boolean; message: string }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { error } = await supabaseAdmin
      .from("autoskip_keys")
      .update({
        is_used: false,
        user_id: null,
        activated_at: null,
        expires_at: null,
      })
      .eq("id", data.keyId);

    if (error) {
      return { success: false, message: `Không thể thu hồi key: ${error.message}` };
    }

    return { success: true, message: "Đã thu hồi key thành công, key đã sẵn sàng để tái sử dụng!" };
  });

/** Xóa vĩnh viễn Key khỏi database */
export const deleteAdminKey = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) =>
    z
      .object({
        userId: z.string().uuid(),
        keyId: z.string().uuid(),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<{ success: boolean; message: string }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { error } = await supabaseAdmin.from("autoskip_keys").delete().eq("id", data.keyId);

    if (error) {
      return { success: false, message: `Không thể xóa key: ${error.message}` };
    }

    return { success: true, message: "Đã xóa vĩnh viễn key khỏi hệ thống!" };
  });
