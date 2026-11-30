create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- Service-only bootstrap. The worker secret never appears in cron command text.
create function public.configure_support_push_worker(p_secret text, p_active boolean default false)
returns void language plpgsql security definer set search_path=public as $$
declare existing_id uuid; worker_job bigint; cleanup_job bigint;
begin
  if p_secret !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'Invalid worker secret'; end if;
  select id into existing_id from vault.secrets where name='support_push_worker_secret' limit 1;
  if existing_id is null then
    perform vault.create_secret(p_secret,'support_push_worker_secret');
  else
    perform vault.update_secret(existing_id,p_secret,'support_push_worker_secret');
  end if;
  select cron.schedule('support-push-recovery','* * * * *',$job$
    select net.http_post(
      url:='https://sdy-local.example.invalid/functions/v1/support-push-worker',
      headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer ' ||
        (select decrypted_secret from vault.decrypted_secrets where name='support_push_worker_secret')),
      body:='{}'::jsonb, timeout_milliseconds:=10000)
    where exists(select 1 from public.support_push_queue_settings where id and enabled);
  $job$) into worker_job;
  perform cron.alter_job(worker_job,active:=p_active);
  select cron.schedule('support-push-cleanup','17 3 * * *','select public.cleanup_support_push_queue();') into cleanup_job;
  perform cron.alter_job(cleanup_job,active:=p_active);
end $$;
revoke all on function public.configure_support_push_worker(text,boolean) from public,anon,authenticated;
grant execute on function public.configure_support_push_worker(text,boolean) to service_role;
