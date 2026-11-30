import { requireClanAccess } from "@/integrations/supabase/access-middleware";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
/** Hàm chuyển đổi thông báo lỗi Wolvesville API sang tiếng Việt chuẩn */
function translateWovError(rawMessage: string, defaultAction = "thao tác"): string {
  if (!rawMessage) return `Lỗi khi thực hiện ${defaultAction}.`;
  const msg = rawMessage.toLowerCase();

  if (msg.includes("not enough gems")) {
    return "Quỹ Clan không đủ Gems để mở Quest này. Vui lòng nạp thêm Gems vào quỹ Clan trong game!";
  }
  if (msg.includes("not enough gold")) {
    return "Quỹ Clan không đủ Gold để mở Quest này. Vui lòng nạp thêm Gold vào quỹ Clan trong game!";
  }
  if (msg.includes("already active") || msg.includes("another quest")) {
    return "Clan hiện đang có một Quest khác đang hoạt động. Vui lòng hoàn thành Quest đó trước khi mở mới!";
  }
  if (msg.includes("not found") || msg.includes("not available")) {
    return "Nhiệm vụ này hiện không còn khả dụng hoặc danh sách Quest vừa được cập nhật!";
  }
  if (msg.includes("unauthorized") || msg.includes("invalid key") || msg.includes("forbidden")) {
    return "Bot không có quyền thực thi hoặc API Key của Clan không hợp lệ. Vui lòng kiểm tra lại thiết lập Bot!";
  }
  if (msg.includes("too many requests") || msg.includes("rate limit")) {
    return "Hệ thống đang bận hoặc gửi yêu cầu quá nhanh. Vui lòng thử lại sau vài giây!";
  }
  if (msg.includes("cannot shuffle") || msg.includes("shuffle limit")) {
    return "Không thể trộn lại danh sách Quest vào lúc này!";
  }

  return rawMessage;
}

/** Gửi yêu cầu Xáo Quest (Shuffle) */
export const triggerShuffleQuests = createServerFn({ method: "POST" })
  .middleware([requireClanAccess])
  .validator((data) =>
    z
      .object({
        userId: z.string().uuid(),
        clanId: z.string().trim().min(1),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<{ success: boolean; message: string }> => {
    const { withClanLock } = await import("../../engine/core/clan-lock.server");
    return withClanLock(data.clanId, async () => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      const { data: v } = await supabaseAdmin
        .from("clan_verifications")
        .select("api_key")
        .eq("user_id", data.userId)
        .eq("clan_id", data.clanId)
        .eq("verified", true)
        .maybeSingle();

      if (!v?.api_key) {
        return {
          success: false,
          message: "Không tìm thấy Bot API Key hoặc bạn chưa xác minh quyền quản trị Clan này.",
        };
      }

      try {
        const authHeader = v.api_key.startsWith("Bot ") ? v.api_key : `Bot ${v.api_key}`;
        const res = await fetch(
          `https://api.wolvesville.com/clans/${data.clanId}/quests/available/shuffle`,
          {
            method: "POST",
            signal: AbortSignal.timeout(15_000),
            headers: {
              Authorization: authHeader,
              "Content-Type": "application/json",
              Accept: "application/json",
            },
          },
        );

        if (!res.ok) {
          let errorMsg = `Trộn Quest thất bại (HTTP ${res.status})`;
          try {
            const errorJson = (await res.json()) as { message?: string; error?: string };
            errorMsg = errorJson.message || errorJson.error || errorMsg;
          } catch (err) {
            void err;
          }
          return { success: false, message: translateWovError(errorMsg, "trộn Quest") };
        }

        return { success: true, message: "Đã trộn lại danh sách Quest thành công!" };
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        return { success: false, message: translateWovError(message, "trộn Quest") };
      }
    });
  });
