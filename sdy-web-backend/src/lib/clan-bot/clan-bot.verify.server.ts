import { readConfig, consumeQuota } from "./clan-bot.store.server";
import { readCustomBotMember } from "@/lib/wov/server";
import { decryptApiKey, signClanTicket } from "./clan-bot.crypto.server";
import type { ClanBotVerification } from "./clan-bot.types";

export async function verifyClanBot(
  playerId: string,
  nonce: string,
  trustedIp?: string,
): Promise<ClanBotVerification> {
  try {
    if (!(await consumeQuota(playerId, trustedIp))) return { valid: false, code: "RATE_LIMITED" };
    const config = await readConfig();
    if (!config) return { valid: false, code: "NOT_CONFIGURED" };
    if (!config.enabled) return { valid: false, code: "DISABLED" };
    const member = await readCustomBotMember(
      config.clan_id,
      playerId,
      await decryptApiKey(config.encrypted_key),
    );
    const current = await readConfig();
    if (!current?.enabled) return { valid: false, code: "DISABLED" };
    if (current.revision !== config.revision) return { valid: false, code: "SERVICE_UNAVAILABLE" };
    if (!member) return { valid: false, code: "NOT_MEMBER" };
    return { valid: true, ticket: await signClanTicket(playerId, nonce, config.clan_id) };
  } catch {
    return { valid: false, code: "SERVICE_UNAVAILABLE" };
  }
}
