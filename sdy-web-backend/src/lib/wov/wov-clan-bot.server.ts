import { z } from "zod";

const clanSchema = z.object({ id: z.string().uuid(), name: z.string().min(1) });
const clansSchema = z.array(clanSchema);
const membersSchema = z.array(
  z.object({ playerId: z.string().min(1).max(128), username: z.string().optional() }),
);
const memberSchema = z.object({
  playerId: z.string().min(1).max(128),
  status: z.enum(["ACCEPTED", "INVITED", "JOIN_REQUESTED"]),
});
async function request(path: string, apiKey: string, timeoutMs = 2500) {
  return fetch(`https://api.wolvesville.com/${path}`, {
    headers: {
      Authorization: apiKey.startsWith("Bot ") ? apiKey : `Bot ${apiKey}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
}
async function readResponse(response: Response): Promise<unknown> {
  if (!response.ok)
    throw Object.assign(new Error("Clan API unavailable"), { status: response.status });
  return response.json();
}
async function read(path: string, apiKey: string) {
  return readResponse(await request(path, apiKey));
}
export async function readCustomBotMember(clanId: string, playerId: string, apiKey: string) {
  const response = await request(
    `clans/${encodeURIComponent(clanId)}/members/${encodeURIComponent(playerId)}`,
    apiKey,
    5000,
  );
  // Wolvesville currently returns 204 with an empty body for an absent member.
  if (response.status === 204 || response.status === 404) return null;
  const member = memberSchema.parse(await readResponse(response));
  if (member.playerId !== playerId) throw new Error("Member response does not match player");
  return member.status === "ACCEPTED" ? member : null;
}
export async function readCustomBotClans(apiKey: string) {
  try {
    return clansSchema.parse(await read("clans/authorized", apiKey));
  } catch (error) {
    // Fallback only for an unsupported endpoint, never for an invalid key or malformed payload.
    if ((error as { status?: number }).status !== 404) throw error;
    return [clanSchema.parse(await read("clans/my-clan", apiKey))];
  }
}
export async function readCustomBotClan(clanId: string, apiKey: string) {
  const clan = clanSchema.parse(await read(`clans/${clanId}`, apiKey));
  if (clan.id !== clanId) throw new Error("Clan response does not match configuration");
  return clan;
}
export async function readCustomBotMembers(clanId: string, apiKey: string) {
  return membersSchema
    .parse(await read(`clans/${clanId}/members`, apiKey))
    .map((member) => ({ playerId: member.playerId, username: member.username || member.playerId }));
}
