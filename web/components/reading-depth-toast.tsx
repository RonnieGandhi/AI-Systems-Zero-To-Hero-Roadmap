"use client";

import { useEffect, useState } from "react";
import type { DepthTierInfo } from "@/lib/progress-utils";

export interface ToastData {
  id: string;
  badge: string;
  label: string;
  description: string;
  xp: number;
  timeSpentSeconds: number;
  variant?: string;
  weightApplied?: number;
}

let toastListeners: Array<(toast: ToastData | null) => void> = [];

export function showReadingDepthToast(data: Omit<ToastData, "id">) {
  const toast: ToastData = {
    ...data,
    id: Math.random().toString(36).slice(2),
  };
  toastListeners.forEach((listener) => listener(toast));
}

export function ReadingDepthToastContainer() {
  const [activeToast, setActiveToast] = useState<ToastData | null>(null);

  useEffect(() => {
    const listener = (toast: ToastData | null) => {
      setActiveToast(toast);
    };
    toastListeners.push(listener);

    return () => {
      toastListeners = toastListeners.filter((l) => l !== listener);
    };
  }, []);

  useEffect(() => {
    if (!activeToast) return;
    const timer = setTimeout(() => {
      setActiveToast(null);
    }, 4500);

    return () => clearTimeout(timer);
  }, [activeToast]);

  if (!activeToast) return null;

  const minutes = Math.floor(activeToast.timeSpentSeconds / 60);
  const seconds = activeToast.timeSpentSeconds % 60;
  const formattedTime = minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;

  return (
    <div
      className="fixed bottom-6 right-6 z-50 flex items-center gap-3.5 px-4 py-3.5 rounded-2xl border shadow-2xl backdrop-blur-xl animate-in fade-in slide-in-from-bottom-5 duration-300"
      style={{
        background: "rgba(18, 24, 38, 0.92)",
        borderColor: "rgba(255, 255, 255, 0.12)",
        boxShadow: "0 20px 40px -15px rgba(0, 0, 0, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.1)",
      }}
    >
      <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500/20 to-teal-500/10 border border-emerald-500/30 flex items-center justify-center shrink-0 shadow-inner">
        <span className="text-xl">{activeToast.badge.split(" ").pop() || "⚡️"}</span>
      </div>

      <div className="flex flex-col text-left">
        <div className="flex items-center gap-2">
          <span className="font-bold text-sm text-[var(--fg)] tracking-tight">
            {activeToast.label}
          </span>
          {activeToast.xp > 0 && (
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/20">
              +{activeToast.xp} XP
            </span>
          )}
        </div>
        <div className="text-xs text-[var(--muted)] mt-0.5 flex items-center gap-1.5">
          <span>{activeToast.description}</span>
          {activeToast.timeSpentSeconds > 0 && (
            <>
              <span>•</span>
              <span className="font-mono text-[11px] text-[var(--fg)] opacity-90">{formattedTime}</span>
            </>
          )}
          {activeToast.xp > 0 && activeToast.weightApplied && activeToast.weightApplied > 1 && (
            <>
              <span>•</span>
              <span className="text-[10px] font-semibold text-amber-400">
                {activeToast.weightApplied}x Multiplier
              </span>
            </>
          )}
        </div>
      </div>

      <button
        onClick={() => setActiveToast(null)}
        className="ml-2 text-[var(--muted)] hover:text-[var(--fg)] transition-colors text-sm p-1 rounded-md"
        aria-label="Close notification"
      >
        ✕
      </button>
    </div>
  );
}
