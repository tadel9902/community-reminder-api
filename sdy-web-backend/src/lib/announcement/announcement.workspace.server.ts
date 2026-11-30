import { z } from "zod";
import { announcementDb } from "./announcement.db.server";
import {
  type AnnouncementScope,
  announcementDraftSchema,
  versionSchema,
  type AnnouncementWorkspace,
} from "./announcement.types";
import { documentAssets } from "./announcement.document";
import { signAnnouncementAssets } from "./announcement.images.server";
export async function readAnnouncementWorkspace(
  scope: AnnouncementScope = "web",
): Promise<AnnouncementWorkspace> {
  const { data, error } = await announcementDb.rpc(
    scope === "hesai" ? "hesai_announcement_workspace" : "announcement_workspace",
    {},
  );
  if (scope === "hesai" && error?.code === "PGRST202")
    throw new Error(
      "Cần áp dụng migration 20261017090000_hesai_announcements.sql để bật quản lý thông báo HeSai.",
    );
  if (error) throw new Error("Không tải được cấu hình thông báo.");
  const result = z
    .object({
      state: z.object({
        announcement_id: z.string().uuid(),
        enabled: z.boolean(),
        draft: announcementDraftSchema,
        draft_updated_at: z.string().nullable(),
      }),
      versions: z.array(versionSchema),
      serverNow: z.string(),
    })
    .parse(data);
  const ids = [
    ...new Set(
      [
        documentAssets(result.state.draft.document),
        ...result.versions.map((version) => documentAssets(version.payload.document)),
      ].flat(),
    ),
  ];
  return {
    announcementId: result.state.announcement_id,
    enabled: result.state.enabled,
    draft: result.state.draft,
    draftUpdatedAt: result.state.draft_updated_at,
    versions: result.versions,
    assets: await signAnnouncementAssets(ids, 86400),
    serverNow: result.serverNow,
  };
}
