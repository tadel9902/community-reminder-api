ALTER TABLE public.clan_scheduled_quests
  ADD COLUMN IF NOT EXISTS rule_overrides jsonb NOT NULL DEFAULT '{"usePrice":true,"useTopXp":true,"usePenalty":true,"useVip":true}'::jsonb,
  ADD COLUMN IF NOT EXISTS busy_notified_at timestamptz;

CREATE INDEX IF NOT EXISTS clan_scheduled_quests_due_idx
  ON public.clan_scheduled_quests (clan_id, claimed, scheduled_time);