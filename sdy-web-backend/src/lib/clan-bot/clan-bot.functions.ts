import { createServerFn } from "@tanstack/react-start";
import { requireAdminAccess } from "@/integrations/supabase/access-middleware";
import {
  clanBotInspectSchema,
  clanBotSaveSchema,
  clanBotToggleSchema,
  verifyClanBotSchema,
} from "./clan-bot.types";

export const fetchClanBotStatusFn = createServerFn({ method: "GET" })
  .middleware([requireAdminAccess])
  .handler(async () => (await import("./clan-bot.admin.server")).configStatus());
export const inspectClanBotKeyFn = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data: unknown) => clanBotInspectSchema.parse(data))
  .handler(async ({ data }) => {
    try {
      return await (await import("./clan-bot.admin.server")).inspectKey(data.apiKey, data.clanId);
    } catch {
      throw new Error("Không kiểm tra được key hoặc quyền đọc clan. Key hiện tại được giữ nguyên.");
    }
  });
export const saveClanBotKeyFn = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data: unknown) => clanBotSaveSchema.parse(data))
  .handler(async ({ data, context }) => {
    try {
      return await (
        await import("./clan-bot.admin.server")
      ).updateKey(data.apiKey, data.clanId, data.revision, context.userId);
    } catch {
      throw new Error(
        "Không lưu được key. Kiểm tra quyền clan và tải lại cấu hình; key cũ được giữ nguyên.",
      );
    }
  });
export const toggleClanBotFn = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data: unknown) => clanBotToggleSchema.parse(data))
  .handler(async ({ data, context }) =>
    (await import("./clan-bot.admin.server")).toggleConfig(
      data.enabled,
      data.revision,
      context.userId,
    ),
  );
export const verifyClanBotFn = createServerFn({ method: "POST" })
  .validator((data: unknown) => verifyClanBotSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const request = getRequest() as Request & { cf?: unknown };
    const ip = request.cf ? request.headers.get("CF-Connecting-IP") || undefined : undefined;
    return (await import("./clan-bot.verify.server")).verifyClanBot(data.playerId, data.nonce, ip);
  });
