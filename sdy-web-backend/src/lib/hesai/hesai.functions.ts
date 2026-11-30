import { createMiddleware, createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  verifyHesaiLicenseSchema,
  addHesaiUserSchema,
  deleteHesaiUserSchema,
  extendHesaiUserSchema,
  updateHesaiUserStatusSchema,
} from "./hesai.types";

const requireHesaiAdmin = createMiddleware({ type: "function" })
  .middleware([requireSupabaseAuth])
  .server(async ({ context, next }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId)
      .eq("role", "admin");
    if (error || !data?.length) throw new Error("403 Forbidden: Admin required");
    return next();
  });

export const fetchHesaiUsersFn = createServerFn({ method: "GET" })
  .middleware([requireHesaiAdmin])
  .handler(async () => {
    const { getHesaiUsers } = await import("./hesai.server");
    return getHesaiUsers();
  });

export const addHesaiUserFn = createServerFn({ method: "POST" })
  .middleware([requireHesaiAdmin])
  .validator((data: unknown) => addHesaiUserSchema.parse(data))
  .handler(async ({ data }) => {
    const { addHesaiUser } = await import("./hesai.server");
    await addHesaiUser(data.playerId, data.days);
    return { success: true };
  });

export const updateHesaiUserStatusFn = createServerFn({ method: "POST" })
  .middleware([requireHesaiAdmin])
  .validator((data: unknown) => updateHesaiUserStatusSchema.parse(data))
  .handler(async ({ data }) => {
    const { updateHesaiUserStatus } = await import("./hesai.server");
    await updateHesaiUserStatus(data.playerId, data.status);
    return { success: true };
  });

export const extendHesaiUserFn = createServerFn({ method: "POST" })
  .middleware([requireHesaiAdmin])
  .validator((data: unknown) => extendHesaiUserSchema.parse(data))
  .handler(async ({ data }) => {
    const { extendHesaiUser } = await import("./hesai.server");
    await extendHesaiUser(data.playerId, data.days);
    return { success: true };
  });

export const deleteHesaiUserFn = createServerFn({ method: "POST" })
  .middleware([requireHesaiAdmin])
  .validator((data: unknown) => deleteHesaiUserSchema.parse(data))
  .handler(async ({ data }) => {
    const { deleteHesaiUser } = await import("./hesai.server");
    await deleteHesaiUser(data.playerId);
    return { success: true };
  });

/** Public license check; management functions above require an authenticated admin. */
export const verifyHesaiLicenseFn = createServerFn({ method: "POST" })
  .validator((data: unknown) => verifyHesaiLicenseSchema.parse(data))
  .handler(async ({ data }) => {
    const { verifyHesaiLicense } = await import("./hesai.server");
    return verifyHesaiLicense(data.playerId, data.nonce);
  });
