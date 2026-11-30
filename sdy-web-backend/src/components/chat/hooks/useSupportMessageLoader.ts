import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getSupportMessages } from "@/lib/chat";

export function supportMessagesOptions(
  userId: string | undefined,
  guestId: string,
  conversationId: string,
) {
  return {
    queryKey: ["support-messages", userId ?? guestId, conversationId],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      getSupportMessages({
        data: { conversationId, guestId: userId ? null : guestId },
        signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
      }),
    staleTime: 0,
    retry: false as const,
  };
}

/** Polls, realtime signals and opening a room share one in-flight request. */
export function useSupportMessageLoader(userId: string | undefined, guestId: string) {
  const queryClient = useQueryClient();
  return useCallback(
    (conversationId: string) =>
      queryClient.fetchQuery(supportMessagesOptions(userId, guestId, conversationId)),
    [queryClient, userId, guestId],
  );
}
