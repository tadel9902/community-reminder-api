import { requireAdminAccess } from "@/integrations/supabase/access-middleware";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const apiKeySchema = z.string().trim().min(5).max(512);
const clanIdSchema = z.string().uuid();
const clanSchema = z.object({ id: clanIdSchema, name: z.string().min(1) });
const publicColumns = "clan_id, clan_name, enabled";
const userScope = z.object({ userId: z.string().uuid() });
const basicTickResult = z.object({
  clanId: z.string(),
  status: z.enum(["BASIC_SKIPPED", "BASIC_WAITING", "BASIC_DISABLED", "BASIC_ERROR"]),
});

async function authorizedClans(apiKey: string) {
  const { fetchBotAuthorizedClans } = await import("@/lib/wov/server");
  const raw = await fetchBotAuthorizedClans(apiKey, AbortSignal.timeout(10_000));
  return raw.flatMap((entry: unknown) => {
    const clan = clanSchema.safeParse(entry);
    return clan.success ? [clan.data] : [];
  });
}

export const findBasicClans = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) => userScope.extend({ apiKey: apiKeySchema }).parse(data))
  .handler(async ({ data }) => {
    const clans = await authorizedClans(data.apiKey);
    if (!clans.length) throw new Error("API key không mở được danh sách clan trên Wolvesville.");
    return clans;
  });

export const listBasicClans = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) => userScope.parse(data))
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("autoskip_basic_clans")
      .select(publicColumns)
      .eq("user_id", context.userId)
      .order("clan_name");
    if (error) throw new Error("Không tải được danh sách clan.");
    return data;
  });

export const getBasicTickLog = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) => userScope.parse(data))
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [{ data: clans, error: clanError }, { data: ticks, error: tickError }] =
      await Promise.all([
        supabaseAdmin
          .from("autoskip_basic_clans")
          .select("clan_id, clan_name")
          .eq("user_id", context.userId),
        supabaseAdmin
          .from("autoskip_tick_logs")
          .select("ran_at, results")
          .order("ran_at", { ascending: false })
          .limit(12),
      ]);
    if (clanError || tickError) throw new Error("Không tải được nhật ký AutoSkip Basic.");

    const clanNames = new Map(clans.map(({ clan_id, clan_name }) => [clan_id, clan_name]));
    const entries = ticks
      .flatMap(({ ran_at, results }) =>
        (Array.isArray(results) ? results : []).flatMap((result) => {
          const parsed = basicTickResult.safeParse(result);
          if (!parsed.success) return [];
          const { clanId, status } = parsed.data;
          const clanName = clanNames.get(clanId);
          return clanName === undefined ? [] : [{ ranAt: ran_at, clanId, clanName, status }];
        }),
      )
      .slice(0, 8);

    const lastTickAt = ticks[0]?.ran_at ?? null;
    return {
      lastTickAt,
      isStalled: lastTickAt !== null && Date.now() - Date.parse(lastTickAt) > 5 * 60 * 1000,
      entries,
    };
  });

export const saveBasicClan = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) => userScope.extend({ apiKey: apiKeySchema, clanId: clanIdSchema }).parse(data))
  .handler(async ({ data, context }) => {
    const clans = await authorizedClans(data.apiKey);
    const clan = clans.find(({ id }) => id === data.clanId);
    if (!clan) throw new Error("API key không có quyền với clan đã chọn.");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("autoskip_basic_clans")
      .upsert(
        { user_id: context.userId, clan_id: clan.id, clan_name: clan.name, api_key: data.apiKey },
        { onConflict: "user_id,clan_id" },
      );
    if (error?.code === "23505") throw new Error("Clan đã được thiết lập AutoSkip Basic.");
    if (error) throw new Error("Không lưu được API key.");
    return { success: true };
  });

export const changeBasicClan = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) =>
    userScope
      .extend({ clanId: clanIdSchema, action: z.enum(["enable", "disable", "remove"]) })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const table = supabaseAdmin.from("autoskip_basic_clans");
    const query =
      data.action === "remove"
        ? table.delete()
        : table.update({ enabled: data.action === "enable" });
    const { data: row, error } = await query
      .eq("user_id", context.userId)
      .eq("clan_id", data.clanId)
      .select("clan_id")
      .maybeSingle();
    if (error || !row) throw new Error("Không cập nhật được clan.");
    return { success: true };
  });
