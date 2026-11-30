import { questLedgerDb, type EconomyEvent } from "../core/quest-ledger-db.server";
import { assertClanLease } from "../core/clan-lock.server";
import { getClanMembers, updateMemberFlair, sendClanChatMessage } from "../core/wov-client.server";
import { calculateUpdatedFlair, parseBalance } from "./flair-parser.server";

export type EventPlan = Pick<EconomyEvent, "kind" | "player_id" | "gold" | "gem" | "message"> & {
  player_name?: string;
};
export async function eventKey(kind: string, identity: unknown): Promise<string> {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(identity)),
  );
  return `${kind}:${Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("")}`;
}
export async function findEvent(clanId: string, key: string): Promise<EconomyEvent | null> {
  const { data, error } = await questLedgerDb
    .from("clan_economy_events")
    .select("*")
    .eq("clan_id", clanId)
    .eq("event_key", key)
    .maybeSingle();
  if (error) throw new Error("Không đọc được nhật ký giao dịch Clan.");
  return data;
}
export async function ensureEvent(
  clanId: string,
  key: string,
  plan: EventPlan,
): Promise<EconomyEvent> {
  const existing = await findEvent(clanId, key);
  if (existing) return existing;
  const { error } = await questLedgerDb.from("clan_economy_events").upsert(
    {
      clan_id: clanId,
      event_key: key,
      ...plan,
      player_name: plan.player_name ?? "",
      status: "pending",
      delivery: "pending",
      delivery_attempts: 0,
      retry_after: null,
    },
    { onConflict: "clan_id,event_key", ignoreDuplicates: true },
  );
  if (error) throw new Error("Không lưu được kế hoạch giao dịch. Chưa thay đổi số dư.");
  const event = await findEvent(clanId, key);
  if (!event) throw new Error("Không tìm thấy giao dịch vừa tạo.");
  return event;
}
async function save(event: EconomyEvent, values: Partial<EconomyEvent>) {
  const { data, error } = await questLedgerDb
    .from("clan_economy_events")
    .update({ ...values, updated_at: new Date().toISOString() })
    .eq("id", event.id)
    .select("id")
    .single();
  if (error || !data) throw new Error("Chưa lưu được tiến độ giao dịch Clan. Đã dừng xử lý.");
  Object.assign(event, values);
}
export async function applyEvent(
  event: EconomyEvent,
  apiKey: string,
  token: string,
): Promise<void> {
  await assertClanLease(event.clan_id, token);
  if (event.status === "needs_review") throw new Error("Giao dịch số dư cần đối chiếu thủ công.");
  if (event.status !== "applied" && (event.gold || event.gem)) {
    const members = await getClanMembers(event.clan_id, apiKey, true);
    const member = members.find((m) => String(m.playerId || m.id) === event.player_id);
    if (!member) {
      await save(event, { status: "needs_review" });
      throw new Error("Người nhận giao dịch không còn trong Clan; cần đối chiếu.");
    }
    const current = member.flair ?? "";
    if (event.status === "applying" && current === event.after_flair) {
      await save(event, { status: "applied" });
    } else {
      if (event.status === "applying" && current !== event.before_flair) {
        await save(event, { status: "needs_review" });
        throw new Error("Số dư đã đổi trong lúc kết quả chưa rõ; không tự ghi đè.");
      }
      if (event.status === "pending")
        await save(event, {
          status: "applying",
          before_flair: current,
          after_flair: calculateUpdatedFlair(current, event.gold, event.gem, "ADD"),
        });
      await assertClanLease(event.clan_id, token);
      await updateMemberFlair(event.clan_id, event.player_id!, event.after_flair!, apiKey);
      const fresh = await getClanMembers(event.clan_id, apiKey, true);
      if (
        fresh.find((m) => String(m.playerId || m.id) === event.player_id)?.flair !==
        event.after_flair
      )
        throw new Error("Chưa xác nhận được số dư mới; sẽ đối chiếu ở nhịp sau.");
      await save(event, { status: "applied" });
    }
  } else if (event.status !== "applied") await save(event, { status: "applied" });
  if (event.kind === "bet" && event.player_id && event.gold) {
    const { error } = await questLedgerDb.from("clan_bet_logs").upsert(
      {
        event_id: event.id,
        clan_id: event.clan_id,
        player_id: event.player_id,
        username: event.player_name || event.player_id,
        amount: Math.abs(event.gold),
        result: event.gold > 0 ? "win" : "lose",
        balance_after: parseBalance(event.after_flair).gold,
      },
      { onConflict: "event_id", ignoreDuplicates: true },
    );
    if (error) throw new Error("Chưa lưu được nhật ký cược; chưa gửi kết quả.");
  }
  if (event.delivery === "sent") return;
  if (!event.message) {
    await save(event, { delivery: "sent" });
    return;
  }
  if (event.delivery === "sending" || event.delivery === "needs_review") {
    await save(event, { delivery: "needs_review" });
    throw new Error("Thông báo chưa rõ đã gửi hay chưa; cần đối chiếu để tránh gửi trùng.");
  }
  if (event.retry_after && Date.parse(event.retry_after) > Date.now())
    throw new Error("Thông báo đang chờ đến lượt thử lại.");
  if (event.delivery_attempts >= 5) {
    await save(event, { delivery: "needs_review" });
    throw new Error("Thông báo đã hết lượt thử lại; cần đối chiếu.");
  }
  await assertClanLease(event.clan_id, token);
  await save(event, { delivery: "sending", delivery_attempts: event.delivery_attempts + 1 });
  try {
    await sendClanChatMessage(event.clan_id, event.message, apiKey);
  } catch (error) {
    // Only rate-limit refusal is safe to retry. 5xx/network may have committed the message.
    const status = (error as { status?: number })?.status;
    await save(event, {
      delivery: status === 429 ? "pending" : "needs_review",
      retry_after:
        status === 429
          ? new Date(
              Date.now() + Math.min(300000, 10000 * 2 ** event.delivery_attempts),
            ).toISOString()
          : null,
    });
    throw error;
  }
  await save(event, { delivery: "sent" });
}
export async function recoverEconomyEvents(
  clanId: string,
  apiKey: string,
  token: string,
): Promise<string[]> {
  const { data, error } = await questLedgerDb
    .from("clan_economy_events")
    .select("*")
    .eq("clan_id", clanId)
    .in("delivery", ["pending", "sending", "needs_review"])
    .order("created_at");
  if (error) throw new Error("Không đọc được giao dịch Clan chưa hoàn tất.");
  const sendErrors: string[] = [];
  for (const event of data ?? []) {
    const error = await applyEventWithDeliveryStatus(event, apiKey, token);
    if (error) sendErrors.push(error);
  }
  return sendErrors;
}
/** Financial uncertainty stops writes; failed durable notifications remain visible without blocking other money. */
export async function applyEventWithDeliveryStatus(
  event: EconomyEvent,
  apiKey: string,
  token: string,
): Promise<string | null> {
  try {
    await applyEvent(event, apiKey, token);
    return null;
  } catch (error) {
    if (event.status !== "applied") throw error;
    return error instanceof Error ? error.message : String(error);
  }
}
export async function assertEconomySettled(clanId: string): Promise<void> {
  const { data, error } = await questLedgerDb
    .from("clan_economy_events")
    .select("id")
    .eq("clan_id", clanId)
    .in("status", ["pending", "applying", "needs_review"])
    .limit(1);
  if (error || data?.length)
    throw new Error("Giao dịch Clan chưa đối chiếu xong; tạm dừng số dư khác.");
}
export async function hasPendingEconomy(clanId: string): Promise<boolean> {
  const { data, error } = await questLedgerDb
    .from("clan_economy_events")
    .select("id")
    .eq("clan_id", clanId)
    .in("delivery", ["pending", "sending", "needs_review"])
    .limit(1);
  if (error) throw new Error("Không đọc được giao dịch Clan đang chờ.");
  return Boolean(data?.length);
}
