import { z } from "zod";
import { documentSchema, safeAnnouncementUrl } from "./announcement.document";
export const announcementScopeSchema = z.enum(["web", "hesai"]).default("web");
export type AnnouncementScope = z.infer<typeof announcementScopeSchema>;

export type { AnnouncementNode } from "./announcement.document";
export const announcementPayloadSchema = z
  .object({
    title: z.string().trim().min(1, "Vui lòng nhập tiêu đề.").max(120),
    document: documentSchema,
    type: z.enum(["info", "warning", "success", "danger"]),
    showDismissButton: z.boolean(),
    action: z
      .object({ label: z.string().trim().min(1).max(60), url: safeAnnouncementUrl })
      .strict()
      .nullable(),
  })
  .strict();
export const announcementDraftSchema = announcementPayloadSchema.extend({
  title: z.string().trim().max(120),
});
export const imageAssetSchema = z.object({
  id: z.string().uuid(),
  path: z.string(),
  width: z.number().int(),
  height: z.number().int(),
  bytes: z.number().int(),
  url: z.string().optional(),
});
export const versionSchema = z.object({
  id: z.string().uuid(),
  announcement_id: z.string().uuid(),
  version: z.number().int(),
  payload: announcementPayloadSchema,
  starts_at: z.string(),
  ends_at: z.string().nullable(),
  published_at: z.string(),
  published_by: z.string().nullable(),
  cancelled_at: z.string().nullable(),
  legacy_updated_at: z.string().nullable(),
});
export type AnnouncementPayload = z.infer<typeof announcementPayloadSchema>;
export type AnnouncementAsset = z.infer<typeof imageAssetSchema>;
export type AnnouncementVersion = z.infer<typeof versionSchema>;
export type ActiveAnnouncement = AnnouncementVersion & { assets: AnnouncementAsset[] };
export type AnnouncementWorkspace = {
  announcementId: string;
  enabled: boolean;
  draft: AnnouncementPayload;
  draftUpdatedAt: string | null;
  versions: AnnouncementVersion[];
  assets: AnnouncementAsset[];
  serverNow: string;
};
