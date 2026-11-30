-- Additive: old browsers retain empty-signal delivery until they refresh their registration.
alter table public.support_push_subscriptions
  add column p256dh text check (p256dh is null or p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  add column protocol_version integer not null default 1 check (protocol_version in (1,2)),
  add column worker_version text check (length(worker_version) <= 40),
  add column origin text check (origin in ('https://wovbotz.com','https://www.wovbotz.com'));

create function public.save_support_push_device_v2(
  p_endpoint text, p_auth_secret text, p_user_id uuid, p_guest_id text,
  p_conversation_id uuid, p_is_admin boolean, p_p256dh text,
  p_origin text, p_worker_version text
) returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.save_support_push_device(p_endpoint,p_auth_secret,p_user_id,p_guest_id,p_conversation_id,p_is_admin);
  update public.support_push_subscriptions set p256dh=p_p256dh,
    protocol_version=2,origin=p_origin,worker_version=p_worker_version
    where endpoint=p_endpoint and auth_secret=p_auth_secret;
  if not found then raise exception 'Invalid device capability'; end if;
end;
$$;
revoke all on function public.save_support_push_device_v2(text,text,uuid,text,uuid,boolean,text,text,text) from public,anon,authenticated;
grant execute on function public.save_support_push_device_v2(text,text,uuid,text,uuid,boolean,text,text,text) to service_role;
