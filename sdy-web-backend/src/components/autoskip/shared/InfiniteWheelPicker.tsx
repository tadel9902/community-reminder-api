import React, { useEffect, useRef, useCallback } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

interface InfiniteWheelPickerProps {
  total: number;
  value: number;
  onChange: (value: number) => void;
  label?: string;
  itemHeight?: number;
  visibleCount?: number;
}

const SETS = 5;
const MIDDLE_SET = 2;

export function InfiniteWheelPicker({
  total,
  value,
  onChange,
  label,
  itemHeight = 40,
  visibleCount = 5,
}: InfiniteWheelPickerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const isInteractingRef = useRef(false);
  const isProgrammaticScrollRef = useRef(false);
  const snapTimerRef = useRef<NodeJS.Timeout | null>(null);
  const wheelTimerRef = useRef<NodeJS.Timeout | null>(null);
  const lastEmittedValueRef = useRef(value);

  const containerHeight = itemHeight * visibleCount;
  const paddingY = (containerHeight - itemHeight) / 2;
  const setHeight = total * itemHeight;

  // Khởi tạo vị trí cuộn ban đầu về set ở giữa
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const targetPos = setHeight * MIDDLE_SET + value * itemHeight;
    isProgrammaticScrollRef.current = true;
    el.style.scrollBehavior = "auto";
    el.scrollTop = targetPos;

    const raf = requestAnimationFrame(() => {
      isProgrammaticScrollRef.current = false;
    });

    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Chỉ chạy 1 lần khi mount

  // Đồng bộ vị trí cuộn khi value thay đổi từ bên ngoài (không phải do picker emit)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let timer: NodeJS.Timeout | null = null;

    // Nếu giá trị trùng với giá trị vừa emit ra thì KHÔNG can thiệp scroll
    if (value === lastEmittedValueRef.current) {
      return () => {};
    }

    lastEmittedValueRef.current = value;

    if (!isInteractingRef.current) {
      const targetPos = setHeight * MIDDLE_SET + value * itemHeight;
      isProgrammaticScrollRef.current = true;
      el.style.scrollBehavior = "smooth";
      el.scrollTop = targetPos;

      timer = setTimeout(() => {
        isProgrammaticScrollRef.current = false;
      }, 200);
    }

    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [value, setHeight, itemHeight]);

  // Kiểm tra và giữ vùng cuộn luôn ở các set trung tâm (Infinite Loop Check)
  const checkInfiniteLoop = useCallback(() => {
    const el = containerRef.current;
    if (!el || isInteractingRef.current) return;

    const currentScroll = el.scrollTop;
    if (currentScroll < setHeight * 1.2 || currentScroll > setHeight * 3.8) {
      const relativeOffset = ((currentScroll % setHeight) + setHeight) % setHeight;
      el.style.scrollBehavior = "auto";
      el.scrollTop = setHeight * MIDDLE_SET + relativeOffset;
    }
  }, [setHeight]);

  // Xử lý sự kiện scroll
  const handleScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;

    if (isProgrammaticScrollRef.current) return;

    const currentScroll = el.scrollTop;
    const rawIndex = Math.round(currentScroll / itemHeight);
    const activeVal = ((rawIndex % total) + total) % total;

    if (activeVal !== lastEmittedValueRef.current) {
      lastEmittedValueRef.current = activeVal;
      onChange(activeVal);
    }

    if (snapTimerRef.current) clearTimeout(snapTimerRef.current);

    snapTimerRef.current = setTimeout(() => {
      if (!isInteractingRef.current && el) {
        const snapTarget = Math.round(el.scrollTop / itemHeight) * itemHeight;
        if (Math.abs(el.scrollTop - snapTarget) > 1) {
          el.style.scrollBehavior = "smooth";
          el.scrollTo({ top: snapTarget });

          setTimeout(() => {
            if (el) {
              el.style.scrollBehavior = "auto";
              checkInfiniteLoop();
            }
          }, 180);
        } else {
          checkInfiniteLoop();
        }
      }
    }, 120);
  }, [itemHeight, total, onChange, checkInfiniteLoop]);

  // Cleanup timers khi unmount
  useEffect(() => {
    return () => {
      if (snapTimerRef.current) clearTimeout(snapTimerRef.current);
      if (wheelTimerRef.current) clearTimeout(wheelTimerRef.current);
    };
  }, []);

  const handleTouchStart = () => {
    isInteractingRef.current = true;
    if (snapTimerRef.current) clearTimeout(snapTimerRef.current);
    if (containerRef.current) {
      containerRef.current.style.scrollBehavior = "auto";
    }
  };

  const handleTouchEnd = () => {
    isInteractingRef.current = false;
    handleScroll();
  };

  const handleWheel = () => {
    isInteractingRef.current = true;
    if (wheelTimerRef.current) clearTimeout(wheelTimerRef.current);
    wheelTimerRef.current = setTimeout(() => {
      isInteractingRef.current = false;
      handleScroll();
    }, 150);
  };

  // Click vào số để chọn trực tiếp ngay lập tức
  const handleItemClick = (itemVal: number) => {
    const el = containerRef.current;
    if (!el) return;

    // Cập nhật giá trị ngay lập tức
    lastEmittedValueRef.current = itemVal;
    onChange(itemVal);

    const currentScroll = el.scrollTop;
    const currentVal = ((Math.round(currentScroll / itemHeight) % total) + total) % total;
    let diff = itemVal - currentVal;

    // Tìm đường đi ngắn nhất quanh vòng xoay
    if (diff > total / 2) diff -= total;
    if (diff < -total / 2) diff += total;

    const targetPos = Math.round(currentScroll / itemHeight) * itemHeight + diff * itemHeight;
    el.style.scrollBehavior = "smooth";
    el.scrollTo({ top: targetPos });

    if (snapTimerRef.current) clearTimeout(snapTimerRef.current);
    snapTimerRef.current = setTimeout(() => {
      if (el) {
        el.style.scrollBehavior = "auto";
        checkInfiniteLoop();
      }
    }, 250);
  };

  // Nút tăng/giảm trực tiếp 1 bước
  const handleStep = (direction: -1 | 1) => {
    const nextVal = (value + direction + total) % total;
    handleItemClick(nextVal);
  };

  const pad = (n: number) => String(n).padStart(2, "0");

  return (
    <div className="flex flex-col items-center min-w-0 flex-1">
      {label && (
        <span className="text-[11px] text-center text-muted mb-1 font-medium select-none">
          {label}
        </span>
      )}

      {/* Nút bấm tăng/giảm phía trên (▲) */}
      <Button
        type="button"
        variant="ghost"
        onClick={() => handleStep(-1)}
        className="h-7 w-full rounded-b-none rounded-t-md py-1 text-[10px] text-muted"
        title="Giảm 1 đơn vị"
      >
        <i className="fa-solid fa-chevron-up" />
      </Button>

      <div
        className="relative w-full select-none overflow-hidden rounded-md border border-border bg-input"
        style={{ height: `${containerHeight}px` }}
      >
        {/* Thanh chọn cố định ở giữa (Selection Bar) đặt z-0 ở phía sau các chữ số */}
        <div
          className="pointer-events-none absolute left-1.5 right-1.5 z-0 rounded-md border border-primary/40 bg-primary/10"
          style={{
            top: `${paddingY}px`,
            height: `${itemHeight}px`,
          }}
        />

        {/* Lớp phủ mờ gradient 2 đầu */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 h-8 bg-gradient-to-b from-surface-2 via-surface-2/80 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-8 bg-gradient-to-t from-surface-2 via-surface-2/80 to-transparent" />

        {/* Scroll Container đặt z-10 để các số luôn nổi bật trên thanh chọn */}
        <div
          ref={containerRef}
          onScroll={handleScroll}
          onWheel={handleWheel}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          onMouseDown={() => {
            isInteractingRef.current = true;
          }}
          onMouseUp={() => {
            isInteractingRef.current = false;
            handleScroll();
          }}
          className="h-full w-full overflow-y-auto no-scrollbar touch-pan-y relative z-10 overscroll-contain"
          style={{
            scrollbarWidth: "none",
            msOverflowStyle: "none",
          }}
        >
          <div style={{ paddingTop: `${paddingY}px`, paddingBottom: `${paddingY}px` }}>
            {Array.from({ length: SETS }).map((_, setIdx) => (
              <div key={`set-${setIdx}`} className="flex flex-col">
                {Array.from({ length: total }, (_, i) => i).map((i) => {
                  const isCurrent = i === value;
                  return (
                    <div
                      key={`item-${setIdx}-${i}`}
                      onClick={() => handleItemClick(i)}
                      style={{ height: `${itemHeight}px` }}
                      className={cn(
                        "flex items-center justify-center cursor-pointer transition-colors select-none text-center tabular-nums",
                        isCurrent
                          ? "text-foreground font-extrabold text-base sm:text-lg scale-105"
                          : "text-muted font-medium text-xs sm:text-sm hover:text-muted-2",
                      )}
                    >
                      {pad(i)}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Nút bấm tăng/giảm phía dưới (▼) */}
      <Button
        type="button"
        variant="ghost"
        onClick={() => handleStep(1)}
        className="h-7 w-full rounded-b-md rounded-t-none py-1 text-[10px] text-muted"
        title="Tăng 1 đơn vị"
      >
        <i className="fa-solid fa-chevron-down" />
      </Button>
    </div>
  );
}
