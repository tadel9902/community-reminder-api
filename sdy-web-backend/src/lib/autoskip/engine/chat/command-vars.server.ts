/**
 * Bộ dựng biến cho mẫu tin lệnh chat ({PlayerName}, {Gold}, {Rank}, {NumQuests}...).
 * Định dạng số và cách tính giữ đúng như bản cũ.
 */

import { parseBalance } from "../economy/flair-parser.server";
import type { WovMemberItem, WovQuestHistoryItem } from "../core/wov-client.server";
import type { XpSnapshotRow } from "../xp/xp-snapshot.server";

export type TemplateVars = Record<string, string | number>;

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

function toNumber(value: unknown): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

/** Số có dấu phẩy ngăn cách nghìn như bản cũ */
export function formatNumber(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

export function isGemQuest(item: WovQuestHistoryItem): boolean {
  const quest = (item.quest || {}) as Record<string, unknown>;
  const type = String(quest["type"] || item["type"] || "").toUpperCase();
  if (type) return type.includes("GEM");
  return quest["purchasableWithGems"] === true;
}

/** Mốc bắt đầu tuần hiện tại: thứ Hai 00:00 giờ Việt Nam */
function startOfVnWeekMs(now = Date.now()): number {
  const vn = new Date(now + VN_OFFSET_MS);
  const dow = vn.getUTCDay(); // 0 = Chủ nhật
  const daysFromMonday = (dow + 6) % 7;
  const midnightVn = Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate());
  return midnightVn - daysFromMonday * 24 * 60 * 60 * 1000 - VN_OFFSET_MS;
}

function questStartMs(item: WovQuestHistoryItem): number {
  const quest = (item.quest || {}) as Record<string, unknown>;
  const raw = item["tierStartTime"] || quest["tierStartTime"] || item["startTime"] || null;
  const ms = raw ? new Date(String(raw)).getTime() : 0;
  return Number.isFinite(ms) ? ms : 0;
}

export interface QuestCountResult {
  total: number;
  gold: number;
  gem: number;
  week: number;
}

/** Đếm số Quest một người đã tham gia; week tính từ thứ Hai tuần này */
export function countQuestParticipation(
  history: WovQuestHistoryItem[],
  playerId: string,
): QuestCountResult {
  const weekStart = startOfVnWeekMs();
  const result: QuestCountResult = { total: 0, gold: 0, gem: 0, week: 0 };

  for (const item of history) {
    const joined = (item.participants || []).some((p) => String(p.playerId || "") === playerId);
    if (!joined) continue;

    result.total += 1;
    if (isGemQuest(item)) result.gem += 1;
    else result.gold += 1;

    const at = questStartMs(item);
    if (at >= weekStart) result.week += 1;
  }

  return result;
}

/** Thứ hạng XP trong ảnh chụp XP của Clan (1 là cao nhất) */
export function calcXpRank(snapshots: XpSnapshotRow[], playerId: string): number {
  const sorted = [...snapshots].sort((a, b) => b.xp - a.xp);
  const index = sorted.findIndex((s) => s.playerId === playerId);
  return index >= 0 ? index + 1 : 0;
}

/** Ngày vào Clan dạng dd/MM/yyyy theo giờ Việt Nam */
function joinDateLabel(member: WovMemberItem | undefined): string {
  const raw = member?.["joinedClanAt"] ?? member?.["joinTime"] ?? member?.["creationTime"] ?? null;
  if (!raw) return "?";
  const ms = new Date(String(raw)).getTime();
  if (!Number.isFinite(ms)) return "?";
  const vn = new Date(ms + VN_OFFSET_MS);
  const dd = String(vn.getUTCDate()).padStart(2, "0");
  const mm = String(vn.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${vn.getUTCFullYear()}`;
}

/** Vai trò trong Clan suy ra từ trưởng Clan và cờ phó Clan */
export function resolveRole(member: WovMemberItem | undefined, leaderId: string | null): string {
  const playerId = String(member?.playerId || member?.id || "");
  if (leaderId && playerId && playerId === leaderId) return "Trưởng Clan";
  if (member?.["isCoLeader"] === true) return "Phó Clan";
  return "Thành viên";
}

export interface BuildVarsInput {
  username: string;
  member?: WovMemberItem;
  leaderId?: string | null;
  snapshots?: XpSnapshotRow[];
  history?: WovQuestHistoryItem[];
}

export interface MemberStats {
  playerId: string;
  username: string;
  role: string;
  joinDate: string;
  gold: number;
  gem: number;
  xp: number;
  xpWeek: number;
  xpMonth: number;
  rank: number;
  quests: QuestCountResult;
}

/** Dữ liệu thô của một thành viên, dùng chung cho lệnh .check và bảng Thành viên */
export function buildMemberStats(input: BuildVarsInput): MemberStats {
  const { username, member, leaderId = null, snapshots = [], history = [] } = input;
  const playerId = String(member?.playerId || member?.id || "");
  const balance = parseBalance(member?.flair ?? null);
  const quests = playerId
    ? countQuestParticipation(history, playerId)
    : { total: 0, gold: 0, gem: 0, week: 0 };
  const snapshot = snapshots.find((s) => s.playerId === playerId);

  return {
    playerId,
    username,
    role: resolveRole(member, leaderId),
    joinDate: joinDateLabel(member),
    gold: balance.gold,
    gem: balance.gem,
    xp: toNumber(snapshot?.xp),
    xpWeek: toNumber(snapshot?.xpWeek),
    xpMonth: toNumber(snapshot?.xpMonth),
    rank: playerId ? calcXpRank(snapshots, playerId) : 0,
    quests,
  };
}

/** Dựng toàn bộ biến mẫu tin; biến thiếu dữ liệu luôn trả về 0 thay vì để lộ dấu ngoặc */
export function buildTemplateVars(input: BuildVarsInput): TemplateVars {
  const stats = buildMemberStats(input);

  return {
    PlayerName: `@${stats.username}`,
    Role: stats.role,
    Day: stats.joinDate,
    Gold: `${formatNumber(stats.gold)}💰`,
    Gem: `${formatNumber(stats.gem)}💎`,
    XpTotal: `${formatNumber(stats.xp)} XP`,
    XpWeek: `${formatNumber(stats.xpWeek)} XP`,
    XpMonth: `${formatNumber(stats.xpMonth)} XP`,
    Rank: stats.rank,
    NumQuests: stats.quests.total,
    NumQGold: stats.quests.gold,
    NumQGem: stats.quests.gem,
    NumQWeek: stats.quests.week,
  };
}
