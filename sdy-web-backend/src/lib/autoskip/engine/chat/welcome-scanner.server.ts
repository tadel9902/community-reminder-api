import type { ClanBotSettings } from "../../types";
import { getClanLedger } from "../core/wov-client.server";
import {
  ensureEvent,
  applyEventWithDeliveryStatus,
  eventKey,
  findEvent,
} from "../economy/event-journal.server";
import { notificationText } from "./notification-template.server";
export async function processClanWelcome(
  clanId: string,
  apiKey: string,
  settings: ClanBotSettings,
  lastCheckTime?: string | null,
  token?: string,
): Promise<{ newCheckTime: string; welcomeCount: number; sendErrors: string[] }> {
  const since = lastCheckTime ? Date.parse(lastCheckTime) : Date.now() - 300000;
  if (!settings.notificationConfig?.welcome?.enabled)
    return { newCheckTime: new Date(since).toISOString(), welcomeCount: 0, sendErrors: [] };
  const ledger = await getClanLedger(clanId, apiKey);
  if (!Array.isArray(ledger)) throw new Error("Dữ liệu thành viên mới không hợp lệ.");
  let latest = since,
    count = 0;
  const sendErrors: string[] = [];
  for (const item of ledger.filter(
    (e) =>
      ["JOIN", "ACCEPT_INVITE"].includes(e.type || "") &&
      e.creationTime &&
      Date.parse(e.creationTime) >= since,
  )) {
    if (!token) throw new Error("Thiếu khóa giao dịch Clan.");
    const key = await eventKey(
      "welcome",
      item.id || [item.type, item.creationTime, item.playerId ?? item.playerUsername],
    );
    const previous = await findEvent(clanId, key);
    const event =
      previous ??
      (await ensureEvent(clanId, key, {
        kind: "welcome",
        player_id: null,
        gold: 0,
        gem: 0,
        message: notificationText(settings.notificationConfig.welcome, {
          PlayerName: `@${item.playerUsername || "Thành viên mới"}`,
        }),
      }));
    const delivered = event.delivery === "sent";
    const sendError = await applyEventWithDeliveryStatus(event, apiKey, token);
    if (sendError) sendErrors.push(sendError);
    if (!delivered && !sendError) count++;
    latest = Math.max(latest, Date.parse(item.creationTime!));
  }
  return { newCheckTime: new Date(latest).toISOString(), welcomeCount: count, sendErrors };
}
