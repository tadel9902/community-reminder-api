-- Private device subscriptions. Access only through validated server functions.
create table public.support_push_subscriptions (
  endpoint text primary key check (length(endpoint) <= 2048),
  auth_secret text not null,
  user_id uuid references auth.users(id) on delete cascade,
  guest_id text,
  conversation_id uuid,
  is_admin boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint support_push_owner check (
    (is_admin and user_id is not null and guest_id is null and conversation_id is null)
    or (not is_admin and conversation_id is not null and ((user_id is not null and guest_id is null) or (user_id is null and guest_id is not null)))
  )
);
alter table public.support_push_subscriptions enable row level security;
revoke all on public.support_push_subscriptions from anon, authenticated;
grant all on public.support_push_subscriptions to service_role;
create index support_push_recipients on public.support_push_subscriptions (is_admin, conversation_id);

create function public.save_support_push_device(
  p_endpoint text, p_auth_secret text, p_user_id uuid, p_guest_id text,
  p_conversation_id uuid, p_is_admin boolean
) returns void language plpgsql security definer set search_path = public as $$
declare owner_key text := coalesce(p_user_id::text, p_guest_id);
begin
  if owner_key is null then raise exception 'Missing owner'; end if;
  perform pg_advisory_xact_lock(hashtextextended('support-push:' || owner_key, 0));
  delete from public.support_push_subscriptions where updated_at < now() - interval '90 days';
  if (select count(*) from public.support_push_subscriptions
      where endpoint <> p_endpoint and
      (user_id = p_user_id or (p_user_id is null and guest_id = p_guest_id))) >= 10 then
    raise exception 'Device limit reached';
  end if;
  insert into public.support_push_subscriptions (endpoint, auth_secret, user_id, guest_id, conversation_id, is_admin)
    values (p_endpoint, p_auth_secret, p_user_id, p_guest_id, p_conversation_id, p_is_admin)
  on conflict (endpoint) do update set user_id = excluded.user_id, guest_id = excluded.guest_id,
    conversation_id = excluded.conversation_id, is_admin = excluded.is_admin, updated_at = now()
    where support_push_subscriptions.auth_secret = excluded.auth_secret;
  if not found then raise exception 'Invalid device capability'; end if;
end;
$$;
revoke all on function public.save_support_push_device(text, text, uuid, text, uuid, boolean) from public, anon, authenticated;
grant execute on function public.save_support_push_device(text, text, uuid, text, uuid, boolean) to service_role;
