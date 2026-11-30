import { useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "./useAuth";
import { getClanMembers } from "@/lib/autoskip/functions";

export interface ClanMemberOption {
  id: string;
  name: string;
}

interface NormalizedMember extends ClanMemberOption {
  lower: string;
  plain: string;
}

/** Bỏ dấu + hạ chữ thường để so khớp tên linh hoạt */
export function normalizeName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .trim();
}

/**
 * Nguồn danh sách thành viên clan dùng chung cho mọi ô nhập tên.
 * Nhớ tạm 60 giây để không gọi Wolvesville API liên tục,
 * nhưng vẫn tự làm mới khi người dùng quay lại tab (thành viên ra/vào clan).
 */
export function useClanMembers(clanId: string | null | undefined) {
  const { user } = useAuth();
  const userId = user?.id;

  const query = useQuery({
    queryKey: ["clan-members", userId, clanId],
    queryFn: async () => {
      if (!userId || !clanId) return [] as ClanMemberOption[];
      return getClanMembers({ data: { userId, clanId } });
    },
    enabled: Boolean(userId && clanId),
    staleTime: 1000 * 60,
    refetchOnWindowFocus: true,
  });

  const members = useMemo<ClanMemberOption[]>(() => query.data ?? [], [query.data]);

  const normalized = useMemo<NormalizedMember[]>(
    () =>
      members.map((m) => ({
        ...m,
        lower: m.name.toLowerCase(),
        plain: normalizeName(m.name),
      })),
    [members],
  );

  const resolveMember = useCallback(
    (name: string): ClanMemberOption | null => {
      const raw = name.trim();
      if (!raw) return null;
      const lower = raw.toLowerCase();
      const plain = normalizeName(raw);
      return (
        normalized.find((m) => m.name === raw) ||
        normalized.find((m) => m.lower === lower) ||
        normalized.find((m) => m.plain === plain) ||
        normalized.find((m) => m.id === raw) ||
        null
      );
    },
    [normalized],
  );

  const searchMembers = useCallback(
    (keyword: string, limit = 8): ClanMemberOption[] => {
      const plain = normalizeName(keyword);
      const pool = plain ? normalized.filter((m) => m.plain.includes(plain)) : normalized;
      return pool.slice(0, limit).map((m) => ({ id: m.id, name: m.name }));
    },
    [normalized],
  );

  return {
    members,
    isLoadingMembers: query.isLoading,
    isFetchingMembers: query.isFetching,
    hasMembers: members.length > 0,
    refetchMembers: query.refetch,
    resolveMember,
    searchMembers,
  };
}
