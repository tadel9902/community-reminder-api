ALTER TABLE public.clan_quest_state
  ADD COLUMN IF NOT EXISTS vote_timer_consumed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS vote_timer_key text;