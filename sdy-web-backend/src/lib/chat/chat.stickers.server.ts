import { packLottie } from "@/components/ui/lottie-codec";

export function decodeSupportSticker(base64: string) {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  if (bytes.length > 512 * 1024) throw new Error("Sticker tối đa 512 KB.");
  const { bytes: packed, width, height } = packLottie(bytes);
  return { bytes: packed, width, height };
}
