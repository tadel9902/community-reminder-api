import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { createHash } from "node:crypto";
import type { ClanBotConfig } from "./clan-bot.types";

export async function readConfig(): Promise<ClanBotConfig | null> {
  const { data, error } = await supabaseAdmin
    .from("custom_clan_bot_config")
    .select("*")
    .eq("product", "xxxibgdrgn")
    .maybeSingle();
  if (error) throw new Error("Custom bot configuration unavailable");
  return data as ClanBotConfig | null;
}
export async function saveConfig(config: ClanBotConfig, previousRevision: number) {
  if (!previousRevision) {
    const { error } = await supabaseAdmin.from("custom_clan_bot_config").insert(config);
    if (error) throw new Error("Configuration changed; reload before saving");
    return;
  }
  const { data, error } = await supabaseAdmin
    .from("custom_clan_bot_config")
    .update(config)
    .eq("product", "xxxibgdrgn")
    .eq("revision", previousRevision)
    .select("revision")
    .maybeSingle();
  if (error || !data) throw new Error("Configuration changed; reload before saving");
}
export async function consumeQuota(playerId: string, trustedIp?: string) {
  const buckets = [{ bucket: `player:${playerId}`, limit: 30 }];
  if (trustedIp)
    buckets.push({
      bucket: `ip:${createHash("sha256").update(trustedIp).digest("hex")}`,
      limit: 120,
    });
  for (const bucket of buckets) {
    const { data, error } = await supabaseAdmin.rpc("consume_custom_clan_bot_quota", {
      bucket_key: bucket.bucket,
      bucket_limit: bucket.limit,
    });
    if (error) throw new Error("Quota service unavailable");
    if (!data) return false;
  }
  return true;
}
