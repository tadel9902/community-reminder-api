import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const statusBadgeVariants = cva(
  "inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold",
  {
    variants: {
      status: {
        active: "text-emerald-400",
        success: "text-emerald-400",
        pending: "text-amber-400",
        warning: "text-amber-400",
        expired: "text-rose-400",
        danger: "text-rose-400",
        error: "text-rose-400",
        info: "text-cyan-400",
        neutral: "text-slate-300",
      },
    },
    defaultVariants: {
      status: "neutral",
    },
  },
);

const dotVariants = cva("h-2 w-2 rounded-full shrink-0", {
  variants: {
    status: {
      active: "bg-emerald-400",
      success: "bg-emerald-400",
      pending: "bg-amber-400",
      warning: "bg-amber-400",
      expired: "bg-rose-400",
      danger: "bg-rose-400",
      error: "bg-rose-400",
      info: "bg-cyan-400",
      neutral: "bg-slate-400",
    },
  },
  defaultVariants: {
    status: "neutral",
  },
});

export interface StatusBadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof statusBadgeVariants> {
  label?: string;
  showDot?: boolean;
}

export function StatusBadge({
  status = "neutral",
  label,
  showDot = true,
  children,
  className,
  ...props
}: StatusBadgeProps) {
  return (
    <span className={cn(statusBadgeVariants({ status }), className)} {...props}>
      {showDot && <span className={dotVariants({ status })} />}
      {children || label}
    </span>
  );
}
