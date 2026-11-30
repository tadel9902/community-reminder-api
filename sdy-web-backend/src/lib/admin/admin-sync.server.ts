import { fetchPlayerInfoDetailed, toCard } from "@/lib/wov/server";
import type { SyncBatchResultItem, CronSyncState } from "./admin.types";

/**
 * FUNCTION ANALYSIS
 * Location: src/lib/admin/admin-sync.server.ts
 * Responsibility: Core server logic cho tiến trình đồng bộ dữ liệu người chơi và Cronjob chạy hàng ngày.
 * Reusability: Có, dùng chung giữa AdminSync Server Functions và Cronjob API Route.
 * Performance: Bulk upsert vào Supabase theo batch, có delay rate limit chống 429 và Mutex Lock chống xung đột.
 */

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// TTL tự động giải phóng lock đồng bộ thủ công nếu worker gặp sự cố (15 phút)
const LOCK_TTL_MS = 15 * 60 * 1000;

const DEFAULT_CRON_STATE: CronSyncState = {
  id: "default",
  cron_enabled: true,
  is_manual_syncing: false,
  manual_sync_started_at: null,
  last_cron_at: null,
  last_cron_duration_ms: 0,
  last_cron_status: "idle",
  last_cron_stats: { processed: 0, updated: 0, unchanged: 0, failed: 0 },
  last_cron_message: "Hệ thống Cronjob sẵn sàng.",
  updated_at: new Date().toISOString(),
};

export interface DailySyncResult {
  success: boolean;
  totalProcessed: number;
  updated: number;
  unchanged: number;
  notFound: number;
  failed: number;
  durationMs: number;
  error?: string;
  skipped?: boolean;
  reason?: string;
}

/**
 * Tự động tìm kiếm và gom toàn bộ API Keys hợp lệ từ:
 * 1. Biến môi trường WOLVESVILLE_API_KEY(S) (hỗ trợ phân tách bằng dấu phẩy, chấm phẩy, xuống dòng)
 * 2. Cấu hình CRM trong bảng sync_cron_state (api_keys)
 * 3. Bảng clan_verifications (Bot setup)
 */
export async function resolveSyncApiKeys(): Promise<string[]> {
  const keysSet = new Set<string>();

  // 1. Biến môi trường
  const envVal =
    (typeof process !== "undefined" &&
      (process.env["WOLVESVILLE_API_KEYS"] || process.env["WOLVESVILLE_API_KEY"])) ||
    "";

  if (envVal) {
    envVal
      .split(/[,;\n]+/)
      .map((k) => k.trim())
      .filter((k) => k.length > 5)
      .forEach((k) => keysSet.add(k));
  }

  // 2. Bảng sync_cron_state & clan_verifications trong Supabase
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // 2a. Key từ CRM sync_cron_state
    const { data: stateData } = await supabaseAdmin
      .from("sync_cron_state")
      .select("api_keys")
      .eq("id", "default")
      .maybeSingle();

    if (stateData && Array.isArray(stateData.api_keys)) {
      stateData.api_keys.forEach((k: unknown) => {
        if (typeof k === "string" && k.trim().length > 5) {
          keysSet.add(k.trim());
        }
      });
    }

    // 2b. Key từ Bot Setup clan_verifications
    const { data: clanData } = await supabaseAdmin
      .from("clan_verifications")
      .select("api_key")
      .not("api_key", "is", null);

    if (clanData && Array.isArray(clanData)) {
      clanData.forEach((c) => {
        if (c.api_key && c.api_key.trim().length > 5) {
          keysSet.add(c.api_key.trim());
        }
      });
    }
  } catch {
    // Graceful fallback nếu DB query lỗi
  }

  return Array.from(keysSet);
}

/** Lưu danh sách API Keys do Admin dán trên CRM vào Database để Cronjob cũng sử dụng được */
export async function saveCronApiKeys(keys: string[]): Promise<boolean> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const validKeys = keys.map((k) => k.trim()).filter((k) => k.length > 5);
    const { error } = await supabaseAdmin.from("sync_cron_state").upsert(
      {
        id: "default",
        api_keys: validKeys,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" },
    );
    return !error;
  } catch {
    return false;
  }
}

/** Lấy trạng thái cấu hình và khóa đồng bộ Cronjob hiện tại */
export async function getCronSyncState(): Promise<CronSyncState> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("sync_cron_state")
      .select(
        "id, cron_enabled, is_manual_syncing, manual_sync_started_at, last_cron_at, last_cron_duration_ms, last_cron_status, last_cron_stats, last_cron_message, updated_at",
      )
      .eq("id", "default")
      .maybeSingle();

    const resolvedKeys = await resolveSyncApiKeys();
    const availableKeysCount = Math.max(1, resolvedKeys.length);

    if (error || !data) {
      return {
        ...DEFAULT_CRON_STATE,
        available_keys_count: availableKeysCount,
      };
    }

    const state = data as unknown as CronSyncState;
    state.available_keys_count = availableKeysCount;

    // Kiểm tra TTL: nếu is_manual_syncing = true nhưng đã quá 15 phút, tự động giải phóng lock
    if (state.is_manual_syncing && state.manual_sync_started_at) {
      const started = new Date(state.manual_sync_started_at).getTime();
      if (Date.now() - started > LOCK_TTL_MS) {
        state.is_manual_syncing = false;
        void supabaseAdmin
          .from("sync_cron_state")
          .update({ is_manual_syncing: false, updated_at: new Date().toISOString() })
          .eq("id", "default");
      }
    }

    return state;
  } catch {
    return DEFAULT_CRON_STATE;
  }
}

/** Bật hoặc tắt công tắc Cronjob */
export async function updateCronSyncConfig(enabled: boolean): Promise<boolean> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("sync_cron_state").upsert(
      {
        id: "default",
        cron_enabled: enabled,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" },
    );

    return !error;
  } catch {
    return false;
  }
}

/** Đặt hoặc gỡ cờ khóa đồng bộ thủ công để Cronjob tự động nhường đường */
export async function setManualSyncLock(isLocked: boolean): Promise<boolean> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const now = new Date().toISOString();
    const { error } = await supabaseAdmin.from("sync_cron_state").upsert(
      {
        id: "default",
        is_manual_syncing: isLocked,
        manual_sync_started_at: isLocked ? now : null,
        updated_at: now,
      },
      { onConflict: "id" },
    );

    return !error;
  } catch {
    return false;
  }
}

/** Ghi nhận kết quả thực thi của tiến trình Cronjob */
export async function recordCronRunResult(result: {
  status: "success" | "failed" | "skipped";
  message: string;
  stats?: {
    processed: number;
    updated: number;
    unchanged: number;
    notFound?: number;
    failed: number;
  };
  durationMs?: number;
}): Promise<void> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("sync_cron_state").upsert(
      {
        id: "default",
        last_cron_at: new Date().toISOString(),
        last_cron_status: result.status,
        last_cron_message: result.message,
        last_cron_duration_ms: result.durationMs ?? 0,
        last_cron_stats: result.stats ?? { processed: 0, updated: 0, unchanged: 0, failed: 0 },
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" },
    );
  } catch {
    // Graceful fallback nếu DB chưa tạo bảng
  }
}

/**
 * Xử lý đồng bộ hàng loạt người chơi với Wolvesville API và bulk upsert vào Supabase
 */
export async function executePlayerSyncBatch(
  players: { id: string; currentName: string }[],
  options?: { apiKey?: string | undefined; delayMs?: number | undefined },
): Promise<{
  results: SyncBatchResultItem[];
  stats: { updated: number; unchanged: number; notFound: number; failed: number };
}> {
  const { apiKey, delayMs = 60 } = options || {};
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const results: SyncBatchResultItem[] = [];
  const playersToUpdate: { id: string; username: string; last_checked_at: string }[] = [];
  const renamedRecords: { player_id: string; username: string }[] = [];

  let updatedCount = 0;
  let unchangedCount = 0;
  let notFoundCount = 0;
  let failedCount = 0;

  for (const p of players) {
    try {
      const lookup = await fetchPlayerInfoDetailed(p.id, apiKey);

      if (lookup.success && lookup.player) {
        const card = toCard(lookup.player);
        const isRenamed = card.username && card.username.trim() !== p.currentName.trim();

        if (isRenamed) {
          updatedCount++;
          renamedRecords.push({ player_id: card.id, username: p.currentName });
          results.push({
            id: card.id,
            status: "updated",
            oldName: p.currentName,
            newName: card.username,
          });
        } else {
          unchangedCount++;
          results.push({
            id: card.id,
            status: "unchanged",
            oldName: p.currentName,
          });
        }

        playersToUpdate.push({
          id: card.id,
          username: card.username,
          last_checked_at: new Date().toISOString(),
        });
      } else {
        if (!lookup.success && lookup.notFound) {
          notFoundCount++;
          results.push({
            id: p.id,
            status: "not_found",
            oldName: p.currentName,
          });
          playersToUpdate.push({
            id: p.id,
            username: p.currentName,
            last_checked_at: new Date().toISOString(),
          });
        } else {
          failedCount++;
          const errStatus =
            !lookup.success && lookup.rateLimited
              ? "rate_limited"
              : !lookup.success && lookup.unauthorized
                ? "key_invalid"
                : "failed";
          const errMsg = (!lookup.success && lookup.error) || "Lỗi truy vấn API Wolvesville";
          results.push({
            id: p.id,
            status: errStatus,
            oldName: p.currentName,
            error: errMsg,
          });
        }
      }
    } catch (err) {
      failedCount++;
      results.push({
        id: p.id,
        status: "failed",
        oldName: p.currentName,
        error: err instanceof Error ? err.message : String(err),
      });
    }

    if (delayMs > 0) {
      await delay(delayMs);
    }
  }

  // Bulk upsert vào Supabase
  if (renamedRecords.length > 0) {
    await supabaseAdmin.from("player_names").upsert(renamedRecords, {
      onConflict: "player_id,username",
      ignoreDuplicates: true,
    });
  }

  if (playersToUpdate.length > 0) {
    await supabaseAdmin.from("players").upsert(playersToUpdate, {
      onConflict: "id",
    });
  }

  return {
    results,
    stats: {
      updated: updatedCount,
      unchanged: unchangedCount,
      notFound: notFoundCount,
      failed: failedCount,
    },
  };
}

/**
 * Chạy tiến trình đồng bộ người chơi hàng ngày qua Cronjob
 * Tự động chọn top người chơi có last_checked_at cũ nhất (hoặc null) để quét
 */
export async function runDailyPlayerSync(limit = 100): Promise<DailySyncResult> {
  const startTime = Date.now();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  // 1. Lấy danh sách người chơi cần cập nhật nhất (sắp xếp theo last_checked_at tăng dần)
  const { data: players, error } = await supabaseAdmin
    .from("players")
    .select("id, username, last_checked_at")
    .order("last_checked_at", { ascending: true, nullsFirst: true })
    .limit(limit);

  if (error) {
    const syncErrorResult: DailySyncResult = {
      success: false,
      totalProcessed: 0,
      updated: 0,
      unchanged: 0,
      notFound: 0,
      failed: 0,
      durationMs: Date.now() - startTime,
      error: error.message,
    };

    await recordCronRunResult({
      status: "failed",
      message: `Lỗi truy vấn DB: ${error.message}`,
      durationMs: syncErrorResult.durationMs,
    });

    return syncErrorResult;
  }

  if (!players || players.length === 0) {
    const emptyResult: DailySyncResult = {
      success: true,
      totalProcessed: 0,
      updated: 0,
      unchanged: 0,
      notFound: 0,
      failed: 0,
      durationMs: Date.now() - startTime,
    };

    await recordCronRunResult({
      status: "success",
      message: "Không có người chơi nào cần cập nhật.",
      stats: { processed: 0, updated: 0, unchanged: 0, failed: 0 },
      durationMs: emptyResult.durationMs,
    });

    return emptyResult;
  }

  // 2. Thực hiện đồng bộ batch đa luồng song song chia tải cho các API Keys
  const batchInput = players.map((p) => ({
    id: p.id,
    currentName: p.username,
  }));

  const apiKeys = await resolveSyncApiKeys();
  const workerCount = Math.min(Math.max(1, apiKeys.length), batchInput.length);

  let finalStats: { updated: number; unchanged: number; notFound: number; failed: number };

  if (workerCount <= 1) {
    // 1 luồng tuần tự (với key tìm được hoặc mặc định)
    const assignedKey = apiKeys[0] || undefined;
    const { stats } = await executePlayerSyncBatch(batchInput, {
      apiKey: assignedKey,
      delayMs: 80,
    });
    finalStats = stats;
  } else {
    // Phân bổ song song cho N workers
    const chunkSize = Math.ceil(batchInput.length / workerCount);
    const workerPromises = Array.from({ length: workerCount }, (_, idx) => {
      const chunk = batchInput.slice(idx * chunkSize, (idx + 1) * chunkSize);
      const key = apiKeys[idx];
      return executePlayerSyncBatch(chunk, { apiKey: key, delayMs: 80 });
    });

    const results = await Promise.all(workerPromises);
    finalStats = results.reduce(
      (acc, r) => ({
        updated: acc.updated + r.stats.updated,
        unchanged: acc.unchanged + r.stats.unchanged,
        notFound: acc.notFound + r.stats.notFound,
        failed: acc.failed + r.stats.failed,
      }),
      { updated: 0, unchanged: 0, notFound: 0, failed: 0 },
    );
  }

  const finalResult: DailySyncResult = {
    success: true,
    totalProcessed: players.length,
    updated: finalStats.updated,
    unchanged: finalStats.unchanged,
    notFound: finalStats.notFound,
    failed: finalStats.failed,
    durationMs: Date.now() - startTime,
  };

  const workerNotice = workerCount > 1 ? ` bằng ${workerCount} luồng worker song song` : "";

  await recordCronRunResult({
    status: "success",
    message: `Đã hoàn tất đồng bộ ${players.length} người chơi${workerNotice} (${finalStats.updated} đổi tên, ${finalStats.failed} lỗi).`,
    stats: {
      processed: players.length,
      updated: finalStats.updated,
      unchanged: finalStats.unchanged,
      notFound: finalStats.notFound,
      failed: finalStats.failed,
    },
    durationMs: finalResult.durationMs,
  });

  return finalResult;
}
