import type { ClanBotSettings } from "../../types";
import { getClanLedger, getClanMembers } from "../core/wov-client.server";
import {
  ensureEvent,
  applyEventWithDeliveryStatus,
  eventKey,
  findEvent,
} from "./event-journal.server";
import { notificationText } from "../chat/notification-template.server";

export async function processClanDonations(
  clanId: string,
  apiKey: string,
  settings: ClanBotSettings,
  lastCheckTime?: string | null,
  token?: string,
): Promise<{ newCheckTime: string; donationCount: number; sendErrors: string[] }> {
  const since = lastCheckTime ? Date.parse(lastCheckTime) : Date.now() - 300000;
  const ledger = await getClanLedger(clanId, apiKey);
  if (!Array.isArray(ledger)) throw new Error("Dữ liệu donate không hợp lệ.");
  const entries = ledger
    .filter((e) => e.type === "DONATE" && e.creationTime && Date.parse(e.creationTime) >= since)
    .sort((a, b) => Date.parse(a.creationTime!) - Date.parse(b.creationTime!));
  let latest = since,
    count = 0;
  const sendErrors: string[] = [];
  const keyed = await Promise.all(
    entries.map(async (item) => ({
      item,
      key: await eventKey(
        "donate",
        item.id || [
          item.creationTime,
          item.playerId,
          item.gold ?? 0,
          item.gems ?? 0,
          item.comment ?? item.message ?? "",
        ],
      ),
    })),
  );
  if (new Set(keyed.map((entry) => entry.key)).size !== keyed.length)
    throw new Error("Donate trùng định danh; cần đối chiếu ledger trước khi tiếp tục.");
  for (const { item, key } of keyed) {
    if (!token) throw new Error("Thiếu khóa giao dịch Clan.");
    let event = await findEvent(clanId, key);
    const wasApplied = event?.status === "applied";
    if (!event) {
      const members = await getClanMembers(clanId, apiKey, true);
      const comment = String(item.comment ?? item.message ?? "")
        .trim()
        .replace(/^@/, "");
      const target =
        members.find(
          (m) => comment && m.username?.trim().toLowerCase() === comment.toLowerCase(),
        ) ?? members.find((m) => m.playerId === item.playerId);
      const gold = Number(item.gold ?? 0),
        gem = Number(item.gems ?? 0);
      if (![gold, gem].every((v) => Number.isSafeInteger(v) && v >= 0))
        throw new Error("Số tiền donate không hợp lệ.");
      if (settings.autoFlair && !target)
        throw new Error("Chưa tìm thấy người nhận donate; chưa cộng tiền.");
      const amount = `${gold} vàng & ${gem} gem`;
      event = await ensureEvent(clanId, key, {
        kind: "donate",
        player_id: target?.playerId ?? null,
        gold: settings.autoFlair ? gold : 0,
        gem: settings.autoFlair ? gem : 0,
        message: notificationText(settings.notificationConfig?.donate, {
          PlayerName: `@${target?.username || item.playerUsername || "Bạn"}`,
          Amount: amount,
        }),
      });
    }
    const sendError = await applyEventWithDeliveryStatus(event, apiKey, token);
    if (sendError) sendErrors.push(sendError);
    if (!wasApplied) count++;
    latest = Math.max(latest, Date.parse(item.creationTime!));
  }
  return { newCheckTime: new Date(latest).toISOString(), donationCount: count, sendErrors };
}
