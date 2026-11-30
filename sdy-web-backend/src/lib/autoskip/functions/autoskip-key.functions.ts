import { requireUserScope } from "@/integrations/supabase/access-middleware";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AUTOSKIP_KEY_REGEX } from "../types/autoskip.constants";
import type { AutoskipKey } from "../types/autoskip.types";
import { calculateKeyExpirationDate } from "../types/key-duration";

/** Lấy thông tin key đang active của người dùng */
export const getActiveKeyStatus = createServerFn({ method: "POST" })
  .middleware([requireUserScope])
  .validator((data) => z.object({ userId: z.string().uuid() }).parse(data))
  .handler(async ({ data }): Promise<{ hasActiveKey: boolean; key: AutoskipKey | null }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: row, error } = await supabaseAdmin
      .from("autoskip_keys")
      .select("*")
      .eq("user_id", data.userId)
      .eq("is_used", true)
      .maybeSingle();

    if (error || !row) {
      return { hasActiveKey: false, key: null };
    }

    // Tự động chuẩn hóa dữ liệu nếu key bị ảnh hưởng bởi lỗi tính hạn cũ ("+30 ngày (1 tháng)")
    if (row.duration.includes("+30 ngày (1 tháng)") && row.activated_at) {
      const correctExpiresAt = calculateKeyExpirationDate(new Date(row.activated_at), "2 tháng");
      const correctExpiresAtIso = correctExpiresAt ? correctExpiresAt.toISOString() : null;
      if (correctExpiresAtIso && row.expires_at !== correctExpiresAtIso) {
        row.expires_at = correctExpiresAtIso;
        row.duration = "2 tháng";
        const { error: repairError } = await supabaseAdmin
          .from("autoskip_keys")
          .update({ expires_at: correctExpiresAtIso, duration: "2 tháng" })
          .eq("id", row.id);
        if (repairError) throw new Error("Không cập nhật được hạn key.");
      }
    }

    // Kiểm tra thời hạn nếu có expires_at
    if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) {
      return { hasActiveKey: false, key: null };
    }

    return {
      hasActiveKey: true,
      key: {
        id: row.id,
        keyCode: row.key_code,
        duration: row.duration,
        isUsed: row.is_used,
        userId: row.user_id,
        activatedAt: row.activated_at,
        expiresAt: row.expires_at,
        originalActivatedAt: row.original_activated_at,
      },
    };
  });

/** Kích hoạt Key Autoskip cho người dùng */
export const activateAutoskipKey = createServerFn({ method: "POST" })
  .middleware([requireUserScope])
  .validator((data) =>
    z
      .object({
        userId: z.string().uuid(),
        keyCode: z
          .string()
          .trim()
          .toUpperCase()
          .regex(AUTOSKIP_KEY_REGEX, "Định dạng key không hợp lệ (XXX-XXX-XXX)"),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<{ success: boolean; message: string; key?: AutoskipKey }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // 1. Kiểm tra key trong CSDL
    const { data: existingKey, error: findError } = await supabaseAdmin
      .from("autoskip_keys")
      .select("*")
      .eq("key_code", data.keyCode)
      .maybeSingle();

    if (findError || !existingKey) {
      return { success: false, message: "Mã Active key không tồn tại trong hệ thống." };
    }

    if (existingKey.is_used && existingKey.user_id !== data.userId) {
      return { success: false, message: "Key này đã được kích hoạt bởi tài khoản khác." };
    }

    const now = new Date();
    const isFirstActivation = !existingKey.original_activated_at;
    const originalActivatedAt = isFirstActivation
      ? now.toISOString()
      : existingKey.original_activated_at;

    // 2. Tính thời hạn hết hạn chính xác:
    // - Lần đầu kích hoạt: tính từ thời điểm hiện tại (now).
    // - Kích hoạt lại: BẮT BUỘC giữ nguyên mốc thời gian của lần kích hoạt đầu tiên để chống abuse reset thời hạn.
    let expiresAt: Date | null = null;
    if (existingKey.duration !== "Vĩnh Viễn") {
      if (isFirstActivation) {
        expiresAt = calculateKeyExpirationDate(now, existingKey.duration);
      } else {
        // Đã từng kích hoạt trước đó: Ưu tiên lấy expires_at đã lưu (bao gồm cả các lần gia hạn)
        // hoặc tính lại từ mốc kích hoạt đầu tiên (original_activated_at)
        if (existingKey.expires_at) {
          expiresAt = new Date(existingKey.expires_at);
        } else {
          expiresAt = calculateKeyExpirationDate(
            new Date(existingKey.original_activated_at ?? now),
            existingKey.duration,
          );
        }

        // Chống Abuse vô hạn thời gian: Nếu key đã hết hạn tính từ lần kích hoạt đầu tiên, từ chối kích hoạt
        if (expiresAt && expiresAt.getTime() <= now.getTime()) {
          const expiredTimeStr = expiresAt.toLocaleString("vi-VN", {
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          });
          return {
            success: false,
            message: `Key này đã hết hạn sử dụng lúc ${expiredTimeStr} (tính từ lần kích hoạt đầu tiên). Không thể kích hoạt lại.`,
          };
        }
      }
    }

    // 3. Cập nhật trạng thái key
    const { data: updated, error: updateError } = await supabaseAdmin
      .from("autoskip_keys")
      .update({
        user_id: data.userId,
        is_used: true,
        activated_at: now.toISOString(),
        original_activated_at: originalActivatedAt,
        expires_at: expiresAt ? expiresAt.toISOString() : null,
      })
      .eq("id", existingKey.id)
      .eq("is_used", existingKey.is_used)
      .select()
      .single();

    if (updateError || !updated) {
      return { success: false, message: "Không thể kích hoạt key, vui lòng thử lại." };
    }

    return {
      success: true,
      message: "Kích hoạt Active key thành công!",
      key: {
        id: updated.id,
        keyCode: updated.key_code,
        duration: updated.duration,
        isUsed: updated.is_used,
        userId: updated.user_id,
        activatedAt: updated.activated_at,
        expiresAt: updated.expires_at,
        originalActivatedAt: updated.original_activated_at,
      },
    };
  });

/** Gỡ Active Key và các API Key Clan Bot liên kết */
export const removeActiveKey = createServerFn({ method: "POST" })
  .middleware([requireUserScope])
  .validator((data) => z.object({ userId: z.string().uuid() }).parse(data))
  .handler(async ({ data }): Promise<{ success: boolean; message: string }> => {
    const { setupDb } = await import("../guards/setup-verification.server");
    const { data: removed, error } = await setupDb.rpc("autoskip_remove_key", {
      p_user: data.userId,
    });
    if (error || !removed)
      return { success: false, message: "Không gỡ được key. Chưa xác nhận thay đổi." };
    return { success: true, message: "Đã gỡ Active key và các kết nối Bot Clan thành công." };
  });
