-- Recipient checks resolve the existing JSON room ID without scanning unrelated signals.
create index support_push_room_lookup on public.game_signals
  ((public.support_push_json(message)->>'id')) where game_code like 'CHAT_ROOM:%';
