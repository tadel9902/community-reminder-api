import type { ClanNotificationConfig } from "@/lib/autoskip/types";
import {
  NotificationInputRow,
  type NotificationRowItem,
  type NotificationRowData,
} from "./NotificationInputRow";

interface NotificationConfigCardProps {
  notificationConfig: ClanNotificationConfig;
  onChangeNotificationConfig: (newConfig: ClanNotificationConfig) => void;
}

const DONATE_REWARD_GROUPS: readonly NotificationRowItem[] = [
  {
    key: "donate",
    label: "Donate",
    desc: "Cảm ơn {PlayerName}...",
    vars: "{PlayerName}, {Amount}",
  },
  { key: "welcome", label: "Welcome", desc: "Chào mừng {PlayerName}...", vars: "{PlayerName}" },
  {
    key: "penalty",
    label: "Phạt (Yêu cầu XP)",
    desc: "{PlayerName} bị phạt...",
    vars: "{PlayerName}, {Amount}, {XP}",
  },
  {
    key: "reward",
    label: "Thưởng (Yêu cầu XP)",
    desc: "Chúc mừng {PlayerName}...",
    vars: "{PlayerName}, {Amount}, {TopX}, {XP}",
  },
];

const QUEST_GROUPS: readonly NotificationRowItem[] = [
  { key: "questOpen", label: "Mở Quest", desc: "{QuestStt} đã mở...", vars: "{QuestStt}" },
  { key: "questClose", label: "Đóng Quest", desc: "{QuestStt} xong...", vars: "{QuestStt}" },
  { key: "questShuffle", label: "Xáo Quest", desc: "Đã xáo quest...", vars: "" },
];

const QUEST_DONE_ITEM: NotificationRowItem = {
  key: "questDone",
  label: "Quests All Done",
  desc: "Hoàn thành cho {PlayerName}...",
  vars: "{PlayerName}",
};

/**
 * FUNCTION ANALYSIS
 * Location: src/components/autoskip/quest-manage/auto-settings/NotificationConfigCard.tsx
 * Responsibility: Thẻ cấu hình mẫu tin nhắn thông báo Clan cho Bot Autoskip, tối ưu hiển thị mobile và tuân thủ Zero-Glow.
 * Reusability: Có, dùng làm card quản lý thông báo trong Cài đặt Quest.
 * Performance: Nhẹ, cập nhật state tập trung qua callback.
 */
export function NotificationConfigCard({
  notificationConfig,
  onChangeNotificationConfig,
}: NotificationConfigCardProps) {
  const handleUpdate = (
    key: string,
    currentData: NotificationRowData,
    patch: Partial<NotificationRowData>,
  ) => {
    onChangeNotificationConfig({
      ...notificationConfig,
      [key]: {
        ...currentData,
        ...patch,
      },
    });
  };

  return (
    <div className="rounded-xl border border-border bg-surface px-1.5 py-3.5 sm:p-5 shadow-xl">
      <div className="mb-3 border-b border-border px-1.5 pb-2.5">
        <div className="flex items-center gap-2">
          <i className="fa-solid fa-bullhorn text-accent text-lg" />
          <h5 className="ui-heading text-foreground">Thông báo Clan</h5>
        </div>
        <p className="mt-1 ui-desc text-muted">Tin nhắn Bot gửi vào Clan Chat.</p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-border bg-surface-2 px-2 py-3 sm:p-4">
          <div className="font-bold text-foreground mb-2.5 px-0.5 flex items-center gap-2 ui-subheading">
            <i className="fa-solid fa-coins text-warning text-sm" />
            <span>Donate & thưởng phạt</span>
          </div>
          {DONATE_REWARD_GROUPS.map((item) => {
            const activeData = (notificationConfig[
              item.key as keyof ClanNotificationConfig
            ] as NotificationRowData) || {
              enabled: false,
              messages: [],
              targets: [],
            };
            return (
              <NotificationInputRow
                key={item.key}
                item={item}
                activeData={activeData}
                onUpdate={(patch) => handleUpdate(item.key, activeData, patch)}
              />
            );
          })}
        </div>

        <div className="rounded-xl border border-border bg-surface-2 px-2 py-3 sm:p-4">
          <div className="font-bold text-foreground mb-2.5 px-0.5 flex items-center gap-2 ui-subheading">
            <i className="fa-solid fa-shield-halved text-primary text-sm" />
            <span>Quest Clan</span>
          </div>
          {QUEST_GROUPS.map((item) => {
            const activeData = (notificationConfig[
              item.key as keyof ClanNotificationConfig
            ] as NotificationRowData) || {
              enabled: false,
              messages: [],
              targets: [],
            };
            return (
              <NotificationInputRow
                key={item.key}
                item={item}
                activeData={activeData}
                onUpdate={(patch) => handleUpdate(item.key, activeData, patch)}
              />
            );
          })}

          {(() => {
            const activeData = (notificationConfig.questDone as NotificationRowData) || {
              enabled: false,
              messages: [],
              targets: [],
            };
            return (
              <NotificationInputRow
                item={QUEST_DONE_ITEM}
                isTargetsGroup
                activeData={activeData}
                onUpdate={(patch) => handleUpdate(QUEST_DONE_ITEM.key, activeData, patch)}
              />
            );
          })()}
        </div>
      </div>
    </div>
  );
}
