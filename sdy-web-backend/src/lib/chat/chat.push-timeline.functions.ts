import { parsePushInput } from "./chat.push-validation.server";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { assertChatAdmin } from "./chat.auth.server";
import { validPushEndpoint } from "./chat.push.transport.server";

export const getSupportPushTimeline = createServerFn({ method: "POST" })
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
      .select("device_id,protocol_version")
      .eq("endpoint", data.endpoint)
      .eq("auth_secret", data.authSecret)
      .eq("user_id", caller.userId!)
      .eq("is_admin", true)
      .maybeSingle();
    if (error || !device) throw new Error("Không xác nhận được thiết bị của bạn.");
    const result = await supabaseAdmin
      .from("support_push_deliveries")
      .select(
        "id,kind,state,created_at,started_at,accepted_at,http_status,error_code,device_received_at,device_displayed_at,device_clicked_at,receipt_received_at,display_error,attempts",
      )
      .eq("device_id", device.device_id)
      .order("created_at", { ascending: false })
      .limit(10);
    if (result.error) throw new Error("Không đọc được lịch sử thông báo.");
    return { protocolVersion: device.protocol_version, deliveries: result.data };
  });
