-- Migration: Autoskip Schema (Keys, Clan Verifications, Bot Settings, Scheduled Quests)

-- 1. Bảng autoskip_keys (Quản lý Active Key)
CREATE TABLE IF NOT EXISTS public.autoskip_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key_code text NOT NULL UNIQUE,
  duration text NOT NULL DEFAULT '1 tháng',
  is_used boolean NOT NULL DEFAULT false,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  activated_at timestamptz,
  expires_at timestamptz,
  original_activated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS autoskip_keys_user_id_idx ON public.autoskip_keys (user_id);
CREATE INDEX IF NOT EXISTS autoskip_keys_key_code_idx ON public.autoskip_keys (key_code);

GRANT SELECT, UPDATE ON public.autoskip_keys TO authenticated;
GRANT ALL ON public.autoskip_keys TO service_role;

ALTER TABLE public.autoskip_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read own active key" ON public.autoskip_keys;
CREATE POLICY "Users can read own active key"
  ON public.autoskip_keys FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- 2. Bảng clan_verifications (Xác thực Bot & Clan Leader)
CREATE TABLE IF NOT EXISTS public.clan_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  clan_id text NOT NULL,
  clan_name text,
  leader_id text,
  leader_name text,
  api_key text,
  verified boolean NOT NULL DEFAULT false,
  verified_at timestamptz,
  verification_code text,
  verification_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, clan_id)
);

CREATE INDEX IF NOT EXISTS clan_verifications_user_id_idx ON public.clan_verifications (user_id);
CREATE INDEX IF NOT EXISTS clan_verifications_clan_id_idx ON public.clan_verifications (clan_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.clan_verifications TO authenticated;
GRANT ALL ON public.clan_verifications TO service_role;

ALTER TABLE public.clan_verifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can manage their clan verifications" ON public.clan_verifications;
CREATE POLICY "Users can manage their clan verifications"
  ON public.clan_verifications FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 3. Bảng clan_bot_settings (Cấu hình tự động & Luật Clan)
CREATE TABLE IF NOT EXISTS public.clan_bot_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clan_id text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  auto_skip boolean NOT NULL DEFAULT false,
  auto_flair boolean NOT NULL DEFAULT false,
  allow_debt boolean NOT NULL DEFAULT false,
  debt_config jsonb NOT NULL DEFAULT '{"gold": {"enabled": false, "max": 0}, "gem": {"enabled": false, "max": 0}}'::jsonb,
  vip_config jsonb NOT NULL DEFAULT '{"enabled": false, "players": []}'::jsonb,
  vote_config jsonb NOT NULL DEFAULT '{"time": {"day": 0, "hour": 0, "minute": 0}, "minGold": 0, "minGem": 0, "shuffleOnFail": false}'::jsonb,
  price_config jsonb NOT NULL DEFAULT '{"enabled": false, "gold": 0, "gem": 0, "xpSettings": {"enabled": false, "reqXp": 0, "goldPenalty": 0, "perXpRate": 0, "maxPenalty": 0}}'::jsonb,
  top_xp_reward jsonb NOT NULL DEFAULT '{"enabled": false, "top1": 0, "top2": 0, "top3": 0}'::jsonb,
  notification_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  command_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS clan_bot_settings_clan_id_idx ON public.clan_bot_settings (clan_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.clan_bot_settings TO authenticated;
GRANT ALL ON public.clan_bot_settings TO service_role;

ALTER TABLE public.clan_bot_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can access settings of their verified clan" ON public.clan_bot_settings;
CREATE POLICY "Users can access settings of their verified clan"
  ON public.clan_bot_settings FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 4. Bảng clan_scheduled_quests (Lên lịch mở Quest)
CREATE TABLE IF NOT EXISTS public.clan_scheduled_quests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clan_id text NOT NULL,
  quest_id text NOT NULL,
  quest_number integer,
  scheduled_time timestamptz,
  auto_add_new_voters boolean NOT NULL DEFAULT false,
  players jsonb NOT NULL DEFAULT '[]'::jsonb,
  claimed boolean NOT NULL DEFAULT false,
  claimed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (clan_id, quest_id)
);

CREATE INDEX IF NOT EXISTS clan_scheduled_quests_clan_id_idx ON public.clan_scheduled_quests (clan_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.clan_scheduled_quests TO authenticated;
GRANT ALL ON public.clan_scheduled_quests TO service_role;

ALTER TABLE public.clan_scheduled_quests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can manage scheduled quests of their verified clan" ON public.clan_scheduled_quests;
CREATE POLICY "Users can manage scheduled quests of their verified clan"
  ON public.clan_scheduled_quests FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.clan_verifications cv
      WHERE cv.clan_id = clan_scheduled_quests.clan_id
      AND cv.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.clan_verifications cv
      WHERE cv.clan_id = clan_scheduled_quests.clan_id
      AND cv.user_id = auth.uid()
    )
  );
