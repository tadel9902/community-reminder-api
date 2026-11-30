import type { ClanCommandConfig } from "@/lib/autoskip/types";

interface CommandExtraTogglesProps {
  commandConfig: ClanCommandConfig;
  onChangeCommandConfig: (newConfig: ClanCommandConfig) => void;
}

/**
 * Công tắc cho các lệnh phụ: .bet, .open quest.
 * Lệnh .bet mặc định tắt vì có trừ vàng thật của thành viên.
 */
export function CommandExtraToggles({
  commandConfig,
  onChangeCommandConfig,
}: CommandExtraTogglesProps) {
  const bet = commandConfig.bet || { enabled: false, maxAmount: 0 };
  const openQuest = commandConfig.openQuest || { enabled: false };

  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <div className="rounded-xl border border-border bg-surface-2 px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="ui-subheading font-bold text-foreground">.bet</span>
          <label className="gradient-switch scale-90 origin-right">
            <input
              type="checkbox"
              checked={bet.enabled}
              onChange={(e) =>
                onChangeCommandConfig({
                  ...commandConfig,
                  bet: { ...bet, enabled: e.target.checked },
                })
              }
            />
            <span className="slider round" />
          </label>
        </div>
        <p className="mt-1 ui-desc leading-relaxed text-muted">Cược vàng thật, có ghi lịch sử.</p>
        {bet.enabled && (
          <label className="mt-2 flex items-center gap-2 ui-label text-muted-2">
            Tối đa
            <input
              type="number"
              min={0}
              value={bet.maxAmount || 0}
              onChange={(e) =>
                onChangeCommandConfig({
                  ...commandConfig,
                  bet: { ...bet, maxAmount: Math.max(0, Number(e.target.value) || 0) },
                })
              }
              className="w-24 rounded-md border border-border bg-surface-3 px-2 py-1 ui-input text-foreground outline-none focus:border-border-strong"
            />
            🪙
          </label>
        )}
      </div>

      <div className="rounded-xl border border-border bg-surface-2 px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="ui-subheading font-bold text-foreground">.open quest</span>
          <label className="gradient-switch scale-90 origin-right">
            <input
              type="checkbox"
              checked={openQuest.enabled}
              onChange={(e) =>
                onChangeCommandConfig({
                  ...commandConfig,
                  openQuest: { enabled: e.target.checked },
                })
              }
            />
            <span className="slider round" />
          </label>
        </div>
        <p className="mt-1 ui-desc leading-relaxed text-muted">
          Trưởng/phó Clan mở Quest bằng chat.
        </p>
      </div>
    </div>
  );
}
