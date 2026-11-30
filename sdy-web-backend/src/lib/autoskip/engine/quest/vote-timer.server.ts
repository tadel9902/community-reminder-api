import type { VoteConfig } from "../../types";

/**
 * Kiểm tra thời điểm kết thúc Vote theo cơ chế DUAL-MODE.
 * - timeMode "calendar": mốc lịch tuyệt đối.
 * - timeMode "duration": thời lượng tính từ lúc bắt đầu phase Vote.
 * Cả hai kiểu chỉ ĐẾM MỘT LẦN (cờ voteTimerConsumed quản lý việc này).
 */
export function isVoteDeadlineReached(voteConfig: VoteConfig, phaseStartTimeStr: string): boolean {
  const now = Date.now();
  const startTime = new Date(phaseStartTimeStr).getTime();

  if (voteConfig.timeMode !== "duration" && voteConfig.scheduledDate) {
    const targetMs = new Date(voteConfig.scheduledDate).getTime();
    if (!isNaN(targetMs)) {
      return now >= targetMs;
    }
  }

  const durationMs =
    ((voteConfig.time?.day || 0) * 86400 +
      (voteConfig.time?.hour || 0) * 3600 +
      (voteConfig.time?.minute || 0) * 60) *
    1000;

  if (durationMs <= 0) return false;
  if (isNaN(startTime)) return false;

  return now - startTime >= durationMs;
}

/** Dấu vân cấu hình hẹn giờ: đổi cấu hình => bộ đếm được kích hoạt lại */
export function buildVoteTimerKey(voteConfig: VoteConfig): string {
  const mode = voteConfig.timeMode ?? (voteConfig.scheduledDate ? "calendar" : "duration");
  const d = voteConfig.time?.day || 0;
  const h = voteConfig.time?.hour || 0;
  const m = voteConfig.time?.minute || 0;
  return `${mode}|${voteConfig.scheduledDate ?? ""}|${d}-${h}-${m}`;
}
