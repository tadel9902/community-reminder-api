import type { SupabaseAdmin } from "./chat.types";

/** Resolve only an existing curated library entry; never accept a client path or URL. */
export async function readLibrarySticker(db: SupabaseAdmin, id: string) {
  const { data: item, error } = await db
    .from("support_stickers")
    .select("path, name")
    .eq("id", id)
    .single();
  if (error || !item || !/^[0-9a-f-]{36}\.lottie$/i.test(item.path))
    throw new Error("Sticker không còn trong thư viện.");
  const { data: blob, error: downloadError } = await db.storage
    .from("support-stickers")
    .download(item.path);
  if (downloadError || !blob || blob.size > 512 * 1024) throw new Error("Không tải được sticker.");
  let binary = "";
  for (const byte of new Uint8Array(await blob.arrayBuffer())) binary += String.fromCharCode(byte);
  return { base64: btoa(binary), name: item.name };
}
