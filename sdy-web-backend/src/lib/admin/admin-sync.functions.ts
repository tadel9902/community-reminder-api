import { requireAdminAccess } from "@/integrations/supabase/access-middleware";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { fetchPlayerInfo, toCard, checkAndUpdateUserName } from "@/lib/wov/server";
import type { SyncBatchResultItem, SyncStats } from "./admin.types";

/**
 * FUNCTION ANALYSIS
 * Location: src/lib/admin/admin-sync.functions.ts
 * Responsibility: Quản lý và thực thi tiến trình đồng bộ dữ liệu người chơi hàng loạt/đơn lẻ từ Wolvesville API về Supabase.
 * Reusability: Có, cung cấp Server Functions cho Admin Player Sync Engine.
 * Performance: Tối ưu với bulk upsert một lần duy nhất vào Supabase và delay rate limit giữa các request.
 */

/** Lấy thống kê số lượng người chơi cần đồng bộ */
export const getSyncStats = createServerFn({ method: "GET" })
  .middleware([requireAdminAccess])
  .handler(async (): Promise<SyncStats> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Lấy tổng số lượng trong bảng players
    const { count: total, error } = await supabaseAdmin
      .from("players")
      .select("*", { count: "exact", head: true });

    if (error) throw new Error(error.message);

    // Đếm số người chơi chưa được đồng bộ trong 24 giờ qua (hoặc chưa từng đồng bộ)
    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { count: unsyncedCount } = await supabaseAdmin
      .from("players")
      .select("*", { count: "exact", head: true })
      .lt("last_checked_at", twentyFourHoursAgo);

    return {
      total: total || 0,
      unsyncedCount: unsyncedCount || 0,
    };
  });

/** Lấy danh sách phân trang người chơi phục vụ quét đồng bộ */
export const getPlayersBatch = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) =>
    z
      .object({
        offset: z.number(),
        limit: z.number(),
        sortMode: z.enum(["id", "unsynced_first"]).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { offset, limit, sortMode = "id" } = data;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let query = supabaseAdmin.from("players").select("id, username, last_checked_at");

    if (sortMode === "unsynced_first") {
      // Ưu tiên người chơi chưa kiểm tra lâu nhất (hoặc chưa từng đồng bộ) lên đầu
      query = query.order("last_checked_at", { ascending: true });
    } else {
      query = query.order("id");
    }

    const { data: players, error } = await query.range(offset, offset + limit - 1);

    if (error) throw new Error(error.message);
    return players || [];
  });

/** Đồng bộ hàng loạt người chơi với Wolvesville API và bulk upsert */
export const syncBatchPlayersBulk = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) =>
    z
      .object({
        players: z.array(z.object({ id: z.string(), currentName: z.string() })),
        apiKey: z.string().optional(),
        delayMs: z.number().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { executePlayerSyncBatch } = await import("./admin-sync.server");
    return executePlayerSyncBatch(data.players, { apiKey: data.apiKey, delayMs: data.delayMs });
  });

/** Đồng bộ tức thời một người chơi đơn lẻ */
export const syncSinglePlayer = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) => z.object({ id: z.string(), currentName: z.string() }).parse(data))
  .handler(async ({ data }) => {
    const { id, currentName } = data;

    try {
      const raw = await fetchPlayerInfo(id);
      if (!raw) {
        return { status: "failed" };
      }

      const card = toCard(raw);
      await checkAndUpdateUserName(card);

      if (card.username !== currentName) {
        return { status: "updated", oldName: currentName, newName: card.username };
      }
      return { status: "unchanged" };
    } catch {
      return { status: "failed" };
    }
  });

/** Lấy trạng thái cấu hình Cronjob & Distributed Lock */
export const getCronSyncStateFn = createServerFn({ method: "GET" })
  .middleware([requireAdminAccess])
  .handler(async () => {
    const { getCronSyncState } = await import("./admin-sync.server");
    return getCronSyncState();
  });

/** Bật hoặc tắt công tắc Cronjob */
export const toggleCronSyncFn = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) => z.object({ enabled: z.boolean() }).parse(data))
  .handler(async ({ data }) => {
    const { updateCronSyncConfig } = await import("./admin-sync.server");
    const success = await updateCronSyncConfig(data.enabled);
    return { success };
  });

/** Đặt hoặc giải phóng cờ khóa khi Admin quét thủ công */
export const setManualSyncLockFn = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) => z.object({ isLocked: z.boolean() }).parse(data))
  .handler(async ({ data }) => {
    const { setManualSyncLock } = await import("./admin-sync.server");
    const success = await setManualSyncLock(data.isLocked);
    return { success };
  });

/** Kích hoạt chạy thử một mẻ Cron ngay từ CRM */
export const triggerCronSyncManualFn = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) => z.object({ limit: z.number().optional() }).parse(data))
  .handler(async ({ data }) => {
    const { runDailyPlayerSync } = await import("./admin-sync.server");
    return runDailyPlayerSync(data.limit ?? 100);
  });

/** Lưu danh sách API Keys phụ vào database cho cả Cronjob sử dụng */
export const saveCronApiKeysFn = createServerFn({ method: "POST" })
  .middleware([requireAdminAccess])
  .validator((data) => z.object({ keys: z.array(z.string()) }).parse(data))
  .handler(async ({ data }) => {
    const { saveCronApiKeys } = await import("./admin-sync.server");
    const success = await saveCronApiKeys(data.keys);
    return { success };
  });
