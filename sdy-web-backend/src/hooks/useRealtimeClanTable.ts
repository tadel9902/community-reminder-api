import { useEffect } from "react";
import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

type RealtimeClanTable = "clan_quest_state" | "clan_scheduled_quests";

/**
 * Nghe thay đổi tức thì của một bảng theo Clan và làm mới truy vấn tương ứng.
 * Nhờ vậy giao diện đổi ngay khi máy chủ ghi, không phải chờ nhịp hỏi lại.
 */
export function useRealtimeClanTable(
  table: RealtimeClanTable,
  clanId: string | null | undefined,
  queryKey: QueryKey,
  enabled = true,
): void {
  const queryClient = useQueryClient();
  const keySignature = JSON.stringify(queryKey);

  useEffect(() => {
    if (!clanId || !enabled) return;

    const channel = supabase
      .channel(`${table}-${clanId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table, filter: `clan_id=eq.${clanId}` },
        () => {
          void queryClient.invalidateQueries({ queryKey: JSON.parse(keySignature) as QueryKey });
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [table, clanId, enabled, keySignature, queryClient]);
}
