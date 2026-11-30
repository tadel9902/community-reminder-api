import { requireAdminAccess } from "@/integrations/supabase/access-middleware";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { AboutProfile } from "./about.types";
import { DEFAULT_ABOUT_PROFILE } from "./about.constants";

/**
 * FUNCTION ANALYSIS
 * Location: src/lib/about/about.functions.ts
 * Responsibility: Server Functions cung cấp dữ liệu giới thiệu (About Me) và cập nhật thông tin giới thiệu dành cho Admin.
 * Reusability: Có, dùng cho trang /about hiển thị công khai và tab Cấu hình Về tôi trong Admin CRM.
 * Performance: Tối ưu với truy vấn nhẹ trên bản ghi 'default' của bảng about_profile và fallback an toàn.
 */

/** Xác minh quyền Admin thông qua bảng user_roles */

/** 1. Lấy thông tin giới thiệu công khai */
export const getAboutProfile = createServerFn({ method: "GET" }).handler(
  async (): Promise<AboutProfile> => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data, error } = await supabaseAdmin
        .from("about_profile")
        .select("*")
        .eq("id", "default")
        .maybeSingle();

      if (error || !data) {
        return DEFAULT_ABOUT_PROFILE;
      }

      return {
        id: data.id,
        name: data.name || DEFAULT_ABOUT_PROFILE.name,
        title: data.title || DEFAULT_ABOUT_PROFILE.title,
        bio: data.bio || DEFAULT_ABOUT_PROFILE.bio,
        status_text: data.status_text ?? DEFAULT_ABOUT_PROFILE.status_text,
        status_type:
          (data.status_type as "active" | "warning" | "danger") ??
          DEFAULT_ABOUT_PROFILE.status_type,
        quote: data.quote ?? DEFAULT_ABOUT_PROFILE.quote,
        skills: Array.isArray(data.skills) ? data.skills : DEFAULT_ABOUT_PROFILE.skills,
        social_links:
          typeof data.social_links === "object" && data.social_links !== null
            ? (data.social_links as Record<string, string>)
            : DEFAULT_ABOUT_PROFILE.social_links,
        contact_email: data.contact_email ?? DEFAULT_ABOUT_PROFILE.contact_email,
        updated_at: data.updated_at ?? undefined,
      };
    } catch {
      return DEFAULT_ABOUT_PROFILE;
    }
  },
);

export const updateAboutProfileSchema = z.object({
  userId: z.string().uuid("User ID không hợp lệ"),
  name: z.string().min(1, "Tên không được để trống").max(60),
  title: z.string().min(1, "Tiêu đề không được để trống").max(100),
  bio: z.string().min(1, "Tiểu sử không được để trống").max(2000),
  status_text: z.string().max(100).optional().default("Đang trực tuyến • Sẵn sàng sáng tạo"),
  status_type: z.enum(["active", "warning", "danger"]).default("active"),
  quote: z.string().max(300).optional().default(""),
  skills: z.array(z.string().trim().min(1)).default([]),
  social_links: z.record(z.string()).default({}),
  contact_email: z.string().email("Email không hợp lệ").or(z.literal("")).default(""),
});

/** 2. Cập nhật thông tin giới thiệu (Chỉ Admin) */
export const updateAboutProfile = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data: unknown) => updateAboutProfileSchema.parse(data))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const payload = {
      name: data.name,
      title: data.title,
      bio: data.bio,
      status_text: data.status_text,
      status_type: data.status_type,
      quote: data.quote,
      skills: data.skills,
      social_links: data.social_links,
      contact_email: data.contact_email,
      updated_at: new Date().toISOString(),
    };

    const { data: updated, error } = await supabaseAdmin
      .from("about_profile")
      .upsert({ id: "default", ...payload })
      .select("*")
      .single();

    if (error) {
      throw new Error(`Cập nhật thông tin giới thiệu thất bại: ${error.message}`);
    }

    return {
      success: true,
      profile: updated as unknown as AboutProfile,
    };
  });
