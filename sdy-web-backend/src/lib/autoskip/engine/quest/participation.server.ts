/**
 * Quản lý cờ tham gia Quest của thành viên Clan.
 * Tắt toàn bộ trước rồi bật đúng người, kèm kiểm tra lại nhiều lần
 * để chống việc game cập nhật trễ (giống bản cũ).
 */

import {
  getClanMembers,
  setParticipateInQuests,
  type WovMemberItem,
} from "../core/wov-client.server";

const VERIFY_ATTEMPTS = 3;
const VERIFY_DELAY_MS = 1200;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function memberId(member: WovMemberItem): string {
  return String(member.playerId || member.id || "");
}

/**
 * Đặt lại cờ tham gia: tắt hết mọi thành viên, sau đó bật cho danh sách chỉ định
 * rồi kiểm tra lại tối đa 3 lần.
 */
export async function applyQuestParticipation(
  clanId: string,
  apiKey: string,
  members: WovMemberItem[],
  participantIds: string[],
  assertLease: () => Promise<void> = async () => {},
): Promise<void> {
  const wanted = new Set(participantIds.map((id) => String(id)));

  // 1. Tắt cờ tham gia của những người không nằm trong danh sách
  for (const member of members) {
    const id = memberId(member);
    if (!id || wanted.has(id)) continue;
    if (member["participateInClanQuests"] === false) continue;
    await assertLease();
    await setParticipateInQuests(clanId, id, false, apiKey);
  }

  // 2. Bật cờ tham gia cho danh sách được chọn
  for (const id of wanted) {
    await assertLease();
    await setParticipateInQuests(clanId, id, true, apiKey);
  }

  // 3. Kiểm tra lại và bật bù nếu game chưa kịp cập nhật
  for (let attempt = 0; attempt < VERIFY_ATTEMPTS; attempt++) {
    await sleep(VERIFY_DELAY_MS);
    await assertLease();

    let latest: WovMemberItem[] = [];
    latest = await getClanMembers(clanId, apiKey, true);

    const pending = latest.filter((m) => m["participateInClanQuests"] !== wanted.has(memberId(m)));
    if ([...wanted].some((id) => !latest.some((m) => memberId(m) === id))) {
      throw new Error("Người tham gia đã rời Clan trong lúc mở Quest.");
    }

    if (pending.length === 0) return;

    if (attempt === VERIFY_ATTEMPTS - 1) break;
    for (const member of pending) {
      await assertLease();
      await setParticipateInQuests(clanId, memberId(member), wanted.has(memberId(member)), apiKey);
    }
  }
  throw new Error("Không xác nhận được chính xác danh sách tham gia Quest.");
}
