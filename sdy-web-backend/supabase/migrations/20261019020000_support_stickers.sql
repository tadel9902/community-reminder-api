-- Curated shared library. Only server-verified admins can change it.
create table public.support_stickers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 64),
  path text not null unique check (path ~ '^[0-9a-f-]{36}\.lottie$'),
  bytes integer not null check (bytes between 1 and 524288),
  width integer not null check (width between 1 and 2048),
  height integer not null check (height between 1 and 2048),
  created_at timestamptz not null default now()
);
alter table public.support_stickers enable row level security;
revoke all on public.support_stickers from anon, authenticated;
grant all on public.support_stickers to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('support-stickers', 'support-stickers', false, 524288, array['application/zip'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
update storage.buckets set file_size_limit = 524288, allowed_mime_types = array['image/jpeg', 'application/zip']
where id = 'support-images';

create policy support_stickers_private_read on storage.objects as restrictive
for select to anon, authenticated using (bucket_id <> 'support-stickers');
create policy support_stickers_private_insert on storage.objects as restrictive
for insert to anon, authenticated with check (bucket_id <> 'support-stickers');
create policy support_stickers_private_update on storage.objects as restrictive
for update to anon, authenticated using (bucket_id <> 'support-stickers') with check (bucket_id <> 'support-stickers');
create policy support_stickers_private_delete on storage.objects as restrictive
for delete to anon, authenticated using (bucket_id <> 'support-stickers');
