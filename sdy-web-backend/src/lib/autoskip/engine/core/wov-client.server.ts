import { extractVoterIds } from "./wov-votes.server";
export { extractVoterIds } from "./wov-votes.server";
/**
 * Wolvesville API Client phục vụ Autoskip Worker
 * Chỉ chạy trên Server để bảo mật Token bot.
 */

import { requestWov } from "./wov-transport.server";
export { formatBotKey } from "./wov-transport.server";

export interface WovQuestItem {
  id: string;
  tier?: number;
  purchasableWithGems?: boolean;
  cost?: number;
  [key: string]: unknown;
}

export interface WovMemberItem {
  id?: string;
  playerId: string;
  username?: string;
  flair?: string | null;
  [key: string]: unknown;
}

export interface WovActiveQuestResponse {
  quest?: {
    id: string;
    purchasableWithGems?: boolean;
    [key: string]: unknown;
  };
  participants?: Array<{ playerId: string; [key: string]: unknown }>;
  [key: string]: unknown;
}

export interface WovLedgerItem {
  id?: string;
  type?: string;
  gold?: number;
  gems?: number;
  playerId?: string;
  playerUsername?: string;
  creationTime?: string;
  comment?: string;
  message?: string;
  [key: string]: unknown;
}

export interface WovChatMessage {
  id?: string;
  msg?: string;
  playerUsername?: string;
  date?: string;
  [key: string]: unknown;
}

/** Thông tin Clan trực tiếp từ game (dùng để xác định trưởng Clan hiện tại) */
export async function getClanInfo(
  clanId: string,
  apiKey: string,
  fresh = false,
): Promise<{ leaderId?: string; [key: string]: unknown }> {
  return requestWov<{ leaderId?: string; [key: string]: unknown }>(`clans/${clanId}`, apiKey, {
    fresh,
  });
}

/** Lấy danh sách Quest khả dụng của Clan */
export async function getAvailableQuests(clanId: string, apiKey: string): Promise<WovQuestItem[]> {
  return requestWov<WovQuestItem[]>(`clans/${clanId}/quests/available`, apiKey);
}

/** Wolvesville trả 404 khi Clan không có Quest nào đang chạy */
export function isWovNotFound(err: unknown): boolean {
  return (err as { status?: number } | null)?.status === 404;
}

/** Lấy thông tin Quest đang chạy thực tế (Clan rảnh → object rỗng) */
export async function getActiveQuest(
  clanId: string,
  apiKey: string,
  fresh = false,
): Promise<WovActiveQuestResponse> {
  try {
    return await requestWov<WovActiveQuestResponse>(`clans/${clanId}/quests/active`, apiKey, {
      fresh,
    });
  } catch (err) {
    if (isWovNotFound(err)) return {} as WovActiveQuestResponse;
    throw err;
  }
}

/** Kích hoạt mở Quest */
export async function claimQuest(
  clanId: string,
  questId: string,
  apiKey: string,
): Promise<Record<string, unknown>> {
  return requestWov<Record<string, unknown>>(`clans/${clanId}/quests/claim`, apiKey, {
    method: "POST",
    body: JSON.stringify({ questId }),
  });
}

/** Bỏ qua thời gian chờ Quest Active (skipWaitingTime) */
export async function skipActiveQuestWaitingTime(
  clanId: string,
  apiKey: string,
): Promise<Record<string, unknown>> {
  return requestWov<Record<string, unknown>>(
    `clans/${clanId}/quests/active/skipWaitingTime`,
    apiKey,
    { method: "POST" },
  );
}

/** Xáo danh sách Quest */
export async function shuffleQuests(
  clanId: string,
  apiKey: string,
): Promise<Record<string, unknown>> {
  return requestWov<Record<string, unknown>>(`clans/${clanId}/quests/available/shuffle`, apiKey, {
    method: "POST",
  });
}

/** Lấy danh sách thành viên clan kèm Flair (fresh = bỏ qua bộ nhớ tạm) */
export async function getClanMembers(
  clanId: string,
  apiKey: string,
  fresh = false,
): Promise<WovMemberItem[]> {
  return requestWov<WovMemberItem[]>(`clans/${clanId}/members`, apiKey, { fresh });
}

/** Cập nhật Flair của thành viên */
export async function updateMemberFlair(
  clanId: string,
  playerId: string,
  flair: string,
  apiKey: string,
): Promise<Record<string, unknown>> {
  return requestWov<Record<string, unknown>>(`clans/${clanId}/members/${playerId}/flair`, apiKey, {
    method: "PUT",
    body: JSON.stringify({ flair }),
  });
}

/** Bật tham gia Quest cho thành viên (nếu bị tắt) */
export async function setParticipateInQuests(
  clanId: string,
  playerId: string,
  participate: boolean,
  apiKey: string,
): Promise<Record<string, unknown>> {
  return requestWov<Record<string, unknown>>(
    `clans/${clanId}/members/${playerId}/participateInQuests`,
    apiKey,
    {
      method: "PUT",
      body: JSON.stringify({ participateInQuests: participate }),
    },
  );
}

/** Gửi tin nhắn lên Clan Chat */
export async function sendClanChatMessage(
  clanId: string,
  message: string,
  apiKey: string,
): Promise<Record<string, unknown>> {
  return requestWov<Record<string, unknown>>(`clans/${clanId}/chat`, apiKey, {
    method: "POST",
    body: JSON.stringify({ message }),
  });
}

/** Lấy tin nhắn Clan Chat gần nhất */
export async function getClanChatMessages(
  clanId: string,
  apiKey: string,
): Promise<WovChatMessage[]> {
  return requestWov<WovChatMessage[]>(`clans/${clanId}/chat`, apiKey);
}

/** Lấy nhật ký Clan (ledger/donations) */
export async function getClanLedger(clanId: string, apiKey: string): Promise<WovLedgerItem[]> {
  return requestWov<WovLedgerItem[]>(`clans/${clanId}/ledger`, apiKey);
}

export interface WovVotesResponse {
  votes?: Record<string, unknown>;
  shuffleVotes?: unknown[];
  [key: string]: unknown;
}

/** Lấy danh sách lượt vote Quest thật từ game */
export async function getQuestVotes(clanId: string, apiKey: string): Promise<WovVotesResponse> {
  return requestWov<WovVotesResponse>(`clans/${clanId}/quests/votes`, apiKey);
}

export interface WovQuestHistoryItem {
  quest?: { id?: string; [key: string]: unknown };
  participants?: Array<{ playerId?: string; username?: string; xp?: number }>;
  [key: string]: unknown;
}

/** Lấy lịch sử Quest đã chạy của Clan */
export async function getQuestHistory(
  clanId: string,
  apiKey: string,
  fresh = false,
): Promise<WovQuestHistoryItem[]> {
  return requestWov<WovQuestHistoryItem[]>(`clans/${clanId}/quests/history`, apiKey, { fresh });
}

export interface WovDetailedMember {
  playerId?: string;
  id?: string;
  username?: string;
  xp?: number;
  xpDurations?: { week?: number; month?: number };
  [key: string]: unknown;
}

/** Lấy danh sách thành viên kèm XP chi tiết */
export async function getDetailedMembers(
  clanId: string,
  apiKey: string,
  fresh = false,
): Promise<WovDetailedMember[]> {
  return requestWov<WovDetailedMember[]>(`clans/${clanId}/members/detailed`, apiKey, { fresh });
}

/**
 * Phân biệt lỗi tạm thời (mạng, quá tải) với lỗi nghiệp vụ.
 * Lỗi tạm thời sẽ được thử lại ở nhịp sau thay vì đánh dấu quest đã xử lý.
 */
export function isTransientWovError(err: unknown): boolean {
  const status = (err as { status?: number } | null)?.status;
  if (typeof status === "number") {
    return status === 408 || status === 429 || status >= 500;
  }
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes("socket hang up") ||
    msg.includes("econnreset") ||
    msg.includes("etimedout") ||
    msg.includes("fetch failed") ||
    msg.includes("network")
  );
}

/** Lấy bản đồ questId -> danh sách playerId đã vote */
export async function getQuestVotesMap(
  clanId: string,
  apiKey: string,
): Promise<Record<string, string[]>> {
  const res = await getQuestVotes(clanId, apiKey);
  const votes = (res?.votes || {}) as Record<string, unknown>;
  const map: Record<string, string[]> = {};
  Object.entries(votes).forEach(([questId, raw]) => {
    map[String(questId)] = extractVoterIds(raw);
  });
  return map;
}
