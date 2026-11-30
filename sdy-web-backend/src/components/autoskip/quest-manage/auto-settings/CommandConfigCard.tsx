import React, { useRef } from "react";
import type { ClanCommandConfig } from "@/lib/autoskip/types";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CommandExtraToggles } from "./CommandExtraToggles";

interface CommandConfigCardProps {
  commandConfig: ClanCommandConfig;
  onChangeCommandConfig: (newConfig: ClanCommandConfig) => void;
  autoSkip?: boolean;
  onEnableAutoSkip?: () => void;
}

const VARIABLES = [
  "{PlayerName}",
  "{Role}",
  "{Day}",
  "{Gold}",
  "{Gem}",
  "{XpMonth}",
  "{XpWeek}",
  "{XpTotal}",
  "{Rank}",
  "{NumQuests}",
  "{NumQGold}",
  "{NumQGem}",
  "{NumQWeek}",
];

/**
 * FUNCTION ANALYSIS
 * Location: src/components/autoskip/quest-manage/auto-settings/CommandConfigCard.tsx
 * Responsibility: Cấu hình lệnh chat tự động của Bot (.check, .links, .warning) tối ưu không gian mobile và tuân thủ Zero-Glow.
 * Reusability: Có, dùng làm card quản lý lệnh chat trong Cài đặt Quest.
 * Performance: Nhẹ, cập nhật state tập trung qua callback.
 */
export function CommandConfigCard({
  commandConfig,
  onChangeCommandConfig,
  autoSkip = true,
  onEnableAutoSkip,
}: CommandConfigCardProps) {
  const checkConfig = commandConfig.check || { enabled: false, template: "" };
  const linksConfig = commandConfig.links || { enabled: false, items: [] };
  const warningConfig = commandConfig.warning || {
    enabled: false,
    generalItems: [],
    xp: { enabled: false, message: "", amount: 0 },
    quest: { enabled: false, message: "", amount: 0 },
  };

  const updateCheck = (data: Partial<typeof checkConfig>) => {
    onChangeCommandConfig({ ...commandConfig, check: { ...checkConfig, ...data } });
  };

  const updateLinks = (data: Partial<typeof linksConfig>) => {
    onChangeCommandConfig({ ...commandConfig, links: { ...linksConfig, ...data } });
  };

  const updateWarning = (data: Partial<typeof warningConfig>) => {
    onChangeCommandConfig({ ...commandConfig, warning: { ...warningConfig, ...data } });
  };

  const checkTemplateRef = useRef<HTMLTextAreaElement>(null);

  const handleVarClick = (variable: string) => {
    if (!checkTemplateRef.current) return;
    const textarea = checkTemplateRef.current;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;

    const currentValue = checkConfig.template || "";
    const newValue = currentValue.substring(0, start) + variable + currentValue.substring(end);

    updateCheck({ template: newValue });

    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + variable.length, start + variable.length);
    }, 0);
  };

  const handleAddLink = () => {
    updateLinks({
      items: [{ content: "", active: true }, ...linksConfig.items],
    });
  };

  const handleRemoveLink = (idx: number) => {
    const newItems = [...linksConfig.items];
    newItems.splice(idx, 1);
    updateLinks({ items: newItems });
  };

  const handleUpdateLink = (idx: number, content: string, active: boolean) => {
    const newItems = [...linksConfig.items];
    newItems[idx] = { content, active };
    updateLinks({ items: newItems });
  };

  const handleAddWarning = () => {
    updateWarning({
      generalItems: [{ content: "", active: true }, ...warningConfig.generalItems],
    });
  };

  const handleRemoveWarning = (idx: number) => {
    const newItems = [...warningConfig.generalItems];
    newItems.splice(idx, 1);
    updateWarning({ generalItems: newItems });
  };

  const handleUpdateWarning = (idx: number, content: string, active: boolean) => {
    const newItems = [...warningConfig.generalItems];
    newItems[idx] = { content, active };
    updateWarning({ generalItems: newItems });
  };

  return (
    <div className="rounded-xl border border-border bg-surface px-1.5 py-3.5 sm:p-5 shadow-xl font-sans">
      <div className="mb-3 border-b border-border px-1.5 pb-2.5">
        <div className="flex items-center gap-2">
          <i className="fa-solid fa-terminal text-accent text-lg" />
          <h5 className="ui-heading text-foreground">Lệnh chat</h5>
        </div>
        <p className="mt-1 ui-desc text-muted">Phản hồi, liên kết và cảnh báo tự động.</p>
      </div>

      {!autoSkip && (
        <div className="mb-3 flex flex-col gap-2 rounded-xl border border-border-strong bg-surface-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
          <p className="ui-desc leading-relaxed text-warning">
            Công tắc Tự động đang tắt — bot vẫn trả lời lệnh chat, nhưng không mở Quest.
          </p>
          {onEnableAutoSkip && (
            <Button size="sm" onClick={onEnableAutoSkip} className="shrink-0 ui-pill">
              Bật Tự động
            </Button>
          )}
        </div>
      )}

      <div className="flex flex-col gap-3 sm:gap-4">
        {/* .check @user */}
        <div className="rounded-xl border border-border bg-surface-2 px-2 py-3 sm:p-4">
          <div className="flex items-start justify-between gap-2 mb-2">
            <div className="flex flex-col min-w-0 pr-1">
              <span className="ui-subheading text-foreground flex items-center gap-1.5">
                <i className="fa-solid fa-paw text-accent text-xs" /> .check @user
              </span>
              <span className="ui-desc text-muted mt-0.5 leading-relaxed">
                Kiểm tra thông tin tài khoản thành viên trong Clan
              </span>
            </div>
            <div className="shrink-0 pt-0.5">
              <label className="gradient-switch scale-90 sm:scale-100 origin-right">
                <input
                  type="checkbox"
                  checked={checkConfig.enabled}
                  onChange={(e) => updateCheck({ enabled: e.target.checked })}
                />
                <span className="slider round" />
              </label>
            </div>
          </div>
          {checkConfig.enabled && (
            <div className="mt-2.5 border-t border-border pt-2.5">
              <div className="ui-label text-muted mb-1.5 font-medium">Mẫu nội dung lệnh Check:</div>
              <textarea
                ref={checkTemplateRef}
                value={checkConfig.template}
                onChange={(e) => updateCheck({ template: e.target.value })}
                placeholder="Nhập thông tin hiển thị..."
                className="w-full h-20 sm:h-24 rounded-lg border border-border bg-surface-3 p-2.5 sm:p-3 ui-input text-foreground outline-none focus:border-accent custom-scrollbar mb-2 leading-relaxed"
              />
              <div className="flex flex-wrap items-center gap-2 mt-1">
                <span className="ui-label uppercase font-bold text-foreground/60 shrink-0 mr-1">
                  Biến:
                </span>
                <div className="flex flex-wrap gap-2">
                  {VARIABLES.map((v) => {
                    const isActive = checkConfig.template?.includes(v);
                    return (
                      <Button
                        key={v}
                        type="button"
                        variant={isActive ? "default" : "outline"}
                        size="sm"
                        onClick={() => handleVarClick(v)}
                        className="ui-pill"
                        title={`Chèn ${v}`}
                      >
                        {isActive && <span className="mr-1.5 text-accent">•</span>}
                        {v}
                      </Button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* .links */}
        <div className="rounded-xl border border-border bg-surface-2 px-2 py-3 sm:p-4">
          <div className="flex items-start justify-between gap-2 mb-2">
            <div className="flex flex-col min-w-0 pr-1">
              <span className="ui-subheading text-foreground flex items-center gap-1.5">
                <i className="fa-solid fa-globe text-accent text-xs" /> .links
              </span>
              <span className="ui-desc text-muted mt-0.5 leading-relaxed">
                Hiển thị danh sách liên kết quan trọng của Clan
              </span>
            </div>
            <div className="shrink-0 pt-0.5">
              <label className="gradient-switch scale-90 sm:scale-100 origin-right">
                <input
                  type="checkbox"
                  checked={linksConfig.enabled}
                  onChange={(e) => updateLinks({ enabled: e.target.checked })}
                />
                <span className="slider round" />
              </label>
            </div>
          </div>
          {linksConfig.enabled && (
            <div className="mt-2.5 border-t border-border pt-2.5">
              <div className="flex items-center justify-between mb-2">
                <span className="ui-label text-muted font-medium">Danh sách Paragraph:</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleAddLink}
                  className="h-7 px-2.5 ui-pill gap-1"
                >
                  <i className="fa-solid fa-plus text-xs" /> Thêm
                </Button>
              </div>
              <div className="flex flex-col gap-2 max-h-60 overflow-y-auto custom-scrollbar pr-1">
                {linksConfig.items.length === 0 ? (
                  <div className="text-center ui-desc text-muted italic py-3">
                    Chưa có lệnh tự động nào.
                  </div>
                ) : (
                  linksConfig.items.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex flex-col rounded-lg bg-surface-3 p-1.5 sm:p-3 border border-border"
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <div className="flex items-center gap-2">
                          <label
                            className="gradient-switch"
                            style={{ transform: "scale(0.8)", transformOrigin: "left center" }}
                          >
                            <input
                              type="checkbox"
                              checked={item.active}
                              onChange={(e) =>
                                handleUpdateLink(idx, item.content, e.target.checked)
                              }
                            />
                            <span className="slider round" />
                          </label>
                          <span
                            className={cn(
                              "ui-label font-semibold",
                              item.active ? "text-emerald-400" : "text-muted",
                            )}
                          >
                            {item.active ? "Hoạt động" : "Tắt"}
                          </span>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => handleRemoveLink(idx)}
                          className="h-6 w-6 text-rose-400 hover:text-danger"
                          title="Xóa nội dung"
                        >
                          <i className="fa-solid fa-trash text-xs" />
                        </Button>
                      </div>
                      <textarea
                        value={item.content}
                        onChange={(e) => handleUpdateLink(idx, e.target.value, item.active)}
                        placeholder="Nội dung trả lời..."
                        className="w-full h-16 rounded bg-surface-3 p-2 sm:p-2.5 ui-input text-foreground outline-none border border-border focus:border-accent custom-scrollbar leading-relaxed"
                      />
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* .warning */}
        <div className="rounded-xl border border-border bg-surface-2 px-2 py-3 sm:p-4">
          <div className="flex items-start justify-between gap-2 mb-2">
            <div className="flex flex-col min-w-0 pr-1">
              <span className="ui-subheading text-foreground flex items-center gap-1.5">
                <i className="fa-solid fa-triangle-exclamation text-amber-400 text-xs" /> .warning
              </span>
              <span className="ui-desc text-muted mt-0.5 leading-relaxed">
                Tự động nhắc nhở và cảnh báo thành viên
              </span>
            </div>
            <div className="shrink-0 pt-0.5">
              <label className="gradient-switch scale-90 sm:scale-100 origin-right">
                <input
                  type="checkbox"
                  checked={warningConfig.enabled}
                  onChange={(e) => updateWarning({ enabled: e.target.checked })}
                />
                <span className="slider round" />
              </label>
            </div>
          </div>
          {warningConfig.enabled && (
            <div className="mt-2.5 border-t border-border pt-2.5 flex flex-col gap-3">
              {/* General Items */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="ui-label text-muted font-medium">
                    Danh sách Paragraph chung:
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleAddWarning}
                    className="h-7 px-2.5 ui-pill gap-1"
                  >
                    <i className="fa-solid fa-plus text-xs" /> Thêm
                  </Button>
                </div>
                <div className="flex flex-col gap-2 max-h-60 overflow-y-auto custom-scrollbar pr-1">
                  {warningConfig.generalItems.length === 0 ? (
                    <div className="text-center ui-desc text-muted italic py-3">
                      Chưa có lệnh cảnh báo chung nào.
                    </div>
                  ) : (
                    warningConfig.generalItems.map((item, idx) => (
                      <div
                        key={idx}
                        className="flex flex-col rounded-lg bg-surface-3 p-1.5 sm:p-3 border border-border"
                      >
                        <div className="flex items-center justify-between mb-1.5">
                          <div className="flex items-center gap-2">
                            <label
                              className="gradient-switch"
                              style={{ transform: "scale(0.8)", transformOrigin: "left center" }}
                            >
                              <input
                                type="checkbox"
                                checked={item.active}
                                onChange={(e) =>
                                  handleUpdateWarning(idx, item.content, e.target.checked)
                                }
                              />
                              <span className="slider round" />
                            </label>
                            <span
                              className={cn(
                                "ui-label font-semibold",
                                item.active ? "text-amber-400" : "text-muted",
                              )}
                            >
                              {item.active ? "Hoạt động" : "Tắt"}
                            </span>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => handleRemoveWarning(idx)}
                            className="h-6 w-6 text-rose-400 hover:text-danger"
                            title="Xóa cảnh báo"
                          >
                            <i className="fa-solid fa-trash text-xs" />
                          </Button>
                        </div>
                        <textarea
                          value={item.content}
                          onChange={(e) => handleUpdateWarning(idx, e.target.value, item.active)}
                          placeholder="Nội dung cảnh báo..."
                          className="w-full h-16 rounded bg-surface-3 p-2 sm:p-2.5 ui-input text-foreground outline-none border border-border focus:border-accent custom-scrollbar leading-relaxed"
                        />
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* XP Warning */}
              <div className="rounded-lg bg-surface-3 p-1.5 sm:p-3 border border-border">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="ui-subheading text-muted-2 flex items-center gap-1.5">
                    <i className="fa-solid fa-bolt text-accent" /> Cảnh báo thiếu XP
                  </span>
                  <label
                    className="gradient-switch"
                    style={{ transform: "scale(0.8)", transformOrigin: "right center" }}
                  >
                    <input
                      type="checkbox"
                      checked={warningConfig.xp.enabled}
                      onChange={(e) =>
                        updateWarning({ xp: { ...warningConfig.xp, enabled: e.target.checked } })
                      }
                    />
                    <span className="slider round" />
                  </label>
                </div>
                {warningConfig.xp.enabled && (
                  <div className="flex flex-col gap-2 mt-1.5">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="ui-label uppercase font-bold text-foreground/60 shrink-0 mr-1">
                        Biến:
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          const current = warningConfig.xp.message;
                          updateWarning({
                            xp: {
                              ...warningConfig.xp,
                              message: current + (current ? " " : "") + "{AmountXP}",
                            },
                          });
                        }}
                        className="ui-pill text-danger"
                      >
                        {"{AmountXP}"}
                      </Button>
                    </div>
                    <input
                      type="text"
                      placeholder="Nội dung: Thiếu {AmountXP}..."
                      value={warningConfig.xp.message}
                      onChange={(e) =>
                        updateWarning({ xp: { ...warningConfig.xp, message: e.target.value } })
                      }
                      className="w-full rounded bg-surface-3 px-2.5 py-1.5 sm:px-3 sm:py-2 ui-input text-foreground outline-none border border-border focus:border-accent"
                    />
                    <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2">
                      <span className="ui-label text-muted shrink-0">Ngưỡng AmountXP:</span>
                      <input
                        type="number"
                        min="0"
                        value={warningConfig.xp.amount}
                        onChange={(e) =>
                          updateWarning({
                            xp: { ...warningConfig.xp, amount: Number(e.target.value) || 0 },
                          })
                        }
                        className="w-full sm:flex-1 rounded bg-surface-3 px-2.5 py-1.5 sm:px-3 sm:py-1.5 ui-input text-foreground outline-none border border-border focus:border-accent"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Quest Warning */}
              <div className="rounded-lg bg-surface-3 p-1.5 sm:p-3 border border-border">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="ui-subheading text-muted-2 flex items-center gap-1.5">
                    <i className="fa-solid fa-scroll text-accent" /> Cảnh báo thiếu Quest
                  </span>
                  <label
                    className="gradient-switch"
                    style={{ transform: "scale(0.8)", transformOrigin: "right center" }}
                  >
                    <input
                      type="checkbox"
                      checked={warningConfig.quest.enabled}
                      onChange={(e) =>
                        updateWarning({
                          quest: { ...warningConfig.quest, enabled: e.target.checked },
                        })
                      }
                    />
                    <span className="slider round" />
                  </label>
                </div>
                {warningConfig.quest.enabled && (
                  <div className="flex flex-col gap-2 mt-1.5">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="ui-label uppercase font-bold text-foreground/60 shrink-0 mr-1">
                        Biến:
                      </span>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            const current = warningConfig.quest.message;
                            updateWarning({
                              quest: {
                                ...warningConfig.quest,
                                message: current + (current ? " " : "") + "{AmountQuest}",
                              },
                            });
                          }}
                          className="ui-pill text-accent"
                        >
                          {"{AmountQuest}"}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            const current = warningConfig.quest.message;
                            updateWarning({
                              quest: {
                                ...warningConfig.quest,
                                message: current + (current ? " " : "") + "{Date}",
                              },
                            });
                          }}
                          className="ui-pill text-accent"
                        >
                          {"{Date}"}
                        </Button>
                      </div>
                    </div>
                    <input
                      type="text"
                      placeholder="Nội dung: Thiếu {AmountQuest}..."
                      value={warningConfig.quest.message}
                      onChange={(e) =>
                        updateWarning({
                          quest: { ...warningConfig.quest, message: e.target.value },
                        })
                      }
                      className="w-full rounded bg-surface-3 px-2.5 py-1.5 sm:px-3 sm:py-2 ui-input text-foreground outline-none border border-border focus:border-accent"
                    />
                    <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2">
                      <span className="ui-label text-muted shrink-0">Ngưỡng AmountQuest:</span>
                      <input
                        type="number"
                        min="0"
                        value={warningConfig.quest.amount}
                        onChange={(e) =>
                          updateWarning({
                            quest: { ...warningConfig.quest, amount: Number(e.target.value) || 0 },
                          })
                        }
                        className="w-full sm:flex-1 rounded bg-surface-3 px-2.5 py-1.5 sm:px-3 sm:py-1.5 ui-input text-foreground outline-none border border-border focus:border-accent"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
        <CommandExtraToggles
          commandConfig={commandConfig}
          onChangeCommandConfig={onChangeCommandConfig}
        />
      </div>
    </div>
  );
}
