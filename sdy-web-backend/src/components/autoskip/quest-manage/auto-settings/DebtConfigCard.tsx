import React from "react";
import type { DebtCurrencyConfig } from "@/lib/autoskip/types";
import { Checkbox } from "@/components/ui/checkbox";
import { GlassCard } from "../../shared/GlassCard";

interface DebtConfigCardProps {
  allowDebt: boolean;
  onToggleAllowDebt: (val: boolean) => void;
  debtConfig: {
    gold: DebtCurrencyConfig;
    gem: DebtCurrencyConfig;
  };
  onChangeDebtConfig: (newConf: { gold: DebtCurrencyConfig; gem: DebtCurrencyConfig }) => void;
}

export function DebtConfigCard({
  allowDebt,
  onToggleAllowDebt,
  debtConfig,
  onChangeDebtConfig,
}: DebtConfigCardProps) {
  return (
    <GlassCard>
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1">
              <img src="/img/coin.webp" alt="Gold" className="h-4 w-4 object-contain" />
              <img src="/img/gem.webp" alt="Gem" className="h-4 w-4 object-contain" />
            </div>
            <h5 className="ui-heading text-foreground">Cho phép nợ</h5>
          </div>
          <p className="mt-1 ui-desc text-muted">Cho tham gia khi thiếu Gold hoặc Gem.</p>
        </div>

        <label className="gradient-switch">
          <input
            type="checkbox"
            checked={allowDebt}
            onChange={(e) => onToggleAllowDebt(e.target.checked)}
          />
          <span className="slider round" />
        </label>
      </div>

      {allowDebt && (
        <div className="grid grid-cols-1 gap-4 mt-4 pt-4 border-t border-white/10 sm:grid-cols-2">
          {/* Cấu hình Nợ Gold */}
          <div className="rounded-xl border border-white/10 bg-white/5 p-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="ui-subheading text-slate-200 flex items-center gap-1.5">
                <img src="/img/coin.webp" alt="Gold" className="h-3.5 w-3.5 object-contain" />
                <span>Nợ Gold</span>
              </span>
              <Checkbox
                checked={debtConfig.gold.enabled}
                onCheckedChange={(checked) =>
                  onChangeDebtConfig({
                    ...debtConfig,
                    gold: { ...debtConfig.gold, enabled: !!checked },
                  })
                }
              />
            </div>
            {debtConfig.gold.enabled && (
              <div>
                <label className="ui-label text-slate-300 block mb-1">
                  Hạn mức · 0 là không giới hạn
                </label>
                <input
                  type="number"
                  min={0}
                  value={debtConfig.gold.max}
                  onChange={(e) =>
                    onChangeDebtConfig({
                      ...debtConfig,
                      gold: { ...debtConfig.gold, max: Number(e.target.value) || 0 },
                    })
                  }
                  className="w-full rounded-lg border border-white/20 bg-black/40 px-3 py-1.5 font-mono ui-input text-white outline-none focus:border-amber-400"
                />
              </div>
            )}
          </div>

          {/* Cấu hình Nợ Gem */}
          <div className="rounded-xl border border-white/10 bg-white/5 p-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="ui-subheading text-slate-200 flex items-center gap-1.5">
                <img src="/img/gem.webp" alt="Gem" className="h-3.5 w-3.5 object-contain" />
                <span>Nợ Gem</span>
              </span>
              <Checkbox
                checked={debtConfig.gem.enabled}
                onCheckedChange={(checked) =>
                  onChangeDebtConfig({
                    ...debtConfig,
                    gem: { ...debtConfig.gem, enabled: !!checked },
                  })
                }
              />
            </div>
            {debtConfig.gem.enabled && (
              <div>
                <label className="ui-label text-slate-300 block mb-1">
                  Hạn mức · 0 là không giới hạn
                </label>
                <input
                  type="number"
                  min={0}
                  value={debtConfig.gem.max}
                  onChange={(e) =>
                    onChangeDebtConfig({
                      ...debtConfig,
                      gem: { ...debtConfig.gem, max: Number(e.target.value) || 0 },
                    })
                  }
                  className="w-full rounded-lg border border-white/20 bg-black/40 px-3 py-1.5 font-mono ui-input text-white outline-none focus:border-cyan-400"
                />
              </div>
            )}
          </div>
        </div>
      )}
    </GlassCard>
  );
}
