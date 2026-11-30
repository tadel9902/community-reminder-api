import { readCustomBotClans, readCustomBotMembers } from "@/lib/wov/server";
import { decryptApiKey, encryptApiKey } from "./clan-bot.crypto.server";
import { readConfig, saveConfig } from "./clan-bot.store.server";
import { configuredMembers, invalidateRoster } from "./clan-bot.members.server";
import type { ClanBotConfig, ClanBotStatus } from "./clan-bot.types";

async function resolveKey(apiKey: string | undefined, config: ClanBotConfig | null) {
  if (apiKey) return apiKey;
  if (!config) throw new Error("Chưa có API key được lưu");
  return decryptApiKey(config.encrypted_key);
}
async function inspectAccess(apiKey: string, selectedClanId?: string) {
  const candidates = await readCustomBotClans(apiKey);
  if (!selectedClanId) return { candidates, clan: null, members: [] };
  const clan = candidates.find((candidate) => candidate.id === selectedClanId);
  if (!clan) throw new Error("Clan không nằm trong danh sách được cấp quyền");
  const members = await readCustomBotMembers(clan.id, apiKey);
  return { candidates, clan, members };
}
export async function inspectKey(apiKey?: string, selectedClanId?: string) {
  const config = await readConfig();
  const result = await inspectAccess(await resolveKey(apiKey, config), selectedClanId);
  return { ...result, revision: config?.revision ?? 0 };
}
export async function updateKey(
  apiKey: string | undefined,
  clanId: string,
  revision: number,
  userId: string,
) {
  const before = await readConfig();
  if (revision !== (before?.revision ?? 0)) throw new Error("Cấu hình đã thay đổi; hãy tải lại");
  if (!clanId) throw new Error("Chọn clan trước khi lưu");
  const key = await resolveKey(apiKey, before);
  const result = await inspectAccess(key, clanId);
  if (!result.clan) throw new Error("Chọn clan trước khi lưu");
  await saveConfig(
    {
      product: "xxxibgdrgn",
      clan_id: result.clan.id,
      clan_name: result.clan.name,
      encrypted_key: apiKey ? await encryptApiKey(key) : before!.encrypted_key,
      enabled: before?.enabled ?? true,
      revision: revision + 1,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    },
    revision,
  );
  invalidateRoster();
  return { success: true as const };
}
export async function toggleConfig(enabled: boolean, revision: number, userId: string) {
  const config = await readConfig();
  if (!config || revision !== config.revision) throw new Error("Cấu hình đã thay đổi; hãy tải lại");
  await saveConfig(
    {
      ...config,
      enabled,
      revision: revision + 1,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    },
    revision,
  );
  invalidateRoster();
  return { success: true as const };
}
export async function configStatus(): Promise<ClanBotStatus> {
  const config = await readConfig();
  if (!config)
    return {
      configured: false,
      enabled: false,
      clanId: null,
      clanName: null,
      revision: 0,
      updatedAt: null,
      members: [],
      memberError: null,
    };
  let members: ClanBotStatus["members"] = [];
  let memberError: string | null = null;
  try {
    members = await configuredMembers(config);
  } catch {
    memberError = "Không đọc được thành viên. Kiểm tra API key và quyền bot.";
  }
  return {
    configured: true,
    enabled: config.enabled,
    clanId: config.clan_id,
    clanName: config.clan_name,
    revision: config.revision,
    updatedAt: config.updated_at,
    members,
    memberError,
  };
}
