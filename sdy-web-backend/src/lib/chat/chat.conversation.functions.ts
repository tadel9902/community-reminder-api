import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { ChatConversation, ChatMessage } from "./chat.types";
import { CHAT_PREFIX, MSG_PREFIX } from "./chat.types";
import { resolveAuthenticatedUsername } from "./chat.server.utils";
import { getChatCaller, assertConversationAccess } from "./chat.auth.server";

/** Khởi tạo hoặc lấy phòng chat của User / Khách */
export const getOrCreateSupportConversation = createServerFn({ method: "POST" })
  .validator((data) =>
    z
      .object({
        userId: z.string().optional().nullable(),
        guestId: z.string().optional().nullable(),
        deviceFingerprint: z.string().optional().nullable(),
        senderName: z.string().trim().min(1),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<{ conversation: ChatConversation }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const caller = await getChatCaller(supabaseAdmin);
    const userId = caller.userId;
    const guestId = userId ? null : data.guestId?.trim() || null;
    const { deviceFingerprint } = data;
    const senderName = await resolveAuthenticatedUsername(supabaseAdmin, userId, data.senderName);
    if (!userId && !guestId) throw new Error("Thiếu mã định danh khách.");

    const queryKey = userId ? `user:${userId}` : `guest:${guestId}`;
    const code = `${CHAT_PREFIX}${queryKey}`;

    const { data: rows, error } = await supabaseAdmin
      .from("game_signals")
      .select("*")
      .eq("game_code", code)
      .order("created_at", { ascending: false })
      .limit(1);
    if (error) throw new Error("Không thể kết nối phòng chat. Vui lòng thử lại.");

    if (rows && rows.length > 0) {
      const row = rows[0]!;
      try {
        const meta = JSON.parse(row.message) as ChatConversation;
        if (
          (!meta.device_fingerprint && deviceFingerprint) ||
          (!meta.guest_id && guestId) ||
          (userId && meta.sender_name !== senderName)
        ) {
          meta.device_fingerprint = meta.device_fingerprint || deviceFingerprint || null;
          meta.guest_id = meta.guest_id || guestId || null;
          if (userId) meta.sender_name = senderName;
          await supabaseAdmin
            .from("game_signals")
            .update({ message: JSON.stringify(meta) })
            .eq("id", row.id);
        }
        return { conversation: meta };
      } catch {
        // Tiếp tục tạo mới nếu lỗi parse
      }
    }

    const conversationId = crypto.randomUUID();
    const newConv: ChatConversation = {
      id: conversationId,
      user_id: userId || null,
      guest_id: guestId || null,
      device_fingerprint: deviceFingerprint || null,
      sender_name: senderName,
      last_message: "Bắt đầu cuộc trò chuyện",
      last_message_at: new Date().toISOString(),
      has_unread_admin: false,
      has_unread_user: false,
      unread_admin_count: 0,
      unread_user_count: 0,
      created_at: new Date().toISOString(),
    };

    const { error: insertError } = await supabaseAdmin.from("game_signals").insert({
      game_code: code,
      sender_name: senderName,
      message: JSON.stringify(newConv),
      slot_number: 1,
    });
    if (insertError) throw new Error("Không thể tạo phòng chat. Vui lòng thử lại.");

    return { conversation: newConv };
  });

/** Đánh dấu các tin của phía đối diện là đã xem trong đúng phòng được mở. */
export const markSupportConversationRead = createServerFn({ method: "POST" })
  .validator((data) =>
    z
      .object({
        conversationId: z.string().uuid(),
        guestId: z.string().optional().nullable(),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<{ readAt: string }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const caller = await getChatCaller(supabaseAdmin);
    await assertConversationAccess(supabaseAdmin, data.conversationId, caller, data.guestId);
    const readAt = new Date().toISOString();
    const code = `${MSG_PREFIX}${data.conversationId}`;
    const { data: rows } = await supabaseAdmin
      .from("game_signals")
      .select("id, message")
      .eq("game_code", code);

    for (const row of rows ?? []) {
      try {
        const message = JSON.parse(row.message) as ChatMessage;
        const isIncoming = caller.isAdmin
          ? message.sender_role === "user" || message.sender_role === "guest"
          : message.sender_role === "admin";
        if (isIncoming && !message.read_at) {
          message.read_at = readAt;
          await supabaseAdmin
            .from("game_signals")
            .update({ message: JSON.stringify(message) })
            .eq("id", row.id);
        }
      } catch {
        // Bỏ qua bản ghi lỗi định dạng.
      }
    }

    const { data: convRows } = await supabaseAdmin
      .from("game_signals")
      .select("id, message")
      .ilike("game_code", `${CHAT_PREFIX}%`);
    for (const row of convRows ?? []) {
      try {
        const conversation = JSON.parse(row.message) as ChatConversation;
        if (conversation.id !== data.conversationId) continue;
        if (caller.isAdmin) {
          conversation.has_unread_admin = false;
          conversation.unread_admin_count = 0;
          conversation.admin_read_at = readAt;
        } else {
          conversation.has_unread_user = false;
          conversation.unread_user_count = 0;
          conversation.user_read_at = readAt;
        }
        await supabaseAdmin
          .from("game_signals")
          .update({ message: JSON.stringify(conversation) })
          .eq("id", row.id);
        break;
      } catch {
        // Bỏ qua bản ghi lỗi định dạng.
      }
    }
    return { readAt };
  });

/** Lấy số tin chưa đọc cho badge; Admin nhận tổng toàn bộ phòng. */
export const getSupportUnreadCount = createServerFn({ method: "POST" })
  .validator((data) => z.object({ guestId: z.string().optional().nullable() }).parse(data))
  .handler(async ({ data }): Promise<{ unreadCount: number }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const caller = await getChatCaller(supabaseAdmin);
    const { data: rows, error } = await supabaseAdmin
      .from("game_signals")
      .select("message")
      .ilike("game_code", `${CHAT_PREFIX}%`);
    if (error) throw new Error("Không thể cập nhật số tin chưa đọc.");
    let unreadCount = 0;
    for (const row of rows ?? []) {
      try {
        const conversation = JSON.parse(row.message) as ChatConversation;
        if (caller.isAdmin) {
          unreadCount += conversation.unread_admin_count ?? (conversation.has_unread_admin ? 1 : 0);
        } else {
          const ownsConversation = caller.userId
            ? conversation.user_id === caller.userId
            : Boolean(data.guestId && conversation.guest_id === data.guestId);
          if (ownsConversation) {
            unreadCount += conversation.unread_user_count ?? (conversation.has_unread_user ? 1 : 0);
          }
        }
      } catch {
        // Bỏ qua bản ghi lỗi định dạng.
      }
    }
    return { unreadCount };
  });
