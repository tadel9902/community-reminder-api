import type { AboutProfile } from "./about.types";

/**
 * FUNCTION ANALYSIS
 * Location: src/lib/about/about.constants.ts
 * Responsibility: Khai báo hồ sơ giới thiệu mặc định (fallback khi chưa cấu hình trong DB).
 * Reusability: Có, dùng cho getAboutProfile và trang hiển thị About.
 * Performance: Constant tĩnh, tái sử dụng không re-allocate.
 */

export const DEFAULT_ABOUT_PROFILE: AboutProfile = {
  id: "default",
  name: "Somedieyoung",
  title: "Developer & Wolvesville Automation Creator",
  bio: "Chào mừng bạn đến với góc nhỏ của Somedieyoung. Nơi chia sẻ các công cụ, tiện ích và dự án xoay quanh Wolvesville và cộng đồng.",
  status_text: "Đang trực tuyến • Sẵn sàng sáng tạo",
  status_type: "active",
  quote: "Không ngừng sáng tạo, đam mê kỹ nghệ ngược và tối ưu hóa trải nghiệm người dùng.",
  skills: [
    "UI/UX Design",
    "Figma & Design Systems",
    "Motion & Animation",
    "Neo-Brutalism & Modern Web",
    "Brand Identity & Graphics",
    "React 19 & Next.js",
    "TypeScript",
    "Tailwind CSS v4",
    "Node.js & Nitro Backend",
    "Automation Bot & Scripting",
    "Reverse Engineering",
    "Wolvesville API Engine",
    "Cloudflare Workers & Edge",
    "PostgreSQL & Supabase",
    "Chrome Extension (Manifest V3)",
  ],
  social_links: {
    discord: "https://example.invalid/discord",
    telegram: "",
    facebook: "",
    github: "https://github.com/somedieyoung",
  },
  contact_email: "contact@example.invalid",
};
