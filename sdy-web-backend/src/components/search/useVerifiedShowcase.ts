import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getPlayerById, getVerifiedPlayerPosters, type SearchResult } from "@/lib/search";
import { publicErrorMessage } from "@/lib/errors";

export function useVerifiedShowcase(onResult: (result: SearchResult) => void, visible = true) {
  const cache = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const active = useRef<string | null>(null);
  const revision = useRef(0);
  const release = useRef<(() => void) | null>(null);
  const controller = useRef<AbortController | null>(null);
  const posters = useQuery({
    queryKey: ["verified-player-posters"],
    enabled: visible,
    queryFn: ({ signal }) => getVerifiedPlayerPosters({ signal }),
    staleTime: 5 * 60_000,
    gcTime: 10 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const refresh = useMutation({
    mutationFn: ({ id, signal }: { id: string; signal: AbortSignal }) =>
      getPlayerById({ data: { id }, signal }),
    networkMode: "always",
    retry: false,
  });
  const reset = () => {
    revision.current += 1;
    active.current = null;
    release.current?.();
    controller.current?.abort();
    release.current = null;
    controller.current = null;
    setSelectedId(null);
    setSelectionError(null);
  };
  useEffect(
    () => () => {
      revision.current += 1;
      release.current?.();
      controller.current?.abort();
    },
    [],
  );

  const select = async (id: string) => {
    if (active.current) return;
    active.current = id;
    const request = ++revision.current;
    const abort = new AbortController();
    controller.current = abort;
    setSelectedId(id);
    setSelectionError(null);
    const music = posters.data?.find((p) => p.id === id)?.music;
    if (music) cache.setQueryData(["profile-music", id], music, { updatedAt: 0 });
    const duration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 320;
    const animation = new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, duration);
      release.current = () => {
        clearTimeout(timer);
        resolve();
      };
    });
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let cancelDeadline: (() => void) | undefined;
    const deadline = new Promise<never>((_, reject) => {
      cancelDeadline = () => reject(Object.assign(new Error("Cancelled"), { name: "AbortError" }));
      timeout = setTimeout(() => {
        abort.abort();
        reject(Object.assign(new Error("Profile request timed out"), { name: "TimeoutError" }));
      }, 15_000);
    });
    const releaseAnimation = release.current;
    release.current = () => {
      releaseAnimation?.();
      clearTimeout(timeout);
      cancelDeadline?.();
    };
    try {
      const fresh = Promise.race([refresh.mutateAsync({ id, signal: abort.signal }), deadline]);
      const [result] = await Promise.all([fresh, animation]);
      if (revision.current === request) onResult(result);
    } catch (error) {
      await animation;
      if (revision.current === request) setSelectionError(publicErrorMessage(error));
    } finally {
      clearTimeout(timeout);
      if (revision.current === request) {
        active.current = null;
        release.current = null;
      }
    }
  };
  return {
    posters: posters.data ?? [],
    isLoading: posters.isPending || (posters.isFetching && posters.isStale),
    loadError: posters.isError,
    reload: () => {
      void posters.refetch();
    },
    selectedId,
    selectionError,
    select,
    reset,
  };
}
