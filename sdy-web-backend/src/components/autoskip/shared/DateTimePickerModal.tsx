import React, { useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { InfiniteWheelPicker } from "./InfiniteWheelPicker";

interface DateTimePickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (date: Date) => void;
  initialDate?: Date | undefined;
  title?: string | undefined;
}

const WEEKDAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

export function DateTimePickerModal({
  isOpen,
  onClose,
  onConfirm,
  initialDate,
  title = "Chọn Lịch & Giờ Hẹn",
}: DateTimePickerModalProps) {
  if (!isOpen || typeof document === "undefined") return null;

  return createPortal(
    <DateTimePickerContent
      onClose={onClose}
      onConfirm={onConfirm}
      initialDate={initialDate}
      title={title}
    />,
    document.body,
  );
}

function DateTimePickerContent({
  onClose,
  onConfirm,
  initialDate,
  title,
}: Omit<DateTimePickerModalProps, "isOpen">) {
  // Khởi tạo chính xác theo mốc ngày đã set up
  const initialValidDate = React.useMemo(() => {
    if (initialDate && !isNaN(initialDate.getTime())) {
      return new Date(initialDate);
    }
    return new Date(Date.now() + 60 * 60 * 1000);
  }, [initialDate]);

  const [selectedDate, setSelectedDate] = useState<Date>(initialValidDate);
  const [viewYear, setViewYear] = useState<number>(initialValidDate.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(initialValidDate.getMonth());
  const [selectedHour, setSelectedHour] = useState<number>(initialValidDate.getHours());
  const [selectedMinute, setSelectedMinute] = useState<number>(initialValidDate.getMinutes());

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

  // Tạo cố định 42 ô lịch (6 hàng x 7 cột) để layout luôn ổn định
  const calendarCells: (number | null)[] = [];
  for (let i = 0; i < 42; i++) {
    const dayNum = i - firstDayOfWeek + 1;
    if (i < firstDayOfWeek || dayNum > daysInMonth) {
      calendarCells.push(null);
    } else {
      calendarCells.push(dayNum);
    }
  }

  const handleSelectDay = (dayNum: number) => {
    const newDate = new Date(viewYear, viewMonth, dayNum);
    setSelectedDate(newDate);

    // Nếu chọn ngày hôm nay mà mốc giờ/phút hiện tại đã qua, tự động bump sang giờ tương lai
    const checkDate = new Date(viewYear, viewMonth, dayNum, selectedHour, selectedMinute, 0, 0);
    if (checkDate.getTime() <= Date.now()) {
      const future = new Date(Date.now() + 60 * 60 * 1000);
      setSelectedHour(future.getHours());
      setSelectedMinute(future.getMinutes());
    }
  };

  const handleConfirm = () => {
    const result = new Date(
      selectedDate.getFullYear(),
      selectedDate.getMonth(),
      selectedDate.getDate(),
      selectedHour,
      selectedMinute,
      0,
      0,
    );

    if (result.getTime() <= Date.now()) {
      toast.error("Không thể chọn thời gian trong quá khứ!");
      return;
    }

    onConfirm(result);
    onClose();
  };

  const pad = (n: number) => String(n).padStart(2, "0");
  const previewStr = `${pad(selectedHour)}:${pad(selectedMinute)} - ${pad(selectedDate.getDate())}/${pad(selectedDate.getMonth() + 1)}/${selectedDate.getFullYear()}`;

  const today = new Date();

  // Kiểm tra nếu thời gian được chọn đã ở trong quá khứ
  const isPastTime =
    new Date(
      selectedDate.getFullYear(),
      selectedDate.getMonth(),
      selectedDate.getDate(),
      selectedHour,
      selectedMinute,
      0,
      0,
    ).getTime() <= Date.now();

  return (
    <div
      className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/80 p-3 sm:p-4 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="relative flex w-full max-w-2xl max-h-[90vh] flex-col overflow-hidden rounded-2xl border border-border bg-surface text-foreground shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header (shrink-0) */}
        <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3.5">
          <div>
            <h3 className="flex items-center gap-2 text-base sm:text-lg font-bold text-foreground">
              <i className="fa-solid fa-calendar-days text-success" />
              {title}
            </h3>
            <p className="mt-0.5 text-xs text-muted-2">Chọn ngày trên lịch và cuộn/chọn giờ phút</p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            className="h-8 w-8 text-muted hover:text-foreground"
            aria-label="Đóng"
          >
            <i className="fa-solid fa-xmark text-sm" />
          </Button>
        </div>

        {/* Modal Body: Calendar bên trái, Giờ & Phút bên phải - Đảm bảo flex-1 min-h-0 overflow-y-auto để footer luôn cố định */}
        <div className="grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-border flex-1 min-h-0 overflow-y-auto custom-scrollbar">
          {/* --- KHỐI LỊCH (CALENDAR) --- */}
          <div className="md:col-span-7 p-4 sm:p-5 flex flex-col gap-2.5 bg-surface-2">
            {/* Header tháng/năm */}
            <div className="flex items-center justify-between px-1 h-9">
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={handlePrevMonth}
                className="h-8 w-8"
                title="Tháng trước"
              >
                <i className="fa-solid fa-chevron-left text-xs" />
              </Button>

              <span className="font-bold text-sm text-foreground min-w-[140px] text-center select-none">
                Tháng {viewMonth + 1}, {viewYear}
              </span>

              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={handleNextMonth}
                className="h-8 w-8"
                title="Tháng sau"
              >
                <i className="fa-solid fa-chevron-right text-xs" />
              </Button>
            </div>

            {/* Thứ trong tuần */}
            <div className="grid grid-cols-7 text-center text-xs font-semibold text-muted py-1">
              {WEEKDAYS.map((wd) => (
                <div key={wd} className="select-none">
                  {wd}
                </div>
              ))}
            </div>

            {/* Lưới 42 ô ngày cố định 6 hàng x 7 cột */}
            <div className="grid grid-cols-7 grid-rows-6 gap-1 h-[228px] sm:h-[240px]">
              {calendarCells.map((dayNum, idx) => {
                if (dayNum === null) {
                  return <div key={`cell-${idx}`} className="h-full w-full" />;
                }

                // Kiểm tra ngày trong quá khứ: chỉ tính là quá khứ nếu đã hết ngày hôm đó
                const endOfCellDay = new Date(
                  viewYear,
                  viewMonth,
                  dayNum,
                  23,
                  59,
                  59,
                  999,
                ).getTime();
                const isPast = endOfCellDay < Date.now();

                const isToday =
                  today.getDate() === dayNum &&
                  today.getMonth() === viewMonth &&
                  today.getFullYear() === viewYear;

                const isSelected =
                  selectedDate.getDate() === dayNum &&
                  selectedDate.getMonth() === viewMonth &&
                  selectedDate.getFullYear() === viewYear;

                return (
                  <button
                    key={`cell-${idx}`}
                    type="button"
                    disabled={isPast}
                    onClick={() => handleSelectDay(dayNum)}
                    className={cn(
                      "h-full w-full rounded-lg text-xs font-medium transition-colors flex items-center justify-center select-none cursor-pointer",
                      isPast && "opacity-20 cursor-not-allowed text-muted",
                      !isPast &&
                        !isSelected &&
                        "text-muted-2 hover:bg-surface-3 hover:text-foreground active:scale-95",
                      isToday && !isSelected && "border border-success/60 text-success font-bold",
                      isSelected && "bg-primary text-primary-foreground font-bold shadow-sm",
                    )}
                  >
                    {dayNum}
                  </button>
                );
              })}
            </div>
          </div>

          {/* --- KHỐI GIỜ & PHÚT CUỘN VÔ HẠN (WHEEL PICKER) --- */}
          <div className="md:col-span-5 p-4 sm:p-5 flex flex-col bg-surface">
            <div className="text-center pb-2 border-b border-border text-xs font-bold text-muted tracking-wider">
              GIỜ : PHÚT
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2 flex-1 items-center justify-center">
              {/* Cột Giờ (00 - 23) Cuộn Vô Hạn */}
              <InfiniteWheelPicker
                total={24}
                value={selectedHour}
                onChange={setSelectedHour}
                label="Giờ (00 - 23)"
                itemHeight={38}
                visibleCount={5}
              />

              {/* Cột Phút (00 - 59) Cuộn Vô Hạn */}
              <InfiniteWheelPicker
                total={60}
                value={selectedMinute}
                onChange={setSelectedMinute}
                label="Phút (00 - 59)"
                itemHeight={38}
                visibleCount={5}
              />
            </div>
          </div>
        </div>

        {/* Footer (shrink-0, luôn luôn hiển thị ở đáy card) */}
        <div className="flex shrink-0 flex-col sm:flex-row sm:items-center justify-between border-t border-border bg-surface-2 px-5 py-3.5 gap-3 z-30">
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center gap-1.5 text-xs text-muted">
              <span>Đã chọn:</span>
              <span
                className={cn("font-semibold text-sm", isPastTime ? "text-danger" : "text-success")}
              >
                {previewStr}
              </span>
            </div>
            {isPastTime && (
              <span className="text-[11px] text-danger font-medium flex items-center gap-1">
                <i className="fa-solid fa-triangle-exclamation" />
                Thời gian đã qua, vui lòng chọn mốc tương lai
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto">
            <Button variant="outline" size="sm" onClick={onClose}>
              Hủy
            </Button>
            <Button
              variant="default"
              size="sm"
              onClick={handleConfirm}
              disabled={isPastTime}
              className={cn(isPastTime && "opacity-50 cursor-not-allowed")}
            >
              <i className="fa-solid fa-check text-xs mr-1.5" />
              Xác nhận
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
