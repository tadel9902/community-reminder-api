import type React from "react";
import { AutoSkipToggleCard } from "./AutoSkipToggleCard";
import { AutoFlairToggleCard } from "./AutoFlairToggleCard";
import { DebtConfigCard } from "./DebtConfigCard";
import { VipPlayersCard } from "./VipPlayersCard";
import { VoteConfigCard } from "./VoteConfigCard";
import { QuestAutomationCard } from "./QuestAutomationCard";
import { QuestPriceCard } from "./QuestPriceCard";
import { XpPenaltyCard } from "./XpPenaltyCard";
import { NotificationConfigCard } from "./NotificationConfigCard";
import { CommandConfigCard } from "./CommandConfigCard";
import { cn } from "@/lib/utils";

import type { AutoSettingsModel } from "./AutoSettingsView";
export function AutoSettingsCategories({
  model,
  clanId,
  visibleCategory,
  vipCard,
}: {
  model: AutoSettingsModel;
  clanId: string;
  visibleCategory: string;
  vipCard?: React.ReactNode;
}) {
  const {
    autoSkip,
    setAutoSkip,
    autoFlair,
    setAutoFlair,
    allowDebt,
    setAllowDebt,
    debtConfig,
    setDebtConfig,
    vipPlayers,
    setVipPlayers,
    isVipEnabled,
    setIsVipEnabled,
    voteConfig,
    setVoteConfig,
    voteQuest,
    setVoteQuest,
    openAllQuest,
    setOpenAllQuest,
    shuffleAfterOpen,
    setShuffleAfterOpen,
    priceConfig,
    setPriceConfig,
    topXpReward,
    setTopXpReward,
    notificationConfig,
    setNotificationConfig,
    commandConfig,
    setCommandConfig,
  } = model;
  const handleToggleVoteQuest = (val: boolean) => {
    setVoteQuest(val);
    if (!val) {
      setOpenAllQuest(false);
      setShuffleAfterOpen(false);
    }
  };
  return (
    <>
      {/* 1. Cơ Chế Tự Động */}
      <div
        className={cn(
          "grid grid-cols-1 gap-4 transition-opacity duration-200 lg:grid-cols-2",
          visibleCategory === "auto" ? "block animate-in fade-in-50" : "hidden",
        )}
      >
        <AutoSkipToggleCard autoSkip={autoSkip} onToggleAutoSkip={setAutoSkip} />
        <AutoFlairToggleCard autoFlair={autoFlair} onToggleAutoFlair={setAutoFlair} />
        <VoteConfigCard
          voteQuest={voteQuest}
          onToggleVoteQuest={handleToggleVoteQuest}
          voteConfig={voteConfig}
          onChangeVoteConfig={setVoteConfig}
          openAllQuest={openAllQuest}
        />
        <div className="flex flex-col gap-4">
          <QuestAutomationCard
            openAllQuest={openAllQuest}
            onToggleOpenAllQuest={setOpenAllQuest}
            shuffleAfterOpen={shuffleAfterOpen}
            onToggleShuffleAfterOpen={setShuffleAfterOpen}
            isVoteQuestEnabled={voteQuest}
          />
          <QuestPriceCard priceConfig={priceConfig} onChangePriceConfig={setPriceConfig} />
        </div>
      </div>

      {/* 2. Thành Viên & Chỉ Tiêu */}
      <div
        className={cn(
          "grid grid-cols-1 gap-4 transition-opacity duration-200 lg:grid-cols-2",
          visibleCategory === "members" ? "block animate-in fade-in-50" : "hidden",
        )}
      >
        <DebtConfigCard
          allowDebt={allowDebt}
          onToggleAllowDebt={setAllowDebt}
          debtConfig={debtConfig}
          onChangeDebtConfig={setDebtConfig}
        />
        {vipCard ?? (
          <VipPlayersCard
            clanId={clanId}
            isVipEnabled={isVipEnabled}
            onToggleVip={setIsVipEnabled}
            vipPlayers={vipPlayers}
            onChangeVipPlayers={setVipPlayers}
          />
        )}
        <div className="lg:col-span-2">
          <XpPenaltyCard
            priceConfig={priceConfig}
            onChangePriceConfig={setPriceConfig}
            topXpReward={topXpReward}
            onChangeTopXpReward={setTopXpReward}
          />
        </div>
      </div>

      {/* 3. Mẫu Thông Báo */}
      <div
        className={cn(
          "flex flex-col gap-4 transition-opacity duration-200",
          visibleCategory === "notifications" ? "block animate-in fade-in-50" : "hidden",
        )}
      >
        <NotificationConfigCard
          notificationConfig={notificationConfig}
          onChangeNotificationConfig={setNotificationConfig}
        />
      </div>

      {/* 4. Lệnh Chat Bot */}
      <div
        className={cn(
          "flex flex-col gap-4 transition-opacity duration-200",
          visibleCategory === "commands" ? "block animate-in fade-in-50" : "hidden",
        )}
      >
        <CommandConfigCard
          commandConfig={commandConfig}
          onChangeCommandConfig={setCommandConfig}
          autoSkip={autoSkip}
          onEnableAutoSkip={() => setAutoSkip(true)}
        />
      </div>
    </>
  );
}
