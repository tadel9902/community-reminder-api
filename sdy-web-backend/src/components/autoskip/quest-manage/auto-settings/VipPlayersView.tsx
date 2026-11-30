import React, { useEffect, useState } from "react";
import type { VipPlayerItem } from "@/lib/autoskip/types";
import { GlassCard } from "../../shared/GlassCard";
import { Button } from "@/components/ui/button";
import { MemberNameInput } from "../../shared/MemberNameInput";
import type { useClanMembers } from "@/hooks/useClanMembers";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export interface VipPlayersViewProps {
  members: Pick<
    ReturnType<typeof useClanMembers>,
    "searchMembers" | "resolveMember" | "hasMembers" | "isLoadingMembers"
  >;
  isVipEnabled: boolean;
  onToggleVip: (val: boolean) => void;
  vipPlayers: VipPlayerItem[];
  onChangeVipPlayers: (players: VipPlayerItem[]) => void;
}

export function VipPlayersView({
  members,
  isVipEnabled,
  onToggleVip,
  vipPlayers,
  onChangeVipPlayers,
}: VipPlayersViewProps) {
  const [nameInput, setNameInput] = useState("");
  const [selectedMember, setSelectedMember] = useState<{ id: string; name: string } | null>(null);
  const [typeInput, setTypeInput] = useState<"gold" | "gem" | "both">("both");
  const { searchMembers, resolveMember, hasMembers, isLoadingMembers } = members;

  // Điền ID người chơi còn thiếu khi danh sách thành viên Clan đã có
  useEffect(() => {
    if (!hasMembers) return;
    let changed = false;
    const next = vipPlayers.map((p) => {
      if (p.playerId) return p;
      const member = resolveMember(p.name);
      if (!member) return p;
      changed = true;
      return { ...p, playerId: member.id, name: member.name };
    });
    if (changed) onChangeVipPlayers(next);
  }, [hasMembers, resolveMember, vipPlayers, onChangeVipPlayers]);

  const addVip = (player: { playerId: string | null; name: string }) => {
    if (vipPlayers.some((p) => p.name.toLowerCase() === player.name.toLowerCase())) return;
    onChangeVipPlayers([
      ...vipPlayers,
      { playerId: player.playerId, name: player.name, type: typeInput },
    ]);
    setNameInput("");
  };

  const handleAddVip = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = nameInput.trim();
    if (!clean) return;
    const member =
      selectedMember && selectedMember.name.toLowerCase() === clean.toLowerCase()
        ? selectedMember
        : resolveMember(clean);
    addVip({ playerId: member?.id ?? null, name: member?.name ?? clean });
    setSelectedMember(null);
  };

  const handleRemoveVip = (name: string) => {
    onChangeVipPlayers(vipPlayers.filter((p) => p.name.toLowerCase() !== name.toLowerCase()));
  };

  return (
    <GlassCard>
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <i className="fa-solid fa-crown text-amber-400 text-base" />
            <h5 className="ui-heading text-foreground">Thành viên VIP</h5>
          </div>
          <p className="mt-1 ui-desc text-muted">Tự thêm vào Quest, không cần vote.</p>
        </div>

        <label className="gradient-switch">
          <input
            type="checkbox"
            checked={isVipEnabled}
            onChange={(e) => onToggleVip(e.target.checked)}
          />
          <span className="slider round" />
        </label>
      </div>

      {isVipEnabled && (
        <div className="flex flex-col gap-3 mt-4 pt-4 border-t border-border">
          <form onSubmit={handleAddVip} className="flex flex-col gap-2 sm:flex-row">
            <MemberNameInput
              value={nameInput}
              onChange={(val) => {
                setNameInput(val);
                if (
                  selectedMember &&
                  val.trim().toLowerCase() !== selectedMember.name.toLowerCase()
                ) {
                  setSelectedMember(null);
                }
              }}
              onPick={(member) => {
                setNameInput(member.name);
                setSelectedMember({ id: member.id, name: member.name });
              }}
              searchMembers={searchMembers}
              isLoadingMembers={isLoadingMembers}
              excludeNames={vipPlayers.map((p) => p.name)}
              placeholder="Tìm thành viên..."
            />
            <Select
              value={typeInput}
              onValueChange={(val) => setTypeInput(val as "gold" | "gem" | "both")}
            >
              <SelectTrigger className="w-[150px] rounded-xl border-border bg-surface-2 ui-pill font-semibold text-foreground focus:ring-accent">
                <SelectValue placeholder="Chọn loại..." />
              </SelectTrigger>
              <SelectContent className="bg-surface-2 border-border">
                <SelectItem
                  value="both"
                  className="ui-pill text-foreground focus:bg-surface-3 focus:text-foreground"
                >
                  <div className="flex items-center gap-1.5">
                    <img src="/img/coin.webp" alt="Gold" className="h-3.5 w-3.5 object-contain" />
                    <img src="/img/gem.webp" alt="Gem" className="h-3.5 w-3.5 object-contain" />
                    <span>Cả hai</span>
                  </div>
                </SelectItem>
                <SelectItem
                  value="gold"
                  className="ui-pill text-white focus:bg-white/10 focus:text-white"
                >
                  <div className="flex items-center gap-1.5">
                    <img src="/img/coin.webp" alt="Gold" className="h-3.5 w-3.5 object-contain" />
                    <span>Gold</span>
                  </div>
                </SelectItem>
                <SelectItem
                  value="gem"
                  className="ui-pill text-white focus:bg-white/10 focus:text-white"
                >
                  <div className="flex items-center gap-1.5">
                    <img src="/img/gem.webp" alt="Gem" className="h-3.5 w-3.5 object-contain" />
                    <span>Gem</span>
                  </div>
                </SelectItem>
              </SelectContent>
            </Select>
            <Button type="submit" size="sm" className="gap-1.5 ui-pill">
              <i className="fa-solid fa-plus text-xs" />
              <span>Thêm</span>
            </Button>
          </form>

          {/* List VIP */}
          {vipPlayers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/15 p-3 text-center ui-desc text-white/50">
              Chưa có thành viên nào trong danh sách VIP.
            </div>
          ) : (
            <div className="flex flex-col gap-1.5 max-h-40 overflow-y-auto pr-1">
              {vipPlayers.map((vip) => (
                <div
                  key={vip.name}
                  className="flex items-center justify-between rounded-lg border border-white/10 bg-white/5 px-3 py-2 ui-body"
                >
                  <div className="flex items-center gap-2">
                    <i className="fa-solid fa-crown text-amber-400 text-xs" />
                    <span className="font-bold text-white">{vip.name}</span>
                    <span className="inline-flex items-center gap-1 ui-pill font-semibold">
                      {vip.type === "gold" && (
                        <>
                          <img
                            src="/img/coin.webp"
                            alt="Gold"
                            className="h-3.5 w-3.5 object-contain"
                          />
                          <span className="text-amber-400">GOLD</span>
                        </>
                      )}
                      {vip.type === "gem" && (
                        <>
                          <img
                            src="/img/gem.webp"
                            alt="Gem"
                            className="h-3.5 w-3.5 object-contain"
                          />
                          <span className="text-cyan-400">GEM</span>
                        </>
                      )}
                      {vip.type === "both" && (
                        <>
                          <img
                            src="/img/coin.webp"
                            alt="Gold"
                            className="h-3.5 w-3.5 object-contain"
                          />
                          <img
                            src="/img/gem.webp"
                            alt="Gem"
                            className="h-3.5 w-3.5 object-contain"
                          />
                          <span className="text-primary">CẢ HAI</span>
                        </>
                      )}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    onClick={() => handleRemoveVip(vip.name)}
                    className="h-6 w-6 p-0"
                  >
                    <i className="fa-solid fa-trash-can text-xs" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </GlassCard>
  );
}
