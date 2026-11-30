import { createServerFn } from "@tanstack/react-start";

export interface DemoQuestImage {
  promoImageUrl?: string | undefined;
  iconUrl?: string | undefined;
  bannerUrl?: string | undefined;
}

/** Public artwork only; never return clan identifiers, votes or credentials. */
export const getDemoQuestImages = createServerFn({ method: "GET" }).handler(
  async (): Promise<DemoQuestImage[]> => {
    const { readDemoQuestImages } = await import("./demo-quest-images.server");
    return readDemoQuestImages();
  },
);
