export type ImageDraft = {
  base64: string;
  previewUrl: string;
  bytes: number;
  name: string;
  kind?: "sticker" | undefined;
  stickerId?: string | undefined;
};
const MAX_SOURCE = 10 * 1024 * 1024;
const MAX_OUTPUT = 350 * 1024;

export async function compressImage(file: File): Promise<ImageDraft> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error("Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP.");
  }
  if (!file.size || file.size > MAX_SOURCE)
    throw new Error("Ảnh gốc phải nhỏ hơn hoặc bằng 10 MB.");
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width * bitmap.height > 25_000_000)
      throw new Error("Ảnh quá lớn. Vui lòng chọn ảnh dưới 25 megapixel.");
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Trình duyệt không hỗ trợ xử lý ảnh.");
    // JPEG removes embedded metadata. White is the raster background for transparent input.
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.82, 0.68, 0.54, 0.4]) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", quality),
      );
      if (!blob || blob.size > MAX_OUTPUT) continue;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return {
        base64: btoa(binary),
        previewUrl: URL.createObjectURL(blob),
        bytes: blob.size,
        name: file.name,
      };
    }
    throw new Error("Không nén được ảnh dưới 350 KB. Vui lòng chọn ảnh nhỏ hơn.");
  } finally {
    bitmap.close();
  }
}
