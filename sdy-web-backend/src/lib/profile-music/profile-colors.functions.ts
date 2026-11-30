import { createServerFn } from "@tanstack/react-start";
import { playerInput, safeInput } from "./profile-music.types";
import {
  profileColorsInput,
  profileColorsSchema,
  type ProfileColors,
} from "./profile-colors.types";
export const getProfileColors = createServerFn({ method: "POST" })
  .validator((v) => safeInput(playerInput, v))
  .handler(async ({ data }): Promise<ProfileColors | null> => {
    const { colorCommand } = await import("./profile-colors.server");
    return profileColorsSchema.nullable().parse(await colorCommand("read", null, data.playerId));
  });
export const saveProfileColors = createServerFn({ method: "POST" })
  .validator((v) => safeInput(profileColorsInput, v))
  .handler(async ({ data }): Promise<ProfileColors> => {
    const { caller } = await import("./profile-music.db.server");
    const { saveFallbackColors } = await import("./profile-colors.server");
    return saveFallbackColors(await caller(), data.playerId, {
      primary: data.primary,
      accent: data.accent,
    });
  });
export const deleteProfileColors = createServerFn({ method: "POST" })
  .validator((v) => safeInput(playerInput, v))
  .handler(async ({ data }) => {
    const { caller } = await import("./profile-music.db.server");
    const { colorCommand } = await import("./profile-colors.server");
    await colorCommand("delete", await caller(), data.playerId);
    return { success: true };
  });
