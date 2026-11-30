import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { safeInput } from "./profile-music.types";
export type ProfileVerificationNotice = { id: string; playerId: string; createdAt: string };
export const getProfileVerificationNotices = createServerFn({ method: "POST" }).handler(
  async (): Promise<ProfileVerificationNotice[]> => {
    const { command, caller } = await import("./profile-music.db.server");
    return z
      .array(
        z.object({ id: z.string().uuid(), playerId: z.string().uuid(), createdAt: z.string() }),
      )
      .parse(await command("notices", await caller(), null));
  },
);
export const acknowledgeProfileVerificationNotice = createServerFn({ method: "POST" })
  .validator((v) => safeInput(z.object({ id: z.string().uuid() }), v))
  .handler(async ({ data }) => {
    const { command, caller } = await import("./profile-music.db.server");
    await command("acknowledge", await caller(), null, { id: data.id });
    return { success: true };
  });
