/**
 * FUNCTION ANALYSIS
 * Location: src/lib/security/secureAsset.ts
 * Responsibility: Tải và giải mã tài nguyên đồ họa Mascot trực tiếp vào GPU ImageBitmap mà không tạo Blob URL.
 * Reusability: Có, dùng cho component Mascot.
 * Performance: XOR decrypt trong RAM, cache Promise bitmap.
 */

const CIPHER_KEY = "SDY_MASCOT_KEY";

const bitmapCache = new Map<string, Promise<ImageBitmap>>();

async function decodeSecureBitmap(url: string): Promise<ImageBitmap> {
  const res = await fetch(url, { cache: "force-cache" });
  if (!res.ok) {
    throw new Error(`HTTP error ${res.status}`);
  }

  const buffer = await res.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const keyBytes = new TextEncoder().encode(CIPHER_KEY);
  const keyLen = keyBytes.length;

  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i] ?? 0;
    const k = keyBytes[i % keyLen] ?? 0;
    bytes[i] = b ^ k;
  }

  const blob = new Blob([bytes], { type: "image/webp" });
  return createImageBitmap(blob);
}

export function loadSecureBitmap(url: string): Promise<ImageBitmap> {
  const cached = bitmapCache.get(url);
  if (cached) {
    return cached;
  }

  const pending = decodeSecureBitmap(url).catch((err: unknown) => {
    bitmapCache.delete(url);
    throw err;
  });
  bitmapCache.set(url, pending);
  return pending;
}
