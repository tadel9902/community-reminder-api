-- Optional website fallback for profiles with no game colors; prior ownership schema remains intact.
create table public.profile_custom_colors (
  player_id uuid primary key references public.profile_music_links(player_id) on delete cascade,
  primary_color text not null check(primary_color ~ '^#[0-9A-F]{6}$'),
  accent_color text not null check(accent_color ~ '^#[0-9A-F]{6}$'),
  updated_at timestamptz not null default now()
);
alter table public.profile_custom_colors enable row level security;
revoke all on public.profile_custom_colors from anon,authenticated;
grant all on public.profile_custom_colors to service_role;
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
