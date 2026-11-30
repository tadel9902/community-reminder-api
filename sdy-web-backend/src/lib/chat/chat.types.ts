import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export type SupabaseAdmin = SupabaseClient<Database>;

export type ChatImage = {
  path: string;
  width: number;
  height: number;
  bytes: number;
  mime: "image/jpeg" | "application/zip";
  kind?: "sticker" | undefined;
  url?: string | undefined;
  expiresAt?: number | undefined;
};

export type ChatReply = {
  id: string;
  sender_name: string;
  content: string;
  has_image: boolean;
};

export type ChatMessage = {
  id: string;
  conversation_id: string;
  game_code: string;
  sender_role: "user" | "guest" | "admin" | "system";
  sender_name: string;
  content: string;
  image?: ChatImage | undefined;
  reply_to?: ChatReply | undefined;
  msg_type: "text" | "delete_request" | "system";
  request_player_id?: string | null | undefined;
  request_player_name?: string | null | undefined;
  request_old_username?: string | null | undefined;
  request_old_usernames?: string[] | null | undefined;
  request_reason?: string | null | undefined;
  request_status?: ("pending" | "approved" | "rejected" | "cancelled" | null) | undefined;
  reject_reason?: string | null | undefined;
  device_fingerprint?: string | null | undefined;
  sender_user_id?: string | null | undefined;
  ip_address?: string | null | undefined;
  resolved_at?: string | null | undefined;
  read_at?: string | null | undefined;
  created_at: string;
};

export type ChatConversation = {
  id: string;
  user_id?: string | null;
  guest_id?: string | null;
  device_fingerprint?: string | null;
  sender_name: string;
  last_message?: string | null;
  last_message_at: string;
  has_unread_admin: boolean;
  has_unread_user: boolean;
  unread_admin_count?: number | undefined;
  unread_user_count?: number | undefined;
  admin_read_at?: string | null | undefined;
  user_read_at?: string | null | undefined;
  created_at: string;
};

export type BlockedClient = {
  id: string;
  target_type: "user" | "fingerprint" | "guest";
  target_id: string;
  target_name: string;
  user_id?: string | null | undefined;
  device_fingerprint?: string | null | undefined;
  guest_id?: string | null | undefined;
  ip_address?: string | null | undefined;
  reason: string;
  blocked_by: string;
  created_at: string;
  is_active: boolean;
};

export type SpamTrackerRecord = {
  cancel_history: string[];
  strike_count: number;
  blocked_until?: string | null;
};

export const CHAT_PREFIX = "CHAT_ROOM:";
export const MSG_PREFIX = "MSG_PAYLOAD:";
export const BLOCKED_PREFIX = "SYSTEM:BLOCKED_CLIENTS";
export const SPAM_PREFIX = "SPAM_TRACKER:";
