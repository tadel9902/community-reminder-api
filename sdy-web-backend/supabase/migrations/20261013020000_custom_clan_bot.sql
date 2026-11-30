CREATE TABLE public.custom_clan_bot_config (
  product text PRIMARY KEY CHECK (product = 'xxxibgdrgn'),
  clan_id uuid NOT NULL,
  clan_name text NOT NULL,
  encrypted_key text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  revision integer NOT NULL CHECK (revision > 0),
  updated_by uuid NOT NULL REFERENCES auth.users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.custom_clan_bot_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.custom_clan_bot_config FROM anon, authenticated;
GRANT ALL ON public.custom_clan_bot_config TO service_role;

CREATE TABLE public.custom_clan_bot_quota (
  bucket text PRIMARY KEY,
  window_start timestamptz NOT NULL,
  requests integer NOT NULL
);
ALTER TABLE public.custom_clan_bot_quota ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.custom_clan_bot_quota FROM anon, authenticated;
GRANT ALL ON public.custom_clan_bot_quota TO service_role;

CREATE FUNCTION public.consume_custom_clan_bot_quota(bucket_key text, bucket_limit integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE counted integer;
BEGIN
  IF bucket_limit NOT IN (30, 120) OR length(bucket_key) > 160 THEN
    RAISE EXCEPTION 'Invalid quota input';
  END IF;
  INSERT INTO public.custom_clan_bot_quota AS q (bucket, window_start, requests)
  VALUES (bucket_key, date_trunc('minute', clock_timestamp()), 1)
  ON CONFLICT (bucket) DO UPDATE SET
    requests = CASE WHEN q.window_start = date_trunc('minute', clock_timestamp()) THEN q.requests + 1 ELSE 1 END,
    window_start = date_trunc('minute', clock_timestamp())
  RETURNING requests INTO counted;
  DELETE FROM public.custom_clan_bot_quota WHERE window_start < clock_timestamp() - interval '2 minutes';
  RETURN counted <= bucket_limit;
END;
$$;
REVOKE ALL ON FUNCTION public.consume_custom_clan_bot_quota(text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_custom_clan_bot_quota(text, integer) TO service_role;
