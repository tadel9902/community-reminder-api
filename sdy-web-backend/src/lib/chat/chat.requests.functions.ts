import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { ChatMessage, SpamTrackerRecord } from "./chat.types";
import { MSG_PREFIX, SPAM_PREFIX } from "./chat.types";
import {
  getClientIp,
  checkIsBlockedInternal,
  updateConversationLastMessage,
  findPendingRequest,
  resolveAuthenticatedUsername,
} from "./chat.server.utils";
import { getChatCaller, assertChatAdmin, assertConversationAccess } from "./chat.auth.server";
import { deleteOldUsername } from "../admin";

/** Kiểm tra trạng thái có yêu cầu Pending hoặc bị khóa do Spam Hủy hay không */
export const checkPendingDeleteRequest = createServerFn({ method: "POST" })
  .validator((data) =>
    z
      .object({
        userId: z.string().optional().nullable(),
        deviceFingerprint: z.string().optional().nullable(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { deviceFingerprint } = data;
    const userId = (await getChatCaller(supabaseAdmin)).userId;
    const identifier = userId
      ? `user:${userId}`
      : deviceFingerprint
        ? `fp:${deviceFingerprint}`
        : null;

    if (!identifier) {
      return { hasPending: false, isSpamBlocked: false, blockedUntil: null };
    }

    // 1. Kiểm tra khóa phạt spam
    const spamKey = `${SPAM_PREFIX}${identifier}`;
    const { data: spamRow } = await supabaseAdmin
      .from("game_signals")
      .select("message")
      .eq("game_code", spamKey)
      .limit(1);

    if (spamRow && spamRow.length > 0) {
      try {
        const tracker = JSON.parse(spamRow[0]!.message) as SpamTrackerRecord;
        if (tracker.blocked_until && new Date(tracker.blocked_until).getTime() > Date.now()) {
          return {
            hasPending: false,
            isSpamBlocked: true,
            blockedUntil: tracker.blocked_until,
            strikeCount: tracker.strike_count,
          };
        }
      } catch {
        // ignore
      }
    }

    // 2. Kiểm tra xem có request delete_request nào đang pending không
    const pendingMsg = await findPendingRequest(supabaseAdmin, userId, deviceFingerprint);
    if (pendingMsg) {
      return {
        hasPending: true,
        pendingMsg,
        isSpamBlocked: false,
        blockedUntil: null,
      };
    }

    return { hasPending: false, isSpamBlocked: false, blockedUntil: null };
  });

/** Gửi yêu cầu xóa tối đa 3 tên cũ vào phòng chat */
export const submitOldNameDeleteRequest = createServerFn({ method: "POST" })
  .validator((data) =>
    z
      .object({
        conversationId: z.string().uuid(),
        senderName: z.string().trim().min(1).max(64),
        guestId: z.string().optional().nullable(),
        playerId: z.string().trim().min(1),
        playerName: z.string().trim().min(1),
        oldUsernames: z.array(z.string().trim().min(1)).min(1).max(3),
        reason: z.string().trim().min(1),
        deviceFingerprint: z.string().optional().nullable(),
        userId: z.string().optional().nullable(),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<{ message: ChatMessage }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const {
      conversationId,
      senderName: requestedSenderName,
      playerId,
      playerName,
      oldUsernames,
      reason,
      deviceFingerprint,
      guestId,
    } = data;
    const caller = await getChatCaller(supabaseAdmin);
    await assertConversationAccess(supabaseAdmin, conversationId, caller, guestId);
    const userId = caller.userId;
    const senderRole = caller.isAdmin ? "admin" : userId ? "user" : "guest";
    const senderName = await resolveAuthenticatedUsername(
      supabaseAdmin,
      userId,
      requestedSenderName,
    );
    const code = `${MSG_PREFIX}${conversationId}`;
    const identifier = userId
      ? `user:${userId}`
      : deviceFingerprint
        ? `fp:${deviceFingerprint}`
        : null;

    // Kiểm tra xem Client có đang bị Admin chặn không
    const clientIp = await getClientIp();
    const blocked = await checkIsBlockedInternal(supabaseAdmin, {
      userId,
      deviceFingerprint,
      senderName,
      clientIp,
    });
    if (blocked) {
      throw new Error(
        `Bạn đã bị Quản trị viên chặn truy cập và gửi yêu cầu (${blocked.reason || "Vi phạm quy định"}).`,
      );
    }

    // Kiểm tra khóa spam
    if (identifier) {
      const spamKey = `${SPAM_PREFIX}${identifier}`;
      const { data: spamRow } = await supabaseAdmin
        .from("game_signals")
        .select("message")
        .eq("game_code", spamKey)
        .limit(1);

      if (spamRow && spamRow.length > 0) {
        try {
          const tracker = JSON.parse(spamRow[0]!.message) as SpamTrackerRecord;
          if (tracker.blocked_until && new Date(tracker.blocked_until).getTime() > Date.now()) {
            const timeLeft = Math.ceil(
              (new Date(tracker.blocked_until).getTime() - Date.now()) / (60 * 1000),
            );
            throw new Error(
              `Bạn đã tạo và hủy yêu cầu nhiều lần. Quyền tạo yêu cầu bị tạm khóa còn ${timeLeft} phút.`,
            );
          }
        } catch (e) {
          if (e instanceof Error && e.message.includes("tạm khóa")) {
            throw e;
          }
        }
      }
    }

    // Kiểm tra xem đã có request pending chưa
    const existingPending = await findPendingRequest(supabaseAdmin, userId, deviceFingerprint);
    if (existingPending) {
      throw new Error(
        "Bạn đang có một yêu cầu xóa tên cũ đang chờ duyệt. Vui lòng chờ xử lý hoặc hủy yêu cầu trước khi tạo mới.",
      );
    }

    const formattedNames = oldUsernames.join('", "');
    const msgObj: ChatMessage = {
      id: crypto.randomUUID(),
      conversation_id: conversationId,
      game_code: code,
      sender_role: senderRole,
      sender_name: senderName,
      content: `Yêu cầu xóa ${oldUsernames.length} tên cũ ("${formattedNames}") của người chơi ${playerName}`,
      msg_type: "delete_request",
      request_player_id: playerId,
      request_player_name: playerName,
      request_old_username: oldUsernames.join(", "),
      request_old_usernames: oldUsernames,
      request_reason: reason,
      request_status: "pending",
      device_fingerprint: deviceFingerprint || null,
      sender_user_id: userId || null,
      created_at: new Date().toISOString(),
    };

    await supabaseAdmin.from("game_signals").insert({
      game_code: code,
      sender_name: senderName,
      message: JSON.stringify(msgObj),
      slot_number: 5,
    });

    await updateConversationLastMessage(supabaseAdmin, conversationId, msgObj.content, senderRole);

    return { message: msgObj };
  });

/** Hủy yêu cầu xóa tên cũ (Người gửi chủ động hủy khi còn Pending) */
export const cancelOldNameDeleteRequest = createServerFn({ method: "POST" })
  .validator((data) =>
    z
      .object({
        conversationId: z.string().uuid(),
        messageId: z.string().uuid(),
        senderName: z.string(),
        guestId: z.string().optional().nullable(),
        deviceFingerprint: z.string().optional().nullable(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { conversationId, messageId, senderName, guestId, deviceFingerprint } = data;
    const caller = await getChatCaller(supabaseAdmin);
    await assertConversationAccess(supabaseAdmin, conversationId, caller, guestId);
    const userId = caller.userId;
    const code = `${MSG_PREFIX}${conversationId}`;

    const { data: rows } = await supabaseAdmin
      .from("game_signals")
      .select("*")
      .eq("game_code", code);

    let targetMsg: ChatMessage | null = null;
    let targetRowId: string | null = null;

    if (rows) {
      for (const r of rows) {
        try {
          const msg = JSON.parse(r.message) as ChatMessage;
          if (msg.id === messageId && msg.request_status === "pending") {
            targetMsg = msg;
            targetRowId = String(r.id);
            break;
          }
        } catch {
          // skip
        }
      }
    }

    if (!targetMsg || targetRowId === null) {
      throw new Error("Yêu cầu không tồn tại hoặc đã được xử lý trước đó.");
    }

    targetMsg.request_status = "cancelled";
    targetMsg.resolved_at = new Date().toISOString();

    await supabaseAdmin
      .from("game_signals")
      .update({ message: JSON.stringify(targetMsg) })
      .eq("id", targetRowId);

    // Bắn tin nhắn hệ thống thông báo người dùng đã hủy
    const sysMsg: ChatMessage = {
      id: crypto.randomUUID(),
      conversation_id: conversationId,
      game_code: code,
      sender_role: "system",
      sender_name: "Hệ thống",
      content: `${senderName} đã HỦY yêu cầu xóa tên cũ.`,
      msg_type: "system",
      created_at: new Date().toISOString(),
    };

    await supabaseAdmin.from("game_signals").insert({
      game_code: code,
      sender_name: "Hệ thống",
      message: JSON.stringify(sysMsg),
      slot_number: 0,
    });

    // Theo dõi và xử lý cơ chế phạt spam hủy liên tục
    const identifier = userId
      ? `user:${userId}`
      : deviceFingerprint
        ? `fp:${deviceFingerprint}`
        : null;
    if (identifier) {
      const spamKey = `${SPAM_PREFIX}${identifier}`;
      const { data: existingSpam } = await supabaseAdmin
        .from("game_signals")
        .select("*")
        .eq("game_code", spamKey)
        .limit(1);

      let tracker: SpamTrackerRecord = {
        cancel_history: [],
        strike_count: 0,
        blocked_until: null,
      };
      let spamRowId: string | null = null;

      if (existingSpam && existingSpam.length > 0) {
        try {
          tracker = JSON.parse(existingSpam[0]!.message) as SpamTrackerRecord;
          spamRowId = String(existingSpam[0]!.id);
        } catch {
          // default
        }
      }

      const now = Date.now();
      const oneHourAgo = now - 60 * 60 * 1000;
      const updatedHistory = [
        ...tracker.cancel_history.filter((t) => new Date(t).getTime() > oneHourAgo),
        new Date().toISOString(),
      ];
      tracker.cancel_history = updatedHistory;

      if (updatedHistory.length >= 3) {
        tracker.strike_count = (tracker.strike_count || 0) + 1;
        const blockHours = tracker.strike_count === 1 ? 2 : tracker.strike_count === 2 ? 4 : 8;
        tracker.blocked_until = new Date(now + blockHours * 60 * 60 * 1000).toISOString();
        tracker.cancel_history = [];
      }

      if (spamRowId) {
        await supabaseAdmin
          .from("game_signals")
          .update({ message: JSON.stringify(tracker) })
          .eq("id", spamRowId);
      } else {
        await supabaseAdmin.from("game_signals").insert({
          game_code: spamKey,
          sender_name: "SPAM_FILTER",
          message: JSON.stringify(tracker),
          slot_number: 1,
        });
      }
    }

    return { success: true };
  });

/** Admin duyệt hoặc từ chối yêu cầu xóa tên cũ */
export const resolveDeleteRequestInChat = createServerFn({ method: "POST" })
  .validator((data) =>
    z
      .object({
        conversationId: z.string().uuid(),
        messageId: z.string().uuid(),
        action: z.enum(["approve", "reject"]),
        playerId: z.string().trim().min(1),
        oldUsername: z.string().trim().min(1),
        oldUsernames: z.array(z.string()).optional(),
        rejectReason: z.string().optional(),
        adminName: z.string().default("Admin"),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<{ success: boolean }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await assertChatAdmin(supabaseAdmin);
    const {
      conversationId,
      messageId,
      action,
      playerId,
      oldUsername,
      oldUsernames,
      rejectReason,
      adminName,
    } = data;
    const code = `${MSG_PREFIX}${conversationId}`;

    const namesToDelete =
      oldUsernames && oldUsernames.length > 0
        ? oldUsernames
        : oldUsername
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);

    const { data: rows } = await supabaseAdmin
      .from("game_signals")
      .select("*")
      .eq("game_code", code);

    if (rows) {
      for (const r of rows) {
        try {
          const msg = JSON.parse(r.message) as ChatMessage;
          if (msg.id === messageId) {
            msg.request_status = action === "approve" ? "approved" : "rejected";
            msg.reject_reason = action === "reject" ? rejectReason || "Không đủ điều kiện" : null;
            msg.resolved_at = new Date().toISOString();

            await supabaseAdmin
              .from("game_signals")
              .update({ message: JSON.stringify(msg) })
              .eq("id", r.id);
            break;
          }
        } catch {
          // skip
        }
      }
    }

    if (action === "approve") {
      for (const singleName of namesToDelete) {
        await deleteOldUsername({
          data: {
            playerId,
            oldUsername: singleName,
          },
        });
      }

      const sysMsg: ChatMessage = {
        id: crypto.randomUUID(),
        conversation_id: conversationId,
        game_code: code,
        sender_role: "admin",
        sender_name: adminName,
        content: `Admin đã DUYỆT yêu cầu. Tên cũ "${namesToDelete.join('", "')}" đã được xóa vĩnh viễn khỏi hệ thống.`,
        msg_type: "system",
        created_at: new Date().toISOString(),
      };

      await supabaseAdmin.from("game_signals").insert({
        game_code: code,
        sender_name: adminName,
        message: JSON.stringify(sysMsg),
        slot_number: 9,
      });
    } else {
      const sysMsg: ChatMessage = {
        id: crypto.randomUUID(),
        conversation_id: conversationId,
        game_code: code,
        sender_role: "admin",
        sender_name: adminName,
        content: `Admin đã TỪ CHỐI yêu cầu xóa tên cũ "${namesToDelete.join('", "')}".\nLý do: ${rejectReason || "Thông tin không phù hợp"}`,
        msg_type: "system",
        created_at: new Date().toISOString(),
      };

      await supabaseAdmin.from("game_signals").insert({
        game_code: code,
        sender_name: adminName,
        message: JSON.stringify(sysMsg),
        slot_number: 9,
      });
    }

    return { success: true };
  });
