import { createServerFn } from "@tanstack/react-start";
import { assertChatAdmin } from "./chat.auth.server";
import { CHAT_PREFIX, type ChatConversation } from "./chat.types";

/** Load the inbox without writing conversation metadata during a read. */
export const getAdminSupportConversations = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ conversations: ChatConversation[] }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await assertChatAdmin(supabaseAdmin);
    const [rolesResult, roomsResult] = await Promise.all([
      supabaseAdmin.from("user_roles").select("user_id").eq("role", "admin"),
      supabaseAdmin
        .from("game_signals")
        .select("game_code, message")
        .ilike("game_code", `${CHAT_PREFIX}%`)
        .order("created_at", { ascending: false })
        .limit(100),
    ]);
    if (rolesResult.error || roomsResult.error)
      throw new Error("Không thể tải hộp thư hỗ trợ. Vui lòng thử lại.");
    const adminIds = new Set(rolesResult.data?.map((role) => role.user_id) ?? []);
    const rooms = new Map<string, ChatConversation>();
    for (const row of roomsResult.data ?? []) {
      try {
        const conversation = JSON.parse(row.message) as ChatConversation;
        if (
          !row.game_code ||
          rooms.has(row.game_code) ||
          (conversation.user_id && adminIds.has(conversation.user_id))
        )
          continue;
        rooms.set(row.game_code, conversation);
      } catch {
        // Skip malformed historical records.
      }
    }
    const conversations = [...rooms.values()];
    const memberIds = [
      ...new Set(
        conversations
          .map((conversation) => conversation.user_id)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    if (memberIds.length) {
      const { data: profiles, error } = await supabaseAdmin
        .from("profiles")
        .select("id, username")
        .in("id", memberIds);
      if (error) throw new Error("Không thể tải tên thành viên. Vui lòng thử lại.");
      const names = new Map(profiles?.map((profile) => [profile.id, profile.username]) ?? []);
      for (const conversation of conversations) {
        const username = conversation.user_id ? names.get(conversation.user_id)?.trim() : undefined;
        if (username) conversation.sender_name = username;
      }
    }
    conversations.sort(
      (a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime(),
    );
    return { conversations };
  },
);
