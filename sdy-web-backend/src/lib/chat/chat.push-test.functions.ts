import { parsePushInput } from "./chat.push-validation.server";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { assertChatAdmin } from "./chat.auth.server";
import { sendPushSignal, validPushEndpoint } from "./chat.push.transport.server";
import { supportPushFailureMessage } from "./chat.push-errors.server";
import { sendCorrelatedPushTest } from "./chat.push-probe.server";

/** Test only the calling admin's exact registered device; never accept a recipient ID. */
export const testSupportPushDevice = createServerFn({ method: "POST" })
  .validator((data) =>
    parsePushInput(
      z.object({
        endpoint: z.string().max(2048).refine(validPushEndpoint),
        authSecret: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
      }),
      data,
    ),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const caller = await assertChatAdmin(supabaseAdmin);
    const { data: device, error } = await supabaseAdmin
      .from("support_push_subscriptions")
      .select("*")
      .eq("endpoint", data.endpoint)
      .eq("auth_secret", data.authSecret)
      .eq("user_id", caller.userId!)
      .eq("is_admin", true)
      .maybeSingle();
    if (error || !device)
      throw new Error(
        "Không xác nhận được thiết bị của bạn. Hãy bật lại thông báo trên thiết bị này.",
      );
    let status: number;
    let deliveryId: string | null = null;
    try {
      if (device.protocol_version >= 2 && device.p256dh && device.origin) {
        ({ status, deliveryId } = await sendCorrelatedPushTest(supabaseAdmin, {
          ...device,
          p256dh: device.p256dh,
          origin: device.origin,
        }));
      } else status = await sendPushSignal(device.endpoint);
    } catch (error) {
      console.warn("[support-push] Self-test failed", supportPushFailureMessage(error));
      throw new Error("Máy chủ chưa gửi được thông báo kiểm tra. Vui lòng thử lại sau.");
    }
    if (status === 401 || status === 403)
      throw new Error("Dịch vụ thông báo chưa sẵn sàng. Vui lòng thử lại sau.");
    if (status === 404 || status === 410)
      throw new Error("Đăng ký thiết bị đã hết hiệu lực. Hãy bật lại thông báo.");
    if (status < 200 || status >= 300)
      throw new Error("Dịch vụ thông báo chưa nhận yêu cầu. Vui lòng thử lại sau.");
    return { accepted: true, deliveryId };
  });

/** No endpoint, key, user ID or message ID is returned to the browser. */
export const getSupportPushDelivery = createServerFn({ method: "POST" })
  .validator((data) =>
    parsePushInput(
      z.object({
        endpoint: z.string().max(2048).refine(validPushEndpoint),
        authSecret: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
      }),
      data,
    ),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const caller = await assertChatAdmin(supabaseAdmin);
    const { data: device, error } = await supabaseAdmin
      .from("support_push_subscriptions")
      .select(
        "last_push_attempt_at,last_push_finished_at,last_push_http_status,last_push_error_code",
      )
      .eq("endpoint", data.endpoint)
      .eq("auth_secret", data.authSecret)
      .eq("user_id", caller.userId!)
      .eq("is_admin", true)
      .maybeSingle();
    if (error || !device) throw new Error("Không đọc được trạng thái gửi đến thiết bị của bạn.");
    return {
      attemptedAt: device.last_push_attempt_at,
      finishedAt: device.last_push_finished_at,
      httpStatus: device.last_push_http_status,
      errorCode: device.last_push_error_code,
    };
  });
