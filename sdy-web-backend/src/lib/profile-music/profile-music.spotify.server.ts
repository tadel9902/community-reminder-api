import { z } from "zod";
import { spotifyTrackId, type ProfileMusic } from "./profile-music.types";

const titleSchema = z.string().trim().min(1).max(500);
function thumbnail(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const image = new URL(value);
    return image.protocol === "https:" &&
      !image.username &&
      !image.password &&
      !image.port &&
      (image.hostname === "i.scdn.co" ||
        image.hostname.endsWith(".scdn.co") ||
        image.hostname.endsWith(".spotifycdn.com"))
      ? image.href
      : null;
  } catch {
    return null;
  }
}

async function readOfficialSpotify(url: string, accept: string, maxBytes: number): Promise<string> {
  let response: Response;
  try {
    response = await fetch(url, {
      signal: AbortSignal.timeout(4000),
      redirect: "error",
      headers: { Accept: accept },
    });
  } catch {
    throw new Error("Spotify unavailable");
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(response.status === 404 ? "Spotify track not found" : "Spotify unavailable");
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Empty Spotify response");
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > maxBytes) throw new Error("Spotify response too large");
      chunks.push(next.value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    if (error instanceof Error && error.message === "Spotify response too large") throw error;
    throw new Error("Spotify unavailable");
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder().decode(bytes);
}

async function fromEmbed(trackId: string): Promise<ProfileMusic> {
  const html = await readOfficialSpotify(
    `https://open.spotify.com/embed/track/${trackId}`,
    "text/html",
    256 * 1024,
  );
  // Read inert JSON only. Never execute Spotify HTML or return its iframe markup.
  const scripts = html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi);
  let state: unknown;
  for (const script of scripts) {
    const attributes = script[1]!;
    if (
      /\bid=["']__NEXT_DATA__["']/i.test(attributes) &&
      /\btype=["']application\/json["']/i.test(attributes)
    ) {
      state = JSON.parse(script[2]!);
      break;
    }
  }
  if (state === undefined) throw new Error("Spotify unavailable");
  const parsed = z
    .object({
      props: z.object({
        pageProps: z.object({
          state: z.object({
            data: z.object({
              entity: z.object({
                type: z.literal("track"),
                id: z.literal(trackId),
                title: titleSchema,
                visualIdentity: z
                  .object({ image: z.array(z.object({ url: z.string().max(2048) })).max(20) })
                  .optional(),
              }),
            }),
          }),
        }),
      }),
    })
    .parse(state);
  const entity = parsed.props.pageProps.state.data.entity;
  return {
    trackId,
    title: entity.title,
    thumbnailUrl: thumbnail(entity.visualIdentity?.image[0]?.url),
  };
}

export async function fetchSpotifyMusic(url: string): Promise<ProfileMusic> {
  const trackId = spotifyTrackId(url);
  try {
    const text = await readOfficialSpotify(
      `https://open.spotify.com/oembed?url=${encodeURIComponent(`https://open.spotify.com/track/${trackId}`)}`,
      "application/json",
      65536,
    );
    const metadata = z
      .object({ title: titleSchema, thumbnail_url: z.string().max(2048).nullish() })
      .parse(JSON.parse(text));
    return { trackId, title: metadata.title, thumbnailUrl: thumbnail(metadata.thumbnail_url) };
  } catch (primaryError) {
    try {
      return await fromEmbed(trackId);
    } catch (error) {
      if (
        error instanceof Error &&
        !(
          primaryError instanceof Error &&
          ["Spotify response too large", "Spotify track not found"].includes(primaryError.message)
        ) &&
        (error.message === "Spotify unavailable" ||
          ["TypeError", "AbortError", "TimeoutError"].includes(error.name))
      ) {
        // Metadata availability must not block the user's explicit choice of a Spotify track.
        // Keep a neutral label; the official player displays the actual song before saving.
        return { trackId, title: "Spotify", thumbnailUrl: null, metadataUnavailable: true };
      }
      throw new Error("Chưa tải được bài hát. Hãy kiểm tra liên kết hoặc thử lại.");
    }
  }
}
