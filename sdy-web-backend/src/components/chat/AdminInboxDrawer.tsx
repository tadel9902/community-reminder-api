import { useState } from "react";
import type { ChatConversation, BlockedClient } from "@/lib/chat";
import type { BlockingTarget } from "./BlockClientModal";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";

interface AdminInboxDrawerProps {
  adminConversations: ChatConversation[];
  loadingInbox: boolean;
  refreshingInbox: boolean;
  inboxError: boolean;
  blockedList: BlockedClient[];
  loadingBlocked: boolean;
  currentConvId?: string | null | undefined;
  onSelectConversation: (c: ChatConversation) => void;
  onRefreshInbox: () => void;
  onRefreshBlocked: () => void;
  onUnblock: (targetId: string, name: string) => void;
  onBlockClient: (target: BlockingTarget) => void;
  onDeleteConversation?: (conversationId: string, senderName: string) => void;
}

export function AdminInboxDrawer({
  adminConversations,
  loadingInbox,
  refreshingInbox,
  inboxError,
  blockedList,
  loadingBlocked,
  currentConvId,
  onSelectConversation,
  onRefreshInbox,
  onRefreshBlocked,
  onUnblock,
  onBlockClient,
  onDeleteConversation,
}: AdminInboxDrawerProps) {
  const [activeTab, setActiveTab] = useState<"inbox" | "blocked">("inbox");

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
      {/* Tabs */}
      <div className="flex shrink-0 gap-1 border-b border-border bg-surface-2 px-3 pt-2">
        <Button
          variant="ghost"
          type="button"
          onClick={() => {
            setActiveTab("inbox");
            onRefreshInbox();
          }}
          className={`min-w-0 flex-1 px-2 pb-2 text-sm font-bold transition-all border-b-2 ${
            activeTab === "inbox"
              ? "border-primary text-primary"
              : "border-transparent text-muted hover:text-foreground"
          }`}
        >
          <i className="fa-solid fa-envelope mr-1 text-sm" />
          Hội thoại ({adminConversations.length})
        </Button>
        <Button
          variant="ghost"
          type="button"
          onClick={() => {
            setActiveTab("blocked");
            onRefreshBlocked();
          }}
          className={`min-w-0 flex-1 px-2 pb-2 text-sm font-bold transition-all border-b-2 ${
            activeTab === "blocked"
              ? "border-danger text-danger"
              : "border-transparent text-muted hover:text-foreground"
          }`}
        >
          <i className="fa-solid fa-ban mr-1 text-sm" />
          Bị chặn ({blockedList.length})
        </Button>
      </div>

      {/* Tab Hội thoại */}
      {activeTab === "inbox" && (
        <div className="min-h-0 space-y-2 overflow-y-auto p-3">
          {inboxError && (
            <div role="alert" className="space-y-2 text-center">
              <StatusBadge status="error" label="Không thể tải hộp thư. Vui lòng thử lại." />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={refreshingInbox}
                onClick={onRefreshInbox}
              >
                Thử lại
              </Button>
            </div>
          )}
          {loadingInbox ? (
            <p role="status" className="ui-body mt-8 text-center text-muted-2">
              Đang tải hội thoại...
            </p>
          ) : !inboxError && adminConversations.length === 0 ? (
            <p className="mt-8 text-center text-sm text-muted-2 font-medium">
              Chưa có cuộc trò chuyện nào.
            </p>
          ) : (
            adminConversations.map((c) => (
              <div
                key={c.id}
                className={`flex min-w-0 items-center gap-1 rounded-xl border p-3 transition-all ${
                  currentConvId === c.id
                    ? "border-primary bg-surface-3"
                    : "border-border bg-surface hover:border-border-strong hover:bg-surface-2"
                }`}
              >
                <Button
                  variant="ghost"
                  type="button"
                  onClick={() => onSelectConversation(c)}
                  className="h-auto min-w-0 flex-1 flex-col items-stretch whitespace-normal p-0 text-left"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-base font-semibold text-foreground">
                    <i className="fa-solid fa-user shrink-0 text-sm text-primary" />
                    <span className="min-w-0 max-w-full truncate">{c.sender_name}</span>
                    <StatusBadge
                      status={c.user_id ? "info" : "neutral"}
                      label={c.user_id ? "Thành viên" : "Khách"}
                      className="shrink-0 text-xs sm:text-xs"
                    />
                  </div>
                  <p className="truncate text-sm text-muted-2 font-medium mt-0.5">
                    {c.last_message || "Đang chờ hỗ trợ..."}
                  </p>
                </Button>

                {(c.unread_admin_count ?? (c.has_unread_admin ? 1 : 0)) > 0 && (
                  <span className="flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-danger px-1 text-xs font-bold text-danger-foreground">
                    {(c.unread_admin_count ?? 1) > 99 ? "99+" : (c.unread_admin_count ?? 1)}
                  </span>
                )}

                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() =>
                    onBlockClient({
                      targetType: c.user_id ? "user" : "fingerprint",
                      targetId: c.user_id || c.device_fingerprint || c.guest_id || c.sender_name,
                      targetName: c.sender_name,
                      userId: c.user_id,
                      deviceFingerprint: c.device_fingerprint,
                      guestId: c.guest_id,
                    })
                  }
                  className="h-9 w-9 shrink-0 text-muted-2 hover:text-danger hover:bg-danger/10"
                  title="Chặn client này"
                >
                  <i className="fa-solid fa-ban text-sm" />
                </Button>

                {onDeleteConversation && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteConversation(c.id, c.sender_name);
                    }}
                    className="h-9 w-9 shrink-0 text-muted-2 hover:text-danger hover:bg-danger/10"
                    title="Xóa cuộc trò chuyện này"
                  >
                    <i className="fa-solid fa-trash-can text-sm" />
                  </Button>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Tab Danh sách bị chặn */}
      {activeTab === "blocked" && (
        <div className="min-h-0 space-y-2 overflow-y-auto p-3">
          {loadingBlocked ? (
            <div className="mt-8 text-center text-xs text-muted-2 font-medium">
              <i className="fa-solid fa-circle-notch fa-spin mr-2 text-primary" />
              Đang tải danh sách chặn...
            </div>
          ) : blockedList.length === 0 ? (
            <p className="mt-8 text-center text-sm text-muted-2 font-medium">
              Không có user hoặc thiết bị nào đang bị chặn.
            </p>
          ) : (
            blockedList.map((b) => (
              <div
                key={b.id}
                className="rounded-xl border border-border bg-surface-2 p-3 text-sm flex min-w-0 items-center justify-between"
              >
                <div className="min-w-0 flex-1 pr-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-base font-bold text-foreground">
                    <i className="fa-solid fa-ban text-danger text-xs" />
                    <span className="truncate">{b.target_name}</span>
                    <span className="text-xs text-muted-2 font-normal">
                      • {b.target_type === "user" ? "User ID" : "Thiết bị"}
                    </span>
                  </div>
                  <p className="text-sm text-muted-2 mt-1 italic truncate">"{b.reason}"</p>
                  <span className="text-xs text-muted-2 font-medium mt-0.5 block">
                    Chặn lúc: {new Date(b.created_at).toLocaleString("vi-VN")}
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onUnblock(b.target_id, b.target_name)}
                  className="h-9 shrink-0 gap-1 text-[13px]"
                >
                  <i className="fa-solid fa-lock-open text-[10px]" />
                  Bỏ chặn
                </Button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
