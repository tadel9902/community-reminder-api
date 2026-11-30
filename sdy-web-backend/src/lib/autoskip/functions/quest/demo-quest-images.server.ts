import type { DemoQuestImage } from "./demo-quest-images.functions";
import type { RawWovQuestItem } from "../../types";
import { fetchClanAvailableQuests } from "@/lib/wov/wov-clan.server";

let cached: DemoQuestImage[] = [];
let expires = 0;
let pending: Promise<DemoQuestImage[]> | undefined;
function imageUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 2048) return;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return;
    return url.href;
  } catch {
    return;
  }
}
export async function readDemoQuestImages(): Promise<DemoQuestImage[]> {
  if (Date.now() < expires) return cached;
  if (pending) return pending;
  pending = load()
    .catch(() => cached)
    .finally(() => {
      expires = Date.now() + 300_000;
      pending = undefined;
    });
  return pending;
}
async function load(): Promise<DemoQuestImage[]> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: roles, error: rolesError } = await supabaseAdmin
    .from("user_roles")
    .select("user_id")
    .eq("role", "admin");
  if (rolesError || !roles?.length) return cached;
  const { data, error } = await supabaseAdmin
    .from("clan_verifications")
    .select("clan_id, api_key")
    .in(
      "user_id",
      roles.map((row) => row.user_id),
    )
    .eq("verified", true)
    .order("verified_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data?.api_key) return cached;
  const quests: unknown = await fetchClanAvailableQuests(data.clan_id, data.api_key);
  if (!Array.isArray(quests)) return cached;
  cached = quests
    .slice(0, 12)
    .map((quest: RawWovQuestItem) => ({
      promoImageUrl: imageUrl(quest.promoImageUrl),
      iconUrl: imageUrl(quest.iconUrl),
      bannerUrl: imageUrl(quest.bannerUrl),
    }))
    .filter((item) => item.promoImageUrl || item.iconUrl || item.bannerUrl);
  return cached;
}
