create table public.clan_execution_leases (
  clan_id text primary key, token uuid not null, expires_at timestamptz not null
);
alter table public.clan_execution_leases enable row level security;
revoke all on public.clan_execution_leases from anon, authenticated;
grant all on public.clan_execution_leases to service_role;
create function public.acquire_clan_execution_lease(p_clan_id text, p_token uuid)
returns boolean language plpgsql security definer set search_path=public as $$
declare acquired uuid; legacy_locked timestamptz;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_clan_id,9));
  insert into clan_quest_state(clan_id) values(p_clan_id) on conflict(clan_id) do nothing;
  select locked_at into legacy_locked from clan_quest_state where clan_id=p_clan_id for update;
  if legacy_locked > now()-interval '2 minutes' then return false; end if;
  insert into clan_execution_leases as lease values(p_clan_id,p_token,now()+interval '2 minutes')
  on conflict(clan_id) do update set token=excluded.token, expires_at=excluded.expires_at
  where lease.expires_at <= now() returning token into acquired;
  if acquired = p_token then update clan_quest_state set locked_at=now() where clan_id=p_clan_id; end if;
  return coalesce(acquired = p_token,false);
end; $$;
create function public.renew_clan_execution_lease(p_clan_id text, p_token uuid)
returns boolean language plpgsql security definer set search_path=public as $$
begin
  update clan_execution_leases set expires_at=now()+interval '2 minutes'
  where clan_id=p_clan_id and token=p_token and expires_at>now();
  if not found then return false; end if;
  update clan_quest_state set locked_at=now() where clan_id=p_clan_id;
  return true;
end; $$;
create function public.release_clan_execution_lease(p_clan_id text, p_token uuid)
returns void language sql security definer set search_path=public as $$
  with released as (delete from clan_execution_leases where clan_id=p_clan_id and token=p_token returning clan_id)
  update clan_quest_state set locked_at=null where clan_id in (select clan_id from released);
$$;
revoke all on function public.acquire_clan_execution_lease(text,uuid), public.renew_clan_execution_lease(text,uuid), public.release_clan_execution_lease(text,uuid) from public,anon,authenticated;
grant execute on function public.acquire_clan_execution_lease(text,uuid), public.renew_clan_execution_lease(text,uuid), public.release_clan_execution_lease(text,uuid) to service_role;
create table public.clan_quest_runs (
  id uuid primary key default gen_random_uuid(), clan_id text not null, quest_id text not null,
  stage text not null check(stage in ('prepared','claiming','running','settling','completed','cancelled','needs_review')),
  payload jsonb not null, schedule_id uuid,
  started_at timestamptz not null default now(), missing_since timestamptz,
  last_error text, updated_at timestamptz not null default now()
);
create unique index one_unfinished_quest_run_per_clan on public.clan_quest_runs(clan_id)
where stage in ('prepared','claiming','running','settling','needs_review');
create table public.clan_quest_effects (
  id uuid primary key default gen_random_uuid(), run_id uuid not null references public.clan_quest_runs(id),
  clan_id text not null, player_id text not null, player_name text not null,
  kind text not null check(kind in ('fee','reward','penalty')),
  gold bigint not null default 0, gem bigint not null default 0,
  status text not null default 'pending' check(status in ('pending','applying','applied','needs_review','skipped')),
  before_flair text, after_flair text, attempts integer not null default 0,
  last_error text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(run_id,player_id,kind)
);
create index quest_effects_pending on public.clan_quest_effects(clan_id,status);
alter table public.clan_quest_runs enable row level security;
alter table public.clan_quest_effects enable row level security;
revoke all on public.clan_quest_runs,public.clan_quest_effects from anon,authenticated;
grant all on public.clan_quest_runs,public.clan_quest_effects to service_role;
alter table public.clan_scheduled_quests add column excluded_player_ids jsonb not null default '[]'::jsonb;
create function public.check_quest_schedule_collision() returns trigger
language plpgsql set search_path=public as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.clan_id, 7));
  if not new.claimed and new.scheduled_time is not null and exists(
    select 1 from clan_scheduled_quests where clan_id=new.clan_id and quest_id<>new.quest_id
      and not claimed and scheduled_time=new.scheduled_time
  ) then raise exception 'Trùng giờ với Quest khác.' using errcode='23505'; end if;
  return new;
end; $$;
create trigger check_quest_schedule_collision before insert or update of scheduled_time,claimed,clan_id
on public.clan_scheduled_quests for each row execute function public.check_quest_schedule_collision();
