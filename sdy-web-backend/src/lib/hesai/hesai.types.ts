import { z } from "zod";

export interface HesaiBotUser {
  player_id: string;
  status: boolean;
  expires_at: string;
  created_at?: string;
  updated_at?: string;
}

export interface HesaiBotUserWithProfile extends HesaiBotUser {
  player_name?: string;
  avatar_url?: string | null;
}

export const hesaiPlayerIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9_-]+$/);

// The admin UI uses 36500 days for its existing lifetime option.
// Keep ordinary durations capped at 10 years; allow only that explicit sentinel.
const hesaiDurationSchema = z.union([
  z.number().int().min(1, "Số ngày phải lớn hơn 0").max(3650),
  z.literal(36500),
]);

export const addHesaiUserSchema = z.object({
  playerId: hesaiPlayerIdSchema,
  days: hesaiDurationSchema,
});

export const updateHesaiUserStatusSchema = z.object({
  playerId: hesaiPlayerIdSchema,
  status: z.boolean(),
});

export const extendHesaiUserSchema = z.object({
  playerId: hesaiPlayerIdSchema,
  days: hesaiDurationSchema,
});

export const deleteHesaiUserSchema = z.object({
  playerId: hesaiPlayerIdSchema,
});

export const verifyHesaiLicenseSchema = z
  .object({
    playerId: hesaiPlayerIdSchema,
    nonce: z.string().uuid(),
  })
  .strict();
