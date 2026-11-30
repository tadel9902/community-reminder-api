import { z } from "zod";
import { playerInput } from "./profile-music.types";
export type ProfileColors = { primary: string; accent: string };
const color = z
  .string()
  .regex(/^#[a-fA-F0-9]{6}$/)
  .transform((v) => v.toUpperCase());
export const profileColorsSchema = z.object({ primary: color, accent: color });
export const profileColorsInput = playerInput.extend({ primary: color, accent: color });
export function hasGameProfileColor(primary: unknown, accent: unknown): boolean {
  return [primary, accent].some(
    (v) =>
      typeof v === "string" &&
      /^#?(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v.trim()),
  );
}
