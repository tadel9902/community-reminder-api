import { z } from "zod";

export const playerIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9_-]+$/);
export const verifyClanBotSchema = z
  .object({ playerId: playerIdSchema, nonce: z.string().uuid() })
  .strict();
const optionalApiKey = z.string().trim().min(5).max(1024).optional();
export const clanBotInspectSchema = z
  .object({
    apiKey: optionalApiKey,
    clanId: z.string().uuid().optional(),
  })
  .strict();
export const clanBotSaveSchema = z
  .object({
    apiKey: optionalApiKey,
    clanId: z.string().uuid(),
    revision: z.number().int().min(0),
  })
  .strict();
export const clanBotToggleSchema = z
  .object({ enabled: z.boolean(), revision: z.number().int().min(1) })
  .strict();
export interface ClanBotMember {
  playerId: string;
  username: string;
}
export interface ClanBotConfig {
  product: "xxxibgdrgn";
  clan_id: string;
  clan_name: string;
  encrypted_key: string;
  enabled: boolean;
  revision: number;
  updated_by: string;
  updated_at: string;
}
export interface ClanBotStatus {
  configured: boolean;
  enabled: boolean;
  clanId: string | null;
  clanName: string | null;
  revision: number;
  updatedAt: string | null;
  members: ClanBotMember[];
  memberError: string | null;
}
export type ClanBotVerification =
  | { valid: true; ticket: { payload: string; signature: string } }
  | {
      valid: false;
      code: "NOT_CONFIGURED" | "DISABLED" | "NOT_MEMBER" | "SERVICE_UNAVAILABLE" | "RATE_LIMITED";
    };
