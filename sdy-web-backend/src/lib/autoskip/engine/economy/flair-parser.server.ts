/**
 * Flair & Money Parser cho Autoskip Worker
 * Hỗ trợ các ký hiệu: 💰, 🪙 (Vàng), 💎 (Gem), dạng rút gọn (1k4, 2m, 3b) và số âm.
 */

/** Đọc số viết tắt kiểu 1k4, 2m, 500, -100 thành số nguyên */
export function parseMoneyShorthand(raw: string): number {
  if (!raw) return 0;
  const str = raw.toString().trim();

  // CASE 1: Viết tắt có chứa k, m, b
  const shorthandRegex = /^(-)?([\d,.]+)\s*([kKmMgGbB])\s*(\d+)?$/;
  const match = str.match(shorthandRegex);

  if (match) {
    const sign = match[1] === "-" ? -1 : 1;
    const integerPart = (match[2] || "").replace(/[,.]/g, "");
    const unit = (match[3] || "").toLowerCase();
    const decimalPart = match[4] || "";

    let multiplier = 1;
    if (unit === "k") multiplier = 1000;
    else if (unit === "m") multiplier = 1000000;
    else if (unit === "b") multiplier = 1000000000;

    let floatVal = 0;
    if (decimalPart && decimalPart.length > 0) {
      floatVal = parseFloat(`${integerPart}.${decimalPart}`);
    } else {
      floatVal = parseFloat(integerPart);
    }
    return Math.round(floatVal * multiplier) * sign;
  }

  // CASE 2: Đọc số thường
  const isNegative = str.startsWith("-");
  const cleanNumber = str.replace(/[^0-9]/g, "");
  const val = parseInt(cleanNumber, 10) || 0;
  return isNegative ? -val : val;
}

/** Chuyển số nguyên thành chuỗi rút gọn gọn gàng (1400 -> 1k4, 480000 -> 480k) */
export function formatShorthand(num: number): string {
  if (num === 0) return "0";
  const absVal = Math.abs(num);
  const sign = num < 0 ? "-" : "";

  let divisor = 1;
  let suffix = "";

  if (absVal >= 1000000000) {
    divisor = 1000000000;
    suffix = "b";
  } else if (absVal >= 1000000) {
    divisor = 1000000;
    suffix = "m";
  } else if (absVal >= 1000) {
    divisor = 1000;
    suffix = "k";
  } else {
    return sign + absVal.toString();
  }

  if (absVal % (divisor / 100) !== 0) {
    return sign + absVal.toString();
  }

  const floatNum = absVal / divisor;
  const rounded = Math.round(floatNum * 100) / 100;
  const str = rounded.toString();

  if (str.includes(".")) {
    const parts = str.split(".");
    return `${sign}${parts[0]}${suffix}${parts[1]}`;
  }
  return `${sign}${str}${suffix}`;
}

/** Đọc số dư vàng và gem từ chuỗi Flair */
export function parseBalance(flair: string | null | undefined): { gold: number; gem: number } {
  if (!flair) return { gold: 0, gem: 0 };
  const str = flair.toString();

  const goldMatch = str.match(/(?:^|[^0-9.,-])(-?[\d,.]+[kKmMgGbB]?\d*)(?:\s*(?:💰|🪙))/i);
  const gemMatch = str.match(/(?:^|[^0-9.,-])(-?[\d,.]+[kKmMgGbB]?\d*)(?:\s*💎)/i);

  return {
    gold: parseMoneyShorthand(goldMatch ? goldMatch[1] || "0" : "0"),
    gem: parseMoneyShorthand(gemMatch ? gemMatch[1] || "0" : "0"),
  };
}

/** Kiểm tra khả năng chi trả của thành viên dựa theo số dư và luật nợ */
export function checkAffordability(
  currentBalance: number,
  price: number,
  type: "gold" | "gem",
  settings: {
    allowDebt?: boolean;
    debtConfig?: {
      gold?: { enabled?: boolean; max?: number };
      gem?: { enabled?: boolean; max?: number };
    };
  },
): { allowed: boolean; reason: string } {
  if (currentBalance >= price) {
    return { allowed: true, reason: "ENOUGH" };
  }

  if (!settings.allowDebt) {
    return { allowed: false, reason: "NO_DEBT_PERMITTED" };
  }

  const debtConf = settings.debtConfig?.[type];
  if (!debtConf || !debtConf.enabled) {
    return { allowed: false, reason: "TYPE_NO_DEBT" };
  }

  const maxDebt = debtConf.max || 0;
  if (maxDebt === 0) {
    return { allowed: true, reason: "DEBT_UNLIMITED" };
  }

  if (currentBalance - price >= -maxDebt) {
    return { allowed: true, reason: "DEBT_LIMIT_OK" };
  }

  return { allowed: false, reason: "DEBT_LIMIT_EXCEEDED" };
}

/** Tính chuỗi Flair mới sau khi cộng hoặc trừ Vàng / Gem */
export function calculateUpdatedFlair(
  currentFlair: string | null | undefined,
  goldChange: number,
  gemChange: number,
  type: "ADD" | "SUBTRACT",
): string {
  let updatedFlair = (currentFlair || "").toString().trim();
  const multiplier = type === "ADD" ? 1 : -1;
  const actualGoldChange = goldChange * multiplier;
  const actualGemChange = gemChange * multiplier;

  // 1. XỬ LÝ GEM (💎) — giữ số âm để thấy rõ đang nợ bao nhiêu
  if (actualGemChange !== 0) {
    const gemRegex = /(?:^|[^0-9.,-])(-?[\d,.]+[kKmMgGbB]?\d*)(\s*💎)/i;
    const match = updatedFlair.match(gemRegex);
    if (match && match[1]) {
      const newVal = parseMoneyShorthand(match[1]) + actualGemChange;
      const newString = match[0].replace(match[1], formatShorthand(newVal));
      updatedFlair = updatedFlair.replace(match[0], newString);
    } else {
      const prefix = updatedFlair.length > 0 ? " " : "";
      updatedFlair = `${updatedFlair}${prefix}${formatShorthand(actualGemChange)}💎`;
    }
  }

  // 2. XỬ LÝ VÀNG (🪙 / 💰) — giữ số âm để thấy rõ đang nợ bao nhiêu
  if (actualGoldChange !== 0) {
    const goldRegex = /(?:^|[^0-9.,-])(-?[\d,.]+[kKmMgGbB]?\d*)(\s*(?:💰|🪙))/i;
    const match = updatedFlair.match(goldRegex);
    if (match && match[1]) {
      const newVal = parseMoneyShorthand(match[1]) + actualGoldChange;
      const newString = match[0].replace(match[1], formatShorthand(newVal));
      updatedFlair = updatedFlair.replace(match[0], newString);
    } else {
      const prefix = updatedFlair.length > 0 ? " " : "";
      updatedFlair = `${updatedFlair}${prefix}${formatShorthand(actualGoldChange)}🪙`;
    }
  }

  return updatedFlair.replace(/\s+/g, " ").trim();
}
