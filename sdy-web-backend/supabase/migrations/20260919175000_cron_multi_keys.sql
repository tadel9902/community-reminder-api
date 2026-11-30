-- Migration: Bổ sung cột api_keys vào bảng sync_cron_state để hỗ trợ đa API Key cho Cronjob
ALTER TABLE public.sync_cron_state
  ADD COLUMN IF NOT EXISTS api_keys jsonb DEFAULT '[]'::jsonb;
