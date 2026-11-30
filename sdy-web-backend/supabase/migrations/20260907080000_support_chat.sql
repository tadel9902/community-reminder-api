-- Migration: support_conversations và support_messages
CREATE TABLE IF NOT EXISTS public.support_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  guest_id text,
  sender_name text NOT NULL,
  last_message text,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  has_unread_admin boolean NOT NULL DEFAULT false,
  has_unread_user boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_conversations_user ON public.support_conversations(user_id);
CREATE INDEX IF NOT EXISTS idx_conversations_guest ON public.support_conversations(guest_id);
CREATE INDEX IF NOT EXISTS idx_conversations_last_msg ON public.support_conversations(last_message_at DESC);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'chat_msg_type') THEN
    CREATE TYPE public.chat_msg_type AS ENUM ('text', 'delete_request', 'system');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'request_status') THEN
    CREATE TYPE public.request_status AS ENUM ('pending', 'approved', 'rejected');
  END IF;
END$$;

CREATE TABLE IF NOT EXISTS public.support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.support_conversations(id) ON DELETE CASCADE,
  sender_role text NOT NULL, -- 'user', 'guest', 'admin', 'system'
  sender_name text NOT NULL,
  content text NOT NULL,
  msg_type public.chat_msg_type NOT NULL DEFAULT 'text',
  request_player_id text,
  request_player_name text,
  request_old_username text,
  request_reason text,
  request_status public.request_status,
  reject_reason text,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation ON public.support_messages(conversation_id, created_at ASC);

GRANT ALL ON public.support_conversations TO anon, authenticated, service_role;
GRANT ALL ON public.support_messages TO anon, authenticated, service_role;

ALTER TABLE public.support_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public access conversations" ON public.support_conversations;
CREATE POLICY "Public access conversations" ON public.support_conversations FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Public access messages" ON public.support_messages;
CREATE POLICY "Public access messages" ON public.support_messages FOR ALL USING (true) WITH CHECK (true);

-- Bật Realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.support_conversations;
ALTER PUBLICATION supabase_realtime ADD TABLE public.support_messages;
