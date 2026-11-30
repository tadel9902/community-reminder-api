/**
 * Bộ dựng nội dung trả lời cho các lệnh chat Clan (.check, .warning, .bet).
 */

import type { ClanBotSettings } from "@/lib/autoskip/types";
import { getQuestHistory, type WovMemberItem } from "../core/wov-client.server";
import { getXpSnapshots } from "../xp/xp-snapshot.server";
import { parseBalance } from "../economy/flair-parser.server";
import { buildTemplateVars, countQuestParticipation, formatNumber } from "./command-vars.server";
import { formatMessageTemplate } from "./notification-sender.server";

const DEFAULT_CHECK_TEMPLATE = "Số dư của {PlayerName}: {Gold} vàng, {Gem} gem";

/** Trả lời lệnh .check cho chính người gửi hoặc cho người được chỉ định */
export async function buildCheckReply(
  clanId: string,
  apiKey: string,
  settings: ClanBotSettings,
  members: WovMemberItem[],
  senderUsername: string,
  targetName: string | null,
  leaderId: string | null,
): Promise<string | null> {
  const wanted = (targetName || senderUsername).replace(/^@/, "").trim();
  if (!wanted) return null;

  const member = members.find(
    (m) => String(m.username || "").toLowerCase() === wanted.toLowerCase(),
  );
  if (!member) return `Không tìm thấy @${wanted} trong Clan.`;

  const template = settings.commandConfig?.check?.template || DEFAULT_CHECK_TEMPLATE;
  const snapshots = /{(Rank|Xp\w+)}/.test(template) ? await getXpSnapshots(clanId) : [];
  const history = /{NumQ\w*}/.test(template)
    ? await getQuestHistory(clanId, apiKey).catch(() => [])
    : [];

  const vars = buildTemplateVars({
    username: String(member.username || wanted),
    member,
    leaderId,
    snapshots,
    history,
  });

  return formatMessageTemplate(template, vars);
}

/** Danh sách cảnh báo chung theo cấu hình */
export function buildGeneralWarning(settings: ClanBotSettings): string | null {
  const items = (settings.commandConfig?.warning?.generalItems || [])
    .filter((i) => i.active && i.content)
    .map((i) => i.content);

  if (items.length === 0) return null;
  return `⚠️ [Cảnh Báo Clan]\n${items.join("\n")}`;
}

/** Cảnh báo thành viên có XP tuần thấp hơn mức yêu cầu (bỏ qua trưởng Clan) */
export async function buildXpWarning(
  clanId: string,
  settings: ClanBotSettings,
  leaderId: string | null,
): Promise<{ message: string; tagLine: string } | null> {
  const conf = settings.commandConfig?.warning?.xp;
  if (!conf?.enabled) return null;

  const required = conf.amount || 0;
  if (required <= 0) return null;

  const snapshots = await getXpSnapshots(clanId);
  if (snapshots.length === 0) return null;

  const lacking = snapshots.filter(
    (s) => !(leaderId && s.playerId === leaderId) && s.xpWeek < required,
  );
  if (lacking.length === 0) return null;

  const list = lacking
    .map(
      (s) =>
        `@${s.username || s.playerId} (${formatNumber(s.xpWeek)}/${formatNumber(required)} XP)`,
    )
    .join(", ");
  const template = conf.message || "⚠️ Thành viên chưa đạt {AmountXP} XP tuần này:";

  return {
    message: template.replace(/{AmountXP}/g, formatNumber(required)).replace(/{List}/g, list),
    tagLine: lacking.map((s) => `@${s.username || s.playerId}`).join(" "),
  };
}

/** Cảnh báo thành viên tham gia ít Quest hơn mức yêu cầu (tính cả người 0 quest) */
export async function buildQuestWarning(
  clanId: string,
  apiKey: string,
  settings: ClanBotSettings,
  members: WovMemberItem[],
  leaderId: string | null,
): Promise<string | null> {
  const conf = settings.commandConfig?.warning?.quest;
  if (!conf?.enabled) return null;

  const required = conf.amount || 0;
  if (required <= 0) return null;

  const history = await getQuestHistory(clanId, apiKey).catch(() => []);
  if (members.length === 0) return null;

  const lacking: string[] = [];
  for (const m of members) {
    const playerId = String(m.playerId || m.id || "");
    if (!playerId) continue;
    if (leaderId && playerId === leaderId) continue;
    const count = countQuestParticipation(history, playerId).week;
    if (count < required) {
      lacking.push(`@${m.username || playerId} (${count}/${required} quest)`);
    }
  }

  if (lacking.length === 0) return null;
  const template = conf.message || "⚠️ Thành viên tham gia ít Quest: {List}";
  return template.replace(/{Amount}/g, String(required)).replace(/{List}/g, lacking.join(", "));
}

/** Kết quả cược vàng, giới hạn theo số dư và mức cược tối đa đã cài */
export function buildBetResult(
  member: WovMemberItem | undefined,
  senderUsername: string,
  rawAmount: string,
  maxAmount: number,
): { reply: string; goldChange: number } {
  if (!member) {
    return { reply: `@${senderUsername} không có trong danh sách thành viên.`, goldChange: 0 };
  }

  const bal = parseBalance(member.flair);
  const amount = Math.floor(Number(rawAmount.replace(/[^0-9]/g, "")) || 0);

  if (amount <= 0) {
    return {
      reply: `@${senderUsername} hãy nhập mức cược hợp lệ, ví dụ: .bet 1000`,
      goldChange: 0,
    };
  }
  if (maxAmount > 0 && amount > maxAmount) {
    return {
      reply: `@${senderUsername} mức cược tối đa là ${maxAmount} 🪙.`,
      goldChange: 0,
    };
  }
  if (amount > bal.gold) {
    return {
      reply: `@${senderUsername} không đủ vàng để cược (${bal.gold} 🪙).`,
      goldChange: 0,
    };
  }

  const win = Math.random() < 0.5;
  return {
    reply: win
      ? `🎲 @${senderUsername} thắng cược +${amount} 🪙!`
      : `🎲 @${senderUsername} thua cược -${amount} 🪙.`,
    goldChange: win ? amount : -amount,
  };
}
