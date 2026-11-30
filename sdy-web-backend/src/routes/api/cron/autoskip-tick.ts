import { createFileRoute } from "@tanstack/react-router";
import { runAutoskipTick } from "@/lib/autoskip/engine";

export const Route = createFileRoute("/api/cron/autoskip-tick")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        return handleTick(request);
      },
      POST: async ({ request }) => {
        return handleTick(request);
      },
    },
  },
});

async function handleTick(request: Request) {
  const authHeader = request.headers.get("authorization") || "";
  const cronSecret = process.env["CRON_SECRET"] || process.env["LOVABLE_CRON_SECRET"];

  // Bắt buộc phải cấu hình CRON_SECRET, tránh để địa chỉ hẹn giờ mở công khai
  if (!cronSecret) {
    return new Response(
      JSON.stringify({ error: "Chưa cấu hình CRON_SECRET cho tiến trình hẹn giờ." }),
      { status: 503, headers: { "Content-Type": "application/json" } },
    );
  }

  if (authHeader !== `Bearer ${cronSecret}`) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    const result = await runAutoskipTick();
    return new Response(JSON.stringify({ success: true, ...result }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return new Response(JSON.stringify({ success: false, error: message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}
