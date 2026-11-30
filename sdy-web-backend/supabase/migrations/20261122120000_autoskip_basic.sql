create table public.autoskip_basic_clans (
  user_id uuid not null references auth.users(id) on delete cascade,
  clan_id text not null unique,
  clan_name text not null,
  api_key text not null,
  enabled boolean not null default true,
  primary key (user_id, clan_id)
);

alter table public.autoskip_basic_clans enable row level security;
revoke all on table public.autoskip_basic_clans from public, anon, authenticated;
grant select, insert, update, delete on table public.autoskip_basic_clans to service_role;
