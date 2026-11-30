import { createFileRoute } from "@tanstack/react-router";
import { acceptSupportPushReceipt } from "@/lib/chat/chat.push-receipt.server";

export const Route = createFileRoute("/api/support/push-receipt")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        return acceptSupportPushReceipt(request, supabaseAdmin);
      },
    },
  },
});
