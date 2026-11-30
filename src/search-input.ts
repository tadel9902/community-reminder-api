import { z } from "zod";

export const searchNameSchema = z
  .string()
  .trim()
  .min(3)
  .max(64)
  .refine(
    (value) =>
      Array.from(value).every((character) => {
        const code = character.charCodeAt(0);
        return code >= 32 && code !== 127;
      }),
    "Tên tìm kiếm không hợp lệ.",
  );

/** LIKE patterns must treat user-supplied wildcards as literal name characters. */
export function escapeSearchPattern(value: string): string {
  return value.replace(/[%_\\]/g, "\\$&");
}
