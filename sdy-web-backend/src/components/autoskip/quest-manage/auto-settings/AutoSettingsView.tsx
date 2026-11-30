import { AutoSettingsCategories } from "./AutoSettingsCategories";
import React, { useEffect, useRef, useState } from "react";
import type { ClanBotSettings } from "@/lib/autoskip/types";
import type { useClanSettings } from "@/hooks/useClanSettings";
import { SettingsOverviewCard } from "./SettingsOverviewCard";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { publicErrorMessage } from "@/lib/errors";

export type AutoSettingsModel = Omit<ReturnType<typeof useClanSettings>, "saveSettings"> & {
  saveSettings: () => Promise<unknown>;
};
interface AutoSettingsViewProps {
  clanId: string;
  initialSettings: ClanBotSettings | null;
  model: AutoSettingsModel;
  vipCard?: React.ReactNode;
}

type SettingCategory = "auto" | "members" | "notifications" | "commands";

const CATEGORIES: {
  id: SettingCategory;
  label: string;
  icon: string;
  colorClass: string;
}[] = [
  { id: "auto", label: "Tự động", icon: "fa-solid fa-bolt", colorClass: "text-primary" },
  {
    id: "members",
    label: "Thành viên",
    icon: "fa-solid fa-users-gear",
    colorClass: "text-warning",
  },
  {
    id: "notifications",
    label: "Thông báo",
    icon: "fa-solid fa-bell",
    colorClass: "text-accent",
  },
  {
    id: "commands",
    label: "Lệnh chat",
    icon: "fa-solid fa-terminal",
    colorClass: "text-primary",
  },
];

export function AutoSettingsView({
  clanId,
  initialSettings,
  model,
  vipCard,
}: AutoSettingsViewProps) {
  const {
    autoSkip,
    autoFlair,
    allowDebt,
    debtConfig,
    vipPlayers,
    isVipEnabled,
    voteConfig,
    voteQuest,
    openAllQuest,
    shuffleAfterOpen,
    priceConfig,
    topXpReward,
    notificationConfig,
    commandConfig,
    saveSettings,
    isSaving,
  } = model;

  const [viewMode, setViewMode] = useState<"overview" | "edit">("overview");
  const [activeCategory, setActiveCategory] = useState<SettingCategory>("auto");
  const [visibleCategory, setVisibleCategory] = useState<SettingCategory>("auto");
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [saveError, setSaveError] = useState("");
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const categoryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (categoryTimerRef.current) clearTimeout(categoryTimerRef.current);
      if (successTimerRef.current) clearTimeout(successTimerRef.current);
    },
    [],
  );

  const selectCategory = (nextCategory: SettingCategory) => {
    if (nextCategory === activeCategory) return;
    setActiveCategory(nextCategory);
    if (categoryTimerRef.current) clearTimeout(categoryTimerRef.current);
    categoryTimerRef.current = setTimeout(() => setVisibleCategory(nextCategory), 180);
  };

  const handleSaveAll = async () => {
    if (successTimerRef.current) clearTimeout(successTimerRef.current);
    setSavedSuccess(false);
    setSaveError("");
    try {
      await saveSettings();
      setSavedSuccess(true);
      if (successTimerRef.current) clearTimeout(successTimerRef.current);
      successTimerRef.current = setTimeout(() => setSavedSuccess(false), 3000);
    } catch (error) {
      setSaveError(
        error instanceof Error && error.message === "Clan đang được xử lý. Vui lòng thử lại sau."
          ? "Clan đang được xử lý. Cài đặt chưa được lưu; hãy thử lại sau."
          : publicErrorMessage(error, "Chưa lưu được cài đặt. Hãy kiểm tra và thử lại."),
      );
    }
  };

  const activeCategoryIndex = CATEGORIES.findIndex((c) => c.id === activeCategory);

  const currentSettings: ClanBotSettings = {
    clanId,
    userId: initialSettings?.userId || "",
    autoSkip,
    autoFlair,
    allowDebt,
    debtConfig,
    vipConfig: { enabled: isVipEnabled, players: vipPlayers },
    voteConfig,
    voteQuest,
    openAllQuest,
    shuffleAfterOpen,
    priceConfig,
    topXpReward,
    notificationConfig,
    commandConfig,
  };

  return (
    <div className="flex flex-col gap-4 font-sans pb-24 sm:pb-8">
      {/* Switcher chế độ: Xem nhanh vs Chỉnh sửa - Tối ưu Mobile */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3.5">
        <div className="flex items-center gap-2.5 w-full sm:w-auto">
          <Button
            type="button"
            variant={viewMode === "overview" ? "default" : "outline"}
            onClick={() => setViewMode("overview")}
            className="flex-1 sm:flex-initial gap-2 px-4 py-2.5 text-sm sm:text-base font-semibold h-auto"
          >
            <i className="fa-solid fa-eye text-sm sm:text-base" />
            <span>Xem nhanh</span>
          </Button>
          <Button
            type="button"
            variant={viewMode === "edit" ? "default" : "outline"}
            onClick={() => setViewMode("edit")}
            className="flex-1 sm:flex-initial gap-2 px-4 py-2.5 text-sm sm:text-base font-semibold h-auto"
          >
            <i className="fa-solid fa-pen-to-square text-sm sm:text-base" />
            <span>Chỉnh sửa chi tiết</span>
          </Button>
        </div>

        {viewMode === "edit" && (
          <Button
            type="button"
            variant="default"
            onClick={handleSaveAll}
            disabled={isSaving}
            className="gap-2 px-4 py-2.5 text-sm sm:text-base font-semibold h-auto"
          >
            {isSaving ? (
              <>
                <i className="fa-solid fa-circle-notch fa-spin text-sm" />
                <span>Đang lưu...</span>
              </>
            ) : (
              <>
                <i className="fa-solid fa-floppy-disk text-sm sm:text-base" />
                <span>Lưu cài đặt</span>
              </>
            )}
          </Button>
        )}
      </div>

      {savedSuccess && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-md border border-border bg-surface px-4 py-2.5 text-sm font-medium text-success"
        >
          <i className="fa-solid fa-circle-check text-base" />
          <span>Đã lưu cài đặt.</span>
        </div>
      )}

      {saveError && (
        <p role="alert" className="ui-body text-danger">
          {saveError}
        </p>
      )}

      {viewMode === "overview" ? (
        <SettingsOverviewCard
          settings={currentSettings}
          onSwitchToEdit={() => setViewMode("edit")}
        />
      ) : (
        <>
          {/* Category Pills Navigation with Sliding Indicator */}
          <div className="relative grid w-full grid-cols-4 overflow-hidden rounded-xl border border-border bg-surface p-1.5 shadow-md">
            {/* Dynamic Active Background Slider */}
            <div
              aria-hidden="true"
              className="tab-slider pointer-events-none absolute bottom-1.5 left-1.5 top-1.5 rounded-lg bg-primary shadow-sm"
              style={{
                width: `calc((100% - 12px) / ${CATEGORIES.length})`,
                transform: `translateX(${activeCategoryIndex * 100}%)`,
              }}
            />

            {CATEGORIES.map((cat) => {
              const isActive = activeCategory === cat.id;
              return (
                <Button
                  key={cat.id}
                  type="button"
                  variant="ghost"
                  onClick={() => selectCategory(cat.id)}
                  className={cn(
                    "relative z-10 min-w-0 flex-col items-center justify-center gap-1 px-2 py-2 text-center ui-pill font-bold transition-colors duration-200 hover:bg-transparent sm:flex-row sm:gap-2 sm:px-3 sm:py-2.5",
                    isActive ? "text-primary-foreground" : "text-muted hover:text-foreground",
                  )}
                >
                  <i
                    className={cn(
                      cat.icon,
                      "text-xs sm:text-sm shrink-0",
                      isActive ? "text-primary-foreground" : "text-muted",
                    )}
                  />
                  <span className="truncate leading-tight">{cat.label}</span>
                </Button>
              );
            })}
          </div>

          <AutoSettingsCategories
            model={model}
            clanId={clanId}
            visibleCategory={visibleCategory}
            vipCard={vipCard}
          />
        </>
      )}
    </div>
  );
}
