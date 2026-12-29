"use client";

import Link from "@/components/link";
import { useMemo, useState } from "react";
import { emitLocalStorageUpdate, saveMap, useLocalStorageMap } from "@/components/explorer/local-state";
import { ConfirmDeleteModal, NoteModal } from "@/components/explorer/modals";
import { ViewModeToggle } from "@/components/explorer/view-mode-toggle";
import { ProgressPanel } from "@/components/explorer/progress-panel";
import { useResetProgress } from "@/components/explorer/use-reset-progress";
import type { CategoryKey, Problem } from "@/lib/types";
import { isProgressCompleted, createProgressMetric, calculateReadingDepthTier, getProgressTimeSpent, getActivePreferredDepth } from "@/lib/progress-utils";
import { showReadingDepthToast } from "@/components/reading-depth-toast";

type ExplorerProps = {
  problems: Problem[];
  title: string;
  subtitle: string;
  initialCompanyFilter?: string;
};

type ProgressMap = Record<string, any>;
type StarredMap = Record<string, boolean>;
type NotesMap = Record<string, string>;
type StatusFilter = "all" | "unsolved" | "solved" | "starred";
type DifficultyFilter = "all" | Problem["difficulty"];
type ViewMode = "list" | "grouped";

const RECOMMENDED_CATEGORY_ORDER: CategoryKey[] = [
  "web-services",
  "infrastructure",
  "storage",
  "messaging",
  "search",
  "realtime-systems",
  "social",
  "media-streaming",
  "commerce-marketplace",
  "fintech-payments",
  "geo-location",
  "data-analytics",
  "observability-devops",
  "security-trust",
  "machine-learning",
];

const CATEGORY_ORDER_INDEX = new Map(RECOMMENDED_CATEGORY_ORDER.map((key, index) => [key, index]));
const DIFFICULTY_ORDER_INDEX = new Map<Problem["difficulty"], number>([
  ["easy", 0],
  ["medium", 1],
  ["hard", 2],
]);

function compareCategories(a: CategoryKey, b: CategoryKey): number {
  const aRank = CATEGORY_ORDER_INDEX.get(a);
  const bRank = CATEGORY_ORDER_INDEX.get(b);

  if (aRank !== undefined && bRank !== undefined) {
    return aRank - bRank;
  }
  if (aRank !== undefined) {
    return -1;
  }
  if (bRank !== undefined) {
    return 1;
  }

  return formatCategoryLabel(a).localeCompare(formatCategoryLabel(b));
}

function compareProblemsByDifficultyThenOrder(a: Problem, b: Problem): number {
  const aRank = DIFFICULTY_ORDER_INDEX.get(a.difficulty) ?? Number.MAX_SAFE_INTEGER;
  const bRank = DIFFICULTY_ORDER_INDEX.get(b.difficulty) ?? Number.MAX_SAFE_INTEGER;

  if (aRank !== bRank) {
    return aRank - bRank;
  }

  return a.order - b.order;
}

function formatDifficulty(value: Problem["difficulty"]): string {
  return value.replace(/-/g, " ");
}

function formatCategoryLabel(value: CategoryKey): string {
  return value
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function ProblemExplorer({ problems, title, subtitle, initialCompanyFilter }: ExplorerProps) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<CategoryKey | "all">("all");
  const [companyFilter, setCompanyFilter] = useState<string>(initialCompanyFilter ?? "all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [difficultyFilter, setDifficultyFilter] = useState<DifficultyFilter>("all");
  const [viewMode, setViewMode] = useState<ViewMode>("grouped");
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const progress = useLocalStorageMap<ProgressMap>("hld-progress");
  const starred = useLocalStorageMap<StarredMap>("hld-starred");
  const notes = useLocalStorageMap<NotesMap>("hld-notes");
  const [activeNoteProblemId, setActiveNoteProblemId] = useState<string | null>(null);
  const reset = useResetProgress(
    "hld-progress",
    "Your System Design progress will be permanently deleted.",
  );

  const categoryOptions = useMemo(() => {
    return Array.from(new Set(problems.map((problem) => problem.category))).sort(compareCategories);
  }, [problems]);

  const companyOptions = useMemo(() => {
    const companiesSet = new Set<string>();
    for (const problem of problems) {
      if (problem.companies) {
        for (const c of problem.companies) {
          companiesSet.add(c);
        }
      }
    }
    return Array.from(companiesSet).sort();
  }, [problems]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return problems
      .filter((problem) => {
      if (category !== "all" && problem.category !== category) {
        return false;
      }

      if (companyFilter !== "all" && (!problem.companies || !problem.companies.includes(companyFilter))) {
        return false;
      }

      if (difficultyFilter !== "all" && problem.difficulty !== difficultyFilter) {
        return false;
      }

      const solved = isProgressCompleted(progress[problem.id]);
      const isStarred = Boolean(starred[problem.id]);
      if (statusFilter === "solved" && !solved) {
        return false;
      }
      if (statusFilter === "unsolved" && solved) {
        return false;
      }
      if (statusFilter === "starred" && !isStarred) {
        return false;
      }

      if (!q) {
        return true;
      }

      const categoryText = problem.category.replace(/-/g, " ");
      const tagsText = problem.tags.join(" ");
      const text = `${problem.title} ${categoryText} ${tagsText}`.toLowerCase();
      return text.includes(q);
      })
        .sort(compareProblemsByDifficultyThenOrder);
  }, [problems, query, category, companyFilter, difficultyFilter, statusFilter, progress, starred]);

  const grouped = useMemo(() => {
    const groups = new Map<CategoryKey, Problem[]>();
    for (const problem of filtered) {
      const existing = groups.get(problem.category) ?? [];
      existing.push(problem);
      groups.set(problem.category, existing);
    }

    return Array.from(groups.entries()).sort((a, b) => compareCategories(a[0], b[0]));
  }, [filtered]);

  const solvedCount = problems.filter((problem) => isProgressCompleted(progress[problem.id])).length;
  const completionPercent = problems.length === 0 ? 0 : Math.round((solvedCount / problems.length) * 100);

  const difficultyProgress = useMemo(() => {
    const levels: Problem["difficulty"][] = ["easy", "medium", "hard"];
    return levels.map((level) => {
      const total = problems.filter((problem) => problem.difficulty === level).length;
      const solved = problems.filter((problem) => problem.difficulty === level && isProgressCompleted(progress[problem.id])).length;
      return { level, total, solved };
    });
  }, [problems, progress]);

  const donut = useMemo(() => {
    const radius = 46;
    const circumference = 2 * Math.PI * radius;
    const total = problems.length;
    let consumed = 0;

    const segments = difficultyProgress.map((item) => {
      const length = total === 0 ? 0 : (item.solved / total) * circumference;
      const segment = {
        level: item.level,
        solved: item.solved,
        total: item.total,
        dasharray: `${length} ${circumference - length}`,
        dashoffset: -consumed,
      };

      consumed += length;
      return segment;
    });

    return { radius, segments };
  }, [difficultyProgress, problems.length]);

  function toggleSolved(problemId: string): void {
    const next = { ...progress };
    const prevVal = next[problemId];
    const prevTime = getProgressTimeSpent(prevVal);

    if (isProgressCompleted(prevVal)) {
      // Uncheck: Keep accumulated time spent, set completedAt: 0
      const prevMetric = typeof prevVal === "object" && prevVal !== null ? prevVal : {};
      const weight = prevMetric.weightApplied || 1;
      next[problemId] = {
        ...prevMetric,
        completedAt: 0,
        timeSpentSeconds: prevTime,
        weightedTimeSpentSeconds: Math.round(prevTime * weight),
      };
    } else {
      const prob = problems.find((p) => p.id === problemId);
      const estReadTime = prob?.readTime || 15;
      const metric = createProgressMetric({
        timeSpentSeconds: prevTime,
        estimatedReadTimeMinutes: estReadTime,
        difficulty: prob?.difficulty,
        targetLevel: prob?.targetLevel,
        preferredDepth: getActivePreferredDepth(),
        isCompleted: true,
      });
      next[problemId] = metric;

      const depthInfo = calculateReadingDepthTier(prevTime, estReadTime);
      showReadingDepthToast({
        badge: depthInfo.badge,
        label: depthInfo.label,
        description: depthInfo.description,
        xp: depthInfo.xp,
        timeSpentSeconds: prevTime,
        variant: metric.variant,
        weightApplied: metric.weightApplied,
      });
    }
    saveMap("hld-progress", next);
    emitLocalStorageUpdate();
  }

  function updateNote(problemId: string, value: string): void {
    const next = { ...notes, [problemId]: value };
    saveMap("hld-notes", next);
    emitLocalStorageUpdate();
  }

  function toggleStar(problemId: string): void {
    const next = { ...starred, [problemId]: !starred[problemId] };
    saveMap("hld-starred", next);
    emitLocalStorageUpdate();
  }

  function clearProgress(): void {
    reset.open();
  }

  function toggleGroup(categoryKey: CategoryKey): void {
    setCollapsedGroups((current) => ({
      ...current,
      [categoryKey]: !(current[categoryKey] ?? true),
    }));
  }

  function openNote(problemId: string): void {
    setActiveNoteProblemId(problemId);
  }

  function closeNote(): void {
    setActiveNoteProblemId(null);
  }

  const activeProblem = activeNoteProblemId
    ? problems.find((problem) => problem.id === activeNoteProblemId)
    : undefined;

  function renderTableRows(items: Problem[], showCategory: boolean): React.ReactNode {
    return items.map((problem) => {
      const solved = isProgressCompleted(progress[problem.id]);
      const noteValue = notes[problem.id] ?? "";
      const hasNote = noteValue.trim().length > 0;

      return (
        <tr key={problem.id}>
          <td className="col-center">
            <label className={solved ? "status-check status-check-on" : "status-check"} title={solved ? "Solved" : "Todo"}>
              <input
                type="checkbox"
                checked={solved}
                onChange={() => toggleSolved(problem.id)}
                aria-label={solved ? "Mark as todo" : "Mark as solved"}
                className="status-check-input"
              />
            </label>
          </td>
          <td className="col-center">
            <button
              type="button"
              className={starred[problem.id] ? "star-toggle star-on" : "star-toggle"}
              onClick={() => toggleStar(problem.id)}
              aria-label={starred[problem.id] ? "Unstar problem" : "Star problem"}
            >
              {starred[problem.id] ? "★" : "☆"}
            </button>
          </td>
          <td>
            <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
              <Link prefetch={false} href={`/system-design/problems/${problem.slug}`} className="problem-link">
                {problem.title}
              </Link>
              {problem.companies && problem.companies.length > 0 ? (
                <div className="companies-list">
                  <span className="companies-label">Asked by:</span>
                  {problem.companies.slice(0, 3).map((company) => (
                    <span key={company} className="badge-company">
                      {company}
                    </span>
                  ))}
                  {problem.companies.length > 3 ? (
                    <span className="badge-company badge-company-more" title={problem.companies.slice(3).join(", ")}>
                      +{problem.companies.length - 3} more
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>
          </td>
          <td>
            <span className={`difficulty-level difficulty-${problem.difficulty}`}>{formatDifficulty(problem.difficulty)}</span>
          </td>
          {showCategory ? (
            <td className="col-category">
              <p className="muted">{formatCategoryLabel(problem.category)}</p>
            </td>
          ) : null}
          <td className="col-center">
            <button
              type="button"
              className={hasNote ? "note-icon note-has-content" : "note-icon"}
              onClick={() => openNote(problem.id)}
              aria-label={hasNote ? "Open notes (has content)" : "Open notes"}
              title={hasNote ? "Notes added" : "No notes yet"}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M7 3h8l4 4v13a1 1 0 0 1-1 1H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm7 1.5V7h2.5L14 4.5ZM9 11h6M9 14h6M9 17h4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </td>
        </tr>
      );
    });
  }

  function renderTable(items: Problem[], showCategory: boolean): React.ReactNode {
    return (
      <div className="problem-table-wrap">
        <table className="problem-table">
          <thead>
            <tr>
              <th className="col-center" style={{ width: "40px" }}>Status</th>
              <th className="col-center" style={{ width: "40px" }}>Star</th>
              <th>Problem</th>
              <th style={{ width: "140px" }}>Difficulty</th>
              {showCategory ? <th className="col-category" style={{ width: "180px" }}>Category</th> : null}
              <th className="col-center" style={{ width: "52px" }}>Notes</th>
            </tr>
          </thead>
          <tbody>{renderTableRows(items, showCategory)}</tbody>
        </table>
      </div>
    );
  }

  const allGroupsCollapsed = grouped.length > 0 && grouped.every(([categoryKey]) => collapsedGroups[categoryKey] ?? false);

  const toggleAllGroups = () => {
    const newState = {} as Record<string, boolean>;
    const shouldCollapse = !allGroupsCollapsed;
    grouped.forEach(([categoryKey]) => {
      newState[categoryKey] = shouldCollapse;
    });
    setCollapsedGroups(newState);
  };

  return (
    <section className="stack-lg">
      <header className="sheet-hero stack-sm">
        <div className="sheet-heading">
          <p className="eyebrow">System Design Sheet</p>
          <h1 className="sheet-title">{title}</h1>
        </div>
        {subtitle ? <p className="lead sheet-subtitle">{subtitle}</p> : null}
        <ProgressPanel
          solvedCount={solvedCount}
          total={problems.length}
          completionPercent={completionPercent}
          donutRadius={donut.radius}
          donutSegments={donut.segments}
          legend={difficultyProgress}
        />
      </header>

      <div className="controls-panel stack-md">
        <div className="filter-grid">
          <label className="field">
            Category
            <select value={category} onChange={(event) => setCategory(event.target.value as CategoryKey | "all")}>
              <option value="all">All categories</option>
              {categoryOptions.map((option) => (
                <option key={option} value={option}>
                  {formatCategoryLabel(option)}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            Company
            <select value={companyFilter} onChange={(event) => setCompanyFilter(event.target.value)}>
              <option value="all">All companies</option>
              {companyOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            Difficulty
            <select value={difficultyFilter} onChange={(event) => setDifficultyFilter(event.target.value as DifficultyFilter)}>
              <option value="all">All difficulties</option>
              <option value="easy">easy</option>
              <option value="medium">medium</option>
              <option value="hard">hard</option>
            </select>
          </label>

          <label className="field">
            Status
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}>
              <option value="all">All Status</option>
              <option value="unsolved">unsolved</option>
              <option value="solved">solved</option>
              <option value="starred">starred</option>
            </select>
          </label>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "1rem", flexWrap: "wrap", marginTop: "1.25rem" }}>
          <div style={{ flex: "1", minWidth: "220px", maxWidth: "480px" }}>
            <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search by name, company, category..."
                style={{
                  width: "100%",
                  padding: "0.55rem 0.75rem 0.55rem 2.2rem",
                  fontSize: "0.86rem",
                  borderRadius: "10px",
                  border: "1px solid var(--line)",
                  background: "color-mix(in srgb, var(--bg-panel), transparent 12%)",
                  color: "var(--fg)",
                }}
              />
              <svg
                style={{ position: "absolute", left: "0.75rem", color: "var(--muted)", width: "16px", height: "16px", pointerEvents: "none" }}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
            </div>
          </div>
          <ViewModeToggle viewMode={viewMode} onChange={setViewMode} onReset={clearProgress} onToggleCollapseAll={toggleAllGroups} allCollapsed={allGroupsCollapsed} />
        </div>
      </div>

      {viewMode === "list" ? (
        renderTable(filtered, true)
      ) : (
        <div className="grouped-stack">
          {grouped.map(([categoryKey, items]) => {
            const solvedInCategory = items.filter((problem) => isProgressCompleted(progress[problem.id])).length;
            const percent = items.length === 0 ? 0 : Math.round((solvedInCategory / items.length) * 100);
            const isCollapsed = collapsedGroups[categoryKey] ?? false;

            return (
              <section
                key={categoryKey}
                className="group-card group-card-toggle stack-sm"
                role="button"
                tabIndex={0}
                aria-expanded={!isCollapsed}
                aria-controls={`group-${categoryKey}`}
                onClick={() => toggleGroup(categoryKey)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    toggleGroup(categoryKey);
                  }
                }}
              >
                <header className="group-head">
                  <div className="group-head-main">
                    <div className="group-toggle">
                      <span className={isCollapsed ? "caret" : "caret caret-open"} aria-hidden="true">
                        ▸
                      </span>
                      <h3>{formatCategoryLabel(categoryKey)}</h3>
                    </div>
                    <p className="muted">
                      {solvedInCategory}/{items.length} solved
                    </p>
                  </div>
                </header>
                <div
                  id={`group-${categoryKey}`}
                  className={isCollapsed ? "group-content group-collapsed" : "group-content"}
                  onClick={(event) => event.stopPropagation()}
                  onKeyDown={(event) => event.stopPropagation()}
                >
                  <div className="progress-track">
                    <span className="progress-fill" style={{ width: `${percent}%` }} />
                  </div>
                  {renderTable(items, false)}
                </div>
              </section>
            );
          })}

          {grouped.length === 0 ? <p className="muted">No problems match current filters.</p> : null}
        </div>
      )}

      {activeProblem ? (
        <NoteModal
          title={`Notes: ${activeProblem.title}`}
          value={notes[activeProblem.id] ?? ""}
          placeholder="Add your interview notes"
          onChange={(value) => updateNote(activeProblem.id, value)}
          onClose={closeNote}
        />
      ) : null}

      {reset.isOpen ? (
        <ConfirmDeleteModal
          message={reset.message}
          onCancel={reset.close}
          onConfirm={reset.confirm}
        />
      ) : null}
    </section>
  );
}
