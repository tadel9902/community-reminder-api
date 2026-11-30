-- Fail rather than choose an owner when historical data conflicts.
do $$ begin
  if exists(select 1 from public.clan_verifications where verified group by clan_id having count(*) > 1) then
    raise exception 'Resolve duplicate verified clan owners before applying Autoskip integrity migration';
  end if;
end $$;
create unique index if not exists clan_one_verified_owner
  on public.clan_verifications(clan_id) where verified;
alter table public.clan_verifications add column if not exists challenge_key_hash text;

drop policy if exists "Users can manage scheduled quests of their verified clan" on public.clan_scheduled_quests;
create policy "Users read verified clan schedules" on public.clan_scheduled_quests for select to authenticated
using (exists(select 1 from public.clan_verifications v where v.clan_id=clan_scheduled_quests.clan_id and v.user_id=auth.uid() and v.verified));
drop policy if exists "Users can read xp snapshots of their verified clan" on public.clan_xp_snapshots;
create policy "Users read verified clan XP" on public.clan_xp_snapshots for select to authenticated
using (exists(select 1 from public.clan_verifications v where v.clan_id=clan_xp_snapshots.clan_id and v.user_id=auth.uid() and v.verified));
drop policy if exists "Users read flair charge retries of their verified clan" on public.flair_charge_retries;
create policy "Users read verified clan charges" on public.flair_charge_retries for select to authenticated
using (exists(select 1 from public.clan_verifications v where v.clan_id=flair_charge_retries.clan_id and v.user_id=auth.uid() and v.verified));
drop policy if exists "Users read bet logs of their verified clan" on public.clan_bet_logs;
create policy "Users read verified clan bets" on public.clan_bet_logs for select to authenticated
using (exists(select 1 from public.clan_verifications v where v.clan_id=clan_bet_logs.clan_id and v.user_id=auth.uid() and v.verified));
drop policy if exists "Users can access settings of their verified clan" on public.clan_bot_settings;
create policy "Users read verified clan settings" on public.clan_bot_settings for select to authenticated
using (user_id=auth.uid() and exists(select 1 from public.clan_verifications v where v.clan_id=clan_bot_settings.clan_id and v.user_id=auth.uid() and v.verified));

create or replace function public.autoskip_challenge(
 p_user uuid,p_clan text,p_leader text,p_hash text,p_code text,
 p_confirm boolean default false,p_api_key text default null,p_name text default null,p_leader_name text default null
) returns boolean language plpgsql security definer set search_path=public as $$
declare v public.clan_verifications;
begin
 perform pg_advisory_xact_lock(hashtextextended('autoskip-user:'||p_user::text,0));
 perform pg_advisory_xact_lock(hashtextextended('autoskip-clan:'||p_clan,0));
 if not exists(select 1 from autoskip_keys where user_id=p_user and is_used and (expires_at is null or expires_at>now())) then
   raise exception 'Active key required';
 end if;
 if exists(select 1 from clan_verifications where clan_id=p_clan and verified and user_id<>p_user)
   or exists(select 1 from clan_bot_settings where clan_id=p_clan and user_id<>p_user) then
   raise exception 'Clan already belongs to another user';
 end if;
 if not p_confirm then
   insert into clan_verifications(user_id,clan_id,leader_id,verification_code,verification_expires_at,challenge_key_hash)
   values(p_user,p_clan,p_leader,p_code,now()+interval '5 minutes',p_hash)
   on conflict(user_id,clan_id) do update set leader_id=p_leader,verification_code=p_code,
     verification_expires_at=now()+interval '5 minutes',challenge_key_hash=p_hash;
   return true;
 end if;
 select * into v from clan_verifications where user_id=p_user and clan_id=p_clan for update;
 if not found or v.verification_code is distinct from p_code or v.leader_id is distinct from p_leader
   or v.challenge_key_hash is distinct from p_hash or v.verification_expires_at is null
   or v.verification_expires_at<=now() or p_api_key is null then
   raise exception 'Invalid or consumed challenge';
 end if;
 update clan_verifications set verified=true,verified_at=now(),api_key=p_api_key,
   clan_name=p_name,leader_name=p_leader_name,verification_code=null,challenge_key_hash=null,
   verification_expires_at=null where id=v.id;
 insert into clan_bot_settings(clan_id,user_id) values(p_clan,p_user) on conflict(clan_id) do nothing;
 return true;
end $$;
revoke all on function public.autoskip_challenge(uuid,text,text,text,text,boolean,text,text,text) from public,anon,authenticated;
grant execute on function public.autoskip_challenge(uuid,text,text,text,text,boolean,text,text,text) to service_role;

create or replace function public.autoskip_remove_key(p_user uuid) returns boolean
language plpgsql security definer set search_path=public as $$ begin
 perform pg_advisory_xact_lock(hashtextextended('autoskip-user:'||p_user::text,0));
 update autoskip_keys set is_used=false,user_id=null,activated_at=null where user_id=p_user;
 update clan_verifications set api_key=null,verified=false,verification_code=null,
   verification_expires_at=null,challenge_key_hash=null where user_id=p_user;
 return true;
end $$;
revoke all on function public.autoskip_remove_key(uuid) from public,anon,authenticated;
grant execute on function public.autoskip_remove_key(uuid) to service_role;

create table public.clan_economy_events (
 id uuid primary key default gen_random_uuid(), clan_id text not null, event_key text not null,
 kind text not null check(kind in ('donate','bet','welcome')), player_id text, player_name text not null default '',
 gold integer not null default 0, gem integer not null default 0,
 message text not null default '', status text not null default 'pending'
   check(status in ('pending','applying','applied','needs_review')),
 before_flair text, after_flair text,
 delivery text not null default 'pending' check(delivery in ('pending','sending','sent','needs_review')),
 delivery_attempts integer not null default 0, retry_after timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(clan_id,event_key)
);
alter table public.clan_economy_events enable row level security;
revoke all on public.clan_economy_events from public,anon,authenticated;
grant all on public.clan_economy_events to service_role;
create index clan_economy_events_pending on public.clan_economy_events(clan_id,status,delivery);
alter table public.clan_bet_logs add column if not exists event_id uuid unique references public.clan_economy_events(id);
