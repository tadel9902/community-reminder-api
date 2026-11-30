-- Identity survives focus renewal and changes whenever the subscription capability/owner does.
alter table public.support_push_subscriptions add column device_id uuid not null default gen_random_uuid();
create function public.rotate_support_push_device() returns trigger language plpgsql set search_path=public as $$
begin
  if row(new.auth_secret,new.user_id,new.guest_id,new.conversation_id,new.is_admin,new.p256dh)
     is distinct from row(old.auth_secret,old.user_id,old.guest_id,old.conversation_id,old.is_admin,old.p256dh) then
    new.device_id := gen_random_uuid();
  else new.device_id := old.device_id; end if;
  return new;
end $$;
revoke all on function public.rotate_support_push_device() from public,anon,authenticated;
create trigger rotate_support_push_device before update on public.support_push_subscriptions for each row execute function public.rotate_support_push_device();
-- Private outbox; disabled until a verified rollout explicitly enables it.
create table public.support_push_queue_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default false
);
insert into public.support_push_queue_settings default values;
create table public.support_push_jobs (
  id uuid primary key,
  conversation_id uuid not null,
  sender_role text not null check (sender_role in ('admin','user','guest')),
  sender_user_id uuid,
  created_at timestamptz not null default now(),
  expanded_at timestamptz
);
create table public.support_push_deliveries (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references public.support_push_jobs(id) on delete cascade,
  endpoint text not null,
  device_id uuid not null,
  created_at timestamptz not null default now(),
  kind text not null default 'message' check (kind in ('message','test')),
  state text not null default 'pending' check (state in ('pending','sending','accepted','failed','cancelled')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  lease_id uuid,
  lease_until timestamptz,
  attempt_id uuid,
  started_at timestamptz,
  accepted_at timestamptz,
  http_status integer,
  error_code text,
  receipt_token_hash text,
  receipt_expires_at timestamptz,
  device_received_at bigint,
  device_displayed_at bigint,
  device_clicked_at bigint,
  receipt_received_at timestamptz,
  display_error text,
  unique(job_id,device_id)
);
create table public.support_push_attempts (
  id uuid primary key,
  delivery_id uuid not null references public.support_push_deliveries(id) on delete cascade,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  http_status integer,
  error_code text,
  receipt_token_hash text,
  receipt_expires_at timestamptz,
  receipt_received_at timestamptz
);
alter table public.support_push_attempts enable row level security;
revoke all on public.support_push_attempts from public,anon,authenticated;
grant all on public.support_push_attempts to service_role;
create index support_push_delivery_due on public.support_push_deliveries(next_attempt_at) where state in ('pending','sending');
alter table public.support_push_queue_settings enable row level security;
alter table public.support_push_jobs enable row level security;
alter table public.support_push_deliveries enable row level security;
revoke all on public.support_push_queue_settings,public.support_push_jobs,public.support_push_deliveries from public,anon,authenticated;
grant all on public.support_push_queue_settings,public.support_push_jobs,public.support_push_deliveries to service_role;

-- JSON parsing must not let unrelated/malformed game signals break inserts.
create function public.support_push_json(value text) returns jsonb language plpgsql immutable set search_path=public as $$
begin return value::jsonb; exception when others then return null; end $$;
revoke all on function public.support_push_json(text) from public,anon,authenticated;
grant execute on function public.support_push_json(text) to service_role;

create function public.enqueue_support_push() returns trigger language plpgsql security definer set search_path=public as $$
declare m jsonb; room jsonb; cid uuid; uid uuid; mid uuid;
begin
  -- PostgREST SET ROLE survives SECURITY DEFINER; never trust JSON sender claims from browser SQL.
  if current_setting('role',true) not in ('service_role','postgres','supabase_admin')
     and not (current_setting('role',true)='none' and session_user in ('postgres','supabase_admin')) then return new; end if;
  if not (select enabled from public.support_push_queue_settings where id) then return new; end if;
  if new.game_code not like 'MSG_PAYLOAD:%' then return new; end if;
  m := public.support_push_json(new.message);
  if m is null or jsonb_typeof(m) is distinct from 'object' or m->>'msg_type' is distinct from 'text' or coalesce(m->>'sender_role' not in ('admin','user','guest'),true) then return new; end if;
  begin cid := (m->>'conversation_id')::uuid; mid := (m->>'id')::uuid; uid := nullif(m->>'sender_user_id','')::uuid;
  exception when invalid_text_representation then return new; end;
  if cid is null or mid is null or new.game_code <> 'MSG_PAYLOAD:'||cid::text or m->>'game_code' is distinct from new.game_code then return new; end if;
  select public.support_push_json(message) into room from public.game_signals
    where game_code like 'CHAT_ROOM:%' and public.support_push_json(message)->>'id'=cid::text
    order by created_at desc limit 1;
  if room is null then return new; end if;
  if m->>'sender_role'='admin' then
    if uid is null or not exists(select 1 from public.user_roles where user_id=uid and role='admin') then return new; end if;
  elsif m->>'sender_role'='user' then
    if uid is null or room->>'user_id' is distinct from uid::text then return new; end if;
  elsif uid is not null or nullif(room->>'user_id','') is not null or nullif(room->>'guest_id','') is null then return new;
  end if;
  insert into public.support_push_jobs(id,conversation_id,sender_role,sender_user_id) values(mid,cid,m->>'sender_role',uid) on conflict do nothing;
  return new;
end $$;
revoke all on function public.enqueue_support_push() from public,anon,authenticated;
create trigger enqueue_support_push after insert on public.game_signals for each row execute function public.enqueue_support_push();

-- One eligibility predicate is used at expansion AND immediately before every send.
create function public.support_push_eligible(j public.support_push_jobs,s public.support_push_subscriptions) returns boolean language sql stable security definer set search_path=public as $$
select s.updated_at >= now()-interval '90 days'
  and (j.sender_user_id is null or s.user_id is distinct from j.sender_user_id)
  and exists (
    select 1 from public.game_signals g
    cross join lateral (select public.support_push_json(g.message) r) parsed
    where g.game_code like 'CHAT_ROOM:%' and r->>'id'=j.conversation_id::text
    and (case when j.sender_role='admin' then
      exists(select 1 from public.user_roles where user_id=j.sender_user_id and role='admin')
      and not s.is_admin and s.conversation_id=j.conversation_id
      and (case when nullif(r->>'user_id','') is not null then s.user_id::text=r->>'user_id'
        else s.user_id is null and s.guest_id=r->>'guest_id' end)
    else ((j.sender_role='user' and r->>'user_id'=j.sender_user_id::text) or (j.sender_role='guest' and nullif(r->>'user_id','') is null and nullif(r->>'guest_id','') is not null)) and s.is_admin and exists(select 1 from public.user_roles where user_id=s.user_id and role='admin') end)
  );
$$;
revoke all on function public.support_push_eligible(public.support_push_jobs,public.support_push_subscriptions) from public,anon,authenticated;
grant execute on function public.support_push_eligible(public.support_push_jobs,public.support_push_subscriptions) to service_role;

create function public.claim_support_push(p_message_id uuid default null) returns setof public.support_push_deliveries language plpgsql security definer set search_path=public as $$
declare j public.support_push_jobs;
begin
  if not (select enabled from public.support_push_queue_settings where id) then return; end if;
  for j in select * from public.support_push_jobs where expanded_at is null and created_at>now()-interval '1 hour'
    and (p_message_id is null or id=p_message_id) order by created_at limit 50 for update skip locked loop
    insert into public.support_push_deliveries(job_id,endpoint,device_id)
      select j.id,s.endpoint,s.device_id from public.support_push_subscriptions s where public.support_push_eligible(j,s) on conflict do nothing;
    update public.support_push_jobs set expanded_at=now() where id=j.id;
  end loop;
  update public.support_push_deliveries set state='failed',error_code='EXPIRED',lease_until=null
    where state in ('pending','sending') and (created_at<=now()-interval '1 hour' or attempts>=5) and (lease_until is null or lease_until<=now());
  return query
    with picked as (select d.id from public.support_push_deliveries d
      where d.kind='message' and ((d.state='pending' and d.next_attempt_at<=now()) or (d.state='sending' and d.lease_until<=now()))
      and d.attempts<5 and d.created_at>now()-interval '1 hour' and (p_message_id is null or d.job_id=p_message_id)
      order by d.next_attempt_at limit 50 for update skip locked)
    , claimed as (update public.support_push_deliveries d set state='sending',attempts=d.attempts+1,
      lease_id=gen_random_uuid(),attempt_id=gen_random_uuid(),lease_until=now()+interval '60 seconds',started_at=now()
      from picked where d.id=picked.id returning d.*), recorded as (
        insert into public.support_push_attempts(id,delivery_id,started_at)
        select attempt_id,id,started_at from claimed returning id)
      select claimed.* from claimed;
end $$;
revoke all on function public.claim_support_push(uuid) from public,anon,authenticated;
grant execute on function public.claim_support_push(uuid) to service_role;

create function public.accept_support_push_receipt(p_delivery_id uuid,p_token_hash text,p_received_at bigint,p_displayed_at bigint,p_clicked_at bigint,p_error text)
returns boolean language plpgsql security definer set search_path=public as $$
begin
  update public.support_push_deliveries set device_received_at=coalesce(device_received_at,p_received_at),
    device_displayed_at=coalesce(device_displayed_at,p_displayed_at),device_clicked_at=coalesce(device_clicked_at,p_clicked_at),
    receipt_received_at=coalesce(receipt_received_at,now()),display_error=coalesce(display_error,left(p_error,80))
        where id=p_delivery_id and (
      (receipt_token_hash=p_token_hash and receipt_expires_at>now()) or exists(
        select 1 from public.support_push_attempts a where a.delivery_id=p_delivery_id
          and a.receipt_token_hash=p_token_hash and a.receipt_expires_at>now()));
  if not found then return false; end if;
  update public.support_push_attempts set receipt_received_at=coalesce(receipt_received_at,now())
    where delivery_id=p_delivery_id and receipt_token_hash=p_token_hash and receipt_expires_at>now();
  return true;
end $$;
revoke all on function public.accept_support_push_receipt(uuid,text,bigint,bigint,bigint,text) from public,anon,authenticated;
grant execute on function public.accept_support_push_receipt(uuid,text,bigint,bigint,bigint,text) to service_role;

create function public.cleanup_support_push_queue() returns void language sql security definer set search_path=public as $$
delete from public.support_push_jobs where created_at<now()-interval '7 days';
delete from public.support_push_deliveries where job_id is null and created_at<now()-interval '7 days';
$$;
revoke all on function public.cleanup_support_push_queue() from public,anon,authenticated;
grant execute on function public.cleanup_support_push_queue() to service_role;








