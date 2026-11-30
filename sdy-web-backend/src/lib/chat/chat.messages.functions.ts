import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { ChatMessage } from "./chat.types";
import { MSG_PREFIX } from "./chat.types";
import {
  getClientIp,
  checkIsBlockedInternal,
  updateConversationLastMessage,
  resolveAuthenticatedUsername,
} from "./chat.server.utils";
import {
  getChatCaller,
  assertConversationAccess,
  sanitizeMessageForClient,
} from "./chat.auth.server";
import { uploadSupportImage, removeSupportImage, signSupportImages } from "./chat.images.server";
import { notifySupportRecipients } from "./chat.push.server";
import { supportImageSchema } from "./chat.images.schema";
import { resolveChatReply } from "./chat.reply.server";
import { readLibrarySticker } from "./chat.sticker-library.server";
/** Lấy toàn bộ tin nhắn của một cuộc hội thoại */
export const getSupportMessages = createServerFn({ method: "GET" })
  .validator((data) =>
    z
      .object({
        conversationId: z.string().uuid(),
        guestId: z.string().optional().nullable(),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<{ messages: ChatMessage[] }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const caller = await getChatCaller(supabaseAdmin);
    await assertConversationAccess(supabaseAdmin, data.conversationId, caller, data.guestId);
    const code = `${MSG_PREFIX}${data.conversationId}`;

    const { data: rows, error } = await supabaseAdmin
      .from("game_signals")
      .select("*")
      .eq("game_code", code)
      .order("created_at", { ascending: true });

    if (error || !rows) throw new Error("Không thể tải tin nhắn. Vui lòng thử lại.");

    const messages: ChatMessage[] = [];
    for (const r of rows) {
      try {
        const m = JSON.parse(r.message) as ChatMessage;
        messages.push(sanitizeMessageForClient(m, caller));
      } catch {
        // Bỏ qua bản ghi lỗi định dạng
      }
    }

    return { messages: await signSupportImages(supabaseAdmin, data.conversationId, messages) };
  });

/** Gửi tin nhắn mới với Rate Limit 5 giây */
export const sendSupportMessage = createServerFn({ method: "POST" })
  .validator((data) =>
    z
      .object({
        conversationId: z.string().uuid(),
        senderName: z.string().trim().min(1).max(64),
        content: z.string().trim().max(2000),
        image: supportImageSchema
          .refine((image) => !image.kind, "Sticker chỉ được chọn từ thư viện CRM.")
          .optional(),
        stickerId: z.string().uuid().optional(),
        replyToId: z.string().uuid().optional(),
        deviceFingerprint: z.string().optional().nullable(),
        guestId: z.string().optional().nullable(),
      })
      .refine(
        (value) => value.content.length > 0 || Boolean(value.image) || Boolean(value.stickerId),
        "Cần nhập tin nhắn hoặc chọn ảnh.",
      )
      .refine((value) => !(value.image && value.stickerId), "Chỉ chọn một tệp đính kèm.")
      .parse(data),
  )
  .handler(async ({ data }): Promise<{ message: ChatMessage }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { conversationId, content, deviceFingerprint, guestId } = data;
    const caller = await getChatCaller(supabaseAdmin);
    const conversation = await assertConversationAccess(
      supabaseAdmin,
      conversationId,
      caller,
      guestId,
    );
    const userId = caller.userId;
    const senderRole = caller.isAdmin ? "admin" : userId ? "user" : "guest";
    const senderName = caller.isAdmin
      ? await resolveAuthenticatedUsername(supabaseAdmin, userId, data.senderName)
      : await resolveAuthenticatedUsername(
          supabaseAdmin,
          userId,
          userId ? conversation.sender_name : data.senderName,
        );
    const code = `${MSG_PREFIX}${conversationId}`;
    const clientIp = await getClientIp();

    if (senderRole !== "admin") {
      const blocked = await checkIsBlockedInternal(supabaseAdmin, {
        userId,
        deviceFingerprint,
        guestId,
        senderName,
        clientIp,
      });
      if (blocked) {
        throw new Error(
          `Bạn đã bị Quản trị viên chặn truy cập và gửi tin nhắn (${blocked.reason || "Vi phạm quy định"}).`,
        );
      }
    }

    if (senderRole !== "admin") {
      const { data: recentRows } = await supabaseAdmin
        .from("game_signals")
        .select("created_at, message")
        .eq("game_code", code)
        .order("created_at", { ascending: false })
        .limit(5);

      if (recentRows && recentRows.length > 0) {
        for (const row of recentRows) {
          try {
            const parsed = JSON.parse(row.message) as ChatMessage;
            if (
              parsed.sender_role === senderRole &&
              (parsed.sender_name === senderName ||
                (userId && parsed.sender_user_id === userId) ||
                (deviceFingerprint && parsed.device_fingerprint === deviceFingerprint))
            ) {
              const diffMs = Date.now() - new Date(parsed.created_at).getTime();
              if (diffMs < 5000) {
                const waitSec = Math.ceil((5000 - diffMs) / 1000);
                throw new Error(`Vui lòng chờ ${waitSec} giây trước khi gửi tin nhắn tiếp theo.`);
              }
              break;
            }
          } catch (e) {
            if (e instanceof Error && e.message.includes("Vui lòng chờ")) {
              throw e;
            }
          }
        }
      }
    }

    const reply = await resolveChatReply(supabaseAdmin, conversationId, data.replyToId);
    const sticker = data.stickerId
      ? await readLibrarySticker(supabaseAdmin, data.stickerId)
      : undefined;
    const image = sticker
      ? await uploadSupportImage(supabaseAdmin, conversationId, sticker.base64, "sticker")
      : data.image
        ? await uploadSupportImage(supabaseAdmin, conversationId, data.image.base64)
        : undefined;
    const msgObj: ChatMessage = {
      id: crypto.randomUUID(),
      conversation_id: conversationId,
      game_code: code,
      sender_role: senderRole,
      sender_name: senderName,
      content,
      ...(image ? { image } : {}),
      ...(reply ? { reply_to: reply } : {}),
      msg_type: "text",
      device_fingerprint: deviceFingerprint || null,
      sender_user_id: userId || null,
      ip_address: clientIp || null,
      created_at: new Date().toISOString(),
    };

    const { error: insertError } = await supabaseAdmin.from("game_signals").insert({
      game_code: code,
      sender_name: senderName,
      message: JSON.stringify(msgObj),
      slot_number: senderRole === "admin" ? 9 : 0,
    });

    if (insertError) {
      if (image) await removeSupportImage(supabaseAdmin, image.path);
      throw new Error("Không lưu được tin nhắn. Vui lòng thử lại.");
    }

    await updateConversationLastMessage(
      supabaseAdmin,
      conversationId,
      content || (image?.kind === "sticker" ? "Sticker" : "Ảnh đính kèm"),
      senderRole,
    );

    await notifySupportRecipients(supabaseAdmin, conversation, senderRole, userId, msgObj.id);

    const [message] = await signSupportImages(supabaseAdmin, conversationId, [
      sanitizeMessageForClient(msgObj, caller),
    ]);
    return { message: message! };
  });
