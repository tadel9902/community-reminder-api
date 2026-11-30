-- Aggregate public profile visits. Viewer hashes and receipts are server-only.
create table if not exists public.profile_visit_daily (
  player_id uuid not null,
  visit_day date not null,
  viewer_hash text not null check (viewer_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),
  primary key (player_id, visit_day, viewer_hash)
);
create index if not exists profile_visit_day_player on public.profile_visit_daily(visit_day, player_id);
alter table public.profile_visit_daily enable row level security;
revoke all on public.profile_visit_daily from public, anon, authenticated;
grant all on public.profile_visit_daily to service_role;

create or replace function public.profile_visit_summary(p_player uuid)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
  with counts as (
    select player_id, count(*)::bigint visits from profile_visit_daily
    where visit_day between (now() at time zone 'Asia/Ho_Chi_Minh')::date - 6
      and (now() at time zone 'Asia/Ho_Chi_Minh')::date group by player_id
  ), ranked as (
    select l.player_id, coalesce(c.visits,0) visits,
      row_number() over(order by coalesce(c.visits,0) desc, l.verified_at desc, l.player_id) rank
    from profile_music_links l left join counts c using(player_id)
  ) select jsonb_build_object('visits7d',coalesce((select visits from counts where player_id=p_player),0),
    'rank',(select rank from ranked where player_id=p_player));
$$;

create or replace function public.profile_visit_rankings(p_limit integer default 6)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
  with counts as (
    select player_id,count(*)::bigint visits from profile_visit_daily
    where visit_day between (now() at time zone 'Asia/Ho_Chi_Minh')::date - 6
      and (now() at time zone 'Asia/Ho_Chi_Minh')::date group by player_id
  ), ranked as (
    select l.player_id,coalesce(c.visits,0) visits,
      row_number() over(order by coalesce(c.visits,0) desc,l.verified_at desc,l.player_id) rank
    from profile_music_links l left join counts c using(player_id)
    order by coalesce(c.visits,0) desc,l.verified_at desc,l.player_id
    limit greatest(1,least(p_limit,24))
  ) select coalesce(jsonb_agg(jsonb_build_object('playerId',player_id,'visits7d',visits,'rank',rank) order by rank),'[]'::jsonb) from ranked;
$$;

create or replace function public.record_profile_visit(p_player uuid,p_hash text,p_day date)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare n integer; today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if p_day is distinct from today or p_hash is null or p_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid visit';
  end if;
  insert into profile_visit_daily(player_id,visit_day,viewer_hash) values(p_player,today,p_hash)
    on conflict do nothing;
  get diagnostics n = row_count;
  -- Bound retention work; no raw IPs or account IDs are stored.
  delete from profile_visit_daily where ctid in (
    select ctid from profile_visit_daily where visit_day < today - 13 limit 1000
  );
  return jsonb_build_object('counted',n=1,'summary',profile_visit_summary(p_player));
end;
$$;
revoke all on function public.profile_visit_summary(uuid),public.profile_visit_rankings(integer),
  public.record_profile_visit(uuid,text,date) from public,anon,authenticated;
grant execute on function public.profile_visit_summary(uuid),public.profile_visit_rankings(integer),
  public.record_profile_visit(uuid,text,date) to service_role;
