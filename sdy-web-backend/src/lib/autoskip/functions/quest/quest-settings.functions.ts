import { requireClanAccess } from "@/integrations/supabase/access-middleware";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { Json } from "@/integrations/supabase/types";
import { botSettingsSchema } from "../../types/quest-input.schemas";

/** Lưu cấu hình Bot và Luật Clan */
export const saveClanBotSettings = createServerFn({ method: "POST" })
  .middleware([requireClanAccess])
  .validator((data) =>
    z
      .object({
        userId: z.string().uuid(),
        clanId: z.string().trim().min(1),
        settings: botSettingsSchema,
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<{ success: boolean; message: string }> => {
    const { withClanLock } = await import("../../engine/core/clan-lock.server");
    return withClanLock(data.clanId, async (token) => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      const s = data.settings;
      const { error } = await supabaseAdmin.from("clan_bot_settings").upsert(
        {
          clan_id: data.clanId,
          user_id: data.userId,
          auto_skip: Boolean(s.autoSkip),
          auto_flair: Boolean(s.autoFlair),
          allow_debt: Boolean(s.allowDebt),
          debt_config: (s.debtConfig ?? {}) as Json,
          vip_config: (s.vipConfig ?? {}) as Json,
          vote_config: {
            ...((s.voteConfig ?? {}) as Record<string, unknown>),
            voteQuest: Boolean(s.voteQuest),
            openAllQuest: Boolean(s.openAllQuest),
            shuffleAfterOpen: Boolean(s.shuffleAfterOpen),
          } as Json,
          price_config: (s.priceConfig ?? {}) as Json,
          top_xp_reward: (s.topXpReward ?? {}) as Json,
          notification_config: (s.notificationConfig ?? {}) as Json,
          command_config: (s.commandConfig ?? {}) as Json,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "clan_id" },
      );

      if (error) {
        return { success: false, message: error.message };
      }

      return { success: true, message: "Đã lưu cài đặt Bot Clan thành công!" };
    });
  });
