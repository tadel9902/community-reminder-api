-- Durable private notices when fresh game verification transfers a profile.
create table public.profile_verification_notices (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 player_id uuid not null,created_at timestamptz not null default now(),read_at timestamptz
);
create index profile_verification_notices_pending on public.profile_verification_notices(user_id,created_at) where read_at is null;
alter table public.profile_verification_notices enable row level security;
revoke all on public.profile_verification_notices from anon,authenticated;
grant all on public.profile_verification_notices to service_role;
create or replace function public.profile_music_command(p_action text,p_user uuid,p_player uuid,p_payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = public,pg_temp as $$
declare c public.profile_music_challenges%rowtype; result jsonb; n integer; previous_owner uuid;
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
  if p_action='notices' then
    select coalesce(jsonb_agg(jsonb_build_object('id',id,'playerId',player_id,'createdAt',created_at) order by created_at), '[]'::jsonb) into result from profile_verification_notices where user_id=p_user and read_at is null;
    return result;
  elsif p_action='acknowledge' then
    update profile_verification_notices set read_at=now() where id=(p_payload->>'id')::uuid and user_id=p_user and read_at is null;
    return jsonb_build_object('success',true);
  end if;
  -- All ownership-dependent writes share this lock, including colors and unlink.
  perform pg_advisory_xact_lock(hashtextextended(p_player::text,420));
  if p_action in ('issue','claim') then
    -- A separate lock protects the game profile against concurrent claimants.
    if exists(select 1 from profile_music_links where user_id=p_user and player_id<>p_player) then return jsonb_build_object('error','linked'); end if;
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
    select user_id into previous_owner from profile_music_links where player_id=p_player;
    if previous_owner is not null and previous_owner<>p_user then
      delete from profile_music_tracks where player_id=p_player;
      delete from profile_custom_colors where player_id=p_player;
      insert into profile_verification_notices(user_id,player_id) values(previous_owner,p_player);
    end if;
    insert into profile_music_links(player_id,user_id) values(p_player,p_user)
      on conflict(player_id) do update set user_id=excluded.user_id,verified_at=now();
    update profile_music_challenges set consumed_at=now() where (user_id=p_user or player_id=p_player) and consumed_at is null;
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

create or replace function public.profile_color_command(p_action text,p_user uuid,p_player uuid,p_payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
  if p_action='read' then
    select jsonb_build_object('primary',primary_color,'accent',accent_color) into result from profile_custom_colors where player_id=p_player;
    return result;
  end if;
  if p_user is null then return jsonb_build_object('error','owner'); end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user::text,419));
  perform pg_advisory_xact_lock(hashtextextended(p_player::text,420));
  if not exists(select 1 from profile_music_links where player_id=p_player and user_id=p_user) then return jsonb_build_object('error','owner'); end if;
  if p_action='save' then
    insert into profile_custom_colors(player_id,primary_color,accent_color) values(p_player,upper(p_payload->>'primary'),upper(p_payload->>'accent'))
    on conflict(player_id) do update set primary_color=excluded.primary_color,accent_color=excluded.accent_color,updated_at=now();
  elsif p_action='delete' then delete from profile_custom_colors where player_id=p_player;
  elsif p_action<>'authorize' then return jsonb_build_object('error','owner'); end if;
  return jsonb_build_object('success',true);
end $$;
revoke all on function public.profile_color_command(text,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.profile_color_command(text,uuid,uuid,jsonb) to service_role;
