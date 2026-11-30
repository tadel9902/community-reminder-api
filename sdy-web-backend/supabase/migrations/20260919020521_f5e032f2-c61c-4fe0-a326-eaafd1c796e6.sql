-- 1. Hàng đợi trừ tiền bù khi ghi flair thất bại
CREATE TABLE public.flair_charge_retries (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  clan_id text NOT NULL,
  player_id text NOT NULL,
  player_name text NOT NULL DEFAULT '',
  gold integer NOT NULL DEFAULT 0,
  gem integer NOT NULL DEFAULT 0,
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  resolved boolean NOT NULL DEFAULT false,
  resolved_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX flair_charge_retries_pending_idx
  ON public.flair_charge_retries (clan_id, resolved, created_at);

GRANT SELECT ON public.flair_charge_retries TO authenticated;
GRANT ALL ON public.flair_charge_retries TO service_role;

ALTER TABLE public.flair_charge_retries ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role manages flair charge retries"
  ON public.flair_charge_retries FOR ALL TO service_role
  USING (true) WITH CHECK (true);

CREATE POLICY "Users read flair charge retries of their verified clan"
  ON public.flair_charge_retries FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.clan_verifications cv
    WHERE cv.clan_id = flair_charge_retries.clan_id AND cv.user_id = auth.uid()
  ));

CREATE TRIGGER flair_charge_retries_set_updated_at
  BEFORE UPDATE ON public.flair_charge_retries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. Lịch sử nhịp chạy tự động
CREATE TABLE public.autoskip_tick_logs (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  ran_at timestamp with time zone NOT NULL DEFAULT now(),
  total_clans integer NOT NULL DEFAULT 0,
  error_count integer NOT NULL DEFAULT 0,
  duration_ms integer NOT NULL DEFAULT 0,
  results jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX autoskip_tick_logs_ran_at_idx ON public.autoskip_tick_logs (ran_at DESC);

GRANT SELECT ON public.autoskip_tick_logs TO authenticated;
GRANT ALL ON public.autoskip_tick_logs TO service_role;

ALTER TABLE public.autoskip_tick_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role manages tick logs"
  ON public.autoskip_tick_logs FOR ALL TO service_role
  USING (true) WITH CHECK (true);

CREATE POLICY "Authenticated users read tick logs"
  ON public.autoskip_tick_logs FOR SELECT TO authenticated
  USING (true);

-- 3. Bật realtime cho trạng thái quest và lịch hẹn
ALTER TABLE public.clan_quest_state REPLICA IDENTITY FULL;
ALTER TABLE public.clan_scheduled_quests REPLICA IDENTITY FULL;

DO $$
BEGIN
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.clan_quest_state;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.clan_scheduled_quests;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;