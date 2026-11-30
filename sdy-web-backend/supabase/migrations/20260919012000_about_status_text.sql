-- Migration: Thêm cột status_text vào bảng about_profile để Admin tùy chỉnh nhãn trạng thái
ALTER TABLE public.about_profile 
ADD COLUMN IF NOT EXISTS status_text text DEFAULT 'Đang trực tuyến • Sẵn sàng sáng tạo';

UPDATE public.about_profile
SET status_text = 'Đang trực tuyến • Sẵn sàng sáng tạo'
WHERE id = 'default' AND (status_text IS NULL OR status_text = '');
