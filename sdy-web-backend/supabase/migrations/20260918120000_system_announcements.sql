-- Migration: Bảng system_announcements (Thông báo hệ thống toàn Web)

CREATE TABLE IF NOT EXISTS public.system_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  content text NOT NULL,
  type text NOT NULL DEFAULT 'info', -- 'info' | 'warning' | 'success' | 'danger'
  is_active boolean NOT NULL DEFAULT false,
  show_dismiss_button boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Phân quyền Row Level Security
ALTER TABLE public.system_announcements ENABLE ROW LEVEL SECURITY;

-- Cho phép tất cả người dùng (cả khách vãng lai) đọc thông báo đang kích hoạt
DROP POLICY IF EXISTS "Anyone can view active announcements" ON public.system_announcements;
CREATE POLICY "Anyone can view active announcements"
  ON public.system_announcements FOR SELECT
  USING (is_active = true);

-- Cấp quyền truy cập cho service_role và authenticated
GRANT SELECT ON public.system_announcements TO anon, authenticated;
GRANT ALL ON public.system_announcements TO service_role;
