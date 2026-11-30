import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAdminAccess } from "@/integrations/supabase/access-middleware";
import { decodeSupportSticker } from "./chat.stickers.server";
import { supportImageSchema } from "./chat.images.schema";
import { readLibrarySticker } from "./chat.sticker-library.server";

// The curated library is intentionally available to guests; conversation attachments stay private.
export const listSupportStickers = createServerFn({ method: "GET" }).handler(async () => {
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const { data, error } = await db.from("support_stickers").select("*").order("created_at");
  if (error) throw new Error("Không tải được thư viện sticker.");
  if (!data.length) return [];
  const { data: signed, error: signError } = await db.storage
    .from("support-stickers")
    .createSignedUrls(
      data.map((item) => item.path),
      900,
    );
  if (signError) throw new Error("Không tải được sticker.");
  const urls = new Map(signed.map((item) => [item.path, item.signedUrl]));
  return data.map((item) => ({ ...item, url: urls.get(item.path) || undefined }));
});

export const getSupportStickerFile = createServerFn({ method: "GET" })
  .validator((data) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data }) => {
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    return readLibrarySticker(db, data.id);
  });

export const uploadLibrarySticker = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) =>
    z.object({ name: z.string().trim().min(1).max(64), image: supportImageSchema }).parse(data),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const { bytes, width, height } = decodeSupportSticker(data.image.base64);
    const path = `${crypto.randomUUID()}.lottie`;
    const { error } = await db.storage
      .from("support-stickers")
      .upload(path, bytes, { contentType: "application/zip", upsert: false });
    if (error) throw new Error("Không tải được sticker lên thư viện.");
    const { error: insertError } = await db
      .from("support_stickers")
      .insert({ name: data.name, path, bytes: bytes.length, width, height });
    if (insertError) {
      await db.storage.from("support-stickers").remove([path]);
      throw new Error("Không lưu được sticker.");
    }
    return { success: true };
  });

export const deleteLibrarySticker = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data }) => {
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const { data: item, error } = await db
      .from("support_stickers")
      .select("path")
      .eq("id", data.id)
      .single();
    if (error || !item) throw new Error("Không tìm thấy sticker.");
    // Delete storage first so cleanup failures remain retryable. Sent copies belong to their rooms.
    const { error: storageError } = await db.storage.from("support-stickers").remove([item.path]);
    if (storageError) throw new Error("Không xóa được file sticker.");
    const { error: deleteError } = await db.from("support_stickers").delete().eq("id", data.id);
    if (deleteError) throw new Error("Không xóa được sticker khỏi thư viện. Vui lòng thử lại.");
    return { success: true };
  });
