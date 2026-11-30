import { requireUserScope } from "@/integrations/supabase/access-middleware";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { fetchBotAuthorizedClans, fetchClanLeaderDetails } from "@/lib/wov/server";

import type { WovBotClan, WovLeaderInfo, ClanVerification } from "../types/autoskip.types";

/** Bước 1: Kiểm tra API Key Bot và trả về danh sách Clan */
export const validateBotApiKey = createServerFn({ method: "POST" })
  .middleware([requireUserScope])
  .validator((data) =>
    z
      .object({
        userId: z.string().uuid(),
        apiKey: z.string().trim().min(5, "API Key không hợp lệ"),
      })
      .parse(data),
  )
  .handler(
    async ({ data }): Promise<{ success: boolean; clans: WovBotClan[]; message?: string }> => {
      const { hasValidActiveKey, NO_ACTIVE_KEY_MESSAGE } =
        await import("../guards/active-key-guard.server");
      if (!(await hasValidActiveKey(data.userId))) {
        return { success: false, clans: [], message: NO_ACTIVE_KEY_MESSAGE };
      }

      try {
        const rawClans = await fetchBotAuthorizedClans(data.apiKey);
        if (!rawClans || rawClans.length === 0) {
          return {
            success: false,
            clans: [],
            message: "Không tìm thấy Clan nào mà Bot này đang tham gia.",
          };
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

        // Lấy danh sách các clan đã được xác minh trên toàn hệ thống để đánh dấu
        const clanIds = rawClans.map((c: { id: string }) => String(c.id));
        const { data: verifications } = await supabaseAdmin
          .from("clan_verifications")
          .select("clan_id, user_id, verified")
          .in("clan_id", clanIds)
          .eq("verified", true);

        const verifiedMap = new Map<string, string>();
        verifications?.forEach((v) => verifiedMap.set(v.clan_id, v.user_id));

        const formattedClans: WovBotClan[] = rawClans.map(
          (c: {
            id: string;
            name: string;
            tag?: string;
            memberCount?: number;
            xp?: number;
            leaderId: string;
          }) => {
            const id = String(c.id);
            const ownerUserId = verifiedMap.get(id);
            return {
              id,
              name: String(c.name || "Clan"),
              tag: c.tag ? String(c.tag) : null,
              memberCount: Number(c.memberCount || 0),
              xp: Number(c.xp || 0),
              leaderId: String(c.leaderId || ""),
              isOwnedByMe: ownerUserId === data.userId,
              isTakenByOther: Boolean(ownerUserId && ownerUserId !== data.userId),
              isVerified: Boolean(ownerUserId),
            };
          },
        );

        return { success: true, clans: formattedClans };
      } catch (err) {
        return {
          success: false,
          clans: [],
          message: (err as Error).message || "Lỗi kiểm tra API Key từ máy chủ Wolvesville.",
        };
      }
    },
  );

/** Bước 2: Lấy thông tin chi tiết của Clan Leader */
export const getClanLeaderInfo = createServerFn({ method: "POST" })
  .middleware([requireUserScope])
  .validator((data) => z.object({ leaderId: z.string().trim().min(1) }).parse(data))
  .handler(
    async ({
      data,
    }): Promise<{ success: boolean; leader: WovLeaderInfo | null; message?: string }> => {
      try {
        const leader = await fetchClanLeaderDetails(data.leaderId);
        if (!leader) {
          return { success: false, leader: null, message: "Không tìm thấy thông tin Leader." };
        }
        return { success: true, leader };
      } catch (err) {
        return { success: false, leader: null, message: (err as Error).message };
      }
    },
  );

/** Bước 3: Tạo mã xác thực ngẫu nhiên bảo mật kèm thời hạn 5 phút */
export const createLeaderChallenge = createServerFn({ method: "POST" })
  .middleware([requireUserScope])
  .validator((data) =>
    z
      .object({
        userId: z.string().uuid(),
        clanId: z.string().trim().min(1),
        leaderId: z.string().trim().min(1),
        apiKey: z.string().trim().min(5),
      })
      .parse(data),
  )
  .handler(
    async ({ data }): Promise<{ success: boolean; verificationCode: string; message?: string }> => {
      const { hasValidActiveKey, NO_ACTIVE_KEY_MESSAGE } =
        await import("../guards/active-key-guard.server");
      if (!(await hasValidActiveKey(data.userId))) {
        return { success: false, verificationCode: "", message: NO_ACTIVE_KEY_MESSAGE };
      }

      try {
        const { startChallenge } = await import("../guards/setup-verification.server");
        return await startChallenge(data);
      } catch (error) {
        return {
          success: false,
          verificationCode: "",
          message: error instanceof Error ? error.message : "Không tạo được mã xác minh.",
        };
      }
    },
  );

/** Bước 4: Kiểm tra Personal Message (Bio) của Leader và hoàn tất xác minh */
export const verifyLeaderChallenge = createServerFn({ method: "POST" })
  .middleware([requireUserScope])
  .validator((data) =>
    z
      .object({
        userId: z.string().uuid(),
        clanId: z.string().trim().min(1),
        leaderId: z.string().trim().min(1),
        apiKey: z.string().trim().min(5),
        clanName: z.string().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<{ success: boolean; message: string }> => {
    const { hasValidActiveKey, NO_ACTIVE_KEY_MESSAGE } =
      await import("../guards/active-key-guard.server");
    if (!(await hasValidActiveKey(data.userId))) {
      return { success: false, message: NO_ACTIVE_KEY_MESSAGE };
    }

    try {
      const { finishChallenge } = await import("../guards/setup-verification.server");
      return await finishChallenge(data);
    } catch (error) {
      return {
        success: false,
        message: error instanceof Error ? error.message : "Không xác minh được Clan.",
      };
    }
  });

/** Lấy danh sách các Clan đã xác thực của người dùng */
export const getVerifiedClans = createServerFn({ method: "POST" })
  .middleware([requireUserScope])
  .validator((data) => z.object({ userId: z.string().uuid() }).parse(data))
  .handler(async ({ data }): Promise<{ clans: ClanVerification[] }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: rows } = await supabaseAdmin
      .from("clan_verifications")
      .select("id, user_id, clan_id, clan_name, leader_id, leader_name, verified, verified_at")
      .eq("user_id", data.userId)
      .eq("verified", true)
      .order("verified_at", { ascending: false });

    return {
      clans: (rows ?? []).map((r) => ({
        id: r.id,
        userId: r.user_id,
        clanId: r.clan_id,
        clanName: r.clan_name,
        leaderId: r.leader_id,
        leaderName: r.leader_name,
        verified: r.verified,
        verifiedAt: r.verified_at,
      })),
    };
  });

/** Gỡ API Key và trạng thái xác minh của Clan */
export const removeClanApiKey = createServerFn({ method: "POST" })
  .middleware([requireUserScope])
  .validator((data) =>
    z
      .object({
        userId: z.string().uuid(),
        clanId: z.string().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<{ success: boolean; message: string }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let query = supabaseAdmin
      .from("clan_verifications")
      .update({
        api_key: null,
        verified: false,
        verification_code: null,
      })
      .eq("user_id", data.userId);

    if (data.clanId) {
      query = query.eq("clan_id", data.clanId);
    }

    const { error } = await query;
    if (error) {
      return { success: false, message: error.message };
    }

    return { success: true, message: "Đã gỡ API Key thành công." };
  });
