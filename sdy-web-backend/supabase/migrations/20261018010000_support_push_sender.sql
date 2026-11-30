-- Sender label is read from the authenticated server's persisted message, never from receipt input.
create function public.support_push_sender_name(p_message_id uuid) returns text
language sql stable security definer set search_path=public as $$
  select case when j.sender_role='admin' then 'WovBotZ hỗ trợ'
    else coalesce(nullif(left(trim(public.support_push_json(g.message)->>'sender_name'),80),''),'Khách hàng') end
  from public.support_push_jobs j
  join public.game_signals g on g.game_code='MSG_PAYLOAD:'||j.conversation_id::text
    and public.support_push_json(g.message)->>'id'=j.id::text
  where j.id=p_message_id order by g.created_at desc limit 1;
$$;
revoke all on function public.support_push_sender_name(uuid) from public,anon,authenticated;
grant execute on function public.support_push_sender_name(uuid) to service_role;
