import type { SupabaseAdmin } from "./chat.types";
import { processSupportPushQueue } from "./chat.push-queue.server";
import { sendPushRequest } from "./chat.push.transport.server";

export async function dispatchSupportPushQueue(db: SupabaseAdmin, messageId?: string) {
  return processSupportPushQueue(db, {
    ...(messageId ? { messageId } : {}),
    send: (device, payload) =>
      sendPushRequest(
        device.endpoint,
        payload && device.p256dh
          ? {
              publicKey: device.p256dh,
              authSecret: device.auth_secret,
              data: new TextEncoder().encode(JSON.stringify(payload)),
            }
          : undefined,
      ),
  });
}
