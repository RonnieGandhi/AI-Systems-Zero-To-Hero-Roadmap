"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { BooleanMap } from "@/components/explorer/local-state";
import { getProgressTimestamp } from "@/lib/progress-utils";

interface ProfileHeatmapProps {
  progressMap: BooleanMap;
}

const getLocalYMD = (d: Date) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

export function ProfileHeatmap({ progressMap }: ProfileHeatmapProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  // Aggregate data by date
  const countsByDate = useMemo(() => {
    const counts: Record<string, number> = {};

    Object.values(progressMap).forEach((val) => {
      const ts = getProgressTimestamp(val);
      if (ts) {
        const dateStr = getLocalYMD(new Date(ts)); // YYYY-MM-DD locally
        counts[dateStr] = (counts[dateStr] || 0) + 1;
      }
    });

    return counts;
  }, [progressMap]);

  // Generate rolling last 12 months (aligned to Sunday start, handles leap years & Dec->Jan rollover)
  const calendarData = useMemo(() => {
    const days = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // One calendar year back from today, then snap back to Sunday so rows map cleanly Sun..Sat
    const startDate = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate());
    startDate.setDate(startDate.getDate() - startDate.getDay());

    const cursor = new Date(startDate);
    while (cursor <= today) {
      const d = new Date(cursor);
      const dateStr = getLocalYMD(d);

      const count = countsByDate[dateStr] || 0;
      let level = 0;
      if (count === 1) level = 1;
      else if (count === 2) level = 2;
      else if (count === 3) level = 3;
      else if (count >= 4) level = 4;

      days.push({
        dateStr,
        date: d,
        count,
        level,
      });

      cursor.setDate(cursor.getDate() + 1);
    }

    return days;
  }, [countsByDate]);

  // Scroll to the rightmost (most recent) edge by default
  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollLeft = el.scrollWidth;
    }
  }, [calendarData]);

  const [tooltip, setTooltip] = useState<{ text: string; x: number; y: number } | null>(null);

  // Month labels logic — tracks year+month so Dec (prev year) and Dec (current year) stay distinct,
  // drops cramped leading partial-month labels (< 3 cols before the next month) to avoid overlap,
  // and labels January with the short year when rolling across a year boundary.
  const monthLabels = useMemo(() => {
    const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const raw: { text: string; col: number; year: number; month: number }[] = [];
    let lastKey = "";
    calendarData.forEach((day, index) => {
      const col = Math.floor(index / 7);
      const y = day.date.getFullYear();
      const m = day.date.getMonth();
      const key = `${y}-${m}`;
      if (key !== lastKey) {
        if (raw.length === 0 || raw[raw.length - 1].col !== col) {
          const shortYear = String(y).slice(-2);
          const isNewYear = m === 0 && raw.length > 0 && raw[raw.length - 1].year < y;
          raw.push({
            text: isNewYear ? `${MONTH_NAMES[m]} '${shortYear}` : MONTH_NAMES[m],
            col,
            year: y,
            month: m,
          });
        }
        lastKey = key;
      }
    });

    // Drop overlapping labels (especially a tiny partial month at col 0 right before the next month)
    const filtered = raw.filter((lbl, i) => {
      if (i === 0 && raw.length > 1 && raw[1].col - lbl.col < 3) {
        return false;
      }
      return true;
    });

    return filtered;
  }, [calendarData]);

  const handleMouseEnter = (e: React.MouseEvent, day: { date: Date; count: number }) => {
    const rect = (e.target as HTMLElement).getBoundingClientRect();
    const formattedDate = day.date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    setTooltip({
      text: `${day.count} ${day.count === 1 ? "submission" : "submissions"} on ${formattedDate}`,
      x: rect.left + rect.width / 2,
      y: rect.top - 8,
    });
  };

  return (
    <div className="relative w-full">
      <div
        ref={scrollRef}
        className="w-full overflow-x-auto pb-1 pr-2"
        onScroll={() => setTooltip(null)}
      >
        <div className="flex flex-col min-w-max mx-auto w-fit">
          {/* Month Labels */}
          <div className="flex text-xs text-[var(--muted)] font-medium mb-2 relative h-4 ml-[36px]">
            {monthLabels.map((lbl, i) => (
              <div key={`${lbl.year}-${lbl.month}-${i}`} className="absolute whitespace-nowrap" style={{ left: `${lbl.col * 16}px` }}>
                {lbl.text}
              </div>
            ))}
          </div>

          <div className="flex items-center">
            {/* Day Labels Grid - sticky on the left so Mon/Wed/Fri stay visible when scrolled right */}
            <div className="grid grid-rows-7 gap-[4px] text-[10px] text-[var(--muted)] font-medium pr-2 select-none w-[36px] shrink-0 sticky left-0 z-10 bg-[var(--bg-panel)]">
              <span className="h-[12px] leading-none flex items-center"></span>
              <span className="h-[12px] leading-none flex items-center">Mon</span>
              <span className="h-[12px] leading-none flex items-center"></span>
              <span className="h-[12px] leading-none flex items-center">Wed</span>
              <span className="h-[12px] leading-none flex items-center"></span>
              <span className="h-[12px] leading-none flex items-center">Fri</span>
              <span className="h-[12px] leading-none flex items-center"></span>
            </div>

            {/* The Grid */}
            <div className="grid grid-rows-7 grid-flow-col gap-[4px]">
              {calendarData.map((day, i) => (
                <div
                  key={day.dateStr || i}
                  className={`w-[12px] h-[12px] rounded-[3px] transition-all duration-200 cursor-crosshair
                    ${day.level === 0 ? "bg-[color-mix(in_srgb,var(--line),transparent_60%)] border border-[color-mix(in_srgb,var(--line),transparent_20%)] hover:bg-[color-mix(in_srgb,var(--line),transparent_40%)]" : ""}
                    ${day.level === 1 ? "bg-[color-mix(in_srgb,var(--primary),transparent_75%)] hover:opacity-80" : ""}
                    ${day.level === 2 ? "bg-[color-mix(in_srgb,var(--primary),transparent_50%)] hover:opacity-80" : ""}
                    ${day.level === 3 ? "bg-[color-mix(in_srgb,var(--primary),transparent_25%)] hover:opacity-80" : ""}
                    ${day.level === 4 ? "bg-[var(--primary)] hover:opacity-80 shadow-[0_0_8px_color-mix(in_srgb,var(--primary),transparent_70%)]" : ""}
                  `}
                  onMouseEnter={(e) => handleMouseEnter(e, day)}
                  onMouseLeave={() => setTooltip(null)}
                />
              ))}
            </div>
          </div>

          {/* Legend */}
          <div className="flex items-center justify-end w-full mt-6 text-xs text-[var(--muted)] font-medium gap-2 pr-1">
            <span>Less</span>
            <div className="flex gap-[4px]">
              <div className="w-[12px] h-[12px] rounded-[3px] bg-[color-mix(in_srgb,var(--line),transparent_60%)] border border-[color-mix(in_srgb,var(--line),transparent_20%)]"></div>
              <div className="w-[12px] h-[12px] rounded-[3px] bg-[color-mix(in_srgb,var(--primary),transparent_75%)]"></div>
              <div className="w-[12px] h-[12px] rounded-[3px] bg-[color-mix(in_srgb,var(--primary),transparent_50%)]"></div>
              <div className="w-[12px] h-[12px] rounded-[3px] bg-[color-mix(in_srgb,var(--primary),transparent_25%)]"></div>
              <div className="w-[12px] h-[12px] rounded-[3px] bg-[var(--primary)] shadow-[0_0_4px_color-mix(in_srgb,var(--primary),transparent_70%)]"></div>
            </div>
            <span>More</span>
          </div>
        </div>
      </div>

      {/* Tooltip (fixed so it never clips inside horizontal scroll) */}
      {tooltip && (
        <div
          className="fixed z-50 bg-[var(--fg)] text-[var(--bg)] font-semibold tracking-wide text-xs py-1.5 px-3 rounded-md shadow-xl pointer-events-none transform -translate-x-1/2 -translate-y-full whitespace-nowrap"
          style={{ left: tooltip.x, top: tooltip.y }}
        >
          {tooltip.text}
          <div className="absolute left-1/2 bottom-0 transform -translate-x-1/2 translate-y-1/2 rotate-45 w-2 h-2 bg-[var(--fg)]"></div>
        </div>
      )}
    </div>
  );
}
