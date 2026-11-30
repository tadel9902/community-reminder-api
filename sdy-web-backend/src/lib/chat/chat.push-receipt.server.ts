import { z } from "zod";
import type { SupabaseAdmin } from "./chat.types";
import type { Database } from "@/integrations/supabase/types";

const timestamp = z.number().int().min(0).max(8_640_000_000_000_000);
const receiptSchema = z
  .object({
    deliveryId: z.string().uuid(),
    token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    receivedAt: timestamp,
    displayedAt: timestamp.nullable(),
    clickedAt: timestamp.nullable(),
    error: z
      .enum(["NotAllowedError", "InvalidStateError", "TypeError", "AbortError", "UnknownError"])
      .nullable(),
  })
  .strict();

export async function hashReceiptToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Capability permits reporting only. It grants no subscription or chat access. */
export async function acceptSupportPushReceipt(request: Request, db: SupabaseAdmin) {
  const headers = { "Cache-Control": "no-store" };
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return new Response(null, { status: 415, headers });
  // Bound the bytes actually read, not merely the untrusted Content-Length header.
  const reader = request.body?.getReader();
  if (!reader) return new Response(null, { status: 400, headers });
  let body = "",
    size = 0;
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 2048) {
        await reader.cancel();
        return new Response(null, { status: 413, headers });
      }
      body += decoder.decode(chunk.value, { stream: true });
    }
    body += decoder.decode();
    const data = receiptSchema.parse(JSON.parse(body));
    if (
      (data.displayedAt !== null && data.displayedAt < data.receivedAt) ||
      (data.clickedAt !== null && (data.displayedAt === null || data.clickedAt < data.displayedAt))
    )
      return new Response(null, { status: 400, headers });
    try {
      const result = await db.rpc("accept_support_push_receipt", {
        p_delivery_id: data.deliveryId,
        p_token_hash: await hashReceiptToken(data.token),
        p_received_at: data.receivedAt,
        p_displayed_at: data.displayedAt,
        p_clicked_at: data.clickedAt,
        p_error: data.error,
      } as unknown as Database["public"]["Functions"]["accept_support_push_receipt"]["Args"]);
      if (result.error) return new Response(null, { status: 503, headers });
    } catch {
      return new Response(null, { status: 503, headers });
    }
    // Same result for unknown IDs, wrong/expired tokens and accepted reports.
    return new Response(null, { status: 204, headers });
  } catch {
    return new Response(null, { status: 400, headers });
  }
}
