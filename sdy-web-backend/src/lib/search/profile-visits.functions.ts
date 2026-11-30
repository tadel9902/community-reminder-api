import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const getProfileVisits = createServerFn({ method: "GET" })
  .validator((v) => z.object({ playerId: z.string().uuid() }).parse(v))
  .handler(async ({ data }) => {
    const { visitRpc, visitSummarySchema } = await import("./profile-visits.server");
    try {
      return visitSummarySchema.parse(await visitRpc("summary", { player: data.playerId }));
    } catch {
      return null;
    }
  });
export const recordProfileVisit = createServerFn({ method: "POST" })
  .validator((v) => z.object({ ticket: z.string().min(50).max(1500) }).parse(v))
  .handler(async ({ data }) => {
    const { recordVisitTicket } = await import("./profile-visits.server");
    try {
      const result = await recordVisitTicket(data.ticket);
      if (result.counted) {
        const { invalidateVerifiedPosters } = await import("./search-showcase.server");
        invalidateVerifiedPosters();
      }
      return result;
    } catch {
      return null;
    }
  });
