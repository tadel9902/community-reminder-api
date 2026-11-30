import type { SupabaseAdmin } from "./chat.types";
import { sendPushSignal } from "./chat.push.transport.server";
import { SupportPushError } from "./chat.push-errors.server";

/** Record only real-message sends. Self-tests deliberately don't replace these markers. */
export async function sendTrackedSupportPush(
  db: SupabaseAdmin,
  device: { endpoint: string; updated_at: string },
  messageId?: string,
): Promise<number> {
  const attemptId = crypto.randomUUID();
  const record = async (
    values: {
      last_push_attempt_id?: string;
      last_push_message_id?: string | null;
      last_push_attempt_at?: string;
      last_push_finished_at: string | null;
      last_push_http_status: number | null;
      last_push_error_code: string | null;
    },
    starting: boolean,
  ) => {
    try {
      let query = db
        .from("support_push_subscriptions")
        .update(values)
        .eq("endpoint", device.endpoint);
      query = starting
        ? query.eq("updated_at", device.updated_at)
        : query.eq("last_push_attempt_id", attemptId);
      const { error } = await query.abortSignal(AbortSignal.timeout(1500));
      if (error) console.warn("[support-push] Cannot record delivery status");
    } catch {
      console.warn("[support-push] Cannot record delivery status");
    }
  };
  await record(
    {
      last_push_attempt_id: attemptId,
      last_push_message_id: messageId ?? null,
      last_push_attempt_at: new Date().toISOString(),
      last_push_finished_at: null,
      last_push_http_status: null,
      last_push_error_code: null,
    },
    true,
  );
  try {
    const status = await sendPushSignal(device.endpoint);
    await record(
      {
        last_push_finished_at: new Date().toISOString(),
        last_push_http_status: status,
        last_push_error_code: null,
      },
      false,
    );
    return status;
  } catch (error) {
    await record(
      {
        last_push_finished_at: new Date().toISOString(),
        last_push_http_status: null,
        last_push_error_code: error instanceof SupportPushError ? error.code : "UNKNOWN",
      },
      false,
    );
    throw error;
  }
}
