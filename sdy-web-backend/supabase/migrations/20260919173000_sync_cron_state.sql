-- Migration: Bảng sync_cron_state (Lưu cấu hình bật/tắt và khóa đồng bộ người chơi chống xung đột)

CREATE TABLE IF NOT EXISTS public.sync_cron_state (
  id text PRIMARY KEY DEFAULT 'default',
  cron_enabled boolean NOT NULL DEFAULT true,
  is_manual_syncing boolean NOT NULL DEFAULT false,
  manual_sync_started_at timestamptz,
  last_cron_at timestamptz,
  last_cron_duration_ms integer DEFAULT 0,
  last_cron_status text DEFAULT 'idle', -- 'idle' | 'success' | 'failed' | 'skipped'
  last_cron_stats jsonb DEFAULT '{"processed": 0, "updated": 0, "unchanged": 0, "failed": 0}'::jsonb,
  last_cron_message text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Phân quyền Row Level Security
ALTER TABLE public.sync_cron_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can read sync_cron_state" ON public.sync_cron_state;
CREATE POLICY "Anyone can read sync_cron_state"
  ON public.sync_cron_state FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Service role has full access to sync_cron_state" ON public.sync_cron_state;
CREATE POLICY "Service role has full access to sync_cron_state"
  ON public.sync_cron_state FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- Khởi tạo hàng cấu hình mặc định nếu chưa tồn tại
INSERT INTO public.sync_cron_state (id, cron_enabled, is_manual_syncing, last_cron_status, last_cron_message)
VALUES ('default', true, false, 'idle', 'Hệ thống Cronjob sẵn sàng.')
ON CONFLICT (id) DO NOTHING;
