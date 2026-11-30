import type { ChatImage, ChatMessage, SupabaseAdmin } from "./chat.types";

import { decodeSupportSticker } from "./chat.stickers.server";

const BUCKET = "support-images";
const MAX_BYTES = 350 * 1024;
const MAX_EDGE = 1600;

/** Accept only bounded JPEGs; derive dimensions from bytes, never from client metadata. */
export function decodeSupportImage(base64: string): {
  bytes: Uint8Array;
  width: number;
  height: number;
} {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  if (
    bytes.length > MAX_BYTES ||
    bytes[0] !== 0xff ||
    bytes[1] !== 0xd8 ||
    bytes.at(-2) !== 0xff ||
    bytes.at(-1) !== 0xd9
  ) {
    throw new Error("Ảnh phải là JPEG hợp lệ, tối đa 350 KB.");
  }
  let offset = 2;
  while (offset + 4 < bytes.length) {
    if (bytes[offset] !== 0xff) break;
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0x01 || (marker !== undefined && marker >= 0xd0 && marker <= 0xd7)) continue;
    const length = (bytes[offset]! << 8) | bytes[offset + 1]!;
    if (length < 2 || offset + length > bytes.length) break;
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (length < 8) break;
      const height = (bytes[offset + 3]! << 8) | bytes[offset + 4]!;
      const width = (bytes[offset + 5]! << 8) | bytes[offset + 6]!;
      if (!width || !height || width > MAX_EDGE || height > MAX_EDGE) break;
      return { bytes, width, height };
    }
    offset += length;
  }
  throw new Error("Không đọc được ảnh hoặc ảnh vượt giới hạn 1600 px.");
}

export async function uploadSupportImage(
  db: SupabaseAdmin,
  conversationId: string,
  base64: string,
  kind?: "sticker",
): Promise<ChatImage> {
  const { bytes, width, height } =
    kind === "sticker" ? decodeSupportSticker(base64) : decodeSupportImage(base64);
  const mime = kind === "sticker" ? "application/zip" : "image/jpeg";
  const { data: allowed, error: quotaError } = await db.rpc("consume_support_image_quota", {
    p_conversation_id: conversationId,
  });
  if (quotaError) throw new Error("Không kiểm tra được hạn mức ảnh. Vui lòng thử lại.");
  if (!allowed) throw new Error("Phòng chat đã đạt 30 ảnh/giờ. Vui lòng gửi lại sau.");
  const path = `${conversationId}/${crypto.randomUUID()}.${kind === "sticker" ? "lottie" : "jpg"}`;
  const { error } = await db.storage
    .from(BUCKET)
    .upload(path, bytes, { contentType: mime, upsert: false, cacheControl: "900" });
  if (error) throw new Error("Không tải được ảnh. Vui lòng thử lại.");
  return { path, width, height, bytes: bytes.length, mime, ...(kind ? { kind } : {}) };
}

export async function removeSupportImage(db: SupabaseAdmin, path: string): Promise<void> {
  const { error } = await db.storage.from(BUCKET).remove([path]);
  if (error) throw new Error("Không xóa được ảnh đính kèm.");
}

export async function removeConversationImages(
  db: SupabaseAdmin,
  conversationId: string,
): Promise<void> {
  // Drain batches before deleting messages so a failed cleanup can be retried safely.
  for (;;) {
    const { data, error } = await db.storage.from(BUCKET).list(conversationId, { limit: 100 });
    if (error) throw new Error("Không đọc được ảnh của phòng chat.");
    if (!data?.length) return;
    const { error: removeError } = await db.storage
      .from(BUCKET)
      .remove(data.map((item) => `${conversationId}/${item.name}`));
    if (removeError) throw new Error("Không xóa được ảnh của phòng chat.");
  }
}

/** Called only after conversation authorization. URLs are temporary and never persisted. */
export async function signSupportImages(
  db: SupabaseAdmin,
  conversationId: string,
  messages: ChatMessage[],
): Promise<ChatMessage[]> {
  const valid = messages.filter(
    (m) =>
      m.image &&
      m.image.path.startsWith(`${conversationId}/`) &&
      /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(?:jpg|lottie)$/i.test(m.image.path),
  );
  if (!valid.length) return messages.map((m) => ({ ...m, image: undefined }));
  const { data, error } = await db.storage.from(BUCKET).createSignedUrls(
    valid.map((m) => m.image!.path),
    900,
  );
  const urls = new Map(error ? [] : data?.map((item) => [item.path, item.signedUrl]));
  const validPaths = new Set(valid.map((m) => m.image!.path));
  return messages.map((m) => ({
    ...m,
    image:
      m.image && validPaths.has(m.image.path)
        ? { ...m.image, url: urls.get(m.image.path) || undefined, expiresAt: Date.now() + 900_000 }
        : undefined,
  }));
}
