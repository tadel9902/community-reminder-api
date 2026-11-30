import { searchAccess } from "@/integrations/supabase/search-access-middleware";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { checkAndUpdateUserName, fetchPlayerInfo, toCard } from "@/lib/wov/server";
import type { SearchResult, OldSearchUser } from "./search.types";
import { escapeSearchPattern, searchNameSchema } from "./search-input";

/**
 * FUNCTION ANALYSIS
 * Location: src/lib/search/search-player.functions.ts
 * Responsibility: Tra cứu thông tin người chơi theo username hiện tại, lịch sử tên cũ hoặc UUID.
 * Reusability: Có, cung cấp Server Functions cho SearchPanel, UserListResults và PlayerCardView.
 * Performance: Tối ưu với truy vấn Supabase trước khi gọi trực tiếp Wolvesville API và limit kết quả.
 */

/** GET /api/user/search — tra cứu theo username hiện tại. */
export const searchUsername = createServerFn({ method: "GET" })
  .middleware([searchAccess(5, "searchUsername")])
  .validator((data) => z.object({ username: searchNameSchema }).parse(data))
  .handler(async ({ data, context }): Promise<SearchResult> => {
    const raw = await fetchPlayerInfo(data.username);
    if (!raw) {
      throw new Error(`Không tìm thấy người dùng "${data.username}".`);
    }
    const player = toCard(raw);
    const oldusername = await checkAndUpdateUserName(player);
    const { issueProfileVisit } = await import("./profile-visits.server");
    const visitTicket = await issueProfileVisit(player.id, context.searchUserId);
    return { player, history: { oldusername }, ...(visitTicket ? { visitTicket } : {}) };
  });

/** GET /api/user/search-old — tra cứu theo tên cũ, có thể trả nhiều người. */
export const searchOldUsername = createServerFn({ method: "GET" })
  .middleware([searchAccess(5, "searchOldUsername")])
  .validator((data) => z.object({ query: searchNameSchema }).parse(data))
  .handler(async ({ data }): Promise<{ users: OldSearchUser[] }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const q = data.query;

    const found = new Map<string, OldSearchUser>();

    const { data: byCurrent } = await supabaseAdmin
      .from("players")
      .select("id, username")
      .ilike("username", escapeSearchPattern(q))
      .limit(10);

    for (const p of byCurrent ?? []) {
      found.set(p.id, {
        user_id: p.id,
        username: p.username,
        history: { oldusername: "" },
      });
    }

    const { data: byOld } = await supabaseAdmin
      .from("player_names")
      .select("player_id, players(id, username)")
      .ilike("username", escapeSearchPattern(q))
      .limit(10);

    for (const row of byOld ?? []) {
      const p = (row as unknown as { players?: { id: string; username: string } | null }).players;
      if (!p || found.has(p.id)) continue;
      found.set(p.id, {
        user_id: p.id,
        username: p.username,
        history: { oldusername: "" },
      });
    }

    // Không có trong kho dữ liệu → hỏi thẳng API rồi đồng bộ (như bản cũ)
    if (found.size === 0) {
      const raw = await fetchPlayerInfo(q);
      if (!raw) throw new Error(`Không tìm thấy người dùng "${q}"`);
      const player = toCard(raw);
      const oldusername = await checkAndUpdateUserName(player);
      return {
        users: [
          {
            user_id: player.id,
            username: player.username,
            history: { oldusername },
          },
        ],
      };
    }

    // Lists identify matching players only. History is returned on opening one profile.
    return { users: [...found.values()].slice(0, 10) };
  });

/** Lấy chi tiết một người chơi theo id (khi bấm vào danh sách kết quả tên cũ). */
export const getPlayerById = createServerFn({ method: "GET" })
  .middleware([searchAccess(5, "getPlayerById")])
  .validator((data) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }): Promise<SearchResult> => {
    const raw = await fetchPlayerInfo(data.id);
    if (!raw) throw new Error("Không tìm thấy người dùng.");
    const player = toCard(raw);
    const oldusername = await checkAndUpdateUserName(player);
    const { issueProfileVisit } = await import("./profile-visits.server");
    const visitTicket = await issueProfileVisit(player.id, context.searchUserId);
    return { player, history: { oldusername }, ...(visitTicket ? { visitTicket } : {}) };
  });
