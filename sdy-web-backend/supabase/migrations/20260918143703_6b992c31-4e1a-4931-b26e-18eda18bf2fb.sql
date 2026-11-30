ALTER TABLE public.clan_quest_state
  ADD COLUMN IF NOT EXISTS donate_cursor_at timestamptz,
  ADD COLUMN IF NOT EXISTS welcome_cursor_at timestamptz,
  ADD COLUMN IF NOT EXISTS chat_cursor_at timestamptz,
  ADD COLUMN IF NOT EXISTS locked_at timestamptz;

ALTER TABLE public.clan_scheduled_quests
  ADD COLUMN IF NOT EXISTS notified_busy boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.clan_xp_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clan_id text NOT NULL,
  player_id text NOT NULL,
  username text NOT NULL DEFAULT '',
  xp integer NOT NULL DEFAULT 0,
  xp_week integer NOT NULL DEFAULT 0,
  xp_month integer NOT NULL DEFAULT 0,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (clan_id, player_id)
);

CREATE INDEX IF NOT EXISTS clan_xp_snapshots_clan_idx ON public.clan_xp_snapshots (clan_id);

GRANT SELECT ON public.clan_xp_snapshots TO authenticated;
GRANT ALL ON public.clan_xp_snapshots TO service_role;

ALTER TABLE public.clan_xp_snapshots ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read xp snapshots of their verified clan"
ON public.clan_xp_snapshots
FOR SELECT
TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.clan_verifications cv
  WHERE cv.clan_id = clan_xp_snapshots.clan_id
    AND cv.user_id = auth.uid()
));

CREATE POLICY "Service role manages xp snapshots"
ON public.clan_xp_snapshots
FOR ALL
TO service_role
USING (true)
WITH CHECK (true);