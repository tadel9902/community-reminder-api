import React, { useState, useRef } from "react";
import { Button } from "@/components/ui/button";

export interface NotificationRowItem {
  key: string;
  label: string;
  desc: string;
  vars: string;
}

export interface NotificationRowData {
  enabled?: boolean;
  messages?: string[];
  targets?: string[];
}

interface NotificationInputRowProps {
  item: NotificationRowItem;
  isTargetsGroup?: boolean;
  activeData: NotificationRowData;
  onUpdate: (data: Partial<NotificationRowData>) => void;
}

/**
 * FUNCTION ANALYSIS
 * Location: src/components/autoskip/quest-manage/auto-settings/NotificationInputRow.tsx
 * Responsibility: Hiển thị và quản lý cấu hình từng mục thông báo (bật/tắt, danh sách tin, biến động, danh sách co-leader), tối ưu hóa diện tích cho thiết bị di động.
 * Reusability: Có, dùng cho tất cả hàng cấu hình tin nhắn clan.
 * Performance: Cao, cập nhật state cục bộ và phát sự kiện onUpdate.
 */
export function NotificationInputRow({
  item,
  isTargetsGroup = false,
  activeData,
  onUpdate,
}: NotificationInputRowProps) {
  const [newMsg, setNewMsg] = useState("");
  const [newTarget, setNewTarget] = useState("");
  const newMsgRef = useRef<HTMLInputElement>(null);

  const handleVarClick = (variable: string) => {
    if (!newMsgRef.current) return;
    const input = newMsgRef.current;
    const start = input.selectionStart || 0;
    const end = input.selectionEnd || 0;

    const newValue = newMsg.substring(0, start) + variable + newMsg.substring(end);
    setNewMsg(newValue);

    setTimeout(() => {
      input.focus();
      input.setSelectionRange(start + variable.length, start + variable.length);
    }, 0);
  };

  const handleAddMsg = () => {
    if (!newMsg.trim()) return;
    onUpdate({ messages: [...(activeData.messages || []), newMsg.trim()] });
    setNewMsg("");
  };

  const handleRemoveMsg = (index: number) => {
    const newMsgs = [...(activeData.messages || [])];
    newMsgs.splice(index, 1);
    onUpdate({ messages: newMsgs });
  };

  const handleAddTarget = () => {
    if (!newTarget.trim()) return;
    onUpdate({ targets: [...(activeData.targets || []), newTarget.trim()] });
    setNewTarget("");
  };

  const handleRemoveTarget = (index: number) => {
    const newT = [...(activeData.targets || [])];
    newT.splice(index, 1);
    onUpdate({ targets: newT });
  };

  return (
    <div className="mb-2 last:mb-0 rounded-lg border border-white/5 bg-white/[0.02] p-2 sm:p-3.5">
      {/* Tiêu đề & Công tắc bật/tắt (khoảng cách an toàn, không chèn ép) */}
      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="flex flex-col min-w-0 pr-1">
          <span className="ui-subheading text-white leading-tight">{item.label}</span>
          <span className="ui-desc text-muted leading-relaxed mt-0.5 break-words">{item.desc}</span>
        </div>
        <div className="shrink-0 pt-0.5">
          <label className="gradient-switch scale-90 sm:scale-100 origin-right">
            <input
              type="checkbox"
              checked={activeData.enabled || false}
              onChange={(e) => onUpdate({ enabled: e.target.checked })}
            />
            <span className="slider round" />
          </label>
        </div>
      </div>

      {activeData.enabled && (
        <div className="flex flex-col gap-2.5 mt-2.5 border-t border-white/10 pt-2.5">
          {/* Danh sách tin nhắn đã cấu hình */}
          <div className="flex flex-col gap-1.5 max-h-40 overflow-y-auto pr-1 custom-scrollbar">
            {!activeData.messages || activeData.messages.length === 0 ? (
              <div className="text-center ui-desc text-muted italic py-1.5">
                Chưa có tin nhắn nào.
              </div>
            ) : (
              activeData.messages.map((msg: string, idx: number) => (
                <div
                  key={idx}
                  className="group relative flex items-start gap-1.5 rounded-md bg-black/25 p-2 pr-7 ui-body text-white border border-white/5 hover:border-white/15"
                >
                  <span className="text-cyan-400/70 pt-0.5 select-none font-mono ui-desc">
                    {idx + 1}.
                  </span>
                  <span className="flex-1 leading-relaxed break-words">{msg}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => handleRemoveMsg(idx)}
                    className="absolute right-1 top-1 h-6 w-6 text-rose-400 opacity-70 transition-opacity group-hover:opacity-100"
                    title="Xóa tin nhắn"
                  >
                    <i className="fa-solid fa-xmark text-xs" />
                  </Button>
                </div>
              ))
            )}
          </div>

          {/* Ô nhập nội dung mới & nút Thêm */}
          <div className="flex gap-1.5 sm:gap-2">
            <input
              ref={newMsgRef}
              type="text"
              placeholder="Nhập nội dung mới..."
              value={newMsg}
              onChange={(e) => setNewMsg(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleAddMsg()}
              className="min-w-0 flex-1 rounded-md border border-white/10 bg-black/40 px-2.5 py-1.5 sm:px-3 sm:py-2 ui-input text-white outline-none focus:border-accent"
            />
            <Button
              type="button"
              size="sm"
              onClick={handleAddMsg}
              className="shrink-0 rounded-md px-3 py-1.5 sm:px-3.5 sm:py-2 ui-pill font-semibold h-auto"
            >
              Thêm
            </Button>
          </div>

          {/* Dải biến chèn nhanh (cuộn ngang hoặc ngắt dòng gọn gàng) */}
          {item.vars && (
            <div className="flex flex-wrap items-center gap-2 mt-1">
              <span className="ui-label uppercase font-bold text-white/60 shrink-0 mr-1">
                Biến:
              </span>
              <div className="flex flex-wrap gap-2">
                {item.vars.split(",").map((v) => {
                  const variable = v.trim();
                  return (
                    <button
                      key={variable}
                      type="button"
                      onClick={() => handleVarClick(variable)}
                      className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 ui-pill font-semibold text-cyan-300 hover:bg-white/10 hover:text-cyan-200 transition-colors"
                      title={`Chèn biến ${variable}`}
                    >
                      {variable}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Cấu hình danh sách Co-Leader (nếu có) */}
          {isTargetsGroup && (
            <div className="mt-2.5 border-t border-white/10 pt-2.5">
              <div className="ui-desc text-muted mb-1.5 italic flex items-center gap-1.5">
                <i className="fa-solid fa-user-check text-cyan-400 text-xs" />
                <span>Thông báo cho co-leader (Nếu trống sẽ gửi tất cả):</span>
              </div>
              <div className="flex gap-1.5 sm:gap-2 mb-2">
                <input
                  type="text"
                  placeholder="Nhập ID người chơi..."
                  value={newTarget}
                  onChange={(e) => setNewTarget(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleAddTarget()}
                  className="min-w-0 flex-1 rounded-md border border-white/10 bg-black/40 px-2.5 py-1.5 sm:px-3 sm:py-2 ui-input text-white outline-none focus:border-accent"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleAddTarget}
                  className="shrink-0 rounded-md px-3 py-1.5 sm:px-3.5 sm:py-2 ui-pill font-semibold h-auto"
                >
                  Thêm
                </Button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {!activeData.targets || activeData.targets.length === 0 ? (
                  <span className="ui-desc text-muted italic">
                    Gửi cho tất cả thành viên (Mặc định)
                  </span>
                ) : (
                  activeData.targets.map((t: string, i: number) => (
                    <div
                      key={i}
                      className="flex items-center gap-1.5 rounded bg-black/40 px-2.5 py-1 ui-desc text-white border border-white/10 font-mono"
                    >
                      <span>{t}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveTarget(i)}
                        className="ml-1 text-rose-400 hover:text-rose-300 transition-colors p-0.5"
                        title="Xóa ID"
                      >
                        <i className="fa-solid fa-xmark text-xs" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
