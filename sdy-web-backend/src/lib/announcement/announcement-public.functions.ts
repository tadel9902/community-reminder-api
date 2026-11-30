import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  announcementScopeSchema,
  versionSchema,
  type ActiveAnnouncement,
} from "./announcement.types";
import { documentAssets } from "./announcement.document";
export const getActiveAnnouncement = createServerFn({ method: "GET" })
  .validator((input) => z.object({ scope: announcementScopeSchema }).parse(input ?? {}))
  .handler(async ({ data: input }): Promise<ActiveAnnouncement | null> => {
    const { setResponseHeader } = await import("@tanstack/react-start/server");
    setResponseHeader("Cache-Control", "private, no-store");
    const { announcementDb } = await import("./announcement.db.server");
    const { data, error } = await announcementDb.rpc(
      input.scope === "hesai" ? "active_hesai_announcement_version" : "active_announcement_version",
      {},
    );
    if (input.scope === "hesai" && error?.code === "PGRST202") return null;
    if (error) throw new Error("Thông báo tạm thời chưa sẵn sàng.");
    if (!data) return null;
    const version = versionSchema.parse(data);
    const { signAnnouncementAssets } = await import("./announcement.images.server");
    return {
      ...version,
      assets: await signAnnouncementAssets(documentAssets(version.payload.document)),
    };
  });
