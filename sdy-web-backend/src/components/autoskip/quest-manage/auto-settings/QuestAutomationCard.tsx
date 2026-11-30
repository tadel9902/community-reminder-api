import React from "react";
import { GlassCard } from "../../shared/GlassCard";
import { cn } from "@/lib/utils";

interface QuestAutomationCardProps {
  openAllQuest: boolean;
  onToggleOpenAllQuest: (val: boolean) => void;
  shuffleAfterOpen: boolean;
  onToggleShuffleAfterOpen: (val: boolean) => void;
  isVoteQuestEnabled?: boolean;
}

export function QuestAutomationCard({
  openAllQuest,
  onToggleOpenAllQuest,
  shuffleAfterOpen,
  onToggleShuffleAfterOpen,
  isVoteQuestEnabled = true,
}: QuestAutomationCardProps) {
  return (
    <GlassCard
      className={cn("transition-opacity duration-200", !isVoteQuestEnabled && "opacity-65")}
    >
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <i className="fa-solid fa-lock-open text-primary text-base" />
            <h5 className="ui-heading text-foreground">Mở lần lượt</h5>
            {!isVoteQuestEnabled && (
              <span className="ui-desc font-semibold text-warning">Cần bật Vote Quest</span>
            )}
          </div>
          <p className="mt-1 ui-desc text-muted">
            Mở các Quest đạt vote, nghỉ 5 phút giữa mỗi Quest.
          </p>
          {!isVoteQuestEnabled && (
            <p className="mt-1 ui-desc font-medium text-warning">Bật Vote Quest để sử dụng.</p>
          )}
        </div>

        <label
          className={cn("gradient-switch", !isVoteQuestEnabled && "cursor-not-allowed opacity-50")}
        >
          <input
            type="checkbox"
            checked={isVoteQuestEnabled && openAllQuest}
            disabled={!isVoteQuestEnabled}
            onChange={(e) => {
              if (isVoteQuestEnabled) {
                onToggleOpenAllQuest(e.target.checked);
              }
            }}
          />
          <span className="slider round" />
        </label>
      </div>

      {isVoteQuestEnabled && openAllQuest && (
        <div className="mt-4 pt-4 border-t border-white/10 flex items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <i className="fa-solid fa-shuffle text-cyan-400 text-xs" />
              <span className="ui-subheading text-foreground">Xáo khi hết danh sách</span>
            </div>
            <p className="mt-1 ui-desc text-muted">Tự xáo Quest · 500 Gold/lần.</p>
          </div>

          <label className="gradient-switch">
            <input
              type="checkbox"
              checked={shuffleAfterOpen}
              onChange={(e) => onToggleShuffleAfterOpen(e.target.checked)}
            />
            <span className="slider round" />
          </label>
        </div>
      )}
    </GlassCard>
  );
}
