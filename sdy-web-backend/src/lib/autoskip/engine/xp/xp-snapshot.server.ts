/**
 * Ảnh chụp XP hằng ngày của thành viên Clan (giống bản cũ).
 * Chụp một lần mỗi ngày sau 7h sáng giờ Việt Nam và là nguồn số liệu cho
 * lệnh .check (XP, hạng) cùng cảnh báo XP của .warning.
 * Bản cũ ghi đè toàn bộ tệp snapshot, nên người đã rời Clan bị xóa khỏi mốc.
 */

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getDetailedMembers } from "../core/wov-client.server";

/** Giờ Việt Nam bắt đầu được phép chụp ảnh XP trong ngày */
const SNAPSHOT_HOUR_VN = 7;

export interface XpSnapshotRow {
  playerId: string;
  username: string;
  xp: number;
  xpWeek: number;
  xpMonth: number;
  recordedAt: string;
}

export interface XpSnapshotResult {
  captured: boolean;
  count: number;
  removed?: number;
  error?: string;
}

/** Đọc ảnh chụp XP hiện có của Clan */
export async function getXpSnapshots(clanId: string): Promise<XpSnapshotRow[]> {
  const { data } = await supabaseAdmin
    .from("clan_xp_snapshots")
    .select("player_id, username, xp, xp_week, xp_month, recorded_at")
    .eq("clan_id", clanId);

  return (data || []).map((row) => ({
    playerId: row.player_id,
    username: row.username,
    xp: row.xp,
    xpWeek: row.xp_week,
    xpMonth: row.xp_month,
    recordedAt: row.recorded_at,
  }));
}

/** Đổi một mốc thời gian sang các thành phần ngày/giờ theo giờ Việt Nam */
function toVnParts(date: Date): { key: string; hour: number } {
  const key = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Ho_Chi_Minh",
      hour: "2-digit",
      hour12: false,
    }).format(date),
  );
  return { key, hour: Number.isFinite(hour) ? hour : 0 };
}

/** Kiểm tra hôm nay có cần chụp lại hay không (chưa có mốc thì chụp ngay) */
async function needsSnapshot(clanId: string, nowVnKey: string, nowVnHour: number) {
  const { data } = await supabaseAdmin
    .from("clan_xp_snapshots")
    .select("recorded_at")
    .eq("clan_id", clanId)
    .order("recorded_at", { ascending: false })
    .limit(1);

  const lastIso = data?.[0]?.recorded_at || null;
  if (!lastIso) return true;
  if (nowVnHour < SNAPSHOT_HOUR_VN) return false;
  return toVnParts(new Date(lastIso)).key !== nowVnKey;
}

/**
 * Chụp lại XP nếu đã qua 7h sáng giờ Việt Nam và hôm nay chưa chụp.
 * force = true dùng cho nút "Chụp ngay" trên giao diện.
 */
export async function ensureDailyXpSnapshot(
  clanId: string,
  apiKey: string,
  force = false,
): Promise<XpSnapshotResult> {
  const now = new Date();
  if (!force) {
    const nowVn = toVnParts(now);
    if (!(await needsSnapshot(clanId, nowVn.key, nowVn.hour))) {
      return { captured: false, count: 0 };
    }
  }

  let members: Awaited<ReturnType<typeof getDetailedMembers>> = [];
  try {
    members = await getDetailedMembers(clanId, apiKey, force);
  } catch (err) {
    const status = (err as { status?: number } | null)?.status;
    const error =
      status === 401 || status === 403
        ? "Wolvesville không cho bot đọc XP. Hãy kiểm tra API Key và quyền của bot trong Clan."
        : "Chưa lấy được XP từ Wolvesville. Hãy thử lại sau.";
    return { captured: false, count: 0, error };
  }

  const nowIso = now.toISOString();
  const rows = (Array.isArray(members) ? members : [])
    .map((m) => {
      const playerId = String(m.playerId || m.id || "");
      if (!playerId) return null;
      const xp = Number(m.xp) || 0;
      // Người mới vào Clan có XP tuần/tháng cao hơn XP tích lũy trong Clan → cắt trần
      return {
        clan_id: clanId,
        player_id: playerId,
        username: String(m.username || ""),
        xp,
        xp_week: Math.min(xp, Number(m.xpDurations?.week) || 0),
        xp_month: Math.min(xp, Number(m.xpDurations?.month) || 0),
        recorded_at: nowIso,
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null);

  if (rows.length === 0) {
    return { captured: false, count: 0, error: "Game không trả về thành viên nào" };
  }

  const { error } = await supabaseAdmin
    .from("clan_xp_snapshots")
    .upsert(rows, { onConflict: "clan_id,player_id" });

  if (error)
    return { captured: false, count: 0, error: "Chưa lưu được ảnh chụp XP. Hãy thử lại sau." };

  // Ghi đè như bản cũ: người không còn trong Clan bị xóa khỏi mốc
  const current = new Set(rows.map((r) => r.player_id));
  const { data: existing } = await supabaseAdmin
    .from("clan_xp_snapshots")
    .select("player_id")
    .eq("clan_id", clanId);

  const stale = (existing || []).map((r) => r.player_id).filter((id) => !current.has(id));
  if (stale.length > 0) {
    await supabaseAdmin
      .from("clan_xp_snapshots")
      .delete()
      .eq("clan_id", clanId)
      .in("player_id", stale);
  }

  return { captured: true, count: rows.length, removed: stale.length };
}

/** Thông tin ảnh chụp XP gần nhất để hiển thị trong trang Quản lý Quest */
export async function getLatestSnapshotMeta(
  clanId: string,
): Promise<{ recordedAt: string | null; memberCount: number }> {
  const rows = await getXpSnapshots(clanId);
  if (rows.length === 0) return { recordedAt: null, memberCount: 0 };

  const recordedAt = rows
    .map((r) => r.recordedAt)
    .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0];

  return { recordedAt: recordedAt ?? null, memberCount: rows.length };
}
