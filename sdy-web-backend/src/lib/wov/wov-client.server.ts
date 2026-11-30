/**
 * FUNCTION ANALYSIS
 * Location: src/lib/wov/wov-client.server.ts
 * Responsibility: Client HTTP giao tiếp cấp thấp với Wolvesville REST API, xử lý xác thực API Key và định dạng asset URL.
 * Reusability: Có, dùng cho toàn bộ các server functions tương tác với Wolvesville.
 * Performance: Tối ưu với chuẩn hóa Authorization header và regex format avatar.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export function formatAvatarUrl(url?: string | null): string | null {
  if (!url || typeof url !== "string") return null;
  if (url.includes("@2x")) return url;
  if (url.includes("@3x.png")) return url.replace(/@3x\.png/i, "@2x.png");
  return url.replace(/\.png(\?.*)?$/i, "@2x.png$1");
}

export async function wovFetch(path: string, customApiKey?: string, signal?: AbortSignal) {
  const getEnv = (name: string): string | undefined => {
    if (typeof process !== "undefined" && process.env && process.env[name]) {
      return process.env[name];
    }
    if (typeof globalThis !== "undefined") {
      const g = globalThis as unknown as Record<string, unknown>;
      const val = g[name];
      if (typeof val === "string") return val;
      const envObj = g["__env__"];
      if (envObj && typeof envObj === "object" && !Array.isArray(envObj)) {
        const nested = (envObj as Record<string, unknown>)[name];
        if (typeof nested === "string") return nested;
      }
    }
    return undefined;
  };

  let key = customApiKey?.trim() || getEnv("WOLVESVILLE_API_KEY")?.trim();
  if (!key) throw new Error("Chưa cấu hình WOLVESVILLE_API_KEY");

  // Chuẩn hóa: Nếu người dùng đã gõ/dán có "Bot " hoặc không có, luôn gửi đúng định dạng "Bot <key>"
  if (!key.startsWith("Bot ")) {
    key = `Bot ${key}`;
  }

  const res = await fetch(`https://api.wolvesville.com/${path}`, {
    ...(signal ? { signal } : {}),
    headers: {
      Authorization: key,
      Accept: "application/json",
    },
  });
  if (!res.ok) {
    const err = Object.assign(new Error(`Wolvesville API ${res.status}`), {
      status: res.status,
    });
    throw err;
  }
  return res.json();
}
