import { searchAccess } from "@/integrations/supabase/search-access-middleware";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SharedNameResult } from "./search.types";

/**
 * FUNCTION ANALYSIS
 * Location: src/lib/search/search-shared.functions.ts
 * Responsibility: Tra cứu và phát hiện những người chơi khác trong cơ sở dữ liệu từng dùng hoặc đang dùng chung các tên trong danh sách.
 * Reusability: Có, dùng cho PlayerCardView khi hiển thị lịch sử tên chung/trùng lặp.
 * Performance: Truy vấn tối ưu với in filter và limit kết quả.
 */

/** Tìm những người chơi khác trong DB từng dùng hoặc đang dùng các tên trong danh sách (loại trừ excludePlayerId). */
export const getSharedNameUsers = createServerFn({ method: "POST" })
  .middleware([searchAccess(5, "getSharedNameUsers")])
  .validator((data) =>
    z
      .object({
        names: z.array(z.string().trim().min(1).max(64)).max(50),
        excludePlayerId: z.string().uuid(),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<SharedNameResult> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { names, excludePlayerId } = data;
    const cleanNames = names.map((n) => n.trim()).filter(Boolean);
    if (cleanNames.length === 0) return {};

    // Do not allow this batch endpoint to probe an arbitrary dictionary of names.
    const { data: sourceNames, error: sourceError } = await supabaseAdmin
      .from("player_names")
      .select("username")
      .eq("player_id", excludePlayerId)
      .in("username", cleanNames)
      .limit(50);
    const allowedNames = new Set((sourceNames ?? []).map((row) => row.username));
    if (sourceError || cleanNames.some((name) => !allowedNames.has(name))) {
      throw new Error("Chỉ có thể tra cứu tên chung từ lịch sử của hồ sơ đang xem.");
    }

    const result: SharedNameResult = {};
    for (const n of cleanNames) {
      result[n] = [];
    }

    // 1. Tìm trong player_names (lịch sử tên cũ)
    const { data: byOld } = await supabaseAdmin
      .from("player_names")
      .select("username, player_id, players(id, username)")
      .in("username", cleanNames)
      .neq("player_id", excludePlayerId)
      .limit(25);

    // 2. Tìm trong players (tên hiện tại)
    const { data: byCurrent } = await supabaseAdmin
      .from("players")
      .select("id, username")
      .in("username", cleanNames)
      .neq("id", excludePlayerId)
      .limit(25);

    const seen = new Set<string>();

    for (const p of byCurrent ?? []) {
      const match = cleanNames.find((n) => n.toLowerCase() === p.username.toLowerCase());
      if (match) {
        const key = `${match}:${p.id}`;
        if (!seen.has(key)) {
          seen.add(key);
          result[match]!.push({ user_id: p.id, username: p.username });
        }
      }
    }

    for (const row of byOld ?? []) {
      const p = (row as unknown as { players?: { id: string; username: string } | null }).players;
      if (!p || p.id === excludePlayerId) continue;
      const match = cleanNames.find(
        (n) => n.toLowerCase() === (row.username as string).toLowerCase(),
      );
      if (match) {
        const key = `${match}:${p.id}`;
        if (!seen.has(key)) {
          seen.add(key);
          result[match]!.push({ user_id: p.id, username: p.username });
        }
      }
    }

    return result;
  });
