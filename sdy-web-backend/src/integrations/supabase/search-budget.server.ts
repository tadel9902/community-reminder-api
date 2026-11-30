import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { z } from "zod";

type BudgetDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Functions"> & {
    Functions: Database["public"]["Functions"] & {
      consume_search_budget: {
        Args: {
          p_ip_key: string;
          p_user_key: string | null;
          p_weight: number;
          p_user_id: string | null;
          p_evidence: Json;
        };
        Returns: Json;
      };
      get_search_abuse_report: { Args: { p_subject_key: string | null }; Returns: Json };
      review_search_abuse: {
        Args: {
          p_subject_keys: string[];
          p_action: string;
          p_reason: string;
          p_admin_id: string;
          p_all: boolean;
        };
        Returns: number;
      };
      set_search_abuse_block: {
        Args: { p_subject_key: string; p_minutes: number; p_reason: string; p_admin_id: string };
        Returns: boolean;
      };
    };
  };
};

export const searchProtectionDb = supabaseAdmin as SupabaseClient<BudgetDatabase>;

export async function hashSearchIdentity(identity: string): Promise<string> {
  const secret = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!secret) throw new Error("Search protection unavailable");
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(`search:${identity}`));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

export async function consumeSearchBudget(
  ip: string,
  userId: string | null,
  weight: number,
  evidence: Json,
) {
  const [ipKey, userKey] = await Promise.all([
    hashSearchIdentity(`ip:${ip}`),
    userId ? hashSearchIdentity(`user:${userId}`) : Promise.resolve(null),
  ]);
  const { data, error } = await searchProtectionDb.rpc("consume_search_budget", {
    p_ip_key: ipKey,
    p_user_key: userKey as string,
    p_weight: weight,
    p_user_id: userId as string,
    p_evidence: evidence,
  });
  // Never fall back to unmetered queries if the limiter is unavailable.
  if (error) throw new Error("Tra cứu tạm thời chưa sẵn sàng. Vui lòng thử lại sau.");
  return z
    .object({ allowed: z.boolean(), blocked: z.boolean(), retryAfter: z.number().int().positive() })
    .parse(data);
}
