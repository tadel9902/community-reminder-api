import { createServerFn } from "@tanstack/react-start";
import type { VerifiedPlayerPoster } from "./search.types";

/** Public, bounded showcase; opening a poster still uses the normal search budget. */
export const getVerifiedPlayerPosters = createServerFn({ method: "GET" }).handler(
  async (): Promise<VerifiedPlayerPoster[]> => {
    const { getVerifiedPosters } = await import("./search-showcase.server");
    return getVerifiedPosters();
  },
);
