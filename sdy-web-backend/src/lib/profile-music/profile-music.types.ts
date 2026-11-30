import { z } from "zod";
export type ProfileMusic = {
  trackId: string;
  title: string;
  thumbnailUrl: string | null;
  metadataUnavailable?: boolean;
};
export const playerInput = z.object({ playerId: z.string().uuid() });
export const musicInput = playerInput.extend({ url: z.string().max(2048) });
export function safeInput<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new Error("Thông tin hồ sơ không hợp lệ.");
  return result.data;
}
export function spotifyTrackId(value: string): string {
  try {
    const url = new URL(value);
    const match = /^\/track\/([A-Za-z0-9]{22})$/.exec(url.pathname);
    if (
      url.protocol !== "https:" ||
      url.hostname !== "open.spotify.com" ||
      url.port ||
      url.username ||
      url.password ||
      url.hash ||
      !match
    )
      throw new Error();
    return match[1]!;
  } catch {
    throw new Error("Hãy dùng liên kết một bài hát Spotify.");
  }
}
export async function hashProfileCode(code: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}
export function createProfileCode(): string {
  return `SDY-${Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) =>
    b.toString(16).padStart(2, "0"),
  )
    .join("")
    .toUpperCase()}`;
}
export async function bioContainsCode(bio: string, expectedHash: string): Promise<boolean> {
  for (const line of bio.split(/\r?\n/)) {
    if (/^SDY-[A-F0-9]{24}$/.test(line) && (await hashProfileCode(line)) === expectedHash)
      return true;
  }
  return false;
}
