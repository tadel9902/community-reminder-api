import type { PlayerCard } from "../wov";

/**
 * FUNCTION ANALYSIS
 * Location: src/lib/search/search.types.ts
 * Responsibility: Khai báo types và interfaces dùng cho chức năng tra cứu người chơi và gợi ý tìm kiếm.
 * Reusability: Có, dùng cho SearchPanel, UserListResults, PlayerCardView và các Server Functions liên quan.
 * Performance: Type-only, không ảnh hưởng runtime bundle.
 */

export type SearchResult = {
  visitTicket?: string;
  player: PlayerCard;
  history: { oldusername: string };
};

export type OldSearchUser = {
  user_id: string;
  username: string;
  history: { oldusername: string };
};

export type SearchSuggestion = {
  user_id: string;
  username: string;
};

export type VerifiedPlayerPoster = {
  rank?: number;
  visits7d?: number;
  id: string;
  username: string;
  music: { trackId: string; title: string; thumbnailUrl: null } | null;
  verified: true;
};

export type SharedNameResult = {
  [name: string]: { user_id: string; username: string }[];
};
