import React from "react";
import { GlassCard } from "../../shared/GlassCard";

interface AutoFlairToggleCardProps {
  autoFlair: boolean;
  onToggleAutoFlair: (val: boolean) => void;
}

export function AutoFlairToggleCard({ autoFlair, onToggleAutoFlair }: AutoFlairToggleCardProps) {
  return (
    <GlassCard>
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <i className="fa-solid fa-id-card text-primary text-base" />
            <h5 className="ui-heading text-foreground">Tự động cập nhật Flair</h5>
          </div>
          <p className="mt-1 ui-desc text-muted">
            Tự động cộng Vàng/Gem vào Flair khi donate (hỗ trợ ghi tên để donate hộ).
          </p>
        </div>

        <label className="gradient-switch">
          <input
            type="checkbox"
            checked={autoFlair}
            onChange={(e) => onToggleAutoFlair(e.target.checked)}
          />
          <span className="slider round" />
        </label>
      </div>
    </GlassCard>
  );
}
