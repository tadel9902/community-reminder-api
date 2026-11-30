import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { fetchPlayerInfo } from "@/lib/wov/wov-player.server";
import type { HesaiBotUser, HesaiBotUserWithProfile } from "./hesai.types";
import { sign } from "node:crypto";

function getEnv(name: string): string | undefined {
  if (typeof process !== "undefined" && process.env && process.env[name]) return process.env[name];
  if (typeof globalThis !== "undefined") {
    const g = globalThis as unknown as Record<string, unknown>;
    if (typeof g[name] === "string") return g[name] as string;
    const envObj = g["__env__"];
    if (envObj && typeof envObj === "object" && !Array.isArray(envObj)) {
      const nested = (envObj as Record<string, unknown>)[name];
      if (typeof nested === "string") return nested;
    }
  }
  return undefined;
}
/**
 * FUNCTION ANALYSIS
 * Location: src/lib/hesai/hesai.server.ts
 * Responsibility: Tương tác DB bảng hesai_bot_users và tích hợp wov-player.server để lấy thông tin.
 * Reusability: Sử dụng nội bộ trong server functions.
 * Performance: Truy vấn admin Supabase client.
 */

export async function getHesaiUsers(): Promise<HesaiBotUserWithProfile[]> {
  const { data, error } = await supabaseAdmin
    .from("hesai_bot_users")
    .select("*")
    .order("created_at", { ascending: false });

  if (error || !data) {
    throw new Error(error?.message || "Lỗi khi lấy danh sách người dùng HeSai");
  }

  const results: HesaiBotUserWithProfile[] = [];
  const profileBatchSize = 5;
  for (let offset = 0; offset < data.length; offset += profileBatchSize) {
    const batch = data.slice(offset, offset + profileBatchSize);
    const profiles = await Promise.allSettled(
      batch.map((user) => fetchPlayerInfo(user.player_id, undefined, AbortSignal.timeout(4000))),
    );
    results.push(
      ...batch.map((user, index) => {
        const profile = profiles[index];
        const player = profile?.status === "fulfilled" ? profile.value : null;
        return {
          ...user,
          player_name: player?.username || "Unknown",
          avatar_url: player?.equippedAvatar?.url || player?.avatarUrl || null,
        };
      }),
    );
  }

  return results;
}

export async function addHesaiUser(playerId: string, days: number): Promise<void> {
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + days);

  const { error } = await supabaseAdmin.from("hesai_bot_users").upsert({
    player_id: playerId,
    expires_at: expiresAt.toISOString(),
    status: true,
  });

  if (error) {
    throw new Error(error.message);
  }
}

export async function updateHesaiUserStatus(playerId: string, status: boolean): Promise<void> {
  const { error } = await supabaseAdmin
    .from("hesai_bot_users")
    .update({ status })
    .eq("player_id", playerId);

  if (error) {
    throw new Error(error.message);
  }
}

export async function extendHesaiUser(playerId: string, days: number): Promise<void> {
  const { data: user } = await supabaseAdmin
    .from("hesai_bot_users")
    .select("expires_at")
    .eq("player_id", playerId)
    .single();

  if (!user) throw new Error("Không tìm thấy người dùng");

  const currentExp = new Date(user.expires_at);
  const now = new Date();
  const baseDate = currentExp > now ? currentExp : now;
  baseDate.setDate(baseDate.getDate() + days);

  const { error } = await supabaseAdmin
    .from("hesai_bot_users")
    .update({ expires_at: baseDate.toISOString() })
    .eq("player_id", playerId);

  if (error) {
    throw new Error(error.message);
  }
}

export async function deleteHesaiUser(playerId: string): Promise<void> {
  const { error } = await supabaseAdmin.from("hesai_bot_users").delete().eq("player_id", playerId);

  if (error) {
    throw new Error(error.message);
  }
}

export async function verifyHesaiLicense(playerId: string, nonce: string) {
  const { data: user, error } = await supabaseAdmin
    .from("hesai_bot_users")
    .select("expires_at, status")
    .eq("player_id", playerId)
    .maybeSingle();
  if (error) throw new Error("License database unavailable");
  if (!user || !user.status) return { valid: false, reason: "License unavailable" };
  const now = Date.now();
  const licenseExpiry = Date.parse(user.expires_at);
  if (!Number.isFinite(licenseExpiry) || licenseExpiry <= now) {
    return { valid: false, reason: "License expired" };
  }
  const privateKey = getEnv("HESAI_SIGNING_PRIVATE_KEY");
  if (!privateKey) throw new Error("HESAI_SIGNING_PRIVATE_KEY is not configured");
  const payload = JSON.stringify({
    version: 2,
    kid: "hesai-v2",
    playerId,
    nonce,
    issuedAt: now,
    licenseExpiresAt: licenseExpiry,
    expiresAt: Math.min(now + 24 * 3600000, licenseExpiry),
  });
  let formattedKey = privateKey.replace(/\\n/g, "\n");
  if (formattedKey.indexOf("\n") === -1 || formattedKey.split("\n").length <= 2) {
    const b64 = formattedKey
      .replace(/-----BEGIN PRIVATE KEY-----/g, "")
      .replace(/-----END PRIVATE KEY-----/g, "")
      .replace(/\s+/g, "");
    const chunks = b64.match(/.{1,64}/g) || [];
    formattedKey = `-----BEGIN PRIVATE KEY-----\n${chunks.join("\n")}\n-----END PRIVATE KEY-----`;
  }

  const signature = sign("sha256", Buffer.from(payload), {
    key: formattedKey,
    dsaEncoding: "ieee-p1363",
  }).toString("base64");
  return { valid: true, ticket: { payload, signature } };
}
