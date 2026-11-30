import type { SupabaseAdmin } from "./chat.types";
import { base64url, sendPushRequest } from "./chat.push.transport.server";
import { hashReceiptToken } from "./chat.push-receipt.server";

/** Only invoked after the caller's exact device capability and admin role were checked. */
export async function sendCorrelatedPushTest(
  db: SupabaseAdmin,
  device: {
    endpoint: string;
    auth_secret: string;
    p256dh: string;
    origin: string;
    device_id: string;
  },
) {
  if (!["https://wovbotz.com", "https://www.wovbotz.com"].includes(device.origin))
    throw new Error("Thiết bị cần đồng bộ lại đăng ký thông báo.");
  const token = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const deliveryId = crypto.randomUUID(),
    attemptId = crypto.randomUUID();
  const { error } = await db.from("support_push_deliveries").insert({
    id: deliveryId,
    job_id: null,
    kind: "test",
    endpoint: device.endpoint,
    device_id: device.device_id,
    state: "sending",
    attempts: 1,
    attempt_id: attemptId,
    started_at: new Date().toISOString(),
    receipt_token_hash: await hashReceiptToken(token),
    receipt_expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  });
  if (error) throw new Error("Không tạo được lượt kiểm tra thông báo.");
  let status: number;
  try {
    ({ status } = await sendPushRequest(device.endpoint, {
      publicKey: device.p256dh,
      authSecret: device.auth_secret,
      data: new TextEncoder().encode(
        JSON.stringify({
          v: 2,
          deliveryId,
          attemptId,
          kind: "test",
          sentAt: Date.now(),
          receipt: { url: `${device.origin}/api/support/push-receipt`, token },
        }),
      ),
    }));
  } catch (error) {
    await db
      .from("support_push_deliveries")
      .update({ state: "failed", error_code: "REQUEST_FAILED" })
      .eq("id", deliveryId);
    throw error;
  }
  const accepted = status >= 200 && status < 300;
  await db
    .from("support_push_deliveries")
    .update({
      state: accepted ? "accepted" : "failed",
      http_status: status,
      ...(accepted ? { accepted_at: new Date().toISOString() } : {}),
    })
    .eq("id", deliveryId);
  return { status, deliveryId };
}
