-- Private support images: all access is mediated by authorized server functions.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('support-images', 'support-images', false, 358400, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create table public.support_image_quotas (
  conversation_id uuid primary key,
  window_start timestamptz not null default now(),
  image_count integer not null default 0 check (image_count >= 0)
);
alter table public.support_image_quotas enable row level security;
revoke all on public.support_image_quotas from anon, authenticated;
grant all on public.support_image_quotas to service_role;

create function public.consume_support_image_quota(p_conversation_id uuid)
returns boolean language plpgsql security definer set search_path = public
as $$
declare consumed integer;
begin
  insert into public.support_image_quotas as quota (conversation_id, window_start, image_count)
  values (p_conversation_id, now(), 1)
  on conflict (conversation_id) do update
    set window_start = case when quota.window_start <= now() - interval '1 hour' then now() else quota.window_start end,
        image_count = case when quota.window_start <= now() - interval '1 hour' then 1 else quota.image_count + 1 end
    where quota.window_start <= now() - interval '1 hour' or quota.image_count < 30
  returning image_count into consumed;
  return consumed is not null;
end;
$$;
revoke all on function public.consume_support_image_quota(uuid) from public, anon, authenticated;
grant execute on function public.consume_support_image_quota(uuid) to service_role;
-- Restrictive policies also protect this bucket from any pre-existing broad permissive policy.
create policy support_images_private_read on storage.objects as restrictive
  for select to anon, authenticated using (bucket_id <> 'support-images');
create policy support_images_private_insert on storage.objects as restrictive
  for insert to anon, authenticated with check (bucket_id <> 'support-images');
create policy support_images_private_update on storage.objects as restrictive
  for update to anon, authenticated using (bucket_id <> 'support-images')
  with check (bucket_id <> 'support-images');
create policy support_images_private_delete on storage.objects as restrictive
  for delete to anon, authenticated using (bucket_id <> 'support-images');
