import type { WovChatMessage } from "../core/wov-client.server";
import { getClanMembers } from "../core/wov-client.server";
import { buildBetResult } from "./command-replies.server";
import { assertQuestFinancesSettled } from "../economy/quest-effects.server";
import {
  ensureEvent,
  findEvent,
  eventKey,
  applyEventWithDeliveryStatus,
} from "../economy/event-journal.server";
export async function processBet(
  clanId: string,
  apiKey: string,
  msg: WovChatMessage,
  max: number,
  token?: string,
) {
  if (!token) throw new Error("Thiếu khóa giao dịch Clan.");
  const key = await eventKey("bet", msg.id || [msg.date, msg.playerUsername, msg.msg]);
  let event = await findEvent(clanId, key);
  if (!event) {
    await assertQuestFinancesSettled(clanId);
    const member = (await getClanMembers(clanId, apiKey, true)).find(
      (m) => m.username?.toLowerCase() === msg.playerUsername?.toLowerCase(),
    );
    const result = buildBetResult(
      member,
      msg.playerUsername || "",
      (msg.msg || "").trim().slice(4),
      max,
    );
    event = await ensureEvent(clanId, key, {
      kind: "bet",
      player_id: member?.playerId ?? null,
      player_name: member?.username || msg.playerUsername || "",
      gold: result.goldChange,
      gem: 0,
      message: result.reply,
    });
  }
  return applyEventWithDeliveryStatus(event, apiKey, token);
}
