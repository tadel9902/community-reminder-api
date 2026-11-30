import React, { type ReactNode } from "react";
import { cn } from "@/lib/utils";

interface GlassCardProps {
  children: ReactNode;
  className?: string;
  /** Giữ tương thích với cấu hình cũ; card hiện không còn dùng gradient. */
  glowGradient?: string;
  hoverable?: boolean;
}

export function GlassCard({
  children,
  className,
  glowGradient: _glowGradient,
  hoverable = true,
}: GlassCardProps) {
  return (
    <div
      className={cn(
        "relative flex flex-col overflow-hidden rounded-md border border-border bg-surface shadow-sm transition-colors duration-200",
        hoverable && "hover:border-border-strong",
        className,
      )}
    >
      <div className="p-4 sm:p-5">{children}</div>
    </div>
  );
}
