import { z } from "zod";

export const abuseReportSchema = z.object({
  subjects: z.array(
    z.object({
      subject_key: z.string(),
      ip_address: z.string(),
      user_id: z.string().nullable(),
      denied_count: z.number(),
      first_denied_at: z.string(),
      last_seen_at: z.string(),
      blocked_until: z.string().nullable(),
      review_action: z.enum(["approved", "dismissed"]).nullable().default(null),
      reviewed_at: z.string().nullable().default(null),
      reviewed_by: z.string().nullable().default(null),
    }),
  ),
  events: z.array(
    z.object({
      id: z.string(),
      subject_key: z.string(),
      created_at: z.string(),
      event_type: z.enum([
        "quota_denied",
        "auto_block",
        "admin_block",
        "admin_unblock",
        "admin_approve",
        "admin_dismiss",
        "admin_delete",
      ]),
      evidence: z.record(z.unknown()).transform((value) => JSON.stringify(value, null, 2)),
    }),
  ),
});
export type SearchAbuseReport = z.infer<typeof abuseReportSchema>;
export type SearchAbuseReviewAction = "approved" | "dismissed" | "deleted";
