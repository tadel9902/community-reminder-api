import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { toCard, wovFetch } from "@/lib/wov/server";
import type { VerifiedPlayerPoster } from "./search.types";
import { rankedVerifiedProfiles } from "./profile-showcase-ranking.server";

const TTL = 5 * 60_000;
let cached: VerifiedPlayerPoster[] = [];
let expiresAt = 0;
let retryAt = 0;
let inFlight: Promise<VerifiedPlayerPoster[]> | undefined;
let generation = 0;
export function invalidateVerifiedPosters() {
  expiresAt = 0;
  generation += 1;
}
const identities = new Map<string, { player: { id: string; username: string }; expires: number }>();
const identityRequests = new Map<string, Promise<{ id: string; username: string } | null>>();
async function posterIdentity(id: string) {
  const saved = identities.get(id);
  if (saved && saved.expires > Date.now()) return saved.player;
  const pending = identityRequests.get(id);
  if (pending) return pending;
  const request = (async () => {
    const raw = await wovFetch(`players/${id}`, undefined, AbortSignal.timeout(8000));
    if (raw?.id !== id || !raw.username) return null;
    const card = toCard(raw);
    const player = { id: card.id, username: card.username };
    if (identities.size >= 100) identities.delete(identities.keys().next().value!);
    identities.set(id, { player, expires: Date.now() + TTL });
    return player;
  })().finally(() => identityRequests.delete(id));
  identityRequests.set(id, request);
  return request;
}

async function loadPosters(): Promise<VerifiedPlayerPoster[]> {
  const rankings = await rankedVerifiedProfiles();
  const query = supabaseAdmin
    .from("profile_music_links")
    .select("player_id, profile_music_tracks(track_id, title)");
  const { data, error } = rankings
    ? await query
        .in(
          "player_id",
          rankings.map((r) => r.playerId),
        )
        .limit(6)
    : await query
        .order("verified_at", { ascending: false })
        .order("player_id", { ascending: true })
        .limit(6);
  if (error) throw new Error("Chưa tải được gợi ý. Vui lòng thử lại sau.");
  const track = z.object({ track_id: z.string().regex(/^[A-Za-z0-9]{22}$/), title: z.string() });
  const links = z
    .array(
      z.object({
        player_id: z.string().uuid(),
        profile_music_tracks: z.union([track, z.array(track)]).nullable(),
      }),
    )
    .parse(data ?? []);
  const posters = await Promise.all(
    links.map(async ({ player_id, profile_music_tracks }): Promise<VerifiedPlayerPoster | null> => {
      try {
        const player = await posterIdentity(player_id);
        if (!player) return null;
        const ranking = rankings?.find((r) => r.playerId === player.id);
        const music = Array.isArray(profile_music_tracks)
          ? profile_music_tracks[0]
          : profile_music_tracks;
        return {
          id: player.id,
          username: player.username,
          music: music ? { trackId: music.track_id, title: music.title, thumbnailUrl: null } : null,
          verified: true,
          ...(ranking ? { rank: ranking.rank, visits7d: ranking.visits7d } : {}),
        };
      } catch {
        return null;
      }
    }),
  );
  const available = posters.filter((poster): poster is VerifiedPlayerPoster => poster !== null);
  if (links.length && !available.length)
    throw new Error("Chưa tải được gợi ý. Vui lòng thử lại sau.");
  return rankings ? available.sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99)) : available;
}

/** One bounded cache per server instance, including single-flight cold starts. No DB snapshots. */
export function getVerifiedPosters(): Promise<VerifiedPlayerPoster[]> {
  if (Date.now() < expiresAt) return Promise.resolve(cached);
  if (inFlight) return inFlight;
  if (Date.now() < retryAt)
    return Promise.reject(new Error("Chưa tải được gợi ý. Vui lòng thử lại sau."));
  const startedGeneration = generation;
  inFlight = loadPosters()
    .then((posters) => {
      cached = posters;
      expiresAt = startedGeneration === generation ? Date.now() + TTL : 0;
      return posters;
    })
    .catch((error: unknown) => {
      retryAt = Date.now() + 30_000;
      throw error;
    })
    .finally(() => {
      inFlight = undefined;
    });
  return inFlight;
}
