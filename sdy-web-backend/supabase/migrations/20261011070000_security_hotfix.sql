-- Cron config contains API keys. No browser role may read it directly.
DROP POLICY IF EXISTS "Anyone can read sync_cron_state" ON public.sync_cron_state;
DROP POLICY IF EXISTS "Admins can read sync_cron_state" ON public.sync_cron_state;
REVOKE ALL ON public.sync_cron_state FROM anon, authenticated;
ALTER TABLE public.sync_cron_state ENABLE ROW LEVEL SECURITY;

-- Only server functions may establish verification or mutate bot configuration.
-- Preserve SELECT for existing owner-scoped RLS queries on logs and snapshots.
REVOKE INSERT, UPDATE, DELETE ON public.clan_verifications FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.clan_bot_settings FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.clan_scheduled_quests FROM anon, authenticated;
