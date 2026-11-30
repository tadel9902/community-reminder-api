import type { ScheduledQuestParticipant } from "../../types";
import type { WovMemberItem } from "../core/wov-client.server";

export function resolveQuestParticipants(
  players: Pick<ScheduledQuestParticipant, "playerId" | "name">[],
  members: WovMemberItem[],
): ScheduledQuestParticipant[] {
  const byId = new Map<string, ScheduledQuestParticipant>();
  for (const player of players) {
    const member = player.playerId
      ? members.find((m) => String(m.playerId || m.id) === player.playerId)
      : members.find(
          (m) =>
            String(m.username ?? "")
              .trim()
              .toLowerCase() === player.name.trim().toLowerCase(),
        );
    if (!member)
      throw new Error(
        `Không tìm thấy thành viên: ${player.name}. Hãy cập nhật danh sách trước khi mở Quest.`,
      );
    const playerId = String(member.playerId || member.id);
    byId.set(playerId, { playerId, name: member.username || player.name, isValid: true });
  }
  return [...byId.values()];
}
