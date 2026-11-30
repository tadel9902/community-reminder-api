CREATE TABLE public.announcement_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  announcement_id uuid NOT NULL REFERENCES public.system_announcements(id),
  enabled boolean NOT NULL DEFAULT false, draft jsonb, draft_updated_at timestamptz, updated_by uuid,
  version_counter integer NOT NULL DEFAULT 0
);
CREATE TABLE public.announcement_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), announcement_id uuid NOT NULL REFERENCES public.system_announcements(id),
  version integer NOT NULL, payload jsonb NOT NULL, starts_at timestamptz NOT NULL,
  ends_at timestamptz CHECK(ends_at IS NULL OR ends_at > starts_at),
  published_at timestamptz NOT NULL DEFAULT now(), published_by uuid, cancelled_at timestamptz, legacy_updated_at timestamptz,
  UNIQUE(announcement_id, version)
);
CREATE INDEX announcement_versions_schedule ON public.announcement_versions(announcement_id, starts_at DESC) WHERE cancelled_at IS NULL;
CREATE TABLE public.announcement_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), path text NOT NULL UNIQUE,
  width integer NOT NULL CHECK(width BETWEEN 1 AND 1600), height integer NOT NULL CHECK(height BETWEEN 1 AND 1600),
  bytes integer NOT NULL CHECK(bytes BETWEEN 1 AND 358400), created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.announcement_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcement_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcement_assets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.announcement_state, public.announcement_versions, public.announcement_assets FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.announcement_state, public.announcement_versions, public.announcement_assets TO service_role;
DO $$
DECLARE a public.system_announcements; doc jsonb; body jsonb;
BEGIN
  SELECT * INTO a FROM public.system_announcements ORDER BY is_active DESC, updated_at DESC LIMIT 1;
  IF a.id IS NULL THEN
    INSERT INTO public.system_announcements(title, content) VALUES ('Thông báo', '') RETURNING * INTO a;
  END IF;
  SELECT jsonb_build_object('type','doc','content',jsonb_agg(
    CASE WHEN line = '' THEN jsonb_build_object('type','paragraph')
    ELSE jsonb_build_object('type','paragraph','content',jsonb_build_array(jsonb_build_object('type','text','text',line))) END ORDER BY ord))
    INTO doc FROM regexp_split_to_table(a.content, E'\r?\n') WITH ORDINALITY AS lines(line,ord);
  body := jsonb_build_object('title',a.title,'document',doc,'type',a.type,'showDismissButton',a.show_dismiss_button,'action',NULL);
  INSERT INTO public.announcement_state(announcement_id,enabled,draft,draft_updated_at,version_counter)
    VALUES(a.id,a.is_active,body,a.updated_at,CASE WHEN a.content <> '' THEN 1 ELSE 0 END);
  IF a.content <> '' THEN
    INSERT INTO public.announcement_versions(announcement_id,version,payload,starts_at,published_at,legacy_updated_at)
      VALUES(a.id,1,body,a.created_at,a.updated_at,a.updated_at);
  END IF;
END;
$$;
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('announcement-images','announcement-images',false,358400,ARRAY['image/jpeg'])
ON CONFLICT(id) DO UPDATE SET public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
CREATE POLICY announcement_images_private_read ON storage.objects AS RESTRICTIVE FOR SELECT TO anon,authenticated USING(bucket_id <> 'announcement-images');
CREATE POLICY announcement_images_private_insert ON storage.objects AS RESTRICTIVE FOR INSERT TO anon,authenticated WITH CHECK(bucket_id <> 'announcement-images');
CREATE POLICY announcement_images_private_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO anon,authenticated USING(bucket_id <> 'announcement-images') WITH CHECK(bucket_id <> 'announcement-images');
CREATE POLICY announcement_images_private_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO anon,authenticated USING(bucket_id <> 'announcement-images');
CREATE FUNCTION public.manage_announcement(p_operation text,p_payload jsonb,p_actor uuid,p_expected timestamptz DEFAULT NULL,p_starts timestamptz DEFAULT NULL,p_ends timestamptz DEFAULT NULL,p_version uuid DEFAULT NULL,p_enabled boolean DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.announcement_state; next_version integer;
BEGIN
  IF p_actor IS NULL THEN RAISE EXCEPTION 'Missing actor'; END IF;
  SELECT * INTO STRICT s FROM public.announcement_state WHERE singleton FOR UPDATE;
  IF p_operation IN ('draft','publish') THEN
    IF p_expected IS DISTINCT FROM s.draft_updated_at THEN RAISE EXCEPTION 'Draft changed. Reload before saving.'; END IF;
    IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN RAISE EXCEPTION 'Invalid payload'; END IF;
  END IF;
  IF p_operation = 'draft' THEN
    UPDATE public.announcement_state SET draft=p_payload,draft_updated_at=clock_timestamp(),updated_by=p_actor WHERE singleton;
  ELSIF p_operation = 'publish' THEN
    IF EXISTS(SELECT 1 FROM public.announcement_versions WHERE announcement_id=s.announcement_id AND cancelled_at IS NULL AND starts_at>now()) THEN
      RAISE EXCEPTION 'Cancel the pending schedule before publishing.';
    END IF;
    IF p_starts IS NOT NULL AND p_starts <= now() THEN RAISE EXCEPTION 'Scheduled start must be in the future'; END IF;
    IF p_ends IS NOT NULL AND p_ends <= COALESCE(p_starts,now()) THEN RAISE EXCEPTION 'End must follow start'; END IF;
    next_version := s.version_counter + 1;
    INSERT INTO public.announcement_versions(announcement_id,version,payload,starts_at,ends_at,published_by)
      VALUES(s.announcement_id,next_version,p_payload,COALESCE(p_starts,now()),p_ends,p_actor);
    UPDATE public.announcement_state SET draft=p_payload,draft_updated_at=clock_timestamp(),version_counter=next_version,updated_by=p_actor WHERE singleton;
  ELSIF p_operation = 'cancel' THEN
    UPDATE public.announcement_versions SET cancelled_at=now() WHERE id=p_version AND announcement_id=s.announcement_id AND starts_at>now() AND cancelled_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Schedule is no longer cancellable'; END IF;
  ELSIF p_operation = 'toggle' THEN
    IF p_enabled IS NULL THEN RAISE EXCEPTION 'Missing enabled flag'; END IF;
    UPDATE public.announcement_state SET enabled=p_enabled,updated_by=p_actor WHERE singleton;
    UPDATE public.system_announcements SET is_active=p_enabled WHERE id=s.announcement_id;
  ELSE RAISE EXCEPTION 'Invalid operation'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.manage_announcement(text,jsonb,uuid,timestamptz,timestamptz,timestamptz,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.manage_announcement(text,jsonb,uuid,timestamptz,timestamptz,timestamptz,uuid,boolean) TO service_role;
CREATE FUNCTION public.active_announcement_version()
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
  SELECT CASE WHEN s.enabled AND (v.ends_at IS NULL OR v.ends_at > now()) THEN to_jsonb(v) ELSE NULL END
  FROM public.announcement_state s LEFT JOIN LATERAL (
    SELECT * FROM public.announcement_versions
    WHERE announcement_id=s.announcement_id AND cancelled_at IS NULL AND starts_at <= now()
    ORDER BY starts_at DESC, version DESC LIMIT 1
  ) v ON true WHERE s.singleton;
$$;
REVOKE ALL ON FUNCTION public.active_announcement_version() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.active_announcement_version() TO service_role;
CREATE FUNCTION public.announcement_workspace()
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
  SELECT jsonb_build_object('state',to_jsonb(s),'serverNow',now(),'versions',COALESCE((
    SELECT jsonb_agg(to_jsonb(v) ORDER BY version DESC) FROM public.announcement_versions v WHERE v.announcement_id=s.announcement_id
  ),'[]'::jsonb)) FROM public.announcement_state s WHERE s.singleton;
$$;
REVOKE ALL ON FUNCTION public.announcement_workspace() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.announcement_workspace() TO service_role;
