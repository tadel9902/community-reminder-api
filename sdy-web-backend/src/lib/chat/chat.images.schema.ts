import { z } from "zod";

export const supportImageSchema = z
  .object({
    kind: z.literal("sticker").optional(),
    base64: z
      .string()
      .min(4)
      .max(Math.ceil((512 * 1024) / 3) * 4)
      .regex(/^[A-Za-z0-9+/]+={0,2}$/),
  })
  .refine(
    (value) => value.kind === "sticker" || value.base64.length <= Math.ceil((350 * 1024) / 3) * 4,
  );
