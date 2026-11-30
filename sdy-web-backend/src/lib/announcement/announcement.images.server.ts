import { announcementDb } from "./announcement.db.server";
import { decode } from "jpeg-js";
import { imageAssetSchema, type AnnouncementAsset } from "./announcement.types";

const BUCKET = "announcement-images";
export function decodeAnnouncementImage(base64: string) {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  if (
    bytes.length > 350 * 1024 ||
    bytes[0] !== 255 ||
    bytes[1] !== 216 ||
    bytes.at(-2) !== 255 ||
    bytes.at(-1) !== 217
  )
    throw new Error("Ảnh phải là JPEG hợp lệ, tối đa 350 KB.");
  let offset = 2;
  while (offset + 4 < bytes.length) {
    if (bytes[offset] !== 255) break;
    while (bytes[offset] === 255) offset++;
    const marker = bytes[offset++];
    if (marker === 218 || marker === 217) break;
    if (marker === 1 || (marker !== undefined && marker >= 208 && marker <= 215)) continue;
    const length = (bytes[offset]! << 8) | bytes[offset + 1]!;
    if (length < 2 || offset + length > bytes.length) break;
    if (marker === 192 || marker === 193 || marker === 194) {
      if (length < 8) break;
      const height = (bytes[offset + 3]! << 8) | bytes[offset + 4]!;
      const width = (bytes[offset + 5]! << 8) | bytes[offset + 6]!;
      if (!width || !height || width > 1600 || height > 1600) break;
      try {
        const decoded = decode(bytes, {
          useTArray: true,
          formatAsRGBA: false,
          tolerantDecoding: false,
          maxResolutionInMP: 3,
          maxMemoryUsageInMB: 64,
        });
        if (decoded.width !== width || decoded.height !== height) break;
      } catch {
        throw new Error("Dữ liệu ảnh JPEG không hợp lệ.");
      }
      return { bytes, width, height };
    }
    offset += length;
  }
  throw new Error("Không đọc được ảnh hoặc ảnh vượt giới hạn 1600 px.");
}
export async function signAnnouncementAssets(
  ids: string[],
  expiresIn = 3600,
): Promise<AnnouncementAsset[]> {
  if (!ids.length) return [];
  const { data, error } = await announcementDb
    .from("announcement_assets")
    .select("id,path,width,height,bytes")
    .in("id", ids);
  if (error) throw new Error("Không tải được ảnh thông báo.");
  const assets = (data ?? []).map((asset) => imageAssetSchema.parse(asset));
  if (assets.length !== new Set(ids).size) throw new Error("Ảnh đính kèm không tồn tại.");
  const { data: signed, error: signError } = await announcementDb.storage
    .from(BUCKET)
    .createSignedUrls(
      assets.map((asset) => asset.path),
      expiresIn,
    );
  if (signError) throw new Error("Không cấp được liên kết ảnh.");
  return assets.map((asset) => ({
    ...asset,
    url: signed?.find((item) => item.path === asset.path)?.signedUrl ?? undefined,
  }));
}
export async function uploadAnnouncementAsset(
  base64: string,
  actor: string,
): Promise<AnnouncementAsset> {
  const decoded = decodeAnnouncementImage(base64);
  const id = crypto.randomUUID(),
    path = `${id}.jpg`;
  const { error } = await announcementDb.storage.from(BUCKET).upload(path, decoded.bytes, {
    contentType: "image/jpeg",
    upsert: false,
    cacheControl: "3600",
  });
  if (error) throw new Error("Không tải ảnh lên được.");
  const { error: insertError } = await announcementDb.from("announcement_assets").insert({
    id,
    path,
    width: decoded.width,
    height: decoded.height,
    bytes: decoded.bytes.length,
    created_by: actor,
  });
  if (insertError) {
    await announcementDb.storage.from(BUCKET).remove([path]);
    throw new Error("Không lưu được ảnh.");
  }
  return (await signAnnouncementAssets([id], 86400))[0]!;
}
