import { createFileRoute } from "@tanstack/react-router";
import {
  runDailyPlayerSync,
  getCronSyncState,
  recordCronRunResult,
} from "@/lib/admin/admin-sync.server";

/**
 * FUNCTION ANALYSIS
 * Location: src/routes/api/cron/sync-players.ts
 * Responsibility: Endpoint Cronjob chạy hàng ngày để quét và đồng bộ người chơi tự động.
 * Reusability: Có, được gọi bởi Cloudflare Cron Trigger / Supabase pg_cron / External Cron Service.
 * Performance: Thực thi ngầm phía server, kiểm tra Mutex Lock chống xung đột với phiên quét thủ công của Admin.
 */

export const Route = createFileRoute("/api/cron/sync-players")({
  server: {
    handlers: {
      GET: async ({ request }) => handleSync(request),
      POST: async ({ request }) => handleSync(request),
    },
  },
});

async function handleSync(request: Request) {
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

  // 1. Kiểm tra trạng thái cấu hình Cronjob & Cờ khóa đồng bộ thủ công
  const cronState = await getCronSyncState();

  if (!cronState.cron_enabled) {
    await recordCronRunResult({
      status: "skipped",
      message: "Cronjob đã bị vô hiệu hóa bởi Admin trong CRM.",
    });
    return new Response(
      JSON.stringify({
        success: true,
        skipped: true,
        reason: "Cronjob đã bị vô hiệu hóa bởi Admin trong CRM.",
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }

  if (cronState.is_manual_syncing) {
    await recordCronRunResult({
      status: "skipped",
      message: "Đã hoãn Cronjob do Admin đang chạy đồng bộ thủ công trên CRM.",
    });
    return new Response(
      JSON.stringify({
        success: true,
        skipped: true,
        reason: "Admin đang chạy đồng bộ thủ công trên CRM. Hoãn cronjob để tránh nghẽn API.",
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }

  // 2. Cho phép tùy chỉnh limit qua query param ?limit=50 (mặc định 100, tối đa 300)
  const url = new URL(request.url);
  const limitParam = Number(url.searchParams.get("limit")) || 100;
  const limit = Math.min(Math.max(limitParam, 10), 300);

  try {
    const result = await runDailyPlayerSync(limit);
    return new Response(JSON.stringify(result), {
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
