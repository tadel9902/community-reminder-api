-- Profile ownership and public music. All state transitions are service-role-only.
create table public.profile_music_links (
  player_id uuid primary key, user_id uuid not null unique references auth.users(id) on delete cascade,
  verified_at timestamptz not null default now()
);
create table public.profile_music_tracks (
  player_id uuid primary key references public.profile_music_links(player_id) on delete cascade,
  track_id text not null check (track_id ~ '^[A-Za-z0-9]{22}$'), title text not null check (length(title) between 1 and 500),
  thumbnail_url text, updated_at timestamptz not null default now()
);
create table public.profile_music_challenges (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  player_id uuid not null, code_hash text not null check (code_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(), expires_at timestamptz not null,
  attempts integer not null default 0, last_attempt_at timestamptz, consumed_at timestamptz
);
create index profile_music_challenges_user_time on public.profile_music_challenges(user_id,created_at desc);
create table public.profile_music_preview_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_start timestamptz not null default now(), attempts integer not null default 0
);
alter table public.profile_music_links enable row level security;
alter table public.profile_music_tracks enable row level security;
alter table public.profile_music_challenges enable row level security;
alter table public.profile_music_preview_limits enable row level security;
revoke all on public.profile_music_links,public.profile_music_tracks,public.profile_music_challenges,public.profile_music_preview_limits from anon, authenticated;
grant all on public.profile_music_links,public.profile_music_tracks,public.profile_music_challenges,public.profile_music_preview_limits to service_role;

create or replace function public.profile_music_command(p_action text,p_user uuid,p_player uuid,p_payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = public,pg_temp as $$
declare c public.profile_music_challenges%rowtype; result jsonb; n integer;
begin
  if p_action='verified' then
    return to_jsonb(exists(select 1 from profile_music_links where player_id=p_player));
  end if;
  if p_action='read' then
    select jsonb_build_object('trackId',track_id,'title',title,'thumbnailUrl',thumbnail_url) into result from profile_music_tracks where player_id=p_player;
    return result;
  end if;
  if p_user is null then return jsonb_build_object('error','owner'); end if;
  -- Serialize all modifications for one website account, including quota checks.
  perform pg_advisory_xact_lock(hashtextextended(p_user::text,419));
  if p_action='mine' then
    select jsonb_build_object('playerId',player_id) into result from profile_music_links where user_id=p_user; return result;
  end if;
  if p_action in ('issue','claim') then
    -- A separate lock protects the game profile against concurrent claimants.
    perform pg_advisory_xact_lock(hashtextextended(p_player::text,420));
    if exists(select 1 from profile_music_links where player_id=p_player or user_id=p_user) then return jsonb_build_object('error','linked'); end if;
  end if;
  if p_action='issue' then
    select count(*) into n from profile_music_challenges where user_id=p_user and created_at>now()-interval '15 minutes';
    if n>=3 then return jsonb_build_object('error','rate'); end if;
    update profile_music_challenges set consumed_at=now() where user_id=p_user and consumed_at is null;
    insert into profile_music_challenges(user_id,player_id,code_hash,expires_at) values(p_user,p_player,p_payload->>'hash',now()+interval '10 minutes') returning * into c;
    return jsonb_build_object('expiresAt',c.expires_at);
  elsif p_action='reserve' then
    select * into c from profile_music_challenges where user_id=p_user and player_id=p_player and consumed_at is null order by created_at desc limit 1 for update;
    if c.id is null or c.expires_at<=now() or c.attempts>=5 then return jsonb_build_object('error','challenge'); end if;
    if c.last_attempt_at>now()-interval '10 seconds' then return jsonb_build_object('error','rate'); end if;
    update profile_music_challenges set attempts=attempts+1,last_attempt_at=now() where id=c.id;
    return jsonb_build_object('id',c.id,'hash',c.code_hash);
  elsif p_action='claim' then
    select * into c from profile_music_challenges where id=(p_payload->>'id')::uuid and user_id=p_user and player_id=p_player for update;
    if c.id is null or c.expires_at<=now() or c.consumed_at is not null or c.attempts=0 then return jsonb_build_object('error','challenge'); end if;
    insert into profile_music_links(player_id,user_id) values(p_player,p_user);
    update profile_music_challenges set consumed_at=now() where user_id=p_user and consumed_at is null;
    return jsonb_build_object('success',true);
  end if;
  if not exists(select 1 from profile_music_links where player_id=p_player and user_id=p_user) then return jsonb_build_object('error','owner'); end if;
  if p_action='preview' then
    insert into profile_music_preview_limits(user_id) values(p_user) on conflict do nothing;
    update profile_music_preview_limits set attempts=case when window_start<=now()-interval '1 minute' then 1 else attempts+1 end,
      window_start=case when window_start<=now()-interval '1 minute' then now() else window_start end where user_id=p_user returning attempts into n;
    if n>10 then return jsonb_build_object('error','rate'); end if;
  elsif p_action='save' then
    insert into profile_music_tracks(player_id,track_id,title,thumbnail_url) values(p_player,p_payload->>'trackId',p_payload->>'title',p_payload->>'thumbnailUrl')
      on conflict(player_id) do update set track_id=excluded.track_id,title=excluded.title,thumbnail_url=excluded.thumbnail_url,updated_at=now();
  elsif p_action='delete' then delete from profile_music_tracks where player_id=p_player;
  elsif p_action='unlink' then
    delete from profile_music_links where player_id=p_player and user_id=p_user;
    update profile_music_challenges set consumed_at=now() where user_id=p_user and consumed_at is null;
  else return jsonb_build_object('error','owner'); end if;
  return jsonb_build_object('success',true);
end $$;
revoke all on function public.profile_music_command(text,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.profile_music_command(text,uuid,uuid,jsonb) to service_role;
