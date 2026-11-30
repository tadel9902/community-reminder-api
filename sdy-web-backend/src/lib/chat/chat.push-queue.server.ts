import type { SupabaseClient } from "@supabase/supabase-js";

export type QueueDevice = {
  endpoint: string;
  auth_secret: string;
  p256dh: string | null;
  protocol_version: number;
  origin: string | null;
  device_id: string;
};
export type QueuePayload = {
  v: 2;
  deliveryId: string;
  attemptId: string;
  kind: "message";
  sentAt: number;
  senderName: string;
  receipt: { url: string; token: string };
};
type Delivery = {
  id: string;
  job_id: string;
  endpoint: string;
  device_id: string;
  attempts: number;
  lease_id: string;
  attempt_id: string;
  created_at: string;
};
type Options = {
  messageId?: string;
  send: (
    device: QueueDevice,
    payload?: QueuePayload,
  ) => Promise<{ status: number; retryAfterMs?: number | null }>;
};

export function supportPushRetry(attempt: number, status: number | null, retryAfterMs = 0) {
  if (attempt >= 5 || (status !== null && status !== 429 && status < 500)) return null;
  return Math.max([60_000, 120_000, 300_000, 900_000][attempt - 1] ?? 900_000, retryAfterMs);
}

/** Queue tables remain private; the untyped client is confined to this new-schema adapter. */
export async function processSupportPushQueue(db: SupabaseClient, options: Options) {
  const client = db;
  const { data, error } = await client.rpc("claim_support_push", {
    p_message_id: options.messageId ?? null,
  });
  if (error) throw new Error("Không thể nhận công việc thông báo.");
  const deliveries = (data ?? []) as Delivery[];
  const result = { claimed: deliveries.length, accepted: 0, failed: 0 };
  let cursor = 0;
  async function processOne(delivery: Delivery) {
    const update = async (values: Record<string, unknown>) => {
      const { data: changed, error: writeError } = await client
        .from("support_push_deliveries")
        .update(values)
        .eq("id", delivery.id)
        .eq("lease_id", delivery.lease_id)
        .eq("state", "sending")
        .gt("lease_until", new Date().toISOString())
        .select("id")
        .maybeSingle();
      if (writeError || !changed) throw new Error("Không thể lưu kết quả thông báo.");
    };
    const { data: device, error: deviceError } = await client
      .from("support_push_subscriptions")
      .select("*")
      .eq("endpoint", delivery.endpoint)
      .eq("device_id", delivery.device_id)
      .maybeSingle();
    const { data: job, error: jobError } = await client
      .from("support_push_jobs")
      .select("*")
      .eq("id", delivery.job_id)
      .maybeSingle();
    if (deviceError || jobError) throw new Error("Không thể kiểm tra người nhận.");
    let eligible = false;
    if (device && job) {
      const checked = await client.rpc("support_push_eligible", { j: job, s: device });
      if (checked.error) throw new Error("Không thể kiểm tra quyền thông báo.");
      eligible = checked.data === true;
    }
    if (!eligible) {
      await update({ state: "cancelled", lease_until: null, error_code: "OWNER_CHANGED" });
      return;
    }
    const target = device as QueueDevice;
    let payload: QueuePayload | undefined;
    if (target.protocol_version >= 2 && target.p256dh) {
      if (target.origin !== "https://wovbotz.com" && target.origin !== "https://www.wovbotz.com") {
        await update({ state: "failed", error_code: "ORIGIN_INVALID", lease_until: null });
        result.failed++;
        return;
      }
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      const token = btoa(String.fromCharCode(...bytes))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
      const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
      const tokenHash = Array.from(new Uint8Array(hash), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
      await update({
        receipt_token_hash: tokenHash,
        receipt_expires_at: new Date(Date.now() + 86400000).toISOString(),
      });
      const { error: tokenError } = await client
        .from("support_push_attempts")
        .update({
          receipt_token_hash: tokenHash,
          receipt_expires_at: new Date(Date.now() + 86400000).toISOString(),
        })
        .eq("id", delivery.attempt_id)
        .eq("delivery_id", delivery.id);
      if (tokenError) throw new Error("Không thể lưu mã đối chiếu.");
      payload = {
        v: 2,
        deliveryId: delivery.id,
        attemptId: delivery.attempt_id,
        kind: "message",
        sentAt: Date.now(),
        senderName: "WovBotZ hỗ trợ",
        receipt: { url: `${target.origin}/api/support/push-receipt`, token },
      };
      const sender = await client.rpc("support_push_sender_name", {
        p_message_id: delivery.job_id,
      });
      // Names can contain untrusted guest text: remove controls/bidi and bound lock-screen labels.
      payload.senderName =
        job.sender_role === "admin"
          ? "WovBotZ hỗ trợ"
          : (typeof sender.data === "string" && !sender.error
              ? sender.data
                  // eslint-disable-next-line no-control-regex -- Strip control characters from untrusted guest labels.
                  .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ")
                  .replace(/\s+/g, " ")
                  .trim()
                  .slice(0, 80)
              : "") || "Khách hàng";
    }
    // Both legacy and encrypted sends must prove this worker still owns a live lease.
    await update({ error_code: null });
    let status: number | null = null;
    let retryAfterMs = 0;
    let errorCode: string | null = null;
    try {
      const response = await options.send(target, payload);
      status = response.status;
      retryAfterMs = response.retryAfterMs ?? 0;
    } catch (error) {
      // Safe codes only. Transport messages can contain device URLs and must never be stored.
      const candidate =
        error && typeof error === "object" && "code" in error
          ? String(error.code)
          : "REQUEST_FAILED";
      errorCode = ["REQUEST_TIMEOUT", "REQUEST_FAILED"].includes(candidate)
        ? candidate
        : "TRANSPORT_CONFIG";
    }
    const { error: attemptError } = await client
      .from("support_push_attempts")
      .update({
        finished_at: new Date().toISOString(),
        http_status: status,
        error_code: errorCode,
      })
      .eq("id", delivery.attempt_id)
      .eq("delivery_id", delivery.id);
    if (attemptError) throw new Error("Không thể lưu lần thử thông báo.");
    if (status !== null && status >= 200 && status < 300) {
      await update({
        state: "accepted",
        accepted_at: new Date().toISOString(),
        http_status: status,
        error_code: null,
        lease_until: null,
      });
      result.accepted++;
      return;
    }
    if (status === 404 || status === 410) {
      await client
        .from("support_push_subscriptions")
        .delete()
        .eq("endpoint", target.endpoint)
        .eq("device_id", target.device_id);
    }
    const delay =
      errorCode === "TRANSPORT_CONFIG"
        ? null
        : supportPushRetry(delivery.attempts, status, retryAfterMs);
    const due = delay === null ? null : Date.now() + delay;
    const retry = due !== null && due < new Date(delivery.created_at).getTime() + 3600000;
    await update({
      state: retry ? "pending" : "failed",
      http_status: status,
      error_code: errorCode ?? `HTTP_${status}`,
      lease_until: null,
      ...(retry ? { next_attempt_at: new Date(due!).toISOString() } : {}),
    });
    result.failed++;
  }
  await Promise.all(
    Array.from({ length: Math.min(10, deliveries.length) }, async () => {
      while (cursor < deliveries.length) {
        const delivery = deliveries[cursor++]!;
        try {
          await processOne(delivery);
        } catch {
          result.failed++; /* Leave lease intact: scheduler recovers interrupted/database-failed work. */
        }
      }
    }),
  );
  return result;
}
