import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { visitRankingSchema, visitRpc } from "./profile-visits.server";

export async function rankedVerifiedProfiles() {
  try {
    if (import.meta.env.DEV) {
      const { data, error } = await supabaseAdmin
        .from("profile_music_links")
        .select("player_id, verified_at")
        .order("verified_at", { ascending: false })
        .limit(1000);
      if (error) throw error;
      const { seedLocalVerified } = await import("./profile-visits.dev.server");
      await seedLocalVerified(data ?? []);
    }
    return visitRankingSchema.parse(await visitRpc("rankings", { limit: 6 }));
  } catch {
    // Unapplied migration/outage must not invent counts or break player discovery.
    return null;
  }
}
