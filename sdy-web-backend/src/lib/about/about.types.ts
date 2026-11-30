/**
 * FUNCTION ANALYSIS
 * Location: src/lib/about/about.types.ts
 * Responsibility: Khai báo types và interfaces cho trang giới thiệu (About Me) và hồ sơ quản trị.
 * Reusability: Có, dùng cho AboutMeView, AdminAboutTab và các Server Functions liên quan.
 * Performance: Type-only, không ảnh hưởng bundle.
 */

export interface AboutProfile {
  id: string;
  name: string;
  title: string;
  bio: string;
  status_text?: string | null | undefined;
  status_type?: "active" | "warning" | "danger" | null | undefined;
  quote?: string | null | undefined;
  skills: string[];
  social_links: {
    discord?: string;
    telegram?: string;
    facebook?: string;
    github?: string;
    [key: string]: string | undefined;
  };
  contact_email?: string | null | undefined;
  updated_at?: string | null | undefined;
}
