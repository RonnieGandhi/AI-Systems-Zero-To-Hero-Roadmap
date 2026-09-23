"use client";

import { useMemo, useState } from "react";
import type { BooleanMap } from "@/components/explorer/local-state";

interface ProfileHeatmapProps {
  progressMap: BooleanMap;
}

const getLocalYMD = (d: Date) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

import { getProgressTimestamp } from "@/lib/progress-utils";

export function ProfileHeatmap({ progressMap }: ProfileHeatmapProps) {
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

  // Generate last 364 days (52 weeks * 7 days)
  const calendarData = useMemo(() => {
    const days = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const dayOfWeek = today.getDay(); // 0 = Sunday, 6 = Saturday
    const daysToGenerate = 364 + dayOfWeek + 1; 
    
    const startDate = new Date(today);
    startDate.setDate(today.getDate() - daysToGenerate + 1);

    for (let i = 0; i < daysToGenerate; i++) {
      const d = new Date(startDate);
      d.setDate(startDate.getDate() + i);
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
        level
      });
    }

    return days;
  }, [countsByDate]);

  const [tooltip, setTooltip] = useState<{ text: string; x: number; y: number } | null>(null);

  // Month labels logic
  const monthLabels = useMemo(() => {
    const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const labels: { text: string; col: number }[] = [];
    let lastMonth = -1;
    calendarData.forEach((day, index) => {
      const col = Math.floor(index / 7);
      const m = day.date.getMonth();
      if (m !== lastMonth) { 
        if (labels.length === 0 || labels[labels.length - 1].col !== col) {
          labels.push({ text: MONTH_NAMES[m], col });
        }
        lastMonth = m;
      }
    });
    return labels;
  }, [calendarData]);

  const handleMouseEnter = (e: React.MouseEvent, day: any) => {
    const rect = (e.target as HTMLElement).getBoundingClientRect();
    const formattedDate = day.date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    setTooltip({
      text: `${day.count} ${day.count === 1 ? 'submission' : 'submissions'} on ${formattedDate}`,
      x: rect.left + window.scrollX + rect.width / 2,
      y: rect.top + window.scrollY - 8
    });
  };

  return (
    <div className="relative w-full flex flex-col items-end sm:items-center">
      <div className="flex flex-col max-w-full">
        {/* Month Labels */}
        <div className="flex text-xs text-[var(--muted)] font-medium mb-2 relative h-4 ml-[36px]">
          {monthLabels.map((lbl, i) => (
            <div key={i} className="absolute whitespace-nowrap" style={{ left: `${lbl.col * 16}px` }}>
              {lbl.text}
            </div>
          ))}
        </div>

        <div className="flex items-center">
          {/* Day Labels Grid - 7 rows matching heatmap grid 1:1 */}
          <div className="grid grid-rows-7 gap-[4px] text-[10px] text-[var(--muted)] font-medium mr-2 select-none w-[28px]">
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
                key={i}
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
        <div className="flex items-center justify-end w-full mt-6 text-xs text-[var(--muted)] font-medium gap-2 px-1">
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

      {/* Tooltip */}
      {tooltip && (
        <div 
          className="absolute z-50 bg-[var(--fg)] text-[var(--bg)] font-semibold tracking-wide text-xs py-1.5 px-3 rounded-md shadow-xl pointer-events-none transform -translate-x-1/2 -translate-y-full whitespace-nowrap"
          style={{ left: tooltip.x, top: tooltip.y }}
        >
          {tooltip.text}
          <div className="absolute left-1/2 bottom-0 transform -translate-x-1/2 translate-y-1/2 rotate-45 w-2 h-2 bg-[var(--fg)]"></div>
        </div>
      )}
    </div>
  );
}
