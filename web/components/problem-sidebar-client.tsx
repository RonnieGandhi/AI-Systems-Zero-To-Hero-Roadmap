"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import Link from "@/components/link";
import { useLocalStorageMap, saveMap, emitLocalStorageUpdate, type BooleanMap } from "@/components/explorer/local-state";
import { useArticleTimer } from "@/components/use-article-timer";
import { isProgressCompleted, createProgressMetric, calculateReadingDepthTier, getProgressTimeSpent } from "@/lib/progress-utils";
import { showReadingDepthToast } from "@/components/reading-depth-toast";
import { getTrack, isTrackKey, type TrackKey, type TrackXpWeight } from "@/lib/tracks";

export type SidebarProblem = {
  id: string;
  slug: string;
  title: string;
  category: string;
  type?: "problem" | "core-concept" | "design-pattern" | "technologies" | "playbooks" | TrackKey;
  difficulty?: "easy" | "medium" | "hard" | number;
  targetLevel?: "senior" | "staff";
  readTime?: number;
  /** Set for AI stack topics, whose XP weight comes from the topic and not the reader's depth setting. */
  xpWeight?: TrackXpWeight;
};

function formatCategory(cat: string) {
  if (cat.includes(" ")) return cat;
  return cat
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export type SidebarSheet = {
  key: string;
  name: string;
  problemIds: string[];
};

interface ProblemSidebarClientProps {
  round: "system-design" | "machine-coding" | TrackKey;
  activeSlug?: string;
  problems: SidebarProblem[];
  sheets: SidebarSheet[];
}

export function ProblemSidebarClient({ round, activeSlug, problems, sheets }: ProblemSidebarClientProps) {
  const { sessionSeconds } = useArticleTimer(activeSlug);
  const storageKey = `preferred-sheet-${round}`;
  const [selectedSheet, setSelectedSheet] = useState<string>(() => {
    const activeId = problems.find((p) => p.slug === activeSlug)?.id;
    return (sheets.find((s) => activeId && s.problemIds.includes(activeId)) ?? sheets[0])?.key;
  });
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  
  const isFirstScrollRender = useRef(true);
  const isHydratedRef = useRef(false);
  const prevActiveSlugRef = useRef(activeSlug);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    let nextSheet = selectedSheet;
    let didNavigate = activeSlug !== prevActiveSlugRef.current;
    
    if (!isHydratedRef.current) {
      try {
        const saved = localStorage.getItem(storageKey);
        if (saved && sheets.some(s => s.key === saved)) {
          nextSheet = saved;
        }
      } catch(e) {}
      isHydratedRef.current = true;
      didNavigate = true; // Force validation on mount
    }

    if (didNavigate && activeSlug) {
      const activeProblem = problems.find((p) => p.slug === activeSlug);
      if (activeProblem) {
        const sheetObj = sheets.find(s => s.key === nextSheet);
        // If current preferred sheet doesn't contain the problem, switch to one that does
        if (!sheetObj || !sheetObj.problemIds.includes(activeProblem.id)) {
          const matching = sheets.find(s => s.problemIds.includes(activeProblem.id));
          if (matching) {
            nextSheet = matching.key;
          }
        }
      }
    }

    if (nextSheet !== selectedSheet) {
      setSelectedSheet(nextSheet);
    }
    
    if (didNavigate) {
      try { localStorage.setItem(storageKey, nextSheet); } catch(e) {}
    }

    prevActiveSlugRef.current = activeSlug;
  }, [activeSlug, problems, selectedSheet, sheets, storageKey]);

  const activeSheet = sheets.find((s) => s.key === selectedSheet) || sheets[0];
  const visibleProblems = useMemo(() => {
    if (!activeSheet) return [];
    return activeSheet.problemIds
      .map((id) => problems.find((p) => p.id === id))
      .filter((p): p is SidebarProblem => Boolean(p));
  }, [activeSheet, problems]);

  const hldProgressMap = useLocalStorageMap<Record<string, any>>("hld-progress");
  const hldCoreProgressMap = useLocalStorageMap<Record<string, any>>("hld-core-progress");
  const mcProgressMap = useLocalStorageMap<Record<string, any>>("machine-coding-problems-progress");
  const mcPatternsProgressMap = useLocalStorageMap<Record<string, any>>("machine-coding-patterns-progress");
  const technologiesProgressMap = useLocalStorageMap<Record<string, any>>("technologies-progress");
  const playbooksProgressMap = useLocalStorageMap<Record<string, any>>("playbooks-progress");
  const aiInfraProgressMap = useLocalStorageMap<typeof hldProgressMap>("ai-infra-progress");
  const appliedAiProgressMap = useLocalStorageMap<typeof hldProgressMap>("applied-ai-progress");

  const hldStarredMap = useLocalStorageMap<BooleanMap>("hld-starred");
  const hldCoreStarredMap = useLocalStorageMap<BooleanMap>("hld-core-starred");
  const mcStarredMap = useLocalStorageMap<BooleanMap>("machine-coding-problems-starred");
  const mcPatternsStarredMap = useLocalStorageMap<BooleanMap>("machine-coding-patterns-starred");
  const aiInfraStarredMap = useLocalStorageMap<BooleanMap>("ai-infra-starred");
  const appliedAiStarredMap = useLocalStorageMap<BooleanMap>("applied-ai-starred");
  const technologiesStarredMap = useLocalStorageMap<BooleanMap>("technologies-starred");
  const playbooksStarredMap = useLocalStorageMap<BooleanMap>("playbooks-starred");

  const initialSavedTimeRef = useRef<Record<string, number>>({});

  const getStoresForProblem = (prob?: SidebarProblem) => {
    const type = prob?.type;
    const store = (prefix: string, progress: typeof hldProgressMap, starred: BooleanMap) => ({
      progressKey: `${prefix}-progress`,
      starredKey: `${prefix}-starred`,
      progress,
      starred,
    });
    if (type === "core-concept") return store("hld-core", hldCoreProgressMap, hldCoreStarredMap);
    if (type === "design-pattern") return store("machine-coding-patterns", mcPatternsProgressMap, mcPatternsStarredMap);
    if (type === "technologies") return store(type, technologiesProgressMap, technologiesStarredMap);
    if (type === "playbooks") return store(type, playbooksProgressMap, playbooksStarredMap);
    if (type === "ai-infra") return store(type, aiInfraProgressMap, aiInfraStarredMap);
    if (type === "applied-ai") return store(type, appliedAiProgressMap, appliedAiStarredMap);
    if (round === "system-design") return store("hld", hldProgressMap, hldStarredMap);
    return store("machine-coding-problems", mcProgressMap, mcStarredMap);
  };

  const getProgressVal = (prob: SidebarProblem) => getStoresForProblem(prob).progress[prob.id];

  const getStarredVal = (prob: SidebarProblem) => !!getStoresForProblem(prob).starred[prob.id];

  const toggleProgress = (id: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const prob = problems.find((p) => p.id === id);
    if (!prob) return;

    const { progressKey, progress } = getStoresForProblem(prob);
    const newMap = { ...progress };
    const prevVal = getProgressVal(prob);

    const isCurrentActive = prob.slug === activeSlug;
    const sessionTime = isCurrentActive ? sessionSeconds : 0;

    if (initialSavedTimeRef.current[id] === undefined) {
      initialSavedTimeRef.current[id] = getProgressTimeSpent(prevVal);
    }
    const baseTime = initialSavedTimeRef.current[id];
    const totalTimeSpent = baseTime + sessionTime;

    if (isProgressCompleted(prevVal)) {
      const prevMetric = typeof prevVal === "object" && prevVal !== null ? prevVal : {};
      const weight = prevMetric.weightApplied || 1;
      newMap[id] = {
        ...prevMetric,
        completedAt: 0,
        timeSpentSeconds: totalTimeSpent,
        weightedTimeSpentSeconds: Math.round(totalTimeSpent * weight),
      };
    } else {
      const metric = createProgressMetric({
        timeSpentSeconds: totalTimeSpent,
        estimatedReadTimeMinutes: prob.readTime || 15,
        difficulty: prob.difficulty,
        targetLevel: prob.xpWeight?.level ?? prob.targetLevel,
        customWeight: prob.xpWeight?.weight,
        isCompleted: true,
      });
      newMap[id] = metric;

      const depthInfo = calculateReadingDepthTier(totalTimeSpent, prob.readTime || 15);
      showReadingDepthToast({
        badge: depthInfo.badge,
        label: depthInfo.label,
        description: depthInfo.description,
        xp: !prob.type || prob.type === "problem" || prob.xpWeight ? depthInfo.xp : 0,
        timeSpentSeconds: totalTimeSpent,
        variant: metric.variant,
        weightApplied: metric.weightApplied,
      });
    }
    saveMap(progressKey, newMap);
    emitLocalStorageUpdate();
  };

  const toggleStar = (id: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const prob = problems.find((p) => p.id === id);
    if (!prob) return;

    const { starredKey, starred } = getStoresForProblem(prob);
    const newMap = { ...starred, [id]: !getStarredVal(prob) };
    saveMap(starredKey, newMap);
    emitLocalStorageUpdate();
  };

  const urlForProblem = (prob: SidebarProblem) => {
    if (prob.type === "core-concept") return `/system-design/core-concepts/${prob.slug}`;
    if (prob.type === "design-pattern") return `/machine-coding/design-patterns/${prob.slug}`;
    if (prob.type && isTrackKey(prob.type)) return `/${prob.type}/${prob.slug}`;
    if (prob.type === "technologies" || prob.type === "playbooks") return `/system-design/${prob.type}/${prob.slug}`;
    return round === "system-design" ? `/system-design/problems/${prob.slug}` : `/machine-coding/problems/${prob.slug}`;
  };

  const problemsByCategory = useMemo(() => {
    const grouped: Record<string, SidebarProblem[]> = {};
    for (const prob of visibleProblems) {
      if (!grouped[prob.category]) {
        grouped[prob.category] = [];
      }
      grouped[prob.category].push(prob);
    }
    return grouped;
  }, [visibleProblems]);

  // Auto-scroll the sidebar to the active problem
  useEffect(() => {
    if (navRef.current) {
      // Find the active link inside the nav by checking its unique class
      const activeEl = navRef.current.querySelector('.sidebar-problem-active') as HTMLElement;
      if (activeEl) {
        const navRect = navRef.current.getBoundingClientRect();
        const elRect = activeEl.getBoundingClientRect();
        
        // Calculate the element's current absolute position within the scrollable content
        const absoluteTop = navRef.current.scrollTop + (elRect.top - navRect.top);
        
        // Target scroll to center the element in the view
        const targetScroll = absoluteTop - (navRect.height / 2) + (elRect.height / 2);
        
        // Scroll instantly on initial page load, but smoothly if switching sheets
        navRef.current.scrollTo({
          top: targetScroll,
          behavior: isFirstScrollRender.current ? 'auto' : 'smooth'
        });

        isFirstScrollRender.current = false;
      }
    }
  }, [activeSlug, visibleProblems]);

  return (
    <div className="py-4 px-3 flex flex-col gap-3 h-full">
      <div className="flex flex-col gap-2 px-2">
        <h3 className="text-[12px] font-bold uppercase tracking-[0.15em] text-[var(--primary)] mb-4 pb-4 text-center border-b border-[color-mix(in_srgb,var(--line),transparent_50%)]">
          {isTrackKey(round) ? `${getTrack(round).name} Sheet` : round === "system-design" ? "System Design Sheet" : "Machine Coding Sheet"}
        </h3>
        {sheets.length > 1 ? (
          <div 
            className="relative" 
            ref={dropdownRef}
            onMouseEnter={() => setIsDropdownOpen(true)}
            onMouseLeave={() => setIsDropdownOpen(false)}
          >
            <button
              type="button"
              onClick={() => setIsDropdownOpen(!isDropdownOpen)}
              className="w-full flex items-center justify-center bg-[var(--bg-panel)] border border-[var(--line)] rounded-md px-2 py-1.5 text-sm font-medium text-[var(--fg)] outline-none focus:border-[var(--primary)] transition-colors cursor-pointer"
            >
              {activeSheet?.name}
              <svg className={`w-3.5 h-3.5 ml-1.5 opacity-60 transition-transform ${isDropdownOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" /></svg>
            </button>

            {isDropdownOpen && (
              <div className="absolute top-full left-0 right-0 pt-1 z-50">
                <div className="bg-[var(--bg-panel)] border border-[var(--line)] rounded-md shadow-[0_4px_20px_rgba(0,0,0,0.4)] overflow-hidden py-1 max-h-[40vh] overflow-y-auto">
                  {sheets.map((s) => {
                  if (s.key.startsWith("divider")) {
                    return (
                      <div key={s.key} className="px-2 py-1 text-center text-[var(--muted)] opacity-30 select-none pointer-events-none text-xs">
                        ──────────
                      </div>
                    );
                  }
                  const isSelected = s.key === selectedSheet;
                  return (
                    <button
                      key={s.key}
                      type="button"
                      onClick={() => {
                        setSelectedSheet(s.key);
                        setIsDropdownOpen(false);
                        try { localStorage.setItem(storageKey, s.key); } catch(e) {}
                      }}
                      className={`w-full cursor-pointer px-2 py-1.5 text-sm text-center transition-colors rounded-md hover:text-[var(--primary)] hover:bg-[color-mix(in_srgb,var(--primary),transparent_90%)] ${
                        isSelected ? "text-[var(--primary)] font-semibold" : "text-[var(--fg)]"
                      }`}
                    >
                      {s.name}
                    </button>
                  );
                })}
                </div>
              </div>
            )}
          </div>
        ) : null}
      </div>
      
      <nav ref={navRef} className="flex-1 overflow-y-auto pr-2 space-y-4 mt-2 pb-4 scroll-smooth">
        {Object.entries(problemsByCategory).map(([category, probs]) => (
          <div key={category} className="flex flex-col gap-1">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)] px-2 pb-1">
              {formatCategory(category)}
            </div>
            {probs.map((prob) => {
              const isActive = prob.slug === activeSlug;
              const isDone = isProgressCompleted(getProgressVal(prob));
              const isStarred = getStarredVal(prob);
              
              const targetUrl = urlForProblem(prob);
              
              return (
                <Link 
                  key={prob.slug} 
                  href={targetUrl}
                  title={prob.title}
                  className={`group flex items-center gap-2.5 px-2 py-2 rounded-md text-sm transition-colors ${
                    isActive 
                      ? "sidebar-problem-active bg-primary/15 text-primary font-medium" 
                      : "text-[var(--muted)] hover:bg-[var(--bg-panel-hover)] hover:text-[var(--fg)]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={(e) => toggleProgress(prob.id, e)}
                    className={`w-4 h-4 shrink-0 rounded flex items-center justify-center border transition-colors ${
                      isDone 
                        ? "bg-[#2e9d4d] border-[#2e9d4d] text-white" 
                        : "border-[var(--line)] bg-[var(--bg-panel)] hover:border-[var(--primary)] text-transparent"
                    }`}
                    aria-label={isDone ? "Mark as incomplete" : "Mark as complete"}
                  >
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  </button>
                  
                  <span className="truncate flex-1">
                    {prob.title.replace(/^Design\s+(a\s+|an\s+|the\s+)?/i, '')}
                  </span>
                  
                  <button
                    type="button"
                    onClick={(e) => toggleStar(prob.id, e)}
                    className={`shrink-0 flex items-center justify-center transition-colors ${
                      isStarred 
                        ? "text-[#e0a100]" 
                        : "text-[var(--line)] hover:!text-[#e0a100]"
                    }`}
                    aria-label={isStarred ? "Unstar" : "Star"}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill={isStarred ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                    </svg>
                  </button>
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
    </div>
  );
}
