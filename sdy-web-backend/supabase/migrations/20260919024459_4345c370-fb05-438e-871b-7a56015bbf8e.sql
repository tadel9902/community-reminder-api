CREATE TABLE public.clan_bet_logs (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  clan_id text NOT NULL,
  player_id text NOT NULL,
  username text NOT NULL DEFAULT '',
  amount integer NOT NULL DEFAULT 0,
  result text NOT NULL DEFAULT 'lose',
  balance_after integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

GRANT SELECT ON public.clan_bet_logs TO authenticated;
GRANT ALL ON public.clan_bet_logs TO service_role;

ALTER TABLE public.clan_bet_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role manages bet logs"
ON public.clan_bet_logs FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY "Users read bet logs of their verified clan"
ON public.clan_bet_logs FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.clan_verifications cv
  WHERE cv.clan_id = clan_bet_logs.clan_id AND cv.user_id = auth.uid()
));

CREATE INDEX idx_clan_bet_logs_clan_created ON public.clan_bet_logs (clan_id, created_at DESC);