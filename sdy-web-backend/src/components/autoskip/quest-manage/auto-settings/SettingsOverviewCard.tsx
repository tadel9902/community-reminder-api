import React from "react";
import type { ClanBotSettings } from "@/lib/autoskip/types";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { DEFAULT_PRICE_CONFIG } from "@/lib/autoskip/types";
import { Layers, Edit3, Zap, Coins, Trophy, Crown, Terminal, Clock } from "lucide-react";
import { cn } from "@/lib/utils";

interface SettingsOverviewCardProps {
  settings: ClanBotSettings | null;
  onSwitchToEdit: () => void;
}

export function SettingsOverviewCard({ settings, onSwitchToEdit }: SettingsOverviewCardProps) {
  if (!settings) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-surface p-8 text-center font-sans">
        <Layers className="h-8 w-8 text-slate-500 mb-2" />
        <p className="text-sm font-medium text-slate-300">Chưa tải được cài đặt của Clan</p>
      </div>
    );
  }

  const isAutoSkip = Boolean(settings.autoSkip);
  const isAutoFlair = Boolean(settings.autoFlair);
  const isOpenAll = Boolean(settings.openAllQuest);
  const isShuffle = Boolean(settings.shuffleAfterOpen);
  const isVoteQuest = Boolean(settings.voteQuest);
  const priceConfig = settings.priceConfig || DEFAULT_PRICE_CONFIG;
  const xpSettings = priceConfig.xpSettings || DEFAULT_PRICE_CONFIG.xpSettings;
  const debtConfig = settings.debtConfig || {
    gold: { enabled: false, max: 0 },
    gem: { enabled: false, max: 0 },
  };
  const vipConfig = settings.vipConfig || { enabled: false, players: [] };
  const commandConfig = settings.commandConfig || {};
  const topXp = settings.topXpReward || { enabled: false, top1: 0, top2: 0, top3: 0 };

  // Phản ánh chính xác theo cài đặt (chỉ true khi enabled === true)
  const activeCommands = [
    { key: "check", label: ".check", active: Boolean(commandConfig.check?.enabled) },
    { key: "warning", label: ".warning", active: Boolean(commandConfig.warning?.enabled) },
    { key: "links", label: ".links", active: Boolean(commandConfig.links?.enabled) },
    { key: "bet", label: ".bet", active: Boolean(commandConfig.bet?.enabled) },
    { key: "openQuest", label: ".openQuest", active: Boolean(commandConfig.openQuest?.enabled) },
  ];
  const activeCommandsCount = activeCommands.filter((c) => c.active).length;

  return (
    <div className="flex flex-col gap-3 sm:gap-4 font-sans pb-24 sm:pb-8">
      {/* Header tóm tắt & Nút chuyển sang form chỉnh sửa - Tối ưu mobile */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3.5 sm:p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-primary border border-border">
            <Layers className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="ui-heading text-white">Tổng quan Cài đặt Bot</h4>
              {/* Xóa label 'Đang Tắt', chỉ hiển thị badge khi đang Bật */}
              {isAutoSkip && <StatusBadge status="active">Đang Bật</StatusBadge>}
            </div>
            <p className="ui-desc text-slate-300 mt-0.5 truncate">
              Tóm tắt các luật và tính năng tự động hiện tại của Clan.
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant="default"
          size="sm"
          onClick={onSwitchToEdit}
          className="gap-1.5 w-full sm:w-auto shrink-0 justify-center ui-pill font-semibold"
        >
          <Edit3 className="h-4 w-4" />
          <span>Chỉnh sửa chi tiết</span>
        </Button>
      </div>

      {/* Grid thẻ thông số trực quan - 1 cột trên mobile, 2 trên tablet, 3 trên desktop */}
      <div className="grid grid-cols-1 gap-3 sm:gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {/* 1. Trạng thái Tự động & Mở Quest */}
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4">
          <div className="flex items-center justify-between border-b border-border pb-2.5">
            <span className="ui-subheading text-foreground flex items-center gap-2">
              <Zap className="h-4 w-4 text-primary" />
              <span>Chế độ Tự động</span>
            </span>
            {/* Xanh khi active, xám khi non-active */}
            <StatusBadge status={isAutoSkip ? "active" : "neutral"}>
              {isAutoSkip ? "Bật" : "Tắt"}
            </StatusBadge>
          </div>

          <div className="flex flex-col gap-2.5 ui-body">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300">Auto Flair (Donate):</span>
              <StatusBadge status={isAutoFlair ? "active" : "neutral"}>
                {isAutoFlair ? "Bật" : "Tắt"}
              </StatusBadge>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300">Vote mở Quest:</span>
              <span
                className={cn(
                  "font-semibold text-right",
                  isVoteQuest ? "text-emerald-400" : "text-slate-400",
                )}
              >
                {isVoteQuest ? "Tự mở khi đủ vote" : "Tắt"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300">Mở lần lượt:</span>
              <span
                className={cn(
                  "font-semibold text-right",
                  isOpenAll ? "text-emerald-400" : "text-slate-400",
                )}
              >
                {isOpenAll ? "Bật (nghỉ 5p/quest)" : "Tắt"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300">Xáo khi hết danh sách:</span>
              <span
                className={cn(
                  "font-semibold text-right",
                  isShuffle ? "text-emerald-400" : "text-slate-400",
                )}
              >
                {isShuffle ? "Bật (500🪙)" : "Tắt"}
              </span>
            </div>
          </div>
        </div>

        {/* 2. Giá Quest & Luật Nợ */}
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4">
          <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
            <span className="ui-subheading text-white flex items-center gap-2">
              <img src="/img/coin.webp" alt="Gold" className="h-4 w-4 object-contain" />
              <span>Giá vé & Cho nợ</span>
            </span>
            {/* Xanh khi thu phí, xám khi miễn phí */}
            <StatusBadge status={priceConfig.enabled ? "active" : "neutral"}>
              {priceConfig.enabled ? "Thu phí" : "Miễn phí"}
            </StatusBadge>
          </div>

          <div className="flex flex-col gap-2.5 ui-body">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300 flex items-center gap-1.5">
                <img src="/img/coin.webp" alt="Gold" className="h-3.5 w-3.5 object-contain" />
                <span>Vé Gold:</span>
              </span>
              <span
                className={cn(
                  "font-semibold text-right",
                  priceConfig.enabled && priceConfig.gold ? "text-amber-300" : "text-slate-400",
                )}
              >
                {priceConfig.enabled && priceConfig.gold
                  ? `${priceConfig.gold.toLocaleString("vi-VN")} 🪙/người`
                  : "0 🪙"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300 flex items-center gap-1.5">
                <img src="/img/gem.webp" alt="Gem" className="h-3.5 w-3.5 object-contain" />
                <span>Vé Gem:</span>
              </span>
              <span
                className={cn(
                  "font-semibold text-right",
                  priceConfig.enabled && priceConfig.gem ? "text-cyan-300" : "text-slate-400",
                )}
              >
                {priceConfig.enabled && priceConfig.gem
                  ? `${priceConfig.gem.toLocaleString("vi-VN")} 💎/người`
                  : "0 💎"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300">Chính sách Nợ:</span>
              <span
                className={cn(
                  "font-semibold text-right truncate max-w-[60%]",
                  settings.allowDebt ? "text-emerald-400" : "text-slate-400",
                )}
              >
                {settings.allowDebt
                  ? `Gold: ${debtConfig.gold.enabled ? debtConfig.gold.max || "Vô hạn" : "Tắt"} · Gem: ${debtConfig.gem.enabled ? debtConfig.gem.max || "Vô hạn" : "Tắt"}`
                  : "Không cho nợ"}
              </span>
            </div>
          </div>
        </div>

        {/* 3. XP Tuần & Thưởng Phạt */}
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4">
          <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
            <span className="ui-subheading text-white flex items-center gap-2">
              <Trophy className="h-4 w-4 text-amber-400" />
              <span>XP & Thưởng Phạt</span>
            </span>
            {/* Xanh khi active, xám khi non-active */}
            <StatusBadge status={xpSettings.enabled || topXp.enabled ? "active" : "neutral"}>
              {xpSettings.enabled || topXp.enabled ? "Bật" : "Tắt"}
            </StatusBadge>
          </div>

          <div className="flex flex-col gap-2.5 ui-body">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300">Chỉ tiêu XP tuần:</span>
              <span
                className={cn(
                  "font-semibold text-right",
                  xpSettings.enabled ? "text-white" : "text-slate-400",
                )}
              >
                {xpSettings.enabled
                  ? `${xpSettings.reqXp.toLocaleString("vi-VN")} XP`
                  : "Không cài"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300">Phạt thiếu XP:</span>
              <span
                className={cn(
                  "font-semibold text-right",
                  xpSettings.enabled ? "text-amber-300" : "text-slate-400",
                )}
              >
                {xpSettings.enabled
                  ? `${xpSettings.goldPenalty}🪙 + ${xpSettings.perXpRate}🪙/XP`
                  : "Không phạt"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300">Thưởng Top XP:</span>
              <span
                className={cn(
                  "font-semibold text-right",
                  topXp.enabled ? "text-emerald-400" : "text-slate-400",
                )}
              >
                {topXp.enabled
                  ? `🥇 ${topXp.top1} · 🥈 ${topXp.top2} · 🥉 ${topXp.top3}🪙`
                  : "Không thưởng"}
              </span>
            </div>
          </div>
        </div>

        {/* 4. Thành viên VIP */}
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4">
          <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
            <span className="ui-subheading text-white flex items-center gap-2">
              <Crown className="h-4 w-4 text-amber-400" />
              <span>Thành viên VIP</span>
            </span>
            {/* Xanh khi active, xám khi non-active */}
            <StatusBadge status={vipConfig.enabled ? "active" : "neutral"}>
              {vipConfig.enabled ? `${vipConfig.players.length} người` : "Tắt"}
            </StatusBadge>
          </div>

          {vipConfig.enabled && vipConfig.players.length > 0 ? (
            <div className="flex flex-wrap gap-2 max-h-28 overflow-y-auto pr-1">
              {vipConfig.players.map((vip) => (
                <span
                  key={vip.name}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/10 px-2.5 py-1 ui-body text-slate-200"
                >
                  <span className="font-semibold">{vip.name}</span>
                  <span className="ui-desc text-slate-400">
                    {vip.type === "gold" ? "(🪙)" : vip.type === "gem" ? "(💎)" : "(🪙💎)"}
                  </span>
                </span>
              ))}
            </div>
          ) : (
            <p className="ui-body text-slate-400 py-1">
              {vipConfig.enabled ? "Chưa thêm thành viên VIP nào." : "Tính năng VIP đang tắt."}
            </p>
          )}
        </div>

        {/* 5. Lệnh Chat trong Game - Phản ánh chuẩn cài đặt thực tế */}
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4">
          <div className="flex items-center justify-between border-b border-border pb-2.5">
            <span className="ui-subheading text-foreground flex items-center gap-2">
              <Terminal className="h-4 w-4 text-primary" />
              <span>Lệnh Chat Clan</span>
            </span>
            {/* Xanh khi có lệnh active, xám khi 0 lệnh */}
            <StatusBadge status={activeCommandsCount > 0 ? "active" : "neutral"}>
              {activeCommandsCount}/5 lệnh
            </StatusBadge>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            {activeCommands.map((cmd) => (
              <span
                key={cmd.key}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 ui-pill font-semibold transition-colors",
                  cmd.active
                    ? "border-emerald-500/40 text-white"
                    : "border-white/10 text-slate-400",
                )}
              >
                {/* Xanh khi active, xám khi non-active */}
                <span
                  className={cn(
                    "h-2 w-2 rounded-full shrink-0",
                    cmd.active ? "bg-emerald-400" : "bg-slate-500",
                  )}
                />
                <span>{cmd.label}</span>
              </span>
            ))}
          </div>
        </div>

        {/* 6. Lịch mở & Giờ Vote */}
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4">
          <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
            <span className="ui-subheading text-white flex items-center gap-2">
              <Clock className="h-4 w-4 text-cyan-400" />
              <span>Lịch Vote & Đặt giờ</span>
            </span>
            {/* Xanh khi active, xám khi non-active */}
            <StatusBadge status={isVoteQuest ? "active" : "neutral"}>
              {isVoteQuest ? "Bật" : "Tắt"}
            </StatusBadge>
          </div>

          <div className="flex flex-col gap-2.5 ui-body">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300">Thời gian vote:</span>
              <span className="font-semibold text-white text-right truncate max-w-[60%]">
                {settings.voteConfig?.scheduledDate
                  ? new Date(settings.voteConfig.scheduledDate).toLocaleString("vi-VN")
                  : `${settings.voteConfig?.time?.day || 0}d ${settings.voteConfig?.time?.hour || 0}h ${settings.voteConfig?.time?.minute || 0}m`}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300">Tối thiểu Gold:</span>
              <span className="font-semibold text-amber-300 text-right">
                {settings.voteConfig?.minGold || 0} vote
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300">Tối thiểu Gem:</span>
              <span className="font-semibold text-cyan-300 text-right">
                {settings.voteConfig?.minGem || 0} vote
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
