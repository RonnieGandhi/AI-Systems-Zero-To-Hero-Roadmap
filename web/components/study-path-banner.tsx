"use client";

import { useEffect, useState } from "react";
import Link from "@/components/link";
import { usePathname } from "next/navigation";
import {
  getLearningPathPlan,
  getMachineCodingPathPlan,
  readStudyOnboarding,
  STUDY_ONBOARDING_KEY,
  type StudyOnboardingState,
} from "@/lib/learning-path";
import { SHEET_PROBLEM_IDS } from "@/lib/sheet-ids";
import type { SheetKey } from "@/lib/types";
import { useLocalStorageMap } from "@/components/explorer/local-state";
import { isProgressCompleted } from "@/lib/progress-utils";

type ProgressMap = Record<string, boolean | number>;

const BANNER_DISMISS_KEY = "tdr_prep_banner_dismissed";

function sheetFromPath(pathname: string): SheetKey | null {
  const m = pathname.match(/\/(system-design|machine-coding)\/sheets\/(arch25|arch50|arch75|archAll|maco30|maco60|macoAll)/);
  return m ? (m[2] as SheetKey) : null;
}

function countSheetProgress(
  sheetKey: SheetKey,
  progress: ProgressMap,
): { done: number; total: number } {
  const ids = (SHEET_PROBLEM_IDS as Record<string, readonly string[]>)[sheetKey];
  if (!ids?.length) return { done: 0, total: 0 };
  const done = ids.filter((id: string) => isProgressCompleted(progress[id])).length;
  return { done, total: ids.length };
}

function formatSheetLabel(key: string): string {
  if (key === "archAll") return "Arch All";
  if (key === "macoAll") return "MaCo All";
  return key.replace("arch", "Arch ").replace("maco", "MaCo ");
}

function isDeepContentPage(pathname: string): boolean {
  return (
    pathname.includes("/system-design/problems/") ||
    pathname.includes("/system-design/core-concepts/") ||
    pathname.includes("/machine-coding/problems/") ||
    pathname.includes("/machine-coding/design-patterns/")
  );
}

function isRelevantArticle(pathname: string): boolean {
  return (
    pathname.startsWith("/system-design/") ||
    pathname.startsWith("/machine-coding/") ||
    pathname.startsWith("/sheets/")
  );
}

export function StudyPathBanner() {
  const pathname = usePathname();
  const [state, setState] = useState<StudyOnboardingState | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const progress = useLocalStorageMap<ProgressMap>("hld-progress");

  useEffect(() => {
    const load = () => setState(readStudyOnboarding());
    load();
    try {
      setDismissed(sessionStorage.getItem(BANNER_DISMISS_KEY) === "1");
    } catch {
      /* ignore */
    }
    window.addEventListener("tdr-study-onboarding-change", load);
    window.addEventListener("storage", load);
    return () => {
      window.removeEventListener("tdr-study-onboarding-change", load);
      window.removeEventListener("storage", load);
    };
  }, []);

  if (!state?.completed) return null;
  if (pathname === "/prep-plan" || pathname.startsWith("/prep-plan/")) return null;
  if (!isDeepContentPage(pathname)) return null;
  if (!isRelevantArticle(pathname)) return null;
  if (dismissed) return null;

  const activeRound = pathname?.includes("machine-coding") ? "machine-coding" : "system-design";
  const plan = activeRound === "machine-coding" ? getMachineCodingPathPlan(state.timeline) : getLearningPathPlan(state.timeline);
  const currentSheet = sheetFromPath(pathname);
  const displaySheet = currentSheet ?? plan.primarySheet;
  const displayProgress = countSheetProgress(displaySheet, progress);
  const onPlanSheet = currentSheet === plan.primarySheet;

  let locationLabel = "Problem walkthrough";
  if (pathname.includes("/core-concepts/")) locationLabel = "Core concept";
  else if (currentSheet) locationLabel = formatSheetLabel(currentSheet);

  const dismiss = () => {
    try {
      sessionStorage.setItem(BANNER_DISMISS_KEY, "1");
    } catch {
      /* ignore */
    }
    setDismissed(true);
  };

  const resetPlan = () => {
    localStorage.removeItem(STUDY_ONBOARDING_KEY);
    window.dispatchEvent(new CustomEvent("tdr-study-onboarding-change"));
    window.location.href = "/prep-plan";
  };

  return (
    <div className="w-full px-4 sm:px-6 pt-2 pb-6">
      <div
        className="max-w-5xl mx-auto flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 p-4 rounded-xl border border-[var(--line)] shadow-sm"
        style={{ background: "color-mix(in srgb, var(--accent-2), transparent 96%)" }}
      >
        <div className="flex-1 min-w-0 stack-sm gap-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] font-bold uppercase tracking-widest text-[var(--accent-2)]">
              Prep plan
            </span>
            <span className="text-xs text-[var(--muted)]">· {plan.title}</span>
          </div>
          <p className="text-sm text-[var(--fg)] leading-snug">
            <span className="font-medium">{locationLabel}</span>
            {displayProgress.total > 0 ? (
              <span className="text-[var(--muted)]">
                {" "}
                · {formatSheetLabel(displaySheet)}: {displayProgress.done}/{displayProgress.total}
              </span>
            ) : null}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <Link
            prefetch={false}
            href="/prep-plan"
            className="home-cta home-cta-secondary text-xs !px-3 !py-1.5"
          >
            View plan →
          </Link>
          <button
            type="button"
            onClick={resetPlan}
            className="text-xs text-muted hover:text-[var(--fg)] underline px-1"
          >
            Change
          </button>
          <button
            type="button"
            onClick={dismiss}
            className="p-1.5 rounded-md text-muted hover:text-[var(--fg)] hover:bg-[var(--bg-panel-hover)] transition-colors"
            aria-label="Dismiss prep plan reminder for this session"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}
