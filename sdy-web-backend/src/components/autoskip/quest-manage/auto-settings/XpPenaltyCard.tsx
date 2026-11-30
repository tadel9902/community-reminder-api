import React from "react";
import type { PriceXpConfig, TopXpRewardConfig } from "@/lib/autoskip/types";
import { GlassCard } from "../../shared/GlassCard";

interface XpPenaltyCardProps {
  priceConfig: PriceXpConfig;
  onChangePriceConfig: (newConfig: PriceXpConfig) => void;
  topXpReward: TopXpRewardConfig;
  onChangeTopXpReward: (newReward: TopXpRewardConfig) => void;
}

export function XpPenaltyCard({
  priceConfig,
  onChangePriceConfig,
  topXpReward,
  onChangeTopXpReward,
}: XpPenaltyCardProps) {
  const xp = priceConfig?.xpSettings ?? {
    enabled: false,
    reqXp: 0,
    goldPenalty: 0,
    perXpRate: 0,
    maxPenalty: 0,
  };

  return (
    <GlassCard>
      <div className="mb-4">
        <div className="flex items-center gap-2">
          <i className="fa-solid fa-trophy text-amber-400 text-lg" />
          <h5 className="ui-heading text-foreground">XP & thưởng phạt</h5>
        </div>
        <p className="mt-1 ui-desc text-muted">Chỉ tiêu tuần, mức phạt và thưởng Top.</p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {/* Nhóm Cấu hình Phạt XP */}
        <div className="rounded-xl border border-border bg-surface-2 p-4 flex flex-col gap-3">
          <div
            className={
              xp.enabled
                ? "flex items-center justify-between border-b border-border pb-2"
                : "flex items-center justify-between"
            }
          >
            <span className="ui-subheading text-foreground flex items-center gap-1.5">
              <i className="fa-solid fa-gavel text-xs text-primary" /> Phạt thiếu XP
            </span>
            <label className="gradient-switch">
              <input
                type="checkbox"
                checked={xp.enabled}
                onChange={(e) =>
                  onChangePriceConfig({
                    ...priceConfig,
                    xpSettings: { ...xp, enabled: e.target.checked },
                  })
                }
              />
              <span className="slider round" />
            </label>
          </div>

          {xp.enabled && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 ui-body">
              <div>
                <label className="ui-label text-slate-300 block mb-1">XP yêu cầu / tuần</label>
                <input
                  type="number"
                  min={0}
                  value={xp.reqXp}
                  onChange={(e) =>
                    onChangePriceConfig({
                      ...priceConfig,
                      xpSettings: { ...xp, reqXp: Number(e.target.value) || 0 },
                    })
                  }
                  className="w-full rounded-lg border border-white/20 bg-black/40 px-2.5 py-1.5 font-mono ui-input text-white outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="ui-label text-slate-300 flex items-center gap-1 mb-1">
                  <img src="/img/coin.webp" alt="Gold" className="h-3 w-3 object-contain" />
                  <span>Phạt cơ bản (Gold)</span>
                </label>
                <input
                  type="number"
                  min={0}
                  value={xp.goldPenalty}
                  onChange={(e) =>
                    onChangePriceConfig({
                      ...priceConfig,
                      xpSettings: { ...xp, goldPenalty: Number(e.target.value) || 0 },
                    })
                  }
                  className="w-full rounded-lg border border-white/20 bg-black/40 px-2.5 py-1.5 font-mono ui-input text-white outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="ui-label text-slate-300 block mb-1">Phạt / 1 XP thiếu</label>
                <input
                  type="number"
                  min={0}
                  value={xp.perXpRate}
                  onChange={(e) =>
                    onChangePriceConfig({
                      ...priceConfig,
                      xpSettings: { ...xp, perXpRate: Number(e.target.value) || 0 },
                    })
                  }
                  className="w-full rounded-lg border border-white/20 bg-black/40 px-2.5 py-1.5 font-mono ui-input text-white outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="ui-label text-slate-300 block mb-1">Mức phạt tối đa</label>
                <input
                  type="number"
                  min={0}
                  value={xp.maxPenalty}
                  onChange={(e) =>
                    onChangePriceConfig({
                      ...priceConfig,
                      xpSettings: { ...xp, maxPenalty: Number(e.target.value) || 0 },
                    })
                  }
                  className="w-full rounded-lg border border-white/20 bg-black/40 px-2.5 py-1.5 font-mono ui-input text-white outline-none focus:border-amber-400"
                />
              </div>
            </div>
          )}
        </div>

        {/* Nhóm Cấu hình Thưởng Top XP */}
        <div className="rounded-xl border border-white/10 bg-white/5 p-4 flex flex-col gap-3">
          <div
            className={
              topXpReward.enabled
                ? "flex items-center justify-between border-b border-white/10 pb-2"
                : "flex items-center justify-between"
            }
          >
            <span className="ui-subheading text-slate-200 flex items-center gap-1.5">
              <i className="fa-solid fa-medal text-xs text-amber-400" /> Thưởng Top XP
            </span>
            <label className="gradient-switch">
              <input
                type="checkbox"
                checked={topXpReward.enabled}
                onChange={(e) =>
                  onChangeTopXpReward({
                    ...topXpReward,
                    enabled: e.target.checked,
                  })
                }
              />
              <span className="slider round" />
            </label>
          </div>

          {topXpReward.enabled && (
            <div className="grid grid-cols-3 gap-2 ui-body">
              <div>
                <label className="ui-label text-slate-300 font-semibold block mb-1">🥇 Top 1</label>
                <input
                  type="number"
                  min={0}
                  value={topXpReward.top1}
                  onChange={(e) =>
                    onChangeTopXpReward({
                      ...topXpReward,
                      top1: Number(e.target.value) || 0,
                    })
                  }
                  className="w-full rounded-lg border border-white/20 bg-black/40 px-2.5 py-1.5 font-mono ui-input text-white outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="ui-label text-slate-300 font-semibold block mb-1">🥈 Top 2</label>
                <input
                  type="number"
                  min={0}
                  value={topXpReward.top2}
                  onChange={(e) =>
                    onChangeTopXpReward({
                      ...topXpReward,
                      top2: Number(e.target.value) || 0,
                    })
                  }
                  className="w-full rounded-lg border border-white/20 bg-black/40 px-2.5 py-1.5 font-mono ui-input text-white outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="ui-label text-slate-300 font-semibold block mb-1">🥉 Top 3</label>
                <input
                  type="number"
                  min={0}
                  value={topXpReward.top3}
                  onChange={(e) =>
                    onChangeTopXpReward({
                      ...topXpReward,
                      top3: Number(e.target.value) || 0,
                    })
                  }
                  className="w-full rounded-lg border border-white/20 bg-black/40 px-2.5 py-1.5 font-mono ui-input text-white outline-none focus:border-amber-400"
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </GlassCard>
  );
}
