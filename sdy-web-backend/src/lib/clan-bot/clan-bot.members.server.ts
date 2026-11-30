import { readCustomBotMembers } from "@/lib/wov/server";
import { decryptApiKey } from "./clan-bot.crypto.server";
import type { ClanBotConfig, ClanBotMember } from "./clan-bot.types";

let cache: { key: string; deadline: number; members: ClanBotMember[] } | undefined;
let generation = 0;
const pending = new Map<string, Promise<ClanBotMember[]>>();
export function invalidateRoster() {
  cache = undefined;
  generation++;
  pending.clear();
}
export async function configuredMembers(config: ClanBotConfig) {
  const key = `${config.clan_id}:${config.revision}`;
  if (cache?.key === key && performance.now() < cache.deadline) return cache.members;
  const inflight = pending.get(key);
  if (inflight) return inflight;
  const startedGeneration = generation;
  const task = (async () => {
    const members = await readCustomBotMembers(
      config.clan_id,
      await decryptApiKey(config.encrypted_key),
    );
    if (startedGeneration === generation)
      cache = { key, deadline: performance.now() + 60000, members };
    return members;
  })();
  pending.set(key, task);
  try {
    return await task;
  } finally {
    if (pending.get(key) === task) pending.delete(key);
  }
}
