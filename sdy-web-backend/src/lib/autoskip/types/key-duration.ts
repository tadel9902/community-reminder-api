/**
 * Module xử lý thời hạn Key Autoskip (SDY Project)
 * Đảm bảo tính toán chính xác ngày hết hạn theo lịch tháng (không bị lệch do chuỗi duration)
 * Tuân thủ quy chuẩn Clean Code & DRY trong AGENTS.md
 */

/**
 * Tính ngày hết hạn từ mốc ngày bắt đầu dựa trên chuỗi duration
 * @param startDate Mốc thời gian bắt đầu (kích hoạt hoặc hiện tại)
 * @param durationStr Chuỗi mô tả thời hạn (VD: "1 tháng", "2 tháng", "3 tháng", "Vĩnh Viễn", v.v.)
 */
export function calculateKeyExpirationDate(startDate: Date, durationStr: string): Date | null {
  if (
    !durationStr ||
    durationStr === "Vĩnh Viễn" ||
    durationStr.toLowerCase().includes("vĩnh viễn")
  ) {
    return null;
  }

  const result = new Date(startDate);
  const cleanStr = durationStr.trim();

  // Xử lý trường hợp di sản: "+30 ngày (1 tháng)" (vốn là 1 tháng gốc + 1 tháng gia hạn = 2 tháng)
  if (/^\+30\s*ngày\s*\(\s*1\s*tháng\s*\)$/i.test(cleanStr)) {
    result.setMonth(result.getMonth() + 2);
    return result;
  }

  // 1. Phân tích năm
  const yearMatch = cleanStr.match(/(\d+)\s*(?:năm|year)/i);
  const years = yearMatch && yearMatch[1] ? parseInt(yearMatch[1], 10) : 0;
  if (years > 0) {
    result.setFullYear(result.getFullYear() + years);
  }

  // 2. Phân tích tháng
  const monthMatch = cleanStr.match(/(\d+)\s*(?:tháng|month)/i);
  const months = monthMatch && monthMatch[1] ? parseInt(monthMatch[1], 10) : 0;
  if (months > 0) {
    result.setMonth(result.getMonth() + months);
  }

  // 3. Phân tích ngày (chỉ lấy nếu là ngày lẻ như 7 ngày, không phải 30/90/365 đã được quy thành tháng)
  const dayMatch = cleanStr.match(/(?:^|[^\d(])(\d+)\s*(?:ngày|day)/i);
  const days = dayMatch && dayMatch[1] ? parseInt(dayMatch[1], 10) : 0;
  if (days > 0 && months === 0 && years === 0) {
    // Chỉ có số ngày (VD: "7 ngày")
    result.setDate(result.getDate() + days);
  } else if (days > 0 && days !== 30 && days !== 90 && days !== 365) {
    // Ngày bổ sung cùng tháng (VD: "1 tháng 7 ngày")
    result.setDate(result.getDate() + days);
  }

  // Fallback nếu không khớp được số nào
  if (years === 0 && months === 0 && days === 0) {
    result.setMonth(result.getMonth() + 1);
  }

  return result;
}

/**
 * Tính ngày hết hạn mới khi thực hiện gia hạn
 * @param currentExpiresAt Ngày hết hạn hiện tại của key (ISO string hoặc null)
 * @param extension Thông số gia hạn
 */
export function extendExpirationDate(
  currentExpiresAt: string | null | undefined,
  extension: { type: "days" | "permanent"; days?: number | undefined },
): Date | null {
  if (extension.type === "permanent") {
    return null;
  }

  const now = new Date();
  // Nếu key còn hạn, cộng tiếp từ mốc hết hạn hiện tại; nếu đã hết hạn, cộng từ thời điểm hiện tại
  const base =
    currentExpiresAt && new Date(currentExpiresAt).getTime() > now.getTime()
      ? new Date(currentExpiresAt)
      : new Date(now);

  const days = extension.days || 30;

  // Tính đúng theo tháng lịch để giữ nguyên ngày trong tháng (VD: 18/10 -> 18/11)
  if (days === 30) {
    base.setMonth(base.getMonth() + 1);
  } else if (days === 90) {
    base.setMonth(base.getMonth() + 3);
  } else if (days === 180) {
    base.setMonth(base.getMonth() + 6);
  } else if (days === 365) {
    base.setFullYear(base.getFullYear() + 1);
  } else {
    base.setDate(base.getDate() + days);
  }

  return base;
}

/**
 * Tính toán chuỗi duration mới khi gia hạn key
 * @param currentDuration Duration hiện tại của key
 * @param extension Thông số gia hạn
 */
export function addKeyDuration(
  currentDuration: string,
  extension: { type: "days" | "permanent"; days?: number | undefined },
): string {
  if (extension.type === "permanent" || currentDuration === "Vĩnh Viễn") {
    return "Vĩnh Viễn";
  }

  const days = extension.days || 30;

  // Phân tích số tháng hiện tại
  let currentMonths = 1;
  const monthMatch = currentDuration.match(/(\d+)\s*(?:tháng|month)/i);
  if (monthMatch && monthMatch[1]) {
    currentMonths = parseInt(monthMatch[1], 10);
  } else if (/^\+30\s*ngày\s*\(\s*1\s*tháng\s*\)$/i.test(currentDuration)) {
    currentMonths = 2;
  }

  if (days === 30) {
    return `${currentMonths + 1} tháng`;
  } else if (days === 90) {
    return `${currentMonths + 3} tháng`;
  } else if (days === 180) {
    return `${currentMonths + 6} tháng`;
  } else if (days === 365) {
    return `${currentMonths + 12} tháng`;
  } else if (days === 7) {
    return `${currentMonths} tháng 7 ngày`;
  }

  return `+${days} ngày (${currentDuration})`;
}
