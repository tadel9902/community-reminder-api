-- Migration: Clan Quest State (Lưu trữ trạng thái vòng đời Quest theo thời gian thực)
CREATE TABLE IF NOT EXISTS public.clan_quest_state (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clan_id text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'VOTING' CHECK (status IN ('VOTING', 'PROCESSING', 'RUNNING', 'WAITING')),
  phase_start_time timestamptz NOT NULL DEFAULT now(),
  processed_quest_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  active_quest jsonb NOT NULL DEFAULT '{"id": null, "stt": null, "type": null, "status": "WAITING", "participants": []}'::jsonb,
  last_tick_at timestamptz DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS clan_quest_state_clan_id_idx ON public.clan_quest_state (clan_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.clan_quest_state TO authenticated;
GRANT ALL ON public.clan_quest_state TO service_role;

ALTER TABLE public.clan_quest_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can read quest state" ON public.clan_quest_state;
CREATE POLICY "Authenticated users can read quest state"
  ON public.clan_quest_state FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Service role has full access to quest state" ON public.clan_quest_state;
CREATE POLICY "Service role has full access to quest state"
  ON public.clan_quest_state FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);
