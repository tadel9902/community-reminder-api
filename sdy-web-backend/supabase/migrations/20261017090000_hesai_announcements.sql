-- Isolated HeSai channel. Web announcement state, versions and RPCs are preserved.
CREATE TABLE public.hesai_announcement_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  announcement_id uuid NOT NULL REFERENCES public.system_announcements(id),
  enabled boolean NOT NULL DEFAULT false, draft jsonb, draft_updated_at timestamptz, updated_by uuid,
  version_counter integer NOT NULL DEFAULT 0
);
CREATE TABLE public.hesai_announcement_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), announcement_id uuid NOT NULL REFERENCES public.system_announcements(id),
  version integer NOT NULL, payload jsonb NOT NULL, starts_at timestamptz NOT NULL,
  ends_at timestamptz CHECK(ends_at IS NULL OR ends_at > starts_at),
  published_at timestamptz NOT NULL DEFAULT now(), published_by uuid, cancelled_at timestamptz, legacy_updated_at timestamptz,
  UNIQUE(announcement_id, version)
);
CREATE INDEX hesai_announcement_versions_schedule ON public.hesai_announcement_versions(announcement_id, starts_at DESC) WHERE cancelled_at IS NULL;

ALTER TABLE public.hesai_announcement_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hesai_announcement_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hesai_announcement_state, public.hesai_announcement_versions FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.hesai_announcement_state, public.hesai_announcement_versions TO service_role;
DO $$
DECLARE a uuid;
BEGIN
  INSERT INTO public.system_announcements(title,content,is_active) VALUES('Thông báo HeSai Bot','',false) RETURNING id INTO a;
  INSERT INTO public.hesai_announcement_state(announcement_id,enabled,draft,draft_updated_at)
  VALUES(a,false,jsonb_build_object('title','Thông báo HeSai Bot','document',jsonb_build_object('type','doc','content',jsonb_build_array(jsonb_build_object('type','paragraph'))),'type','info','showDismissButton',true,'action',NULL),now());
END;
$$;
CREATE FUNCTION public.manage_hesai_announcement(p_operation text,p_payload jsonb,p_actor uuid,p_expected timestamptz DEFAULT NULL,p_starts timestamptz DEFAULT NULL,p_ends timestamptz DEFAULT NULL,p_version uuid DEFAULT NULL,p_enabled boolean DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.hesai_announcement_state; next_version integer;
BEGIN
  IF p_actor IS NULL THEN RAISE EXCEPTION 'Missing actor'; END IF;
  SELECT * INTO STRICT s FROM public.hesai_announcement_state WHERE singleton FOR UPDATE;
  IF p_operation IN ('draft','publish') THEN
    IF p_expected IS DISTINCT FROM s.draft_updated_at THEN RAISE EXCEPTION 'Draft changed. Reload before saving.'; END IF;
    IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN RAISE EXCEPTION 'Invalid payload'; END IF;
  END IF;
  IF p_operation = 'draft' THEN
    UPDATE public.hesai_announcement_state SET draft=p_payload,draft_updated_at=clock_timestamp(),updated_by=p_actor WHERE singleton;
  ELSIF p_operation = 'publish' THEN
    IF EXISTS(SELECT 1 FROM public.hesai_announcement_versions WHERE announcement_id=s.announcement_id AND cancelled_at IS NULL AND starts_at>now()) THEN
      RAISE EXCEPTION 'Cancel the pending schedule before publishing.';
    END IF;
    IF p_starts IS NOT NULL AND p_starts <= now() THEN RAISE EXCEPTION 'Scheduled start must be in the future'; END IF;
    IF p_ends IS NOT NULL AND p_ends <= COALESCE(p_starts,now()) THEN RAISE EXCEPTION 'End must follow start'; END IF;
    next_version := s.version_counter + 1;
    INSERT INTO public.hesai_announcement_versions(announcement_id,version,payload,starts_at,ends_at,published_by)
      VALUES(s.announcement_id,next_version,p_payload,COALESCE(p_starts,now()),p_ends,p_actor);
    UPDATE public.hesai_announcement_state SET draft=p_payload,draft_updated_at=clock_timestamp(),version_counter=next_version,updated_by=p_actor WHERE singleton;
  ELSIF p_operation = 'cancel' THEN
    UPDATE public.hesai_announcement_versions SET cancelled_at=now() WHERE id=p_version AND announcement_id=s.announcement_id AND starts_at>now() AND cancelled_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Schedule is no longer cancellable'; END IF;
  ELSIF p_operation = 'toggle' THEN
    IF p_enabled IS NULL THEN RAISE EXCEPTION 'Missing enabled flag'; END IF;
    UPDATE public.hesai_announcement_state SET enabled=p_enabled,updated_by=p_actor WHERE singleton;
    UPDATE public.system_announcements SET is_active=p_enabled WHERE id=s.announcement_id;
  ELSE RAISE EXCEPTION 'Invalid operation'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.manage_hesai_announcement(text,jsonb,uuid,timestamptz,timestamptz,timestamptz,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.manage_hesai_announcement(text,jsonb,uuid,timestamptz,timestamptz,timestamptz,uuid,boolean) TO service_role;
CREATE FUNCTION public.active_hesai_announcement_version()
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
  SELECT CASE WHEN s.enabled AND (v.ends_at IS NULL OR v.ends_at > now()) THEN to_jsonb(v) ELSE NULL END
  FROM public.hesai_announcement_state s LEFT JOIN LATERAL (
    SELECT * FROM public.hesai_announcement_versions
    WHERE announcement_id=s.announcement_id AND cancelled_at IS NULL AND starts_at <= now()
    ORDER BY starts_at DESC, version DESC LIMIT 1
  ) v ON true WHERE s.singleton;
$$;
REVOKE ALL ON FUNCTION public.active_hesai_announcement_version() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.active_hesai_announcement_version() TO service_role;
CREATE FUNCTION public.hesai_announcement_workspace()
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
  SELECT jsonb_build_object('state',to_jsonb(s),'serverNow',now(),'versions',COALESCE((
    SELECT jsonb_agg(to_jsonb(v) ORDER BY version DESC) FROM public.hesai_announcement_versions v WHERE v.announcement_id=s.announcement_id
  ),'[]'::jsonb)) FROM public.hesai_announcement_state s WHERE s.singleton;
$$;
REVOKE ALL ON FUNCTION public.hesai_announcement_workspace() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hesai_announcement_workspace() TO service_role;
