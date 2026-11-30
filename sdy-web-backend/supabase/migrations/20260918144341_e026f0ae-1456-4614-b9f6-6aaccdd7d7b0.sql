ALTER TABLE public.clan_quest_state DROP CONSTRAINT IF EXISTS clan_quest_state_status_check;
ALTER TABLE public.clan_quest_state ADD CONSTRAINT clan_quest_state_status_check
  CHECK (status = ANY (ARRAY['VOTING'::text, 'PROCESSING'::text, 'RUNNING'::text, 'RESTING'::text, 'WAITING'::text]));