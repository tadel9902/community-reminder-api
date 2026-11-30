/**
 * FUNCTION ANALYSIS
 * Location: src/lib/admin/admin.types.ts
 * Responsibility: Khai báo types và interfaces dùng chung cho các chức năng quản trị Admin.
 * Reusability: Có, dùng cho Admin CRM, Player Sync Engine và các Server Functions liên quan.
 * Performance: Type-only, không ảnh hưởng runtime bundle.
 */

export interface SyncBatchResultItem {
  id: string;
  status: "updated" | "unchanged" | "not_found" | "rate_limited" | "key_invalid" | "failed";
  oldName: string;
  newName?: string | undefined;
  error?: string | undefined;
}

export interface SyncStats {
  total: number;
  unsyncedCount: number;
}

export interface AdminPlayerItem {
  id: string;
  username: string;
  last_checked_at: string | null;
}

export interface CronSyncState {
  id: string;
  cron_enabled: boolean;
  is_manual_syncing: boolean;
  manual_sync_started_at: string | null;
  last_cron_at: string | null;
  last_cron_duration_ms: number;
  last_cron_status: "idle" | "success" | "failed" | "skipped";
  last_cron_stats: {
    processed: number;
    updated: number;
    unchanged: number;
    notFound?: number;
    failed: number;
  };
  last_cron_message: string | null;
  available_keys_count?: number;
  updated_at: string;
}
