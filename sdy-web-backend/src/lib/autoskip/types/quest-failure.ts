/**
 * Phân loại lỗi mở Quest và quy sang lý do tiếng Việt ngắn gọn.
 * File client-safe: dùng được cả ở server function và UI.
 */

export type QuestOpenStage =
  "verify" | "input" | "active-check" | "quests" | "members" | "participation" | "claim" | "flair";

export type QuestOpenReason =
  | "OK"
  | "NOT_ENOUGH_GOLD"
  | "NOT_ENOUGH_GEM"
  | "QUEST_ACTIVE"
  | "QUEST_UNAVAILABLE"
  | "NO_ELIGIBLE_PLAYER"
  | "NO_PLAYER_SELECTED"
  | "BOT_FORBIDDEN"
  | "RATE_LIMITED"
  | "NETWORK"
  | "ACTIVE_CHECK_FAILED"
  | "CLAN_DATA_FAILED"
  | "PARTICIPATION_FAILED"
  | "OPEN_PENDING"
  | "NOT_VERIFIED"
  | "UNKNOWN";

export interface QuestOpenSkipped {
  playerId: string;
  name: string;
  reason: string;
}

export interface QuestOpenDetail {
  stage: QuestOpenStage;
  reason: QuestOpenReason;
  /** Log kỹ thuật (mã lỗi + phản hồi gốc) — chỉ hiện khi người dùng bấm "Xem log". */
  log?: string | undefined;
  questStt?: number | null;
  questType?: "GOLD" | "GEM";
  participantNames?: string[];
  skipped?: QuestOpenSkipped[];
  chargedPrice?: number;
  /** Lỗi khi trừ tiền của từng người (nếu có) */
  flairErrors?: string[];
  /** Mô tả ngắn từng người đã bị trừ: "Tên: -500🪙 (đang nợ)" */
  chargedLines?: string[];
  /** Số người đang ở trạng thái nợ sau khi trừ */
  debtCount?: number;
  /** Số người chưa trừ được, đã đưa vào hàng đợi trừ bù */
  pendingChargeCount?: number;
}

const REASON_MESSAGES: Record<QuestOpenReason, string> = {
  OK: "Đã mở Quest thành công.",
  NOT_ENOUGH_GOLD: "Quỹ Clan không đủ Gold để mở Quest này. Hãy nạp thêm Gold vào quỹ Clan.",
  NOT_ENOUGH_GEM: "Quỹ Clan không đủ Gems để mở Quest này. Hãy nạp thêm Gems vào quỹ Clan.",
  QUEST_ACTIVE:
    "Clan đang có một Quest chạy. Hãy chờ Quest hiện tại kết thúc hoặc đặt lịch để bot tự mở sau.",
  QUEST_UNAVAILABLE: "Quest này không còn trong danh sách khả dụng. Hãy tải lại danh sách Quest.",
  NO_ELIGIBLE_PLAYER:
    "Không có ai đủ điều kiện tham gia (thiếu tiền hoặc đã rời Clan). Hãy kiểm tra lại danh sách.",
  NO_PLAYER_SELECTED: "Cần chọn ít nhất 1 người tham gia trước khi mở Quest.",
  BOT_FORBIDDEN:
    "Bot không có quyền mở Quest. Hãy kiểm tra lại Bot API Key và quyền Bot trong Clan.",
  RATE_LIMITED: "Game đang bận hoặc bot gửi yêu cầu quá nhanh. Hãy thử lại sau vài giây.",
  NETWORK: "Không kết nối được tới game. Hãy thử lại sau vài giây.",
  ACTIVE_CHECK_FAILED:
    "Chưa xác minh được Clan có Quest đang chạy hay không. Nếu mở tiếp có thể bị game từ chối.",
  CLAN_DATA_FAILED: "Không lấy được dữ liệu Clan từ game. Hãy thử lại sau vài giây.",
  PARTICIPATION_FAILED: "Chưa xác nhận được danh sách tham gia. Quest chưa được mở; hãy thử lại.",
  OPEN_PENDING: "Đã gửi yêu cầu mở; đang đối chiếu kết quả với game. Không mở lại lúc này.",
  NOT_VERIFIED: "Bạn chưa xác minh quyền quản trị Clan này hoặc thiếu Bot API Key.",
  UNKNOWN: "Không mở được Quest. Hãy thử lại hoặc kiểm tra lại thiết lập Bot.",
};

export function questReasonMessage(reason: QuestOpenReason): string {
  return REASON_MESSAGES[reason] ?? REASON_MESSAGES.UNKNOWN;
}

/** Suy ra mã lý do từ thông điệp thô của Wolvesville */
export function classifyWovMessage(rawMessage: string, status?: number): QuestOpenReason {
  const msg = (rawMessage || "").toLowerCase();

  if (msg.includes("not enough gems")) return "NOT_ENOUGH_GEM";
  if (msg.includes("not enough gold")) return "NOT_ENOUGH_GOLD";
  if (msg.includes("already active") || msg.includes("another quest")) return "QUEST_ACTIVE";
  if (msg.includes("not found") || msg.includes("not available")) return "QUEST_UNAVAILABLE";
  if (msg.includes("unauthorized") || msg.includes("invalid key") || msg.includes("forbidden")) {
    return "BOT_FORBIDDEN";
  }
  if (msg.includes("too many requests") || msg.includes("rate limit")) return "RATE_LIMITED";

  if (typeof status === "number") {
    if (status === 401 || status === 403) return "BOT_FORBIDDEN";
    if (status === 404) return "QUEST_UNAVAILABLE";
    if (status === 429 || status === 408) return "RATE_LIMITED";
    if (status >= 500) return "NETWORK";
  }

  if (
    msg.includes("socket hang up") ||
    msg.includes("econnreset") ||
    msg.includes("etimedout") ||
    msg.includes("fetch failed") ||
    msg.includes("network")
  ) {
    return "NETWORK";
  }

  return "UNKNOWN";
}

/** Lý do có thể thử lại ngay (lỗi tạm thời) */
export function isRetryableReason(reason: QuestOpenReason): boolean {
  return (
    reason === "NETWORK" ||
    reason === "RATE_LIMITED" ||
    reason === "CLAN_DATA_FAILED" ||
    reason === "PARTICIPATION_FAILED"
  );
}
