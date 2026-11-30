import { requireAdminAccess } from "@/integrations/supabase/access-middleware";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  announcementScopeSchema,
  announcementDraftSchema,
  announcementPayloadSchema,
} from "./announcement.types";
import { documentAssets, documentText } from "./announcement.document";

export const getAdminAnnouncement = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) => z.object({ scope: announcementScopeSchema }).parse(data))
  .handler(async ({ data }) => {
    const { readAnnouncementWorkspace } = await import("./announcement.workspace.server");
    return readAnnouncementWorkspace(data.scope);
  });

export const saveAnnouncementDraft = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) =>
    z
      .object({
        scope: announcementScopeSchema,
        payload: announcementDraftSchema,
        expected: z.string().datetime({ offset: true }).nullable(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { announcementDb } = await import("./announcement.db.server");
    const { signAnnouncementAssets } = await import("./announcement.images.server");
    await signAnnouncementAssets(documentAssets(data.payload.document));
    const { error } = await announcementDb.rpc(
      data.scope === "hesai" ? "manage_hesai_announcement" : "manage_announcement",
      {
        p_operation: "draft",
        p_payload: data.payload,
        p_actor: context.userId,
        p_expected: data.expected,
      },
    );
    if (error)
      throw new Error(
        "Không lưu được nháp. Có thể Admin khác vừa chỉnh sửa; hãy tải lại trước khi lưu.",
      );
    const { readAnnouncementWorkspace } = await import("./announcement.workspace.server");
    return readAnnouncementWorkspace(data.scope);
  });

export const publishAnnouncement = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) =>
    z
      .object({
        scope: announcementScopeSchema,
        payload: announcementPayloadSchema.refine(
          (payload) =>
            documentText(payload.document).trim().length > 0 ||
            documentAssets(payload.document).length > 0,
          "Thông báo cần nội dung hoặc ảnh.",
        ),
        expected: z.string().datetime({ offset: true }).nullable(),
        startsAt: z.string().datetime({ offset: true }).nullable(),
        endsAt: z.string().datetime({ offset: true }).nullable(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { announcementDb } = await import("./announcement.db.server");
    const { signAnnouncementAssets } = await import("./announcement.images.server");
    await signAnnouncementAssets(documentAssets(data.payload.document));
    const { error } = await announcementDb.rpc(
      data.scope === "hesai" ? "manage_hesai_announcement" : "manage_announcement",
      {
        p_operation: "publish",
        p_payload: data.payload,
        p_actor: context.userId,
        p_expected: data.expected,
        p_starts: data.startsAt,
        p_ends: data.endsAt,
      },
    );
    if (error)
      throw new Error(
        "Không phát hành được. Kiểm tra lịch, hủy lịch đang chờ hoặc tải lại nháp mới nhất.",
      );
    const { readAnnouncementWorkspace } = await import("./announcement.workspace.server");
    return readAnnouncementWorkspace(data.scope);
  });

export const cancelAnnouncementSchedule = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) =>
    z.object({ scope: announcementScopeSchema, versionId: z.string().uuid() }).parse(data),
  )
  .handler(async ({ data, context }) => {
    const { announcementDb } = await import("./announcement.db.server");
    const { error } = await announcementDb.rpc(
      data.scope === "hesai" ? "manage_hesai_announcement" : "manage_announcement",
      {
        p_operation: "cancel",
        p_actor: context.userId,
        p_version: data.versionId,
      },
    );
    if (error) throw new Error("Không hủy được lịch; phiên bản có thể đã bắt đầu phát hành.");
    const { readAnnouncementWorkspace } = await import("./announcement.workspace.server");
    return readAnnouncementWorkspace(data.scope);
  });

export const setAnnouncementEnabled = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) =>
    z.object({ scope: announcementScopeSchema, enabled: z.boolean() }).parse(data),
  )
  .handler(async ({ data, context }) => {
    const { announcementDb } = await import("./announcement.db.server");
    const { error } = await announcementDb.rpc(
      data.scope === "hesai" ? "manage_hesai_announcement" : "manage_announcement",
      {
        p_operation: "toggle",
        p_actor: context.userId,
        p_enabled: data.enabled,
      },
    );
    if (error) throw new Error("Không đổi được trạng thái thông báo.");
    return { enabled: data.enabled };
  });

export const uploadAnnouncementImage = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) =>
    z
      .object({
        base64: z
          .string()
          .min(1)
          .max(478000)
          .regex(/^[A-Za-z0-9+/]+={0,2}$/),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { uploadAnnouncementAsset } = await import("./announcement.images.server");
    return uploadAnnouncementAsset(data.base64, context.userId);
  });
