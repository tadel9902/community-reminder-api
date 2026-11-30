import React from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";

interface ModalShellProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  /** FontAwesome icon class. VD: "fa-key" */
  icon?: string;
  /** Màu icon. Default: "text-accent" */
  iconColor?: string;
  /** Max-width class. Default: "max-w-md" */
  maxWidth?: string;
  /** Nội dung body chính của modal. */
  children: React.ReactNode;
  /** Nội dung footer (thường là các nút hành động). */
  footer?: React.ReactNode;
  /** Ngăn người dùng đóng modal (khi đang loading). Default: false */
  disableClose?: boolean;
  /** Subtitle nhỏ bên dưới title */
  subtitle?: string;
  /** Màu subtitle. Default: "text-muted" */
  subtitleColor?: string;
}

/**
 * ModalShell — Container wrapper tái sử dụng cho tất cả Form Modals.
 * Cung cấp: Portal → Overlay → Card → Header (title + close) → Body (scrollable) → Footer.
 * Tự động render qua createPortal(document.body) để tránh CSS containment issues.
 */
export function ModalShell({
  isOpen,
  onClose,
  title,
  icon,
  iconColor = "text-accent",
  maxWidth = "max-w-md",
  children,
  footer,
  disableClose = false,
  subtitle,
  subtitleColor = "text-muted",
}: ModalShellProps) {
  if (!isOpen || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-overlay p-4 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={() => !disableClose && onClose()}
    >
      <div
        className={`relative flex w-full min-w-0 ${maxWidth} max-h-[calc(100dvh-2rem)] flex-col overflow-hidden rounded-md border border-border-strong bg-surface text-foreground shadow-xl`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-border px-6 py-4">
          <div>
            <h3 className="flex items-center gap-2 text-lg font-bold text-foreground">
              {icon && <i className={`fa-solid ${icon} text-base ${iconColor}`} />}
              {title}
            </h3>
            {subtitle && <p className={`mt-0.5 text-xs ${subtitleColor}`}>{subtitle}</p>}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => !disableClose && onClose()}
            className="h-8 w-8 text-muted"
            aria-label="Đóng"
          >
            <i className="fa-solid fa-xmark text-sm" />
          </Button>
        </div>

        {/* Body — scrollable */}
        <div className="flex-1 min-h-0 min-w-0 overflow-y-auto overscroll-contain px-6 py-5">
          {children}
        </div>

        {/* Footer */}
        {footer && (
          <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-border bg-surface-2 px-6 py-4">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
