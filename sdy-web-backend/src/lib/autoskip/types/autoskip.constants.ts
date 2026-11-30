/**
 * Constants & Defaults cho phân hệ Autoskip (SDY Project)
 */

import type { VoteConfig } from "./autoskip.types";

export const AUTOSKIP_KEY_REGEX = /^[A-Z0-9]{3}-[A-Z0-9]{3}-[A-Z0-9]{3}$/;

export const VERIFICATION_TIMEOUT_SECONDS = 300; // 5 phút đếm lùi

export const DEFAULT_DEBT_CONFIG = {
  gold: { enabled: false, max: 0 },
  gem: { enabled: false, max: 0 },
};

export const DEFAULT_VOTE_CONFIG: VoteConfig = {
  time: { day: 0, hour: 0, minute: 0 },
  minGold: 0,
  minGem: 0,
  shuffleOnFail: false,
  scheduledDate: null,
};

export const DEFAULT_PRICE_CONFIG = {
  enabled: false,
  gold: 0,
  gem: 0,
  xpSettings: {
    enabled: false,
    reqXp: 0,
    goldPenalty: 0,
    perXpRate: 0,
    maxPenalty: 0,
  },
};

export const DEFAULT_TOP_XP_REWARD = {
  enabled: false,
  top1: 0,
  top2: 0,
  top3: 0,
};

export type AutoskipSubTabId = "active-key" | "bot-setup" | "quest-manage" | "members";

export interface AutoskipNavTab {
  id: AutoskipSubTabId;
  label: string;
  icon: string;
}

export const AUTOSKIP_SUB_TABS: AutoskipNavTab[] = [
  { id: "active-key", label: "Active key", icon: "fa-solid fa-key" },
  { id: "bot-setup", label: "Cài đặt bot", icon: "fa-solid fa-sliders" },
  { id: "quest-manage", label: "Quản lý Quest", icon: "fa-solid fa-gears" },
  { id: "members", label: "Thành viên", icon: "fa-solid fa-users" },
];
