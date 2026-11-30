import { createMiddleware } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertUserScope } from "./access-policy";

export const requireUserScope = createMiddleware({ type: "function" })
  .middleware([requireSupabaseAuth])
  .server(async ({ data, context, next }) => {
    assertUserScope(context.userId, data);
    return next();
  });

export const requireAdminAccess = createMiddleware({ type: "function" })
  .middleware([requireUserScope])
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

export const requireClanAccess = createMiddleware({ type: "function" })
  .middleware([requireUserScope])
  .server(async ({ data, context, next }) => {
    const { z } = await import("zod");
    const { clanId } = z.object({ clanId: z.string().trim().min(1) }).parse(data);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: clan, error } = await supabaseAdmin
      .from("clan_verifications")
      .select("clan_id")
      .eq("user_id", context.userId)
      .eq("clan_id", clanId)
      .eq("verified", true)
      .maybeSingle();
    if (error || !clan) throw new Error("403 Forbidden: Clan access denied");
    return next();
  });
