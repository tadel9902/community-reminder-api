/**
 * Types cho phân hệ Autoskip (SDY Project)
 * Tuân thủ quy chuẩn TypeScript 5.8 & React 19 tại AGENTS.md
 */

export interface AutoskipKey {
  id: string;
  keyCode: string;
  duration: string;
  isUsed: boolean;
  userId: string | null;
  activatedAt: string | null;
  expiresAt: string | null;
  originalActivatedAt: string | null;
}

export interface AdminKeyItem extends AutoskipKey {
  createdAt?: string;
  username?: string | null;
  userEmail?: string | null;
}

export interface AdminKeyStats {
  total: number;
  available: number;
  active: number;
  expired: number;
}

export interface ClanVerification {
  id: string;
  userId: string;
  clanId: string;
  clanName: string | null;
  leaderId: string | null;
  leaderName: string | null;
  apiKey?: string | null;
  verified: boolean;
  verifiedAt: string | null;
  verificationCode?: string | null;
  verificationExpiresAt?: string | null;
}

export interface WovBotClan {
  id: string;
  name: string;
  tag: string | null;
  memberCount: number;
  xp: number;
  leaderId: string;
  isOwnedByMe?: boolean;
  isTakenByOther?: boolean;
  isVerified?: boolean;
}

export interface WovLeaderInfo {
  id: string;
  username: string;
  level: number;
  xp: number;
  personalMessage?: string | null;
}

export interface DebtCurrencyConfig {
  enabled: boolean;
  max: number;
}

export interface VipPlayerItem {
  playerId: string | null;
  name: string;
  type: "gold" | "gem" | "both";
}

export interface VoteConfig {
  time: {
    day: number;
    hour: number;
    minute: number;
  };
  minGold: number;
  minGem: number;
  shuffleOnFail: boolean;
  scheduledDate?: string | null;
  timeMode?: "duration" | "calendar";
}

export interface PriceXpConfig {
  enabled: boolean;
  gold: number;
  gem: number;
  xpSettings: {
    enabled: boolean;
    reqXp: number;
    goldPenalty: number;
    perXpRate: number;
    maxPenalty: number;
  };
}

export interface TopXpRewardConfig {
  enabled: boolean;
  top1: number;
  top2: number;
  top3: number;
}

export interface ClanNotificationConfig {
  donate?: { enabled: boolean; messages: string[] };
  welcome?: { enabled: boolean; messages: string[] };
  penalty?: { enabled: boolean; messages: string[] };
  reward?: { enabled: boolean; messages: string[] };
  questOpen?: { enabled: boolean; messages: string[] };
  questClose?: { enabled: boolean; messages: string[] };
  questShuffle?: { enabled: boolean; messages: string[] };
  questDone?: { enabled: boolean; messages: string[]; targets?: string[] };
}

export interface CommandCheckConfig {
  enabled: boolean;
  template: string;
}

export interface CommandLinksConfig {
  enabled: boolean;
  items: { content: string; active: boolean }[];
}

export interface CommandWarningConfig {
  enabled: boolean;
  generalItems: { content: string; active: boolean }[];
  xp: { enabled: boolean; message: string; amount: number };
  quest: { enabled: boolean; message: string; amount: number };
}

export interface CommandBetConfig {
  enabled: boolean;
  maxAmount: number;
}

export interface CommandOpenQuestConfig {
  enabled: boolean;
}

export interface ClanCommandConfig {
  check?: CommandCheckConfig;
  links?: CommandLinksConfig;
  warning?: CommandWarningConfig;
  bet?: CommandBetConfig;
  openQuest?: CommandOpenQuestConfig;
}

export interface ClanBotSettings {
  id?: string;
  clanId: string;
  userId: string;
  autoSkip: boolean;
  autoFlair: boolean;
  allowDebt: boolean;
  debtConfig: {
    gold: DebtCurrencyConfig;
    gem: DebtCurrencyConfig;
  };
  vipConfig: {
    enabled: boolean;
    players: VipPlayerItem[];
  };
  voteConfig: VoteConfig;
  voteQuest?: boolean;
  openAllQuest?: boolean;
  shuffleAfterOpen?: boolean;
  priceConfig: PriceXpConfig;
  topXpReward: TopXpRewardConfig;
  notificationConfig: ClanNotificationConfig;
  commandConfig?: ClanCommandConfig | null;
  updatedAt?: string;
}

export interface ScheduledQuestParticipant {
  playerId: string | null;
  name: string;
  isValid?: boolean | undefined;
  isAutoAdded?: boolean | undefined;
}

/** Công tắc áp dụng luật đã cài sẵn cho riêng từng Quest */
export interface QuestRuleOverrides {
  usePrice: boolean;
  useTopXp: boolean;
  usePenalty: boolean;
  useVip: boolean;
  useDebt: boolean;
}

export const DEFAULT_QUEST_RULE_OVERRIDES: QuestRuleOverrides = {
  usePrice: true,
  useTopXp: true,
  usePenalty: true,
  useVip: true,
  useDebt: true,
};

/** Chuẩn hóa dữ liệu overrides đọc từ DB hoặc client */
export function normalizeRuleOverrides(raw: unknown): QuestRuleOverrides {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Partial<QuestRuleOverrides>;
  return {
    usePrice: obj.usePrice !== false,
    useTopXp: obj.useTopXp !== false,
    usePenalty: obj.usePenalty !== false,
    useVip: obj.useVip !== false,
    useDebt: obj.useDebt !== false,
  };
}

export interface ClanScheduledQuest {
  id?: string;
  clanId: string;
  questId: string;
  questNumber: number | null;
  scheduledTime: string | null;
  autoAddNewVoters: boolean;
  players: ScheduledQuestParticipant[];
  ruleOverrides: QuestRuleOverrides;
  claimed: boolean;
  claimedAt: string | null;
  excludedPlayerIds?: string[];
}

export interface WovAvailableQuest {
  id: string;
  tier: number;
  type: "GOLD" | "GEM";
  cost: number;
  title?: string | null | undefined;
  iconUrl?: string | null | undefined;
  bannerUrl?: string | null | undefined;
  promoImageUrl?: string | null | undefined;
  purchasableWithGems?: boolean;
  votesCount?: number | null | undefined;
}

export interface RawWovQuestItem {
  id?: string | number;
  tier?: number;
  type?: string;
  cost?: number;
  name?: string;
  title?: string | null;
  iconUrl?: string | null;
  bannerUrl?: string | null;
  promoImageUrl?: string | null;
  purchasableWithGems?: boolean;
  votesCount?: number;
}

export type QuestLifecycleStatus = "VOTING" | "PROCESSING" | "RUNNING" | "RESTING" | "WAITING";

export interface ActiveQuestData {
  id: string | null;
  stt?: number | null;
  type?: "GOLD" | "GEM" | null;
  status: "WAITING" | "RUNNING" | "CLAIMED";
  participants: string[];
  /** Luật riêng của Quest này (dùng lại lúc quyết toán XP khi Quest kết thúc) */
  overrides?: QuestRuleOverrides | null;
  operationId?: string | undefined;
  missingSince?: string;
}

export interface ClanQuestState {
  id?: string;
  clanId: string;
  status: QuestLifecycleStatus;
  phaseStartTime: string;
  processedQuestIds: string[];
  activeQuest: ActiveQuestData;
  donateCursorAt?: string | null;
  welcomeCursorAt?: string | null;
  chatCursorAt?: string | null;
  voteTimerConsumed?: boolean;
  voteTimerKey?: string | null;
  lastTickAt?: string;
  updatedAt?: string;
  executionToken?: string;
}
