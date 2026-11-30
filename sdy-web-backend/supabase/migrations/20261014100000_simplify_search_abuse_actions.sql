ALTER TABLE public.search_abuse_subjects ADD COLUMN deleted_at timestamptz;

CREATE OR REPLACE FUNCTION public.reopen_search_abuse_review()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.event_type IN ('quota_denied', 'auto_block', 'admin_block', 'admin_unblock') THEN
    UPDATE public.search_abuse_subjects
    SET review_action = NULL, reviewed_at = NULL, reviewed_by = NULL, deleted_at = NULL
    WHERE subject_key = NEW.subject_key;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_search_abuse_block(p_subject_key text, p_minutes integer, p_reason text, p_admin_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_minutes IS NULL OR p_minutes NOT BETWEEN 0 AND 1440
    OR length(COALESCE(trim(p_reason), '')) > 500 OR p_admin_id IS NULL THEN
    RAISE EXCEPTION 'Invalid block parameters';
  END IF;
  UPDATE public.search_abuse_subjects SET blocked_until = CASE WHEN p_minutes = 0 THEN NULL
    ELSE now() + make_interval(mins => p_minutes) END,
    denied_count = 0, first_denied_at = now(), last_seen_at = now()
    WHERE subject_key = p_subject_key AND deleted_at IS NULL;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO public.search_abuse_events(subject_key, event_type, evidence)
  VALUES (p_subject_key, CASE WHEN p_minutes = 0 THEN 'admin_unblock' ELSE 'admin_block' END,
    jsonb_build_object('adminId', p_admin_id, 'reason', NULLIF(trim(p_reason), ''), 'minutes', p_minutes));
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_search_abuse_report(p_subject_key text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'subjects', COALESCE((SELECT jsonb_agg(to_jsonb(s)) FROM (
      SELECT * FROM public.search_abuse_subjects
      WHERE deleted_at IS NULL AND last_seen_at >= now() - interval '30 days'
      ORDER BY last_seen_at DESC LIMIT 50
    ) s), '[]'::jsonb),
    'events', COALESCE((SELECT jsonb_agg(to_jsonb(e)) FROM (
      SELECT e.* FROM public.search_abuse_events e
      JOIN public.search_abuse_subjects s ON s.subject_key = e.subject_key AND s.deleted_at IS NULL
      WHERE e.created_at >= now() - interval '30 days' AND (p_subject_key IS NULL OR e.subject_key = p_subject_key)
      ORDER BY e.created_at DESC LIMIT 100
    ) e), '[]'::jsonb)
  );
$$;
CREATE OR REPLACE FUNCTION public.review_search_abuse(
  p_subject_keys text[], p_action text, p_reason text, p_admin_id uuid, p_all boolean DEFAULT false
)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_subject record;
  v_count integer := 0;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('approved', 'dismissed', 'deleted')
    OR length(COALESCE(trim(p_reason), '')) > 500
    OR p_admin_id IS NULL OR p_all IS NULL
    OR (p_all AND p_action <> 'dismissed')
    OR (NOT p_all AND (p_subject_keys IS NULL OR cardinality(p_subject_keys) NOT BETWEEN 1 AND 50))
    OR EXISTS (SELECT 1 FROM unnest(p_subject_keys) k WHERE k IS NULL OR k !~ '^(guest|user):[a-f0-9]{64}$') THEN
    RAISE EXCEPTION 'Invalid review parameters';
  END IF;

  FOR v_subject IN
    SELECT subject_key FROM public.search_abuse_subjects
    WHERE deleted_at IS NULL AND ((NOT p_all AND subject_key = ANY(p_subject_keys) AND review_action IS DISTINCT FROM p_action)
      OR (p_all AND review_action IS NULL AND last_seen_at >= now() - interval '30 days'))
    ORDER BY subject_key FOR UPDATE
  LOOP
    UPDATE public.search_abuse_subjects
    SET review_action = CASE WHEN p_action = 'deleted' THEN review_action ELSE p_action END,
      deleted_at = CASE WHEN p_action = 'deleted' THEN now() ELSE NULL END,
      reviewed_at = now(), reviewed_by = p_admin_id,
      blocked_until = CASE WHEN p_action = 'approved' THEN NULL ELSE blocked_until END,
      denied_count = CASE WHEN p_action = 'approved' THEN 0 ELSE denied_count END,
      first_denied_at = CASE WHEN p_action = 'approved' THEN now() ELSE first_denied_at END
    WHERE subject_key = v_subject.subject_key;

    INSERT INTO public.search_abuse_events(subject_key, event_type, evidence)
    VALUES (v_subject.subject_key,
      CASE p_action WHEN 'approved' THEN 'admin_approve' WHEN 'dismissed' THEN 'admin_dismiss' ELSE 'admin_delete' END,
      jsonb_build_object('adminId', p_admin_id, 'reason', NULLIF(trim(p_reason), ''), 'allPending', p_all));
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.review_search_abuse(text[], text, text, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_search_abuse(text[], text, text, uuid, boolean) TO service_role;
