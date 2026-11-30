import { createClient } from "@supabase/supabase-js";
import { processSupportPushQueue } from "../../../src/lib/chat/chat.push-queue.server.ts";
import { sendPushRequest } from "../../../src/lib/chat/chat.push.transport.server.ts";

// Same queue/crypto implementation as the immediate Cloudflare path, not a second sender.
Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const secret = Deno.env.get("SUPPORT_PUSH_WORKER_SECRET");
  const authorization = request.headers.get("authorization");
  if (!secret || authorization !== `Bearer ${secret}`) return new Response(null, { status: 401 });
  const env = {
    SUPPORT_PUSH_PUBLIC_KEY: Deno.env.get("SUPPORT_PUSH_PUBLIC_KEY"),
    SUPPORT_PUSH_PRIVATE_KEY: Deno.env.get("SUPPORT_PUSH_PRIVATE_KEY"),
  };
  (globalThis as unknown as Record<string, unknown>)["__env__"] = env;
  const db = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    {
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
  try {
    const result = await processSupportPushQueue(db, {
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
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "PUSH_WORKER_FAILED" }, { status: 503 });
  }
});
