import type { SupabaseAdmin, ChatConversation, ChatMessage } from "./chat.types";
import { CHAT_PREFIX } from "./chat.types";
import { sanitizeChatReply } from "./chat.reply.server";

export type ChatCaller = { userId: string | null; isAdmin: boolean };

/** Xác định người gọi từ phiên đăng nhập (bearer token). Khách vãng lai → userId null. */
export async function getChatCaller(supabaseAdmin: SupabaseAdmin): Promise<ChatCaller> {
  const { getRequest } = await import("@tanstack/react-start/server");
  const header = getRequest()?.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return { userId: null, isAdmin: false };
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data.user) throw new Error("Không thể xác thực phiên đăng nhập. Vui lòng thử lại.");
  const { data: roles, error: roleError } = await supabaseAdmin
    .from("user_roles")
    .select("role")
    .eq("user_id", data.user.id)
    .eq("role", "admin");
  if (roleError) throw new Error("Không thể kiểm tra quyền tài khoản. Vui lòng thử lại.");
  return { userId: data.user.id, isAdmin: Boolean(roles && roles.length > 0) };
}

export async function assertChatAdmin(supabaseAdmin: SupabaseAdmin): Promise<ChatCaller> {
  const caller = await getChatCaller(supabaseAdmin);
  if (!caller.isAdmin) throw new Error("Bạn không có quyền thực hiện thao tác này.");
  return caller;
}

export async function findConversationById(
  supabaseAdmin: SupabaseAdmin,
  conversationId: string,
): Promise<ChatConversation | null> {
  const { data: rows, error } = await supabaseAdmin
    .from("game_signals")
    .select("message")
    .ilike("game_code", `${CHAT_PREFIX}%`)
    .ilike("message", `%${conversationId}%`);
  if (error) throw new Error("Không thể tải phòng chat. Vui lòng thử lại.");
  for (const r of rows ?? []) {
    try {
      const c = JSON.parse(r.message) as ChatConversation;
      if (c.id === conversationId) return c;
    } catch {
      // skip
    }
  }
  return null;
}

/** Chỉ chủ phòng (tài khoản hoặc mã khách) hoặc Admin mới được truy cập phòng chat */
export async function assertConversationAccess(
  supabaseAdmin: SupabaseAdmin,
  conversationId: string,
  caller: ChatCaller,
  guestId: string | null | undefined,
): Promise<ChatConversation> {
  const conv = await findConversationById(supabaseAdmin, conversationId);
  if (!conv) throw new Error("Không tìm thấy cuộc trò chuyện.");
  if (caller.isAdmin) return conv;
  if (conv.user_id) {
    if (caller.userId === conv.user_id) return conv;
  } else if (guestId && conv.guest_id === guestId) {
    return conv;
  }
  throw new Error("Bạn không có quyền truy cập cuộc trò chuyện này.");
}

/** Ẩn IP, vân tay thiết bị và mã tài khoản khỏi tin nhắn trả về cho người không phải Admin */
export function sanitizeMessageForClient(m: ChatMessage, caller: ChatCaller): ChatMessage {
  const { reply_to: rawReply, ...base } = m;
  const reply = sanitizeChatReply(rawReply);
  const message = { ...base, ...(reply ? { reply_to: reply } : {}) };
  if (caller.isAdmin) return message;
  const isAdminMsg = m.sender_role === "admin" || m.sender_role === "system";
  return {
    ...message,
    ip_address: null,
    device_fingerprint: isAdminMsg ? null : (m.device_fingerprint ?? null),
    sender_user_id: isAdminMsg ? null : (m.sender_user_id ?? null),
  };
}
