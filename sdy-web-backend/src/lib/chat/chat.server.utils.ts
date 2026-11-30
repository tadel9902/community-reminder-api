import type { SupabaseAdmin, BlockedClient, ChatConversation, ChatMessage } from "./chat.types";
import { BLOCKED_PREFIX, MSG_PREFIX, CHAT_PREFIX } from "./chat.types";

/** Lấy IP thực của client từ HTTP request headers */
export async function getClientIp(): Promise<string | null> {
  try {
    const { getRequest } = await import("@tanstack/react-start/server");
    const req = getRequest();
    if (req?.headers) {
      const cfIp = req.headers.get("cf-connecting-ip");
      if (cfIp) return cfIp.trim();
      const xff = req.headers.get("x-forwarded-for");
      if (xff) return xff.split(",")[0]?.trim() || null;
      const realIp = req.headers.get("x-real-ip");
      if (realIp) return realIp.trim();
    }
  } catch {
    // ignore
  }
  return null;
}

/** Kiểm tra nội bộ xem người dùng / thiết bị có bị Admin chặn hay không */
export async function checkIsBlockedInternal(
  supabaseAdmin: SupabaseAdmin,
  params: {
    userId?: string | null | undefined;
    deviceFingerprint?: string | null | undefined;
    guestId?: string | null | undefined;
    senderName?: string | null | undefined;
    clientIp?: string | null | undefined;
  },
): Promise<{ isBlocked: boolean; reason?: string; blockedAt?: string } | null> {
  // BẢO VỆ TUYỆT ĐỐI: NẾU LÀ TÀI KHOẢN ADMIN THÌ MIỄN NHIỄM 100%, KHÔNG BAO GIỜ BỊ CHẶN
  if (params.userId) {
    const { data: roleRows } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", params.userId);
    if (roleRows?.some((r: { role: string }) => r.role === "admin")) {
      return null;
    }
  }

  const { data: rows } = await supabaseAdmin
    .from("game_signals")
    .select("*")
    .eq("game_code", BLOCKED_PREFIX)
    .order("created_at", { ascending: false });

  if (!rows || rows.length === 0) return null;

  for (const r of rows) {
    try {
      const item = JSON.parse(r.message) as BlockedClient;
      if (!item.is_active) continue;

      const normTargetName = item.target_name.trim().toLowerCase();
      const normSenderName = params.senderName?.trim().toLowerCase();

      if (params.userId && (item.user_id === params.userId || item.target_id === params.userId)) {
        return { isBlocked: true, reason: item.reason, blockedAt: item.created_at };
      }

      if (
        params.deviceFingerprint &&
        (item.device_fingerprint === params.deviceFingerprint ||
          item.target_id === params.deviceFingerprint)
      ) {
        return { isBlocked: true, reason: item.reason, blockedAt: item.created_at };
      }

      if (
        params.guestId &&
        (item.guest_id === params.guestId || item.target_id === params.guestId)
      ) {
        return { isBlocked: true, reason: item.reason, blockedAt: item.created_at };
      }

      if (
        params.clientIp &&
        (item.ip_address === params.clientIp || item.target_id === params.clientIp)
      ) {
        return { isBlocked: true, reason: item.reason, blockedAt: item.created_at };
      }

      if (
        normSenderName &&
        (normTargetName === normSenderName || item.target_id.toLowerCase() === normSenderName)
      ) {
        return { isBlocked: true, reason: item.reason, blockedAt: item.created_at };
      }
    } catch {
      // skip
    }
  }

  return null;
}

/** Cập nhật last_message lên phòng chat (dùng chung cho sendMessage & submitDeleteRequest) */
export async function updateConversationLastMessage(
  supabaseAdmin: SupabaseAdmin,
  conversationId: string,
  content: string,
  senderRole: ChatMessage["sender_role"],
): Promise<void> {
  const { data: convRows } = await supabaseAdmin
    .from("game_signals")
    .select("*")
    .ilike("game_code", `${CHAT_PREFIX}%`);

  if (convRows) {
    for (const r of convRows) {
      try {
        const c = JSON.parse(r.message) as ChatConversation;
        if (c.id === conversationId) {
          c.last_message = content;
          c.last_message_at = new Date().toISOString();
          if (senderRole === "admin") {
            c.unread_user_count = (c.unread_user_count ?? 0) + 1;
            c.has_unread_user = true;
          } else if (senderRole !== "system") {
            c.unread_admin_count = (c.unread_admin_count ?? 0) + 1;
            c.has_unread_admin = true;
          }
          await supabaseAdmin
            .from("game_signals")
            .update({ message: JSON.stringify(c) })
            .eq("id", r.id);
          break;
        }
      } catch {
        // skip
      }
    }
  }
}

export async function resolveAuthenticatedUsername(
  supabaseAdmin: SupabaseAdmin,
  userId: string | null,
  fallback: string,
): Promise<string> {
  if (!userId) return fallback;
  const { data } = await supabaseAdmin
    .from("profiles")
    .select("username")
    .eq("id", userId)
    .maybeSingle();
  return data?.username?.trim() || fallback;
}

/** Kiểm tra xem có request pending trùng chủ thể hay không */
export async function findPendingRequest(
  supabaseAdmin: SupabaseAdmin,
  userId?: string | null,
  deviceFingerprint?: string | null,
): Promise<ChatMessage | null> {
  const { data: msgRows } = await supabaseAdmin
    .from("game_signals")
    .select("message")
    .ilike("game_code", `${MSG_PREFIX}%`)
    .order("created_at", { ascending: false })
    .limit(100);

  if (msgRows) {
    for (const r of msgRows) {
      try {
        const m = JSON.parse(r.message) as ChatMessage;
        if (m.msg_type === "delete_request" && m.request_status === "pending") {
          const matchesUser = userId && m.sender_user_id === userId;
          const matchesFp = deviceFingerprint && m.device_fingerprint === deviceFingerprint;
          if (matchesUser || matchesFp) {
            return m;
          }
        }
      } catch {
        // ignore
      }
    }
  }

  return null;
}
