import { useQuery } from "@tanstack/react-query";
import { useAuth } from "./useAuth";
import { getQuestVotersMap, type QuestVoterItem } from "@/lib/autoskip/functions";

const EMPTY_VOTERS: QuestVoterItem[] = [];

/**
 * Danh sách người đang vote từng Quest, tự làm mới liên tục.
 * Giữ nguyên dữ liệu cũ trong lúc tải lại (keepPreviousData) nên danh sách
 * không bị nháy/giật khi có người vote thêm.
 */
export function useQuestVoters(clanId: string | null | undefined, enabled = true) {
  const { user } = useAuth();
  const userId = user?.id;

  const query = useQuery({
    queryKey: ["quest-voters", userId, clanId],
    queryFn: async () => {
      if (!userId || !clanId) return {} as Record<string, QuestVoterItem[]>;
      return getQuestVotersMap({ data: { userId, clanId } });
    },
    enabled: Boolean(userId && clanId && enabled),
    staleTime: 4000,
    refetchInterval: 5000,
    refetchOnWindowFocus: true,
  });

  const votersByQuest = query.data || {};

  const getVoters = (questId: string): QuestVoterItem[] => votersByQuest[questId] || EMPTY_VOTERS;

  return {
    votersError: query.isError
      ? "Không tải được lượt vote mới nhất. Dữ liệu hiển thị có thể đã cũ."
      : null,
    refetchVoters: query.refetch,
    votersByQuest,
    getVoters,
    isLoadingVoters: query.isLoading,
    isFetchingVoters: query.isFetching,
  };
}
