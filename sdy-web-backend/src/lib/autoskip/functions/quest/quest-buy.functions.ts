import { createServerFn } from "@tanstack/react-start";
import { requireClanAccess } from "@/integrations/supabase/access-middleware";
import { z } from "zod";
import {
  clanScopeSchema,
  participantSchema,
  questRulesSchema,
} from "../../types/quest-input.schemas";
import type { QuestOpenDetail } from "../../types";

export interface BuyQuestNowResult {
  success: boolean;
  message: string;
  detail?: QuestOpenDetail;
}
export const triggerBuyQuestNow = createServerFn({ method: "POST" })
  .middleware([requireClanAccess])
  .validator((data) =>
    clanScopeSchema
      .extend({
        questId: z.string().trim().min(1).max(200),
        players: z.array(participantSchema).min(1).max(100),
        ruleOverrides: questRulesSchema.optional(),
        force: z.boolean().optional(),
        excludedPlayerIds: z.array(z.string().max(200)).max(100).default([]),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<BuyQuestNowResult> => {
    const { withClanLock } = await import("../../engine/core/clan-lock.server");
    const { buyQuestForClan } = await import("../../engine/quest/quest-buy.server");
    try {
      return await withClanLock(data.clanId, (token) => buyQuestForClan(data, token));
    } catch (error) {
      return {
        success: false,
        message: error instanceof Error ? error.message : "Không mở được Quest.",
        detail: { stage: "claim", reason: "OPEN_PENDING" },
      };
    }
  });
