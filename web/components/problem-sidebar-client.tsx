"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import Link from "@/components/link";
import { useLocalStorageMap, saveMap, emitLocalStorageUpdate, type BooleanMap } from "@/components/explorer/local-state";

export type SidebarProblem = {
  id: string;
  slug: string;
  title: string;
  category: string;
};

function formatCategory(cat: string) {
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
  round: "system-design" | "machine-coding";
  activeSlug?: string;
  problems: SidebarProblem[];
  sheets: SidebarSheet[];
}

export function ProblemSidebarClient({ round, activeSlug, problems, sheets }: ProblemSidebarClientProps) {
  const defaultSheet = useMemo(() => {
    if (!activeSlug) return sheets[0]?.key;
    const activeProblem = problems.find((p) => p.slug === activeSlug);
    if (!activeProblem) return sheets[0]?.key;
    
    const matchingSheet = sheets.find((s) => s.problemIds.includes(activeProblem.id));
    return matchingSheet ? matchingSheet.key : sheets[0]?.key;
  }, [activeSlug, problems, sheets]);

  const [selectedSheet, setSelectedSheet] = useState<string>(defaultSheet);
  const navRef = useRef<HTMLElement>(null);
  const isFirstRender = useRef(true);

  useEffect(() => {
    if (defaultSheet && selectedSheet !== defaultSheet) {
      setSelectedSheet(defaultSheet);
    }
  }, [defaultSheet]);

  const activeSheet = sheets.find((s) => s.key === selectedSheet) || sheets[0];
  const visibleProblems = useMemo(() => {
    if (!activeSheet) return [];
    return activeSheet.problemIds
      .map((id) => problems.find((p) => p.id === id))
      .filter((p): p is SidebarProblem => Boolean(p));
  }, [activeSheet, problems]);

  const progressKey = round === "system-design" ? "hld-progress" : "machine-coding-problems-progress";
  const starredKey = round === "system-design" ? "hld-starred" : "machine-coding-problems-starred";

  const progressMap = useLocalStorageMap<BooleanMap>(progressKey);
  const starredMap = useLocalStorageMap<BooleanMap>(starredKey);

  const toggleProgress = (id: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const newMap = { ...progressMap, [id]: !progressMap[id] };
    saveMap(progressKey, newMap);
    emitLocalStorageUpdate();
  };

  const toggleStar = (id: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const newMap = { ...starredMap, [id]: !starredMap[id] };
    saveMap(starredKey, newMap);
    emitLocalStorageUpdate();
  };

  const baseUrl = round === "system-design" ? "/system-design/problems" : "/machine-coding/problems";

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
          behavior: isFirstRender.current ? 'auto' : 'smooth'
        });

        isFirstRender.current = false;
      }
    }
  }, [activeSlug, visibleProblems]);

  return (
    <div className="py-4 px-3 flex flex-col gap-3 h-full">
      <div className="flex flex-col gap-2 px-2">
        <div className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
          {round === "system-design" ? "System Design" : "Machine Coding"}
        </div>
        <select 
          value={selectedSheet}
          onChange={(e) => setSelectedSheet(e.target.value)}
          className="bg-[var(--bg-panel)] border border-[var(--line)] rounded-md px-2 py-1.5 text-sm font-medium text-[var(--fg)] outline-none focus:border-[var(--primary)] transition-colors cursor-pointer"
        >
          {sheets.map((s) => (
            <option key={s.key} value={s.key}>{s.name}</option>
          ))}
        </select>
      </div>
      
      <nav ref={navRef} className="flex-1 overflow-y-auto pr-2 space-y-4 mt-2 pb-4 scroll-smooth">
        {Object.entries(problemsByCategory).map(([category, probs]) => (
          <div key={category} className="flex flex-col gap-1">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)] px-2 pb-1">
              {formatCategory(category)}
            </div>
            {probs.map((prob) => {
              const isActive = prob.slug === activeSlug;
              const isDone = !!progressMap[prob.id];
              const isStarred = !!starredMap[prob.id];
              
              return (
                <Link 
                  key={prob.slug} 
                  href={`${baseUrl}/${prob.slug}`}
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
                        : "text-transparent group-hover:text-[var(--line)] hover:!text-[#e0a100]"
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
