/**
 * FUNCTION ANALYSIS
 * Location: src/lib/format/format.ts
 * Responsibility: Tiện ích định dạng ngày tháng và thời gian theo chuẩn locale vi-VN.
 * Reusability: Có, dùng chung cho toàn bộ hiển thị ngày giờ trong web (admin, autoskip, chat...).
 * Performance: Tái sử dụng Date object, fallback an toàn khi dateInput không hợp lệ.
 */

const VI_LOCALE = "vi-VN";

/** Format đầy đủ: ngày/tháng/năm giờ:phút (VD: 18/09/2026, 12:30) */
export function formatDateTimeVN(
  dateInput: string | Date | null | undefined,
  fallback = "N/A",
): string {
  if (!dateInput) return fallback;
  try {
    const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
    if (Number.isNaN(d.getTime())) return fallback;
    return d.toLocaleString(VI_LOCALE, {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return fallback;
  }
}

/** Format ngày ngắn gọn: ngày/tháng/năm (VD: 18/09/2026) */
export function formatDateVN(
  dateInput: string | Date | null | undefined,
  fallback = "N/A",
): string {
  if (!dateInput) return fallback;
  try {
    const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
    if (Number.isNaN(d.getTime())) return fallback;
    return d.toLocaleDateString(VI_LOCALE, {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  } catch {
    return fallback;
  }
}

/** Format full với timezone VN (Asia/Ho_Chi_Minh) */
export function formatFullVN(
  dateInput: string | Date | null | undefined,
  fallback = "N/A",
): string {
  if (!dateInput) return fallback;
  try {
    const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
    if (Number.isNaN(d.getTime())) return fallback;
    return d.toLocaleString(VI_LOCALE, { timeZone: "Asia/Ho_Chi_Minh" });
  } catch {
    return fallback;
  }
}
