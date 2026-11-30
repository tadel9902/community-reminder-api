-- Migration: Thêm cột status_type để hỗ trợ 3 loại màu trạng thái (active, warning, danger)
ALTER TABLE public.about_profile 
ADD COLUMN IF NOT EXISTS status_type text DEFAULT 'active';

UPDATE public.about_profile
SET status_type = 'active'
WHERE id = 'default' AND (status_type IS NULL OR status_type = '');
