CREATE OR REPLACE FUNCTION public.consume_search_budget(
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
      ('ip:' || p_ip_key, 600, 10000),
      (CASE WHEN p_user_key IS NULL THEN 'guest:' || p_ip_key ELSE 'user:' || p_user_key END,
        CASE WHEN p_user_key IS NULL THEN 200 ELSE 400 END,
        CASE WHEN p_user_key IS NULL THEN 1000 ELSE 3000 END)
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


