import { z } from "zod";

const searchLimitSchema = z.object({
  retryAt: z.number().int().positive().max(8_640_000_000_000_000),
  blocked: z.boolean(),
});
export type SearchLimit = z.infer<typeof searchLimitSchema>;

export function searchLimitMessage(limit: SearchLimit) {
  const message = limit.blocked
    ? "Tra cứu tạm khóa do liên tiếp vượt giới hạn."
    : "Bạn đã hết credit tra cứu trong hạn mức hiện tại.";
  return `${message} [SDY_SEARCH_LIMIT:${limit.retryAt}:${limit.blocked ? 1 : 0}]`;
}

export function parseSearchLimit(error: unknown): SearchLimit | null {
  if (
    !error ||
    typeof error !== "object" ||
    !("message" in error) ||
    typeof error.message !== "string"
  )
    return null;
  const match = error.message.match(/\[SDY_SEARCH_LIMIT:(\d+):([01])\]$/);
  if (!match) return null;
  const result = searchLimitSchema.safeParse({
    retryAt: Number(match[1]),
    blocked: match[2] === "1",
  });
  return result.success ? result.data : null;
}

export function searchLimitRemaining(limit: SearchLimit, now = Date.now()) {
  return Math.max(0, Math.ceil((limit.retryAt - now) / 1000));
}

export function formatSearchLimitWait(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  return [hours > 0 ? `${hours} giờ` : "", minutes > 0 ? `${minutes} phút` : "", `${rest} giây`]
    .filter(Boolean)
    .join(" ");
}

export function formatSearchLimitDate(retryAt: number) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "long",
  }).format(new Date(retryAt));
}
