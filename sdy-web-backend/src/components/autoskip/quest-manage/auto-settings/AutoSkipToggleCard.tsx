import React from "react";
import { GlassCard } from "../../shared/GlassCard";

interface AutoSkipToggleCardProps {
  autoSkip: boolean;
  onToggleAutoSkip: (val: boolean) => void;
}

export function AutoSkipToggleCard({ autoSkip, onToggleAutoSkip }: AutoSkipToggleCardProps) {
  return (
    <GlassCard>
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <i className="fa-solid fa-forward text-accent text-base" />
            <h5 className="ui-heading text-foreground">Tự động Skip</h5>
          </div>
          <p className="mt-1 ui-desc text-muted">Bỏ qua thời gian chờ khi hoàn thành Tier.</p>
        </div>

        <label className="gradient-switch">
          <input
            type="checkbox"
            checked={autoSkip}
            onChange={(e) => onToggleAutoSkip(e.target.checked)}
          />
          <span className="slider round" />
        </label>
      </div>
    </GlassCard>
  );
}
