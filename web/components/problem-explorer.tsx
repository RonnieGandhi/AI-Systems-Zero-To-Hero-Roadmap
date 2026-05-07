"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import type { CategoryKey, Problem } from "@/lib/types";

type ExplorerProps = {
  problems: Problem[];
  title: string;
  subtitle: string;
};

type ProgressMap = Record<string, boolean>;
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

function readStorageString(key: string): string {
  if (typeof window === "undefined") {
    return "";
  }

  return window.localStorage.getItem(key) ?? "";
}

function parseMap<T extends Record<string, unknown>>(value: string): T {
  if (!value) {
    return {} as T;
  }

  try {
    return JSON.parse(value) as T;
  } catch {
    return {} as T;
  }
}

function saveProgress(progress: ProgressMap): void {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.setItem("hld-progress", JSON.stringify(progress));
}

function saveStarred(starred: StarredMap): void {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.setItem("hld-starred", JSON.stringify(starred));
}

function saveNotes(notes: NotesMap): void {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.setItem("hld-notes", JSON.stringify(notes));
}

function emitLocalStorageUpdate(): void {
  if (typeof window === "undefined") {
    return;
  }

  window.dispatchEvent(new Event("hld-local-state-updated"));
}

function subscribeLocalState(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  const handler = () => callback();
  window.addEventListener("storage", handler);
  window.addEventListener("hld-local-state-updated", handler);

  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener("hld-local-state-updated", handler);
  };
}

export function ProblemExplorer({ problems, subtitle }: ExplorerProps) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<CategoryKey | "all">("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [difficultyFilter, setDifficultyFilter] = useState<DifficultyFilter>("all");
  const [viewMode, setViewMode] = useState<ViewMode>("grouped");
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const progressRaw = useSyncExternalStore(
    subscribeLocalState,
    () => readStorageString("hld-progress"),
    () => ""
  );
  const starredRaw = useSyncExternalStore(
    subscribeLocalState,
    () => readStorageString("hld-starred"),
    () => ""
  );
  const notesRaw = useSyncExternalStore(
    subscribeLocalState,
    () => readStorageString("hld-notes"),
    () => ""
  );
  const progress = useMemo(() => parseMap<ProgressMap>(progressRaw), [progressRaw]);
  const starred = useMemo(() => parseMap<StarredMap>(starredRaw), [starredRaw]);
  const notes = useMemo(() => parseMap<NotesMap>(notesRaw), [notesRaw]);
  const [activeNoteProblemId, setActiveNoteProblemId] = useState<string | null>(null);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);

  const categoryOptions = useMemo(() => {
    return Array.from(new Set(problems.map((problem) => problem.category))).sort(compareCategories);
  }, [problems]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return problems
      .filter((problem) => {
      if (category !== "all" && problem.category !== category) {
        return false;
      }

      if (difficultyFilter !== "all" && problem.difficulty !== difficultyFilter) {
        return false;
      }

      const solved = Boolean(progress[problem.id]);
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
      const text = `${problem.title} ${categoryText}`.toLowerCase();
      return text.includes(q);
      })
        .sort(compareProblemsByDifficultyThenOrder);
  }, [problems, query, category, difficultyFilter, statusFilter, progress, starred]);

  const grouped = useMemo(() => {
    const groups = new Map<CategoryKey, Problem[]>();
    for (const problem of filtered) {
      const existing = groups.get(problem.category) ?? [];
      existing.push(problem);
      groups.set(problem.category, existing);
    }

    return Array.from(groups.entries()).sort((a, b) => compareCategories(a[0], b[0]));
  }, [filtered]);

  const solvedCount = problems.filter((problem) => progress[problem.id]).length;
  const completionPercent = problems.length === 0 ? 0 : Math.round((solvedCount / problems.length) * 100);

  const difficultyProgress = useMemo(() => {
    const levels: Problem["difficulty"][] = ["easy", "medium", "hard"];
    return levels.map((level) => {
      const total = problems.filter((problem) => problem.difficulty === level).length;
      const solved = problems.filter((problem) => problem.difficulty === level && progress[problem.id]).length;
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

    return {
      radius,
      circumference,
      segments,
    };
  }, [difficultyProgress, problems.length]);

  function toggleSolved(problemId: string): void {
    const next = { ...progress, [problemId]: !progress[problemId] };
    saveProgress(next);
    emitLocalStorageUpdate();
  }

  function updateNote(problemId: string, value: string): void {
    const next = { ...notes, [problemId]: value };
    saveNotes(next);
    emitLocalStorageUpdate();
  }

  function toggleStar(problemId: string): void {
    const next = { ...starred, [problemId]: !starred[problemId] };
    saveStarred(next);
    emitLocalStorageUpdate();
  }

  function clearProgress(): void {
    setIsResetConfirmOpen(true);
  }

  function confirmClearProgress(): void {
    saveProgress({});
    emitLocalStorageUpdate();
    setIsResetConfirmOpen(false);
  }

  function closeResetConfirm(): void {
    setIsResetConfirmOpen(false);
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
      const solved = Boolean(progress[problem.id]);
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
            <Link href={`/problems/${problem.slug}`} className="problem-link">
              {problem.title}
            </Link>
          </td>
          <td>
            <span className={`difficulty-level difficulty-${problem.difficulty}`}>{formatDifficulty(problem.difficulty)}</span>
          </td>
          {showCategory ? (
            <td>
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
              <th className="col-center">Status</th>
              <th className="col-center">Star</th>
              <th>Problem</th>
              <th>Difficulty</th>
              {showCategory ? <th>Category</th> : null}
              <th className="col-center">Notes</th>
            </tr>
          </thead>
          <tbody>{renderTableRows(items, showCategory)}</tbody>
        </table>
      </div>
    );
  }

  return (
    <section className="stack-lg">
      <header className="sheet-hero stack-sm">
        {subtitle ? <p className="lead sheet-subtitle">{subtitle}</p> : null}
        <div className="progress-panel">
          <div className="progress-layout">
            <div className="progress-main stack-sm">
              <div className="progress-kpi-row">
                <div>
                  <p className="progress-label">Overall progress</p>
                  <p className="progress-value">
                    {solvedCount}/{problems.length} solved
                  </p>
                </div>
                <p className="progress-percent">{completionPercent}%</p>
              </div>
              <div className="progress-head">
                <p className="muted">Saved locally in this browser.</p>
              </div>
              <div className="progress-track">
                <span className="progress-fill" style={{ width: `${completionPercent}%` }} />
              </div>
            </div>

            <div className="donut-panel">
              <div className="progress-legend" aria-label="Difficulty progress">
                {difficultyProgress.map((item) => (
                  <p key={item.level} className={`legend-row legend-${item.level}`}>
                    <span>{item.level}</span>
                    <span>
                      {item.solved}/{item.total}
                    </span>
                  </p>
                ))}
              </div>

              <div className="donut-wrap" role="img" aria-label={`Solved ${solvedCount} out of ${problems.length}`}>
                <svg viewBox="0 0 120 120" className="progress-donut" aria-hidden="true">
                  <circle className="donut-track" cx="60" cy="60" r={donut.radius} />
                  {donut.segments.map((segment) => (
                    <circle
                      key={segment.level}
                      className={`donut-segment donut-segment-${segment.level}`}
                      cx="60"
                      cy="60"
                      r={donut.radius}
                      strokeDasharray={segment.dasharray}
                      strokeDashoffset={segment.dashoffset}
                    />
                  ))}
                </svg>
                <div className="donut-center">
                  <p className="donut-value">
                    {solvedCount}/{problems.length}
                  </p>
                  <p className="donut-label">Solved</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </header>

      <div className="controls-panel stack-sm">
        <div className="filter-grid">
          <label className="field">
            Search
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Try: chat, infrastructure, ranking"
            />
          </label>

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

        <div className="view-switch-inline">
          <div className="segmented-toggle segmented-toggle-compact" role="tablist" aria-label="View mode">
            <button
              type="button"
              className={viewMode === "list" ? "segment segment-active" : "segment"}
              onClick={() => setViewMode("list")}
            >
              List
            </button>
            <button
              type="button"
              className={viewMode === "grouped" ? "segment segment-active" : "segment"}
              onClick={() => setViewMode("grouped")}
            >
              Grouped
            </button>
          </div>

          <button type="button" className="badge badge-danger" onClick={clearProgress}>
            Delete progress
          </button>
        </div>
      </div>

      {viewMode === "list" ? (
        renderTable(filtered, true)
      ) : (
        <div className="grouped-stack">
          {grouped.map(([categoryKey, items]) => {
            const solvedInCategory = items.filter((problem) => progress[problem.id]).length;
            const percent = items.length === 0 ? 0 : Math.round((solvedInCategory / items.length) * 100);
            const isCollapsed = collapsedGroups[categoryKey] ?? true;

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
        <div className="note-modal-overlay" role="presentation" onClick={closeNote}>
          <div className="note-modal" role="dialog" aria-modal="true" aria-label="Edit notes" onClick={(event) => event.stopPropagation()}>
            <h3>Notes: {activeProblem.title}</h3>
            <textarea
              className="note-input"
              value={notes[activeProblem.id] ?? ""}
              onChange={(event) => updateNote(activeProblem.id, event.target.value)}
              placeholder="Add your interview notes"
              rows={8}
            />
            <div className="problem-head">
              <span className="muted">Stored locally in this browser.</span>
              <button type="button" className="badge" onClick={closeNote}>
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {isResetConfirmOpen ? (
        <div className="note-modal-overlay" role="presentation" onClick={closeResetConfirm}>
          <div
            className="note-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Confirm reset progress"
            onClick={(event) => event.stopPropagation()}
          >
            <h3>Delete saved progress?</h3>
            <p className="muted">This will remove all solved checkmarks for this browser.</p>
            <div className="confirm-modal-actions">
              <button type="button" className="badge" onClick={closeResetConfirm}>
                Cancel
              </button>
              <button type="button" className="badge badge-danger" onClick={confirmClearProgress}>
                Yes, delete
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
