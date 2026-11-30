import { requireClanAccess } from "@/integrations/supabase/access-middleware";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { Json } from "@/integrations/supabase/types";
import { normalizeRuleOverrides } from "../../types";
import { scheduledQuestSchema } from "../../types/quest-input.schemas";
/** Lưu lịch hẹn giờ mở Quest */
export const saveScheduledQuest = createServerFn({ method: "POST" })
  .middleware([requireClanAccess])
  .validator((data) => scheduledQuestSchema.parse(data))
  .handler(async ({ data }): Promise<{ success: boolean; message: string }> => {
    const { withClanLock } = await import("../../engine/core/clan-lock.server");
    return withClanLock(data.clanId, async () => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { unfinishedQuestRun } = await import("../../engine/quest/quest-run.server");
      const run = await unfinishedQuestRun(data.clanId);
      if (
        run?.quest_id === data.questId &&
        ["prepared", "claiming", "needs_review"].includes(run.stage)
      )
        throw new Error("Lần mở trước chưa rõ kết quả; không sửa lịch lúc này.");
      const { data: verification, error: verifyError } = await supabaseAdmin
        .from("clan_verifications")
        .select("api_key")
        .eq("clan_id", data.clanId)
        .eq("user_id", data.userId)
        .eq("verified", true)
        .maybeSingle();
      if (verifyError || !verification?.api_key) throw new Error("Clan chưa được xác minh.");
      const { getClanMembers } = await import("../../engine/core/wov-client.server");
      const { resolveQuestParticipants } =
        await import("../../engine/quest/quest-participants.server");
      const resolved = resolveQuestParticipants(
        data.players,
        await getClanMembers(data.clanId, verification.api_key, true),
      );

      // Lưu lịch mới => lịch cũ (dù đã mở xong) được mở lại đúng một lần nữa
      const { error } = await supabaseAdmin.from("clan_scheduled_quests").upsert(
        {
          clan_id: data.clanId,
          quest_id: data.questId,
          quest_number: data.questNumber,
          scheduled_time: data.scheduledTime,
          auto_add_new_voters: data.autoAddNewVoters,
          players: resolved as unknown as Json,
          excluded_player_ids: data.excludedPlayerIds,
          rule_overrides: normalizeRuleOverrides(data.ruleOverrides) as unknown as Json,
          claimed: false,
          claimed_at: null,
          notified_busy: false,
          busy_notified_at: null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "clan_id,quest_id" },
      );

      if (error)
        return {
          success: false,
          message:
            error.code === "23505" ? "Trùng giờ với Quest khác." : "Không lưu được lịch hẹn.",
        };
      return { success: true, message: "Đã lưu lịch hẹn mở Quest!" };
    });
  });

/** Xóa lịch hẹn mở Quest */
export const deleteScheduledQuest = createServerFn({ method: "POST" })
  .middleware([requireClanAccess])
  .validator((data) =>
    z
      .object({
        userId: z.string().uuid(),
        clanId: z.string().trim().min(1),
        questId: z.string().trim().min(1),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<{ success: boolean; message: string }> => {
    const { withClanLock } = await import("../../engine/core/clan-lock.server");
    return withClanLock(data.clanId, async () => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { unfinishedQuestRun } = await import("../../engine/quest/quest-run.server");
      const run = await unfinishedQuestRun(data.clanId);
      if (run?.quest_id === data.questId && ["claiming", "needs_review"].includes(run.stage))
        throw new Error("Chưa rõ kết quả mở Quest; không thể hủy lịch lúc này.");

      const { data: v } = await supabaseAdmin
        .from("clan_verifications")
        .select("id")
        .eq("user_id", data.userId)
        .eq("clan_id", data.clanId)
        .eq("verified", true)
        .maybeSingle();

      if (!v) {
        return {
          success: false,
          message: "Không tìm thấy quyền thực thi cho Clan này.",
        };
      }

      const { error } = await supabaseAdmin
        .from("clan_scheduled_quests")
        .delete()
        .eq("clan_id", data.clanId)
        .eq("quest_id", data.questId);

      if (error) return { success: false, message: error.message };
      return { success: true, message: "Đã xóa lịch hẹn thành công!" };
    });
  });
