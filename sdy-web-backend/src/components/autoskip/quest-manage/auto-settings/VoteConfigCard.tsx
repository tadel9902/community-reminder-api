import React, { useState, useEffect } from "react";
import type { VoteConfig } from "@/lib/autoskip/types";
import { GlassCard } from "../../shared/GlassCard";
import { Button } from "@/components/ui/button";
import { DateTimePickerModal } from "../../shared/DateTimePickerModal";
import { cn } from "@/lib/utils";

interface VoteConfigCardProps {
  voteQuest: boolean;
  onToggleVoteQuest: (val: boolean) => void;
  voteConfig: VoteConfig;
  onChangeVoteConfig: (newConfig: VoteConfig) => void;
  openAllQuest?: boolean;
}

export function VoteConfigCard({
  voteQuest,
  onToggleVoteQuest,
  voteConfig,
  onChangeVoteConfig,
  openAllQuest = false,
}: VoteConfigCardProps) {
  const [now, setNow] = useState(() => new Date());
  const [isPickerOpen, setIsPickerOpen] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const d = Math.max(0, Number(voteConfig.time?.day) || 0);
  const h = Math.max(0, Number(voteConfig.time?.hour) || 0);
  const m = Math.max(0, Number(voteConfig.time?.minute) || 0);
  const totalMinutes = d * 1440 + h * 60 + m;
  const isZero = totalMinutes === 0;

  // Mốc lịch đã lưu (nếu có)
  const scheduledDateObj = React.useMemo(() => {
    return voteConfig.scheduledDate ? new Date(voteConfig.scheduledDate) : null;
  }, [voteConfig.scheduledDate]);
  const hasValidScheduled = scheduledDateObj !== null && !isNaN(scheduledDateObj.getTime());
  const isScheduledPast = Boolean(
    hasValidScheduled && scheduledDateObj && scheduledDateObj.getTime() <= Date.now(),
  );

  // Kiểu đặt giờ: ưu tiên giá trị đã lưu, nếu chưa có thì suy ra từ dữ liệu hiện tại
  const timeMode: "duration" | "calendar" =
    voteConfig.timeMode ?? (hasValidScheduled && !isScheduledPast ? "calendar" : "duration");

  const setTimeMode = (mode: "duration" | "calendar") => {
    onChangeVoteConfig({ ...voteConfig, timeMode: mode });
  };

  // Mốc thời gian đích hiển thị theo đúng kiểu đang chọn
  const targetDate =
    timeMode === "calendar" && hasValidScheduled && scheduledDateObj
      ? scheduledDateObj
      : new Date(now.getTime() + totalMinutes * 60 * 1000);

  const hasTarget = timeMode === "calendar" ? hasValidScheduled : !isZero;

  const pad = (n: number) => String(n).padStart(2, "0");
  const timeStr = `${pad(targetDate.getHours())}:${pad(targetDate.getMinutes())}:${pad(targetDate.getSeconds())}`;
  const dateStr = `${pad(targetDate.getDate())}/${pad(targetDate.getMonth() + 1)}/${targetDate.getFullYear()}`;

  const pickerInitialDate = React.useMemo(() => {
    if (hasValidScheduled && scheduledDateObj && scheduledDateObj.getTime() > Date.now()) {
      return scheduledDateObj;
    }
    if (!isZero && totalMinutes > 0) {
      return new Date(Date.now() + totalMinutes * 60 * 1000);
    }
    return new Date(Date.now() + 60 * 60 * 1000);
  }, [hasValidScheduled, scheduledDateObj, isZero, totalMinutes]);

  const handleTimeChange = (field: "day" | "hour" | "minute", rawVal: number) => {
    let newD = field === "day" ? rawVal : d;
    let newH = field === "hour" ? rawVal : h;
    let newM = field === "minute" ? rawVal : m;

    // Logic quy đổi như bản cũ: m >= 60 -> tăng h, h >= 24 -> tăng d
    if (newM >= 60) {
      newH += Math.floor(newM / 60);
      newM = newM % 60;
    }
    if (newH >= 24) {
      newD += Math.floor(newH / 24);
      newH = newH % 24;
    }

    onChangeVoteConfig({
      ...voteConfig,
      timeMode: "duration",
      time: {
        day: newD,
        hour: newH,
        minute: newM,
      },
    });
  };

  const handleCalendarPicked = (pickedDate: Date) => {
    onChangeVoteConfig({
      ...voteConfig,
      timeMode: "calendar",
      scheduledDate: pickedDate.toISOString(),
    });
  };

  const handleResetTimer = () => {
    onChangeVoteConfig({
      ...voteConfig,
      timeMode: "duration",
      scheduledDate: null,
      time: {
        day: 0,
        hour: 0,
        minute: 0,
      },
    });
  };

  return (
    <GlassCard className="lg:row-span-2">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <i className="fa-solid fa-check-to-slot text-primary text-base" />
            <h5 className="ui-heading text-foreground">Vote Quest</h5>
          </div>
          <p className="mt-1 ui-desc text-muted">Mở Quest đủ vote khi hết thời gian.</p>
        </div>

        <label className="gradient-switch">
          <input
            type="checkbox"
            checked={voteQuest}
            onChange={(e) => onToggleVoteQuest(e.target.checked)}
          />
          <span className="slider round" />
        </label>
      </div>

      {voteQuest && (
        <div className="mt-4 flex flex-col gap-3 border-t border-white/10 pt-4">
          {/* Thời gian Vote */}
          <div className="flex flex-col gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <i className="fa-solid fa-stopwatch text-emerald-400 text-sm" />
                <span className="ui-subheading text-foreground">Thời gian vote</span>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 ui-body">
                  <span className="text-emerald-400 font-medium">Dự kiến:</span>
                  {!hasTarget ? (
                    <>
                      <span className="text-muted">--:--:-- - --/--</span>
                      <span className="ui-desc font-normal text-muted">Chưa đặt</span>
                    </>
                  ) : (
                    <>
                      <span className="font-semibold text-emerald-400">{timeStr}</span>
                      <span className="text-success/70">-</span>
                      <span className="font-semibold text-success">{dateStr}</span>
                      {timeMode === "calendar" ? (
                        <span
                          className={cn(
                            "ui-desc font-semibold italic",
                            isScheduledPast ? "text-danger" : "text-primary",
                          )}
                        >
                          {isScheduledPast ? "Mốc đã qua" : "Một lần"}
                        </span>
                      ) : (
                        <span className="ui-desc text-primary font-semibold italic">Một lần</span>
                      )}
                    </>
                  )}
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleResetTimer}
                  title="Đặt lại mốc thời gian"
                  className="h-8 px-2.5 text-xs gap-1"
                >
                  <i className="fa-solid fa-rotate-right" />
                  <span>Đặt lại</span>
                </Button>
              </div>
            </div>

            <p className="ui-desc leading-relaxed text-muted">
              {openAllQuest
                ? "Đếm một lần · nghỉ 5 phút rồi mở Quest kế tiếp."
                : "Đếm một lần · xong Quest sẽ chờ mốc mới."}
            </p>

            {/* Lựa chọn 1 trong 2: Khoảng thời gian hoặc Lịch & Giờ */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 pb-1">
              <span className="ui-label text-muted">Kiểu hẹn giờ</span>
              <div className="flex items-center gap-1.5 p-1 rounded-lg border border-border bg-surface-2 self-start">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setTimeMode("duration")}
                  className={cn(
                    "flex items-center gap-1.5 px-3 py-1.5 rounded-md ui-pill font-semibold transition-all",
                    timeMode === "duration"
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted hover:text-foreground",
                  )}
                >
                  <i className="fa-solid fa-stopwatch text-xs" />
                  <span>Khoảng thời gian</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setTimeMode("calendar");
                    setIsPickerOpen(true);
                  }}
                  className={cn(
                    "flex items-center gap-1.5 px-3 py-1.5 rounded-md ui-pill font-semibold transition-all",
                    timeMode === "calendar"
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted hover:text-foreground",
                  )}
                >
                  <i className="fa-regular fa-calendar-days text-xs" />
                  <span>Lịch & giờ</span>
                </Button>
              </div>
            </div>

            {/* Option 1: Nhập ngày / giờ / phút */}
            {timeMode === "duration" ? (
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="ui-label text-muted mb-1 block">Ngày</label>
                  <div className="relative">
                    <input
                      type="number"
                      min="0"
                      value={voteConfig.time?.day ?? 0}
                      onChange={(e) =>
                        handleTimeChange("day", Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-full rounded-lg border border-border bg-surface-2 py-2 pl-3 pr-8 ui-input text-foreground outline-none focus:border-accent"
                    />
                    <span className="absolute right-3 top-2.5 ui-desc text-muted">d</span>
                  </div>
                </div>
                <div>
                  <label className="ui-label text-muted mb-1 block">Giờ</label>
                  <div className="relative">
                    <input
                      type="number"
                      min="0"
                      value={voteConfig.time?.hour ?? 0}
                      onChange={(e) =>
                        handleTimeChange("hour", Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-full rounded-lg border border-border bg-surface-2 py-2 pl-3 pr-8 ui-input text-foreground outline-none focus:border-accent"
                    />
                    <span className="absolute right-3 top-2.5 ui-desc text-muted">h</span>
                  </div>
                </div>
                <div>
                  <label className="ui-label text-muted mb-1 block">Phút</label>
                  <div className="relative">
                    <input
                      type="number"
                      min="0"
                      value={voteConfig.time?.minute ?? 0}
                      onChange={(e) =>
                        handleTimeChange("minute", Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-full rounded-lg border border-border bg-surface-2 py-2 pl-3 pr-8 ui-input text-foreground outline-none focus:border-accent"
                    />
                    <span className="absolute right-3 top-2.5 ui-desc text-muted">m</span>
                  </div>
                </div>
              </div>
            ) : (
              /* Option 2: Chọn lịch & mốc giờ */
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-border bg-surface-2">
                <div className="flex items-center gap-3">
                  <i className="fa-regular fa-calendar-days text-emerald-400 text-lg" />
                  <div>
                    <div className="ui-label text-muted">Mốc đã chọn</div>
                    <div
                      className={cn(
                        "ui-body font-semibold",
                        isScheduledPast ? "text-rose-400" : "text-emerald-400",
                      )}
                    >
                      {hasValidScheduled ? `${timeStr} - ${dateStr}` : "Chưa chọn mốc lịch"}
                    </div>
                    <div className="mt-0.5 ui-desc text-slate-400">Chạy một lần.</div>
                  </div>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsPickerOpen(true)}
                  className="shrink-0 ui-pill"
                >
                  <i className="fa-regular fa-calendar-days text-xs mr-1.5" />
                  {hasValidScheduled ? "Đổi giờ" : "Chọn giờ"}
                </Button>
              </div>
            )}
          </div>

          {/* Ngưỡng Vàng/Gem Tối Thiểu */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="ui-label font-semibold text-amber-400 flex items-center gap-1.5 mb-2">
                <img src="/img/coin.webp" alt="Gold" className="h-3.5 w-3.5 object-contain" />
                <span>Vote Gold tối thiểu</span>
              </label>
              <input
                type="number"
                min="0"
                value={voteConfig.minGold ?? 0}
                onChange={(e) =>
                  onChangeVoteConfig({ ...voteConfig, minGold: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 ui-input text-white outline-none focus:border-amber-500"
              />
            </div>
            <div>
              <label className="ui-label font-semibold text-cyan-400 flex items-center gap-1.5 mb-2">
                <img src="/img/gem.webp" alt="Gem" className="h-3.5 w-3.5 object-contain" />
                <span>Vote Gem tối thiểu</span>
              </label>
              <input
                type="number"
                min="0"
                value={voteConfig.minGem ?? 0}
                onChange={(e) =>
                  onChangeVoteConfig({ ...voteConfig, minGem: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 ui-input text-white outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          {/* Tự xáo khi fail */}
          <div className="flex items-center justify-between gap-4 pt-3 border-t border-white/10">
            <div>
              <div className="flex items-center gap-2">
                <i className="fa-solid fa-shuffle text-cyan-400 text-xs" />
                <span className="ui-subheading text-white">Xáo khi thiếu vote</span>
              </div>
              <p className="mt-0.5 ui-desc text-muted">Hết giờ nhưng chưa đủ vote.</p>
            </div>
            <label className="gradient-switch">
              <input
                type="checkbox"
                checked={voteConfig.shuffleOnFail}
                onChange={(e) =>
                  onChangeVoteConfig({ ...voteConfig, shuffleOnFail: e.target.checked })
                }
              />
              <span className="slider round" />
            </label>
          </div>
        </div>
      )}

      <DateTimePickerModal
        isOpen={isPickerOpen}
        onClose={() => setIsPickerOpen(false)}
        initialDate={pickerInitialDate}
        onConfirm={handleCalendarPicked}
        title="Chọn Lịch & Giờ Vote Quest"
      />
    </GlassCard>
  );
}
