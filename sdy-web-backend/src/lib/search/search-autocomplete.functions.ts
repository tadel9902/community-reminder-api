import { searchAccess } from "@/integrations/supabase/search-access-middleware";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SearchSuggestion } from "./search.types";
import { escapeSearchPattern } from "./search-input";

/**
 * FUNCTION ANALYSIS
 * Location: src/lib/search/search-autocomplete.functions.ts
 * Responsibility: Cung cấp API gợi ý tìm kiếm tức thời (autocomplete) dựa trên tiền tố username hoặc tên cũ.
 * Reusability: Có, dùng cho thanh tìm kiếm nhanh SearchPanel.
 * Performance: Giới hạn 5 kết quả và chỉ kích hoạt khi chuỗi tìm kiếm >= 3 ký tự.
 */

/** Gợi ý khi gõ từ 3 ký tự, áp dụng hạn mức chung với các API tra cứu. */
export const autocomplete = createServerFn({ method: "GET" })
  .middleware([searchAccess(1, "autocomplete")])
  .validator((data) =>
    z
      .object({
        query: z.string().trim().max(64),
        type: z.enum(["username", "oldusername"]),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<{ suggestions: SearchSuggestion[] }> => {
    if (data.query.length < 3) return { suggestions: [] };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const q = data.query;
    const suggestions: SearchSuggestion[] = [];
    const seen = new Set<string>();

    const push = (user_id: string, username: string) => {
      const key = username.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      suggestions.push({ user_id, username });
    };

    const { data: byCurrent } = await supabaseAdmin
      .from("players")
      .select("id, username")
      .ilike("username", `${escapeSearchPattern(q)}%`)
      .limit(5);
    for (const p of byCurrent ?? []) push(p.id, p.username);

    if (data.type === "oldusername") {
      const { data: byOld } = await supabaseAdmin
        .from("player_names")
        .select("player_id, username")
        .ilike("username", `${escapeSearchPattern(q)}%`)
        .limit(5);
      for (const row of byOld ?? []) push(row.player_id as string, row.username as string);
    }

    return { suggestions: suggestions.slice(0, 5) };
  });
