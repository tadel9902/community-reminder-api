-- Latest real-message delivery attempt per device. No message content or history.
alter table public.support_push_subscriptions
  add column last_push_attempt_id uuid,
  add column last_push_message_id uuid,
  add column last_push_attempt_at timestamptz,
  add column last_push_finished_at timestamptz,
  add column last_push_http_status integer check (last_push_http_status between 100 and 599),
  add column last_push_error_code text;
-- Existing RLS and service-role-only grants continue to protect all columns.
