/** Chuẩn hóa danh sách playerId từ payload vote (mảng hoặc object) */
export function extractVoterIds(raw: unknown): string[] {
  const out = new Set<string>();
  if (!raw) return [];

  if (Array.isArray(raw)) {
    raw.forEach((v) => {
      if (v === null || v === undefined) return;
      if (typeof v === "object") {
        const obj = v as { playerId?: string; value?: string };
        if (obj.playerId) out.add(String(obj.playerId).trim());
        else if (obj.value) out.add(String(obj.value).trim());
        return;
      }
      out.add(String(v).trim());
    });
    return Array.from(out);
  }

  if (typeof raw === "object") {
    Object.entries(raw as Record<string, unknown>).forEach(([key, val]) => {
      if (val === null || val === undefined) {
        out.add(String(key).trim());
        return;
      }
      if (typeof val === "object") {
        const obj = val as { playerId?: string; value?: string };
        if (obj.playerId) out.add(String(obj.playerId).trim());
        else if (obj.value) out.add(String(obj.value).trim());
        else out.add(String(key).trim());
        return;
      }
      out.add(String(val).trim());
    });
  }

  return Array.from(out).filter((id) => id.length > 0);
}
