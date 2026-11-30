const BASE_URL = "https://api.wolvesville.com";
export function formatBotKey(apiKey: string): string {
  const key = apiKey.trim();
  return key.startsWith("Bot ") ? key : `Bot ${key}`;
}

/** Nhớ tạm kết quả đọc (GET) trong thời gian ngắn để tránh hỏi trùng trong cùng nhịp */
const READ_CACHE_TTL_MS = 10_000;
const readCache = new Map<string, { at: number; value: unknown }>();
let generation = 0;

async function cacheKey(path: string, apiKey: string): Promise<string> {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(formatBotKey(apiKey)),
  );
  const hash = Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hash}::${path}`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWov<T>(path: string, apiKey: string, options?: RequestInit): Promise<T> {
  const headers = {
    Authorization: formatBotKey(apiKey),
    "Content-Type": "application/json",
    Accept: "application/json",
    ...options?.headers,
  };

  const res = await fetch(`${BASE_URL}/${path}`, {
    ...options,
    headers,
    signal: options?.signal ?? AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    const errorText = await res.text().catch(() => "");
    const error = Object.assign(new Error(`Wolvesville API Error ${res.status}: ${errorText}`), {
      status: res.status,
      body: errorText,
    });
    throw error;
  }

  // Nếu HTTP 204 No Content hoặc empty body
  if (res.status === 204) {
    return {} as T;
  }

  const contentType = res.headers.get("content-type");
  if (contentType && contentType.includes("application/json")) {
    return res.json() as Promise<T>;
  }

  return res.text() as unknown as T;
}

export async function requestWov<T = unknown>(
  path: string,
  apiKey: string,
  options?: RequestInit & { fresh?: boolean },
): Promise<T> {
  const method = (options?.method || "GET").toUpperCase();
  const key = await cacheKey(path, apiKey);

  if (method === "GET") {
    if (options?.fresh) {
      readCache.delete(key);
      generation++;
    } else {
      const hit = readCache.get(key);
      if (hit && Date.now() - hit.at < READ_CACHE_TTL_MS) return hit.value as T;
    }
  } else {
    generation++;
    readCache.clear();
  }
  const readGeneration = generation;

  // Game giới hạn tần suất: gặp 429 thì chờ ngắn rồi thử lại tối đa 2 lần
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const value = await fetchWov<T>(path, apiKey, options);
      if (method === "GET" && readGeneration === generation) {
        if (readCache.size >= 500) readCache.clear();
        readCache.set(key, { at: Date.now(), value });
      } else if (method !== "GET") {
        generation++;
        readCache.clear();
      }
      return value;
    } catch (err) {
      lastError = err;
      const status = (err as { status?: number } | null)?.status;
      if (status !== 429 || attempt === 2) throw err;
      await delay(1200 * (attempt + 1));
    }
  }

  throw lastError;
}
