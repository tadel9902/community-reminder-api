import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { playerInput, musicInput, safeInput, type ProfileMusic } from "./profile-music.types";
const musicSchema = z.object({
  trackId: z.string(),
  title: z.string(),
  thumbnailUrl: z.string().nullable(),
});
export const getProfileVerification = createServerFn({ method: "POST" })
  .validator((v) => safeInput(playerInput, v))
  .handler(async ({ data }): Promise<boolean> => {
    const { command } = await import("./profile-music.db.server");
    return z.boolean().parse(await command("verified", null, data.playerId));
  });
export const getProfileMusic = createServerFn({ method: "POST" })
  .validator((v) => safeInput(playerInput, v))
  .handler(async ({ data }): Promise<ProfileMusic | null> => {
    const { command } = await import("./profile-music.db.server");
    return musicSchema.nullable().parse(await command("read", null, data.playerId));
  });
export const getMyProfileLink = createServerFn({ method: "POST" }).handler(
  async (): Promise<{ playerId: string } | null> => {
    const { command, caller } = await import("./profile-music.db.server");
    return z
      .object({ playerId: z.string() })
      .nullable()
      .parse(await command("mine", await caller(), null));
  },
);
export const createProfileChallenge = createServerFn({ method: "POST" })
  .validator((v) => safeInput(playerInput, v))
  .handler(async ({ data }) => {
    const { command, caller } = await import("./profile-music.db.server");
    const { createProfileCode, hashProfileCode } = await import("./profile-music.types");
    const code = createProfileCode();
    const result = z.object({ expiresAt: z.string() }).parse(
      await command("issue", await caller(), data.playerId, {
        hash: await hashProfileCode(code),
      }),
    );
    return { code, expiresAt: result.expiresAt };
  });
export const verifyProfileChallenge = createServerFn({ method: "POST" })
  .validator((v) => safeInput(playerInput, v))
  .handler(async ({ data }) => {
    const { command, caller } = await import("./profile-music.db.server");
    const { bioContainsCode } = await import("./profile-music.types");
    const userId = await caller();
    const reservation = z
      .object({ id: z.string(), hash: z.string() })
      .parse(await command("reserve", userId, data.playerId));
    let matched = false;
    try {
      const { wovFetch } = await import("../wov/wov-client.server");
      const player = z
        .object({ id: z.string().uuid(), personalMessage: z.string().nullish() })
        .parse(await wovFetch(`players/${data.playerId}`, undefined, AbortSignal.timeout(8000)));
      matched =
        player.id.toLowerCase() === data.playerId.toLowerCase() &&
        (await bioContainsCode(player.personalMessage ?? "", reservation.hash));
    } catch {
      throw new Error("Chưa kiểm tra được hồ sơ game. Vui lòng thử lại sau.");
    }
    if (!matched)
      return {
        success: false,
        message: "Chưa thấy mã trong lời nhắn cá nhân. Hãy kiểm tra rồi thử lại.",
      };
    await command("claim", userId, data.playerId, { id: reservation.id });
    return {
      success: true,
      message: "Đã xác minh hồ sơ. Bạn có thể xoá mã khỏi lời nhắn cá nhân.",
    };
  });
export const unlinkProfile = createServerFn({ method: "POST" })
  .validator((v) => safeInput(playerInput, v))
  .handler(async ({ data }) => {
    const { command, caller } = await import("./profile-music.db.server");
    await command("unlink", await caller(), data.playerId);
    return { success: true };
  });
export const previewProfileMusic = createServerFn({ method: "POST" })
  .validator((v) => safeInput(musicInput, v))
  .handler(async ({ data }) => {
    const { command, caller } = await import("./profile-music.db.server");
    await command("preview", await caller(), data.playerId);
    const { fetchSpotifyMusic } = await import("./profile-music.spotify.server");
    return fetchSpotifyMusic(data.url);
  });
export const saveProfileMusic = createServerFn({ method: "POST" })
  .validator((v) => safeInput(musicInput, v))
  .handler(async ({ data }) => {
    const { command, caller } = await import("./profile-music.db.server");
    const userId = await caller();
    await command("preview", userId, data.playerId);
    const { fetchSpotifyMusic } = await import("./profile-music.spotify.server");
    const music = await fetchSpotifyMusic(data.url);
    await command("save", userId, data.playerId, music);
    return music;
  });
export const deleteProfileMusic = createServerFn({ method: "POST" })
  .validator((v) => safeInput(playerInput, v))
  .handler(async ({ data }) => {
    const { command, caller } = await import("./profile-music.db.server");
    await command("delete", await caller(), data.playerId);
    return { success: true };
  });
