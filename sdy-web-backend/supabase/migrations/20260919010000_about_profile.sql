-- Migration: Tạo bảng about_profile lưu trữ thông tin giới thiệu cá nhân / dự án của Somedieyoung
CREATE TABLE IF NOT EXISTS public.about_profile (
  id text PRIMARY KEY DEFAULT 'default',
  name text NOT NULL DEFAULT 'Somedieyoung',
  title text NOT NULL DEFAULT 'Developer & Wolvesville Automation Creator',
  bio text NOT NULL DEFAULT 'Chào mừng bạn đến với góc nhỏ của Somedieyoung. Nơi chia sẻ các công cụ, tiện ích và dự án xoay quanh Wolvesville và cộng đồng.',
  quote text DEFAULT 'Không ngừng sáng tạo, đam mê kỹ nghệ ngược và tối ưu hóa trải nghiệm người dùng.',
  skills text[] DEFAULT ARRAY['React', 'TypeScript', 'Tailwind CSS', 'Node.js', 'Automation Bot', 'Wolvesville API', 'Reverse Engineering'],
  social_links jsonb DEFAULT '{"discord": "https://example.invalid/discord", "facebook": "", "telegram": "", "github": "https://github.com/somedieyoung"}'::jsonb,
  contact_email text DEFAULT 'contact@example.invalid',
  updated_at timestamptz DEFAULT now()
);

-- Phân quyền Row Level Security
ALTER TABLE public.about_profile ENABLE ROW LEVEL SECURITY;

-- Policy 1: Mọi người (công khai) đều có quyền xem thông tin giới thiệu
DROP POLICY IF EXISTS "Public read about_profile" ON public.about_profile;
CREATE POLICY "Public read about_profile" ON public.about_profile
  FOR SELECT USING (true);

-- Policy 2: Chỉ tài khoản Admin mới có quyền cập nhật hoặc thêm thông tin
DROP POLICY IF EXISTS "Admin modify about_profile" ON public.about_profile;
CREATE POLICY "Admin modify about_profile" ON public.about_profile
  FOR ALL USING (public.has_role(auth.uid(), 'admin'));

-- Cấp quyền truy cập cho service_role và anon/authenticated
GRANT SELECT ON public.about_profile TO anon, authenticated;
GRANT ALL ON public.about_profile TO service_role;

-- Chèn bản ghi khởi tạo mặc định nếu chưa tồn tại
INSERT INTO public.about_profile (id, name, title, bio, quote)
VALUES (
  'default',
  'Somedieyoung',
  'Developer & Wolvesville Automation Creator',
  'Chào mừng bạn đến với góc nhỏ của Somedieyoung. Nơi chia sẻ các công cụ, tiện ích và dự án xoay quanh Wolvesville và cộng đồng.',
  'Không ngừng sáng tạo, đam mê kỹ nghệ ngược và tối ưu hóa trải nghiệm người dùng.'
)
ON CONFLICT (id) DO NOTHING;
