import type { PriceXpConfig } from "@/lib/autoskip/types";
import { GlassCard } from "../../shared/GlassCard";

interface QuestPriceCardProps {
  priceConfig: PriceXpConfig;
  onChangePriceConfig: (newConfig: PriceXpConfig) => void;
}

export function QuestPriceCard({ priceConfig, onChangePriceConfig }: QuestPriceCardProps) {
  return (
    <GlassCard>
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1">
              <img src="/img/coin.webp" alt="Gold" className="h-4 w-4 object-contain" />
              <img src="/img/gem.webp" alt="Gem" className="h-4 w-4 object-contain" />
            </div>
            <h5 className="ui-heading text-foreground">Giá Quest</h5>
          </div>
          <p className="mt-1 ui-desc text-muted">Phí mỗi người · Leader được miễn.</p>
        </div>

        <label className="gradient-switch">
          <input
            type="checkbox"
            checked={priceConfig.enabled}
            onChange={(e) => onChangePriceConfig({ ...priceConfig, enabled: e.target.checked })}
          />
          <span className="slider round" />
        </label>
      </div>

      {priceConfig.enabled && (
        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/10 pt-4">
          <div>
            <label className="ui-label font-semibold text-amber-400 flex items-center gap-1.5 mb-2">
              <img src="/img/coin.webp" alt="Gold" className="h-3.5 w-3.5 object-contain" />
              <span>Gold / người</span>
            </label>
            <input
              type="number"
              min={0}
              value={priceConfig.gold ?? 0}
              onChange={(e) =>
                onChangePriceConfig({ ...priceConfig, gold: Number(e.target.value) || 0 })
              }
              className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 ui-input font-mono text-white outline-none focus:border-amber-500"
            />
          </div>

          <div>
            <label className="ui-label font-semibold text-cyan-400 flex items-center gap-1.5 mb-2">
              <img src="/img/gem.webp" alt="Gem" className="h-3.5 w-3.5 object-contain" />
              <span>Gem / người</span>
            </label>
            <input
              type="number"
              min={0}
              value={priceConfig.gem ?? 0}
              onChange={(e) =>
                onChangePriceConfig({ ...priceConfig, gem: Number(e.target.value) || 0 })
              }
              className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 ui-input font-mono text-white outline-none focus:border-cyan-500"
            />
          </div>
        </div>
      )}
    </GlassCard>
  );
}
