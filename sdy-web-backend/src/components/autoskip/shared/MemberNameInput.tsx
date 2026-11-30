import React, { useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type { ClanMemberOption } from "@/hooks/useClanMembers";
import { Button } from "@/components/ui/button";

interface MemberNameInputProps {
  value: string;
  onChange: (value: string) => void;
  onPick: (member: ClanMemberOption) => void;
  searchMembers: (keyword: string, limit?: number) => ClanMemberOption[];
  excludeNames?: string[];
  placeholder?: string;
  isLoadingMembers?: boolean;
  className?: string;
}

/** Ô nhập tên thành viên kèm gợi ý lấy từ danh sách thành viên clan (có nhớ tạm) */
export function MemberNameInput({
  value,
  onChange,
  onPick,
  searchMembers,
  excludeNames = [],
  placeholder = "Nhập tên người chơi...",
  isLoadingMembers = false,
  className,
}: MemberNameInputProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const excluded = useMemo(() => new Set(excludeNames.map((n) => n.toLowerCase())), [excludeNames]);

  const suggestions = useMemo(() => searchMembers(value, 8), [searchMembers, value]);

  const handlePick = (member: ClanMemberOption) => {
    if (excluded.has(member.name.toLowerCase())) return;
    onPick(member);
    setIsOpen(false);
    setActiveIndex(0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen || suggestions.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % suggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + suggestions.length) % suggestions.length);
    } else if (e.key === "Enter") {
      const member = suggestions[activeIndex];
      if (member) {
        e.preventDefault();
        handlePick(member);
      }
    } else if (e.key === "Escape") {
      setIsOpen(false);
    }
  };

  return (
    <div className={cn("relative flex-1", className)}>
      <input
        type="text"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setIsOpen(true);
          setActiveIndex(0);
        }}
        onFocus={() => setIsOpen(true)}
        onBlur={() => {
          blurTimer.current = setTimeout(() => setIsOpen(false), 120);
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        autoComplete="off"
        className="w-full rounded-md border border-border bg-input px-3.5 py-2 text-xs text-foreground placeholder:text-muted focus:border-accent sm:text-sm"
      />

      {isOpen && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1.5 max-h-56 overflow-y-auto rounded-md border border-border bg-surface shadow-xl">
          {isLoadingMembers ? (
            <div className="px-3 py-2.5 text-xs text-slate-300">
              <i className="fa-solid fa-circle-notch fa-spin mr-2" />
              Đang nạp danh sách thành viên...
            </div>
          ) : suggestions.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-slate-300">
              Không tìm thấy thành viên khớp tên này.
            </div>
          ) : (
            suggestions.map((member, index) => {
              const isAdded = excluded.has(member.name.toLowerCase());
              return (
                <Button
                  key={member.id}
                  type="button"
                  disabled={isAdded}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    if (blurTimer.current) clearTimeout(blurTimer.current);
                  }}
                  onClick={() => handlePick(member)}
                  onMouseEnter={() => setActiveIndex(index)}
                  variant="ghost"
                  className={cn(
                    "flex h-auto w-full items-center justify-between gap-2 rounded-none px-3 py-2 text-left text-xs",
                    isAdded
                      ? "cursor-not-allowed text-slate-500"
                      : index === activeIndex
                        ? "bg-secondary text-foreground"
                        : "text-muted-2",
                  )}
                >
                  <span className="truncate font-medium">{member.name}</span>
                  {isAdded && <span className="text-[10px] text-slate-400">đã thêm</span>}
                </Button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
