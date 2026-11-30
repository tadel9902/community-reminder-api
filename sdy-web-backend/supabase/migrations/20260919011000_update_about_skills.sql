-- Migration: Cập nhật danh sách kỹ năng Designer và Code cho bản ghi mặc định của about_profile
UPDATE public.about_profile
SET skills = ARRAY[
  'UI/UX Design',
  'Figma & Design Systems',
  'Motion & Animation',
  'Neo-Brutalism & Modern Web',
  'Brand Identity & Graphics',
  'React 19 & Next.js',
  'TypeScript',
  'Tailwind CSS v4',
  'Node.js & Nitro Backend',
  'Automation Bot & Scripting',
  'Reverse Engineering',
  'Wolvesville API Engine',
  'Cloudflare Workers & Edge',
  'PostgreSQL & Supabase',
  'Chrome Extension (Manifest V3)'
],
updated_at = now()
WHERE id = 'default';
