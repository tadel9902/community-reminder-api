import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { ModalShell } from "@/components/ui/modal-shell";

export interface BlockingTarget {
  targetType: "user" | "fingerprint" | "guest";
  targetId: string;
  targetName: string;
  userId?: string | null | undefined;
  deviceFingerprint?: string | null | undefined;
  guestId?: string | null | undefined;
}

interface BlockClientModalProps {
  target: BlockingTarget | null;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
  inProgress: boolean;
}

export function BlockClientModal({
  target,
  onClose,
  onConfirm,
  inProgress,
}: BlockClientModalProps) {
  const [reason, setReason] = useState("Spam tin nhắn / Vi phạm quy định");

  useEffect(() => {
    if (target) {
      setReason("Spam tin nhắn / Vi phạm quy định");
    }
  }, [target]);

  return (
    <ModalShell
      isOpen={!!target}
      onClose={onClose}
      title="Chặn truy cập website"
      subtitle="Khóa tài khoản / thiết bị"
      subtitleColor="text-rose-300/80"
      icon="fa-ban"
      iconColor="text-rose-500"
      maxWidth="max-w-[340px]"
      disableClose={inProgress}
      footer={
        <>
          <Button type="button" variant="outline" size="sm" disabled={inProgress} onClick={onClose}>
            Hủy
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={inProgress}
            onClick={() => void onConfirm(reason.trim() || "Spam tin nhắn / Vi phạm quy định")}
            className="gap-1.5"
          >
            {inProgress ? (
              <>
                <i className="fa-solid fa-circle-notch fa-spin text-xs" />
                Đang xử lý...
              </>
            ) : (
              <>
                <i className="fa-solid fa-ban text-xs" />
                Xác nhận chặn
              </>
            )}
          </Button>
        </>
      }
    >
      {target && (
        <>
          <p className="text-xs text-muted-2 leading-relaxed mb-3">
            Bạn có chắc muốn chặn quyền truy cập toàn bộ trang web đối với{" "}
            <strong className="text-foreground">"{target.targetName}"</strong> (
            {target.targetType === "user" ? "Tài khoản Thành viên" : "Khách / Thiết bị"})?
          </p>

          <div>
            <label className="block text-[11px] font-semibold text-foreground mb-1">
              Lý do chặn vi phạm:
            </label>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="VD: Spam tin nhắn, lạm dụng hệ thống..."
              className="w-full rounded-xl border border-border bg-surface-2 px-3 py-2 text-xs text-foreground placeholder:text-muted outline-none focus:border-danger"
            />
          </div>
        </>
      )}
    </ModalShell>
  );
}
