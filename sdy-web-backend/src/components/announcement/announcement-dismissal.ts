import type { AnnouncementScope, AnnouncementVersion } from "@/lib/announcement";
export function announcementKey(version: Pick<AnnouncementVersion, "announcement_id" | "version">) {
  return `${version.announcement_id}:${version.version}`;
}
export function announcementWasDismissed(
  version: AnnouncementVersion,
  storage?: Pick<Storage, "getItem">,
  scope: AnnouncementScope = "web",
) {
  try {
    const store = storage ?? localStorage;
    if (
      store.getItem(
        scope === "hesai"
          ? "hesai_dismissed_announcement_version"
          : "sdy_dismissed_announcement_version",
      ) === announcementKey(version)
    )
      return true;
    return (
      scope === "web" &&
      version.version === 1 &&
      !!version.legacy_updated_at &&
      store.getItem("sdy_dismissed_announcement_id") === version.announcement_id &&
      new Date(store.getItem("sdy_dismissed_announcement_updated_at") ?? "").getTime() ===
        new Date(version.legacy_updated_at).getTime()
    );
  } catch {
    return false;
  }
}
export function dismissAnnouncement(
  version: AnnouncementVersion,
  scope: AnnouncementScope = "web",
) {
  try {
    localStorage.setItem(
      scope === "hesai"
        ? "hesai_dismissed_announcement_version"
        : "sdy_dismissed_announcement_version",
      announcementKey(version),
    );
  } catch {
    /* Storage can be disabled in private browsing. */
  }
}
