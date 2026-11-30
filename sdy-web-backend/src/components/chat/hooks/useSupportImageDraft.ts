import { publicErrorMessage } from "@/lib/errors";
import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  compressImage,
  type ImageDraft as SupportImageDraft,
} from "@/components/ui/image-compression";

import { getSupportStickerFile } from "@/lib/chat";

export function useSupportImageDraft(conversationId: string | undefined, identityKey?: string) {
  const [image, setImage] = useState<SupportImageDraft | null>(null);
  const revision = useRef(0);
  const work = useRef<AbortController | null>(null);
  const clear = () => {
    work.current?.abort();
    revision.current++;
    setImage(null);
  };
  useEffect(() => {
    const invalidate = () => {
      work.current?.abort();
      revision.current++;
    };
    invalidate();
    setImage(null);
    return invalidate;
  }, [conversationId, identityKey]);
  useEffect(
    () => () => {
      if (image) URL.revokeObjectURL(image.previewUrl);
    },
    [image],
  );
  const mutation = useMutation({
    mutationFn: async ({ file, sticker }: { file: File | string; sticker: boolean }) => {
      const requestRevision = ++revision.current;
      work.current?.abort();
      const controller = new AbortController();
      work.current = controller;
      let result: SupportImageDraft;
      if (sticker) {
        if (typeof file !== "string" || !/^[0-9a-f-]{36}$/i.test(file))
          throw new Error("Chọn sticker từ thư viện.");
        const item = await getSupportStickerFile({ data: { id: file } });
        controller.signal.throwIfAborted();
        const bytes = Uint8Array.from(atob(item.base64), (char) => char.charCodeAt(0));
        result = {
          base64: "",
          previewUrl: URL.createObjectURL(new Blob([bytes], { type: "application/zip" })),
          bytes: bytes.length,
          name: item.name,
          kind: "sticker",
          stickerId: file,
        };
      } else {
        if (!(file instanceof File)) throw new Error("Ảnh không hợp lệ.");
        result = await compressImage(file);
      }
      if (revision.current !== requestRevision) {
        URL.revokeObjectURL(result.previewUrl);
        return;
      }
      setImage(result);
    },
    onError: (err) => {
      if (err.name !== "AbortError")
        toast.error(publicErrorMessage(err, "Không xử lý được ảnh hoặc sticker."));
    },
  });
  return {
    image,
    clearImage: clear,
    selectImage: (file: File) => mutation.mutate({ file, sticker: false }),
    selectSticker: (file: string) => mutation.mutate({ file, sticker: true }),
    compressing: mutation.isPending,
  };
}
