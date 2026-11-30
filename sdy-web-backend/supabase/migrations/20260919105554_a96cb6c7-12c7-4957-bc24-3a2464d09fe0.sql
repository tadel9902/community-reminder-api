drop policy if exists "Anyone can read sync_cron_state" on public.sync_cron_state;

create policy "Admins can read sync_cron_state"
on public.sync_cron_state
for select
to authenticated
using (public.has_role(auth.uid(), 'admin'));