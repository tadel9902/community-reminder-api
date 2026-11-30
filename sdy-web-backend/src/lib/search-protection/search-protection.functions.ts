import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAdminAccess } from "@/integrations/supabase/access-middleware";
import { abuseReportSchema } from "./search-protection.types";

const subjectKeySchema = z.string().regex(/^(guest|user):[a-f0-9]{64}$/);

export const reviewSearchAbuse = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) =>
    z
      .object({
        subjectKeys: z.array(subjectKeySchema).max(50),
        action: z.enum(["approved", "dismissed", "deleted"]),
        reason: z.string().trim().max(500).default(""),
        all: z.boolean().default(false),
      })
      .refine((value) =>
        value.all
          ? value.action === "dismissed" && value.subjectKeys.length === 0
          : value.subjectKeys.length > 0,
      )
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { searchProtectionDb } = await import("@/integrations/supabase/search-budget.server");
    const { data: count, error } = await searchProtectionDb.rpc("review_search_abuse", {
      p_subject_keys: data.subjectKeys,
      p_action: data.action,
      p_reason: data.reason,
      p_admin_id: context.userId,
      p_all: data.all,
    });
    if (error) throw new Error("Không thể lưu kết quả xem xét cảnh báo.");
    return { count: z.number().int().nonnegative().parse(count) };
  });

export const getSearchAbuseReport = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) => z.object({ subjectKey: subjectKeySchema.optional() }).parse(data))
  .handler(async ({ data }) => {
    const { searchProtectionDb } = await import("@/integrations/supabase/search-budget.server");
    const { data: report, error } = await searchProtectionDb.rpc("get_search_abuse_report", {
      p_subject_key: (data.subjectKey ?? null) as string,
    });
    if (error) throw new Error("Không thể tải nhật ký bảo vệ dữ liệu.");
    return abuseReportSchema.parse(report);
  });

export const setSearchAbuseBlock = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) =>
    z
      .object({
        subjectKey: subjectKeySchema,
        minutes: z.number().int().min(0).max(1440),
        reason: z.string().trim().max(500).default(""),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { searchProtectionDb } = await import("@/integrations/supabase/search-budget.server");
    const { data: updated, error } = await searchProtectionDb.rpc("set_search_abuse_block", {
      p_subject_key: data.subjectKey,
      p_minutes: data.minutes,
      p_reason: data.reason,
      p_admin_id: context.userId,
    });
    if (error || !updated) throw new Error("Không thể cập nhật trạng thái chặn.");
    return { success: true };
  });
