CREATE TABLE public.search_rate_limits (
  bucket_key text NOT NULL,
  window_start timestamptz NOT NULL,
  credits integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (bucket_key, window_start)
);
CREATE INDEX search_rate_limits_expiry_idx ON public.search_rate_limits (expires_at);
ALTER TABLE public.search_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.search_rate_limits FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.search_rate_limits TO service_role;

CREATE TABLE public.search_abuse_subjects (
  subject_key text PRIMARY KEY,
  ip_address text NOT NULL,
  user_id uuid,
  denied_count integer NOT NULL DEFAULT 0,
  first_denied_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  blocked_until timestamptz
);
CREATE TABLE public.search_abuse_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  event_type text NOT NULL,
  evidence jsonb NOT NULL
);
CREATE INDEX search_abuse_events_subject_idx ON public.search_abuse_events(subject_key, created_at DESC);
ALTER TABLE public.search_abuse_subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.search_abuse_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.search_abuse_subjects, public.search_abuse_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.search_abuse_subjects, public.search_abuse_events TO service_role;

-- Shared by every server instance and every search endpoint. Each upsert locks
-- its counter so parallel requests cannot exceed a quota by racing reads.
CREATE FUNCTION public.consume_search_budget(
  p_ip_key text, p_user_key text, p_weight integer, p_user_id uuid, p_evidence jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now timestamptz := now();
  v_scope record;
  v_window record;
  v_count integer;
  v_allowed boolean := true;
  v_retry integer := 0;
  v_subject_key text;
  v_blocked_until timestamptz;
  v_denials integer;
  v_limits jsonb := '[]'::jsonb;
BEGIN
  IF p_ip_key !~ '^[a-f0-9]{64}$'
    OR (p_user_key IS NOT NULL AND p_user_key !~ '^[a-f0-9]{64}$')
    OR p_ip_key IS NULL OR p_weight IS NULL OR p_weight NOT BETWEEN 1 AND 5 THEN
    RAISE EXCEPTION 'Invalid search budget parameters';
  END IF;
  v_subject_key := CASE WHEN p_user_key IS NULL THEN 'guest:' || p_ip_key ELSE 'user:' || p_user_key END;
  SELECT blocked_until INTO v_blocked_until FROM public.search_abuse_subjects
    WHERE subject_key = v_subject_key FOR UPDATE;
  IF v_blocked_until > v_now THEN
    RETURN jsonb_build_object('allowed', false, 'blocked', true,
      'retryAfter', ceil(extract(epoch FROM v_blocked_until - v_now))::integer);
  END IF;
  FOR v_scope IN
    SELECT * FROM (VALUES
      ('ip:' || p_ip_key, 120, 2000),
      (CASE WHEN p_user_key IS NULL THEN 'guest:' || p_ip_key ELSE 'user:' || p_user_key END,
        CASE WHEN p_user_key IS NULL THEN 40 ELSE 80 END,
        CASE WHEN p_user_key IS NULL THEN 200 ELSE 600 END)
    ) AS scopes(key, minute_limit, day_limit) ORDER BY key
  LOOP
    FOR v_window IN
      SELECT * FROM (VALUES
        (date_trunc('minute', v_now), interval '1 minute', v_scope.minute_limit),
        (date_trunc('day', v_now AT TIME ZONE 'UTC') AT TIME ZONE 'UTC', interval '1 day', v_scope.day_limit)
      ) AS windows(start_at, duration, credit_limit) ORDER BY start_at, duration
    LOOP
      INSERT INTO public.search_rate_limits (bucket_key, window_start, credits, expires_at)
      VALUES (v_scope.key || ':' || v_window.duration::text, v_window.start_at,
        p_weight, v_window.start_at + v_window.duration)
      ON CONFLICT (bucket_key, window_start) DO UPDATE
        SET credits = LEAST(search_rate_limits.credits + p_weight, v_window.credit_limit + 5)
      RETURNING credits INTO v_count;
      IF v_count > v_window.credit_limit THEN
        v_allowed := false;
        v_retry := GREATEST(v_retry,
          ceil(extract(epoch FROM v_window.start_at + v_window.duration - v_now))::integer);
        v_limits := v_limits || jsonb_build_object('scope', split_part(v_scope.key, ':', 1),
          'windowSeconds', extract(epoch FROM v_window.duration)::integer,
          'credits', v_count, 'limit', v_window.credit_limit);
      END IF;
    END LOOP;
  END LOOP;
  IF NOT v_allowed THEN
    INSERT INTO public.search_abuse_subjects(subject_key, ip_address, user_id)
    VALUES (v_subject_key, left(COALESCE(p_evidence->>'ip', 'unknown'), 64), p_user_id)
    ON CONFLICT (subject_key) DO NOTHING;
    UPDATE public.search_abuse_subjects SET
      denied_count = CASE WHEN first_denied_at < v_now - interval '1 minute' THEN 1 ELSE denied_count + 1 END,
      first_denied_at = CASE WHEN first_denied_at < v_now - interval '1 minute' THEN v_now ELSE first_denied_at END,
      last_seen_at = v_now,
      ip_address = left(COALESCE(p_evidence->>'ip', 'unknown'), 64)
    WHERE subject_key = v_subject_key RETURNING denied_count INTO v_denials;
    -- A quota alone is not proof of scraping. Escalate only after repeated
    -- requests despite quota denials: eight denials within one minute.
    IF v_denials >= 8 THEN
      v_blocked_until := v_now + interval '30 minutes';
      UPDATE public.search_abuse_subjects SET blocked_until = v_blocked_until WHERE subject_key = v_subject_key;
      v_retry := 1800;
    END IF;
    INSERT INTO public.search_abuse_events(subject_key, event_type, evidence)
    VALUES (v_subject_key, CASE WHEN v_denials >= 8 THEN 'auto_block' ELSE 'quota_denied' END,
      jsonb_build_object('request', p_evidence, 'limits', v_limits, 'denialsInMinute', v_denials,
        'blockedUntil', v_blocked_until));
  END IF;
  IF random() < 0.01 THEN
    DELETE FROM public.search_rate_limits WHERE expires_at < v_now - interval '1 day';
    DELETE FROM public.search_abuse_events WHERE created_at < v_now - interval '30 days';
    DELETE FROM public.search_abuse_subjects WHERE last_seen_at < v_now - interval '30 days'
      AND (blocked_until IS NULL OR blocked_until < v_now);
  END IF;
  RETURN jsonb_build_object('allowed', v_allowed, 'blocked', COALESCE(v_blocked_until > v_now, false),
    'retryAfter', GREATEST(1, v_retry));
END;
$$;
REVOKE ALL ON FUNCTION public.consume_search_budget(text, text, integer, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_search_budget(text, text, integer, uuid, jsonb) TO service_role;

CREATE FUNCTION public.get_search_abuse_report(p_subject_key text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'subjects', COALESCE((SELECT jsonb_agg(to_jsonb(s)) FROM (
      SELECT * FROM public.search_abuse_subjects WHERE last_seen_at >= now() - interval '30 days'
      ORDER BY last_seen_at DESC LIMIT 50
    ) s), '[]'::jsonb),
    'events', COALESCE((SELECT jsonb_agg(to_jsonb(e)) FROM (
      SELECT * FROM public.search_abuse_events
      WHERE created_at >= now() - interval '30 days' AND (p_subject_key IS NULL OR subject_key = p_subject_key)
      ORDER BY created_at DESC LIMIT 100
    ) e), '[]'::jsonb)
  );
$$;
CREATE FUNCTION public.set_search_abuse_block(p_subject_key text, p_minutes integer, p_reason text, p_admin_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_minutes NOT BETWEEN 0 AND 1440 OR length(trim(p_reason)) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'Invalid block parameters';
  END IF;
  UPDATE public.search_abuse_subjects SET blocked_until = CASE WHEN p_minutes = 0 THEN NULL
    ELSE now() + make_interval(mins => p_minutes) END,
    denied_count = 0, first_denied_at = now(), last_seen_at = now()
    WHERE subject_key = p_subject_key;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO public.search_abuse_events(subject_key, event_type, evidence)
  VALUES (p_subject_key, CASE WHEN p_minutes = 0 THEN 'admin_unblock' ELSE 'admin_block' END,
    jsonb_build_object('adminId', p_admin_id, 'reason', p_reason, 'minutes', p_minutes));
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.get_search_abuse_report(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_search_abuse_block(text, integer, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_search_abuse_report(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_search_abuse_block(text, integer, text, uuid) TO service_role;

-- Search data is accessible only through the budgeted server functions.
REVOKE ALL ON public.players, public.player_names FROM anon, authenticated;
