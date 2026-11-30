import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { ChatConversation, ChatMessage, BlockedClient } from "./chat.types";
import { CHAT_PREFIX, MSG_PREFIX, BLOCKED_PREFIX } from "./chat.types";
import { getClientIp, checkIsBlockedInternal } from "./chat.server.utils";
import { assertChatAdmin, getChatCaller } from "./chat.auth.server";

/** Admin Chặn một User hoặc Thiết bị Fingerprint */
export const blockClientAccess = createServerFn({ method: "POST" })
  .validator((data) =>
    z
      .object({
        targetType: z.enum(["user", "fingerprint", "guest"]),
        targetId: z.string().trim().min(1),
        targetName: z.string().trim().min(1),
        userId: z.string().optional().nullable(),
        deviceFingerprint: z.string().optional().nullable(),
        guestId: z.string().optional().nullable(),
        reason: z.string().trim().min(1),
        adminName: z.string().default("Admin"),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await assertChatAdmin(supabaseAdmin);
    const {
      targetType,
      targetId,
      targetName,
      reason,
      adminName,
      userId,
      deviceFingerprint,
      guestId,
    } = data;

    // Không cho phép chặn Admin
    if (userId) {
      const { data: roleRows } = await supabaseAdmin
        .from("user_roles")
        .select("role")
        .eq("user_id", userId);
      if (roleRows?.some((r: { role: string }) => r.role === "admin")) {
        throw new Error("Không thể chặn tài khoản Quản trị viên (Admin)!");
      }
    }
    if (targetName) {
      const { data: prof } = await supabaseAdmin
        .from("profiles")
        .select("id")
        .ilike("username", targetName.trim())
        .maybeSingle();
      if (prof?.id) {
        const { data: roleRows } = await supabaseAdmin
          .from("user_roles")
          .select("role")
          .eq("user_id", prof.id);
        if (roleRows?.some((r: { role: string }) => r.role === "admin")) {
          throw new Error("Không thể chặn tài khoản Quản trị viên (Admin)!");
        }
      }
    }

    // Lấy IP của đối tượng cần chặn từ tin nhắn gần nhất
    let targetIp: string | null = null;
    if (userId || guestId || deviceFingerprint || targetName) {
      const { data: recentSignals } = await supabaseAdmin
        .from("game_signals")
        .select("message")
        .ilike("game_code", `${MSG_PREFIX}%`)
        .order("created_at", { ascending: false })
        .limit(20);

      if (recentSignals) {
        for (const sig of recentSignals) {
          try {
            const m = JSON.parse(sig.message) as ChatMessage;
            if (
              (userId && m.sender_user_id === userId) ||
              (deviceFingerprint && m.device_fingerprint === deviceFingerprint) ||
              (targetName && m.sender_name.toLowerCase() === targetName.toLowerCase())
            ) {
              if (m.ip_address) {
                targetIp = m.ip_address;
                break;
              }
            }
          } catch {
            // ignore
          }
        }
      }
    }

    const blockRecord: BlockedClient = {
      id: crypto.randomUUID(),
      target_type: targetType,
      target_id: targetId,
      target_name: targetName,
      user_id: userId || null,
      device_fingerprint: deviceFingerprint || null,
      guest_id: guestId || null,
      ip_address: targetIp,
      reason,
      blocked_by: adminName,
      created_at: new Date().toISOString(),
      is_active: true,
    };

    await supabaseAdmin.from("game_signals").insert({
      game_code: BLOCKED_PREFIX,
      sender_name: adminName,
      message: JSON.stringify(blockRecord),
      slot_number: 99,
    });

    return { success: true, blockRecord };
  });

/** Admin Bỏ chặn (Unblock) */
export const unblockClientAccess = createServerFn({ method: "POST" })
  .validator((data) =>
    z
      .object({
        targetId: z.string().trim().min(1),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await assertChatAdmin(supabaseAdmin);
    const { targetId } = data;

    const { data: rows } = await supabaseAdmin
      .from("game_signals")
      .select("*")
      .eq("game_code", BLOCKED_PREFIX);

    if (rows) {
      for (const r of rows) {
        try {
          const item = JSON.parse(r.message) as BlockedClient;
          if (
            item.is_active &&
            (item.target_id === targetId ||
              item.id === targetId ||
              item.user_id === targetId ||
              item.device_fingerprint === targetId ||
              item.guest_id === targetId ||
              item.ip_address === targetId ||
              item.target_name.toLowerCase() === targetId.toLowerCase())
          ) {
            item.is_active = false;
            await supabaseAdmin
              .from("game_signals")
              .update({ message: JSON.stringify(item) })
              .eq("id", r.id);
          }
        } catch {
          // ignore
        }
      }
    }

    return { success: true };
  });

/** Lấy danh sách các đối tượng đang bị chặn (Dành cho Admin) */
export const getBlockedClientsList = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ blockedClients: BlockedClient[] }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await assertChatAdmin(supabaseAdmin);

    const { data: rows } = await supabaseAdmin
      .from("game_signals")
      .select("*")
      .eq("game_code", BLOCKED_PREFIX)
      .order("created_at", { ascending: false });

    if (!rows) return { blockedClients: [] };

    const activeMap = new Map<string, BlockedClient>();
    for (const r of rows) {
      try {
        const item = JSON.parse(r.message) as BlockedClient;
        if (!activeMap.has(item.target_id)) {
          activeMap.set(item.target_id, item);
        }
      } catch {
        // ignore
      }
    }

    const result = Array.from(activeMap.values()).filter((c) => c.is_active);
    return { blockedClients: result };
  },
);

/** Kiểm tra xem Client (User hoặc Thiết bị) có bị chặn truy cập website không */
export const checkClientAccess = createServerFn({ method: "POST" })
  .validator((data) =>
    z
      .object({
        userId: z.string().optional().nullable(),
        guestId: z.string().optional().nullable(),
        deviceFingerprint: z.string().optional().nullable(),
        senderName: z.string().optional().nullable(),
      })
      .parse(data),
  )
  .handler(
    async ({ data }): Promise<{ isBlocked: boolean; reason?: string; blockedAt?: string }> => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const caller = await getChatCaller(supabaseAdmin);
      const clientIp = await getClientIp();
      const blocked = await checkIsBlockedInternal(supabaseAdmin, {
        ...data,
        userId: caller.userId,
        clientIp,
      });
      return blocked ?? { isBlocked: false };
    },
  );

/** Admin Xóa cuộc trò chuyện */
export const deleteSupportConversation = createServerFn({ method: "POST" })
  .validator((data) => z.object({ conversationId: z.string().uuid() }).parse(data))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await assertChatAdmin(supabaseAdmin);
    const { conversationId } = data;
    const { removeConversationImages } = await import("./chat.images.server");
    await removeConversationImages(supabaseAdmin, conversationId);

    const { error: deleteError } = await supabaseAdmin
      .from("game_signals")
      .delete()
      .eq("game_code", `${MSG_PREFIX}${conversationId}`);
    if (deleteError) throw new Error("Không xóa được tin nhắn của phòng chat.");

    const { data: convRows } = await supabaseAdmin
      .from("game_signals")
      .select("id, message")
      .ilike("game_code", `${CHAT_PREFIX}%`);

    if (convRows) {
      for (const r of convRows) {
        try {
          const c = JSON.parse(r.message) as ChatConversation;
          if (c.id === conversationId) {
            await supabaseAdmin.from("game_signals").delete().eq("id", r.id);
            break;
          }
        } catch {
          // ignore
        }
      }
    }

    return { success: true };
  });
