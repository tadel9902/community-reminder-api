import { z } from "zod";

/** Never serialize Zod issues or subscription capabilities into a public error. */
export function parsePushInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new Error("Không thể xác nhận đăng ký thông báo. Hãy tắt rồi bật lại thông báo.");
  }
  return result.data;
}
