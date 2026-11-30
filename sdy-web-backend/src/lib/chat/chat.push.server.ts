import type { SupabaseAdmin, ChatConversation } from "./chat.types";
import { getSupportPushConfig } from "./chat.push.transport.server";
import { sendTrackedSupportPush } from "./chat.push-delivery.server";
import { dispatchSupportPushQueue } from "./chat.push-dispatch.server";

/** Called only after a message is persisted, never from browser broadcasts. */
export async function notifySupportRecipients(
  db: SupabaseAdmin,
  conversation: ChatConversation,
  senderRole: string,
  senderUserId: string | null,
  messageId?: string,
) {
  if (!getSupportPushConfig()) return;
  try {
    if (messageId) {
      // The transaction that saved the message selected the sending path.
      // Never fall back after a queue error: its durable job may still be sent later.
      const queued = await db
        .from("support_push_jobs")
        .select("id")
        .eq("id", messageId)
        .maybeSingle();
      if (queued.error) throw queued.error;
      if (queued.data) {
        await dispatchSupportPushQueue(db, messageId);
        return;
      }
    }
    const { data: roles, error: roleError } = await db
      .from("user_roles")
      .select("user_id")
      .eq("role", "admin");
    if (roleError) throw roleError;
    const stale: { endpoint: string; updated_at: string }[] = [];
    const admins = new Set(roles?.map((role) => role.user_id));
    for (let offset = 0; ; offset += 100) {
      let query = db
        .from("support_push_subscriptions")
        .select("*")
        .eq("is_admin", senderRole !== "admin")
        .gte("updated_at", new Date(Date.now() - 90 * 86400000).toISOString())
        .order("endpoint")
        .range(offset, offset + 99);
      if (senderRole === "admin") query = query.eq("conversation_id", conversation.id);
      const { data: devices, error } = await query;
      if (error) throw error;
      const expired: typeof devices = [];
      const recipients = (devices ?? []).filter((device) => {
        if (senderUserId && device.user_id === senderUserId) return false;
        if (senderRole !== "admin") return Boolean(device.user_id && admins.has(device.user_id));
        return conversation.user_id
          ? device.user_id === conversation.user_id
          : !device.user_id && device.guest_id === conversation.guest_id;
      });
      const deliveries = await Promise.allSettled(
        recipients.map(async (device) => {
          const status = await sendTrackedSupportPush(db, device, messageId);
          if (status === 404 || status === 410) {
            expired.push(device);
          } else if (status < 200 || status >= 300) {
            console.warn("[support-push] Delivery rejected", status);
          }
        }),
      );
      const failed = deliveries.filter((result) => result.status === "rejected").length;
      if (failed) console.warn("[support-push] Transport failed for device count", failed);
      // Deleting before the next offset page would skip rows; clean up after traversal.
      stale.push(...expired);
      if (!devices || devices.length < 100) break;
    }
    await Promise.allSettled(
      stale.map((device) =>
        db
          .from("support_push_subscriptions")
          .delete()
          .eq("endpoint", device.endpoint)
          .eq("updated_at", device.updated_at),
      ),
    );
  } catch {
    // Never turn a saved chat message into a failed send or log device secrets.
    console.warn("[support-push] Delivery unavailable");
  }
}
