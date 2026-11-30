ALTER TABLE public.search_abuse_subjects
  ADD COLUMN review_action text CHECK (review_action IN ('approved', 'dismissed')),
  ADD COLUMN reviewed_at timestamptz,
  ADD COLUMN reviewed_by uuid;

-- New incidents and block changes reopen the review without deleting its audit trail.
CREATE FUNCTION public.reopen_search_abuse_review()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.event_type IN ('quota_denied', 'auto_block', 'admin_block', 'admin_unblock') THEN
    UPDATE public.search_abuse_subjects
    SET review_action = NULL, reviewed_at = NULL, reviewed_by = NULL
    WHERE subject_key = NEW.subject_key;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.reopen_search_abuse_review() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER reopen_search_abuse_review
AFTER INSERT ON public.search_abuse_events
FOR EACH ROW EXECUTE FUNCTION public.reopen_search_abuse_review();

CREATE FUNCTION public.review_search_abuse(
  p_subject_keys text[], p_action text, p_reason text, p_admin_id uuid, p_all boolean DEFAULT false
)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_subject record;
  v_count integer := 0;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('approved', 'dismissed')
    OR p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 500
    OR p_admin_id IS NULL OR p_all IS NULL
    OR (p_all AND p_action <> 'dismissed')
    OR (NOT p_all AND (p_subject_keys IS NULL OR cardinality(p_subject_keys) NOT BETWEEN 1 AND 50))
    OR EXISTS (SELECT 1 FROM unnest(p_subject_keys) k WHERE k IS NULL OR k !~ '^(guest|user):[a-f0-9]{64}$') THEN
    RAISE EXCEPTION 'Invalid review parameters';
  END IF;

  FOR v_subject IN
    SELECT subject_key FROM public.search_abuse_subjects
    WHERE (NOT p_all AND subject_key = ANY(p_subject_keys))
      OR (p_all AND review_action IS NULL AND last_seen_at >= now() - interval '30 days')
    ORDER BY subject_key FOR UPDATE
  LOOP
    UPDATE public.search_abuse_subjects
    SET review_action = p_action, reviewed_at = now(), reviewed_by = p_admin_id,
      blocked_until = CASE WHEN p_action = 'approved' THEN NULL ELSE blocked_until END,
      denied_count = CASE WHEN p_action = 'approved' THEN 0 ELSE denied_count END,
      first_denied_at = CASE WHEN p_action = 'approved' THEN now() ELSE first_denied_at END
    WHERE subject_key = v_subject.subject_key;

    INSERT INTO public.search_abuse_events(subject_key, event_type, evidence)
    VALUES (v_subject.subject_key,
      CASE WHEN p_action = 'approved' THEN 'admin_approve' ELSE 'admin_dismiss' END,
      jsonb_build_object('adminId', p_admin_id, 'reason', trim(p_reason), 'allPending', p_all));
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.review_search_abuse(text[], text, text, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_search_abuse(text[], text, text, uuid, boolean) TO service_role;
