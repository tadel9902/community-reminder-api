import { parsePushInput } from "./chat.push-validation.server";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import { getChatCaller, assertConversationAccess } from "./chat.auth.server";
import { getSupportPushConfig, validPushEndpoint } from "./chat.push.transport.server";

const deviceSchema = z.object({
  endpoint: z.string().max(2048).refine(validPushEndpoint, "Địa chỉ thông báo không hợp lệ."),
  authSecret: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
});

export const getSupportPushSettings = createServerFn({ method: "GET" }).handler(async () => {
  const config = getSupportPushConfig();
  return { publicKey: config?.publicKey ?? null };
});

export const saveSupportPushSubscription = createServerFn({ method: "POST" })
  .validator((data) =>
    parsePushInput(
      deviceSchema.extend({
        conversationId: z.string().uuid().nullable(),
        guestId: z.string().max(128).nullable(),
        p256dh: z
          .string()
          .regex(/^[A-Za-z0-9_-]{87}$/)
          .optional(),
        origin: z.enum(["https://wovbotz.com", "https://www.wovbotz.com"]).optional(),
        workerVersion: z.string().max(40).optional(),
      }),
      data,
    ),
  )
  .handler(async ({ data }) => {
    if (!getSupportPushConfig()) throw new Error("Thông báo điện thoại chưa được cấu hình.");
    if (data.p256dh) {
      try {
        const key = Uint8Array.from(atob(data.p256dh.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
          c.charCodeAt(0),
        );
        if (key.length !== 65 || key[0] !== 4) throw new Error();
        await crypto.subtle.importKey("raw", key, { name: "ECDH", namedCurve: "P-256" }, false, []);
      } catch {
        throw new Error("Khóa thiết bị không hợp lệ. Hãy tắt rồi bật lại thông báo.");
      }
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const caller = await getChatCaller(supabaseAdmin);
    if (!caller.isAdmin) {
      if (!data.conversationId) throw new Error("Hãy mở cuộc trò chuyện trước.");
      const conversation = await assertConversationAccess(
        supabaseAdmin,
        data.conversationId,
        caller,
        data.guestId,
      );
      if (caller.userId && !conversation.user_id)
        throw new Error("Hãy mở cuộc trò chuyện của tài khoản hiện tại.");
    }
    const args = {
      p_endpoint: data.endpoint,
      p_auth_secret: data.authSecret,
      p_user_id: caller.userId,
      p_guest_id: caller.userId ? null : data.guestId,
      p_is_admin: caller.isAdmin,
      p_conversation_id: caller.isAdmin ? null : data.conversationId,
    };
    // SQL accepts null for these owner/room fields; generated RPC types omit SQL nullability.
    const result =
      data.p256dh && data.origin
        ? await supabaseAdmin.rpc("save_support_push_device_v2", {
            ...args,
            p_p256dh: data.p256dh,
            p_origin: data.origin,
            p_worker_version: data.workerVersion ?? "2",
          } as unknown as Database["public"]["Functions"]["save_support_push_device_v2"]["Args"])
        : await supabaseAdmin.rpc(
            "save_support_push_device",
            args as unknown as Database["public"]["Functions"]["save_support_push_device"]["Args"],
          );
    if (result.error) throw new Error("Không thể bật thông báo. Vui lòng thử lại.");
    return { ok: true };
  });

export const removeSupportPushSubscription = createServerFn({ method: "POST" })
  .validator((data) => parsePushInput(deviceSchema, data))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Subscription auth is a device capability, so sign-out can revoke without a session.
    const { error } = await supabaseAdmin
      .from("support_push_subscriptions")
      .delete()
      .eq("endpoint", data.endpoint)
      .eq("auth_secret", data.authSecret);
    if (error) throw new Error("Không thể tắt thông báo. Vui lòng thử lại.");
    return { ok: true };
  });
