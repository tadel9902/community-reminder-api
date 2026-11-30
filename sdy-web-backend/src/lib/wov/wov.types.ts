/**
 * FUNCTION ANALYSIS
 * Location: src/lib/wov/wov.types.ts
 * Responsibility: Khai báo types và interfaces cho dữ liệu người chơi và clan từ Wolvesville API.
 * Reusability: Có, dùng cho toàn bộ wov module, search, admin sync và PlayerCardView.
 * Performance: Type-only, không ảnh hưởng runtime bundle.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type WovPlayer = any;

export type PlayerCard = {
  id: string;
  username: string;
  level: number | null;
  status: string | null;
  receivedRosesCount: number | null;
  lastOnline: string | null;
  rankedSeasonSkill: number | null;
  rankedSeasonMaxSkill: number | null;
  avatarUrl: string | null;
  profileImageUrl: string | null;
  profileBackgroundPrimaryColor: string | null;
  profileBackgroundAccentColor: string | null;
  personalMessage: string | null;
  clanName: string | null;
};

export type PlayerResult = {
  player: PlayerCard;
  history: { oldusername: string };
};

export type WovLookupResult =
  | { success: true; player: WovPlayer }
  | { success: false; notFound: true; rateLimited?: never; unauthorized?: never; error?: never }
  | { success: false; rateLimited: true; notFound?: never; unauthorized?: never; error?: never }
  | { success: false; unauthorized: true; notFound?: never; rateLimited?: never; error?: never }
  | { success: false; error: string; notFound?: never; rateLimited?: never; unauthorized?: never };

export type ClanLeaderDetails = {
  id: string;
  username: string;
  level: number;
  xp: number;
  personalMessage: string | null;
};
