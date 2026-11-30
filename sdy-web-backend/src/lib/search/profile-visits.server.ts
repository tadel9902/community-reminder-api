import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { normalizeSearchIp } from "@/integrations/supabase/search-ip";
import { getCookie, setCookie, getRequest } from "@tanstack/react-start/server";
import { signVisit, verifyVisit } from "./profile-visits.crypto.server";

export const visitSummarySchema = z.object({
  visits7d: z.number().int().nonnegative(),
  rank: z.number().int().positive().nullable(),
});
export const visitRankingSchema = z.array(
  z.object({
    playerId: z.string().uuid(),
    visits7d: z.number().int().nonnegative(),
    rank: z.number().int().positive(),
  }),
);
export async function visitRpc(
  operation: "summary" | "record" | "rankings",
  args: Record<string, string | number>,
) {
  if (import.meta.env.DEV) {
    const { localVisitRpc } = await import("./profile-visits.dev.server");
    return localVisitRpc(operation, args);
  }
  const db = supabaseAdmin as unknown as SupabaseClient;
  const names = {
    summary: "profile_visit_summary",
    record: "record_profile_visit",
    rankings: "profile_visit_rankings",
  };
  const params =
    operation === "summary"
      ? { p_player: args["player"] }
      : operation === "rankings"
        ? { p_limit: args["limit"] ?? 6 }
        : { p_player: args["player"], p_hash: args["hash"], p_day: args["day"] };
  const { data, error } = await db.rpc(names[operation], params);
  if (error) throw new Error("Visit service unavailable");
  return data as unknown;
}
export async function issueProfileVisit(playerId: string, userId: string | null) {
  try {
    let identity = userId ? `user:${userId}` : "";
    if (!identity) {
      const ip = normalizeSearchIp(getRequest().headers.get("cf-connecting-ip"));
      if (ip !== "unknown") identity = `network:${ip}`;
      else if (import.meta.env.DEV) {
        let browser = getCookie("sdy-local-visit");
        if (!browser || !/^[a-f0-9-]{36}$/.test(browser)) {
          browser = crypto.randomUUID();
          setCookie("sdy-local-visit", browser, {
            httpOnly: true,
            sameSite: "lax",
            path: "/",
            maxAge: 86400 * 30,
          });
        }
        identity = `local:${browser}`;
      } else return undefined;
    }
    return await signVisit(playerId, identity);
  } catch {
    return undefined;
  }
}
export async function recordVisitTicket(ticket: string) {
  const receipt = await verifyVisit(ticket);
  if (Date.now() < receipt.e - 10 * 60_000 + 2000) throw new Error("Visit not ready");
  const result = z
    .object({ counted: z.boolean(), summary: visitSummarySchema })
    .parse(await visitRpc("record", { player: receipt.p, hash: receipt.v, day: receipt.d }));
  return { ...result, playerId: receipt.p };
}
