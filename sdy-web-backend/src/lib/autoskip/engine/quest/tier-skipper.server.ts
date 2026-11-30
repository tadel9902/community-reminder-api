import { getActiveQuest, skipActiveQuestWaitingTime } from "../core/wov-client.server";
import type { ClanBotSettings } from "@/lib/autoskip/types";

export async function skipCompletedQuestTier(
  clanId: string,
  apiKey: string,
  beforeSkip?: () => Promise<void>,
): Promise<boolean> {
  const active = await getActiveQuest(clanId, apiKey, true);
  if (!active?.quest || !active["tierFinished"]) return false;

  await beforeSkip?.();
  await skipActiveQuestWaitingTime(clanId, apiKey);
  return true;
}

/**
 * FUNCTION ANALYSIS
 * Location: src/lib/autoskip/engine/quest/tier-skipper.server.ts - Module chuyên biệt xử lý auto-skip tier waiting time trong domain quest
 * Responsibility: Tự động phát hiện khi tier quest đã hoàn thành (tierFinished === true) và gửi request bỏ qua thời gian chờ
 * Reusability: Yes - Được gọi trực tiếp từ orchestrator loop
 * Performance: An toàn, bắt lỗi HTTP 404/400 để không làm crash tick loop
 */
export async function handleAutoSkipTier(
  clanId: string,
  apiKey: string,
  botSettings: ClanBotSettings,
): Promise<boolean> {
  if (!botSettings.autoSkip || !clanId || !apiKey) {
    return false;
  }

  try {
    return await skipCompletedQuestTier(clanId, apiKey);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // Bỏ qua lỗi 404 (không có quest active)
    if (!msg.includes("404")) {
      console.warn(`[AutoSkip] Clan ${clanId} error: ${msg}`);
    }
  }

  return false;
}
