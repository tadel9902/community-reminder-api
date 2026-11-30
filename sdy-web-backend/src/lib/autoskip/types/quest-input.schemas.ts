import { z } from "zod";

const money = z.number().finite().int().min(0).max(1_000_000_000);
const text = z.string().trim().max(2000);
export const clanScopeSchema = z.object({
  userId: z.string().uuid(),
  clanId: z.string().trim().min(1).max(200),
});
export const participantSchema = z.object({
  playerId: z.string().trim().min(1).max(200).nullable(),
  name: z.string().trim().min(1).max(100),
  isValid: z.boolean().optional(),
  isAutoAdded: z.boolean().optional(),
});
export const questRulesSchema = z.object({
  usePrice: z.boolean(),
  useTopXp: z.boolean(),
  usePenalty: z.boolean(),
  useVip: z.boolean(),
  useDebt: z.boolean(),
});
const notification = z.object({ enabled: z.boolean(), messages: z.array(text).max(30) });
const toggle = z.object({ enabled: z.boolean() });
const items = z.array(z.object({ content: text, active: z.boolean() })).max(100);
const currencyDebt = z.object({ enabled: z.boolean(), max: money });
export const botSettingsSchema = z
  .object({
    autoSkip: z.boolean(),
    autoFlair: z.boolean(),
    allowDebt: z.boolean(),
    debtConfig: z.object({ gold: currencyDebt, gem: currencyDebt }),
    vipConfig: z.object({
      enabled: z.boolean(),
      players: z
        .array(
          z.object({
            playerId: z.string().trim().min(1).max(200).nullable(),
            name: z.string().trim().min(1).max(100),
            type: z.enum(["gold", "gem", "both"]),
          }),
        )
        .max(100),
    }),
    voteConfig: z.object({
      time: z.object({
        day: z.number().int().min(0).max(3650),
        hour: z.number().int().min(0).max(23),
        minute: z.number().int().min(0).max(59),
      }),
      minGold: z.number().int().min(0).max(100),
      minGem: z.number().int().min(0).max(100),
      shuffleOnFail: z.boolean(),
      scheduledDate: z.string().datetime({ offset: true }).nullable().optional(),
      timeMode: z.enum(["duration", "calendar"]).optional(),
    }),
    voteQuest: z.boolean().default(false),
    openAllQuest: z.boolean().default(false),
    shuffleAfterOpen: z.boolean().default(false),
    priceConfig: z.object({
      enabled: z.boolean(),
      gold: money,
      gem: money,
      xpSettings: z.object({
        enabled: z.boolean(),
        reqXp: money,
        goldPenalty: money,
        perXpRate: z.number().finite().min(0).max(1_000_000),
        maxPenalty: money,
      }),
    }),
    topXpReward: z.object({ enabled: z.boolean(), top1: money, top2: money, top3: money }),
    notificationConfig: z.object({
      donate: notification.optional(),
      welcome: notification.optional(),
      penalty: notification.optional(),
      reward: notification.optional(),
      questOpen: notification.optional(),
      questClose: notification.optional(),
      questShuffle: notification.optional(),
      questDone: notification
        .extend({ targets: z.array(z.string().max(200)).max(100).optional() })
        .optional(),
    }),
    commandConfig: z.object({
      check: toggle.extend({ template: text }).optional(),
      links: toggle.extend({ items }).optional(),
      warning: toggle
        .extend({
          generalItems: items,
          xp: toggle.extend({ message: text, amount: money }),
          quest: toggle.extend({ message: text, amount: money }),
        })
        .optional(),
      bet: toggle.extend({ maxAmount: money }).optional(),
      openQuest: toggle.optional(),
    }),
  })
  .strict();

export const scheduledQuestSchema = clanScopeSchema.extend({
  questId: z.string().trim().min(1).max(200),
  questNumber: z.number().int().min(1).max(100).nullable(),
  scheduledTime: z
    .string()
    .datetime({ offset: true })
    .refine((value) => Date.parse(value) > Date.now(), "Giờ mở phải nằm trong tương lai.")
    .nullable(),
  autoAddNewVoters: z.boolean(),
  players: z.array(participantSchema).max(100),
  excludedPlayerIds: z.array(z.string().trim().min(1).max(200)).max(100).default([]),
  ruleOverrides: questRulesSchema.optional(),
});
