"use client";

import Link from "@/components/link";
import { useMemo, useState } from "react";
import { emitLocalStorageUpdate, saveMap, useLocalStorageMap } from "@/components/explorer/local-state";
import { ConfirmDeleteModal, NoteModal } from "@/components/explorer/modals";
import { ViewModeToggle } from "@/components/explorer/view-mode-toggle";
import { ProgressPanel } from "@/components/explorer/progress-panel";
import { useResetProgress } from "@/components/explorer/use-reset-progress";
import type { CoreConcept } from "@/lib/content";
import { isProgressCompleted, createProgressMetric, calculateReadingDepthTier, getProgressTimeSpent } from "@/lib/progress-utils";
import { showReadingDepthToast } from "@/components/reading-depth-toast";

type CoreConceptExplorerProps = {
  concepts: CoreConcept[];
  subtitle?: string;
  hrefBase: "/core-concepts" | "/system-design/core-concepts";
};

type ProgressMap = Record<string, any>;
type StarredMap = Record<string, boolean>;
type NotesMap = Record<string, string>;
type StatusFilter = "all" | "unsolved" | "solved" | "starred";
type ViewMode = "list" | "grouped";

type CoreCategoryKey =
  | "foundations"
  | "data-consistency"
  | "performance-traffic"
  | "events-streaming"
  | "storage-filesystems"
  | "resilience-advanced";

const CORE_CATEGORY_CONFIG: Array<{ key: CoreCategoryKey; label: string; min: number; max: number }> = [
  { key: "foundations", label: "Foundations", min: 1, max: 5 },
  { key: "data-consistency", label: "Data and Consistency", min: 6, max: 11 },
  { key: "performance-traffic", label: "Performance and Traffic", min: 12, max: 16 },
  { key: "events-streaming", label: "Events and Streaming", min: 17, max: 20 },
  { key: "storage-filesystems", label: "Storage and Filesystems", min: 21, max: 24 },
  { key: "resilience-advanced", label: "Resilience and Advanced Structures", min: 25, max: 30 },
];

const CORE_CATEGORY_INDEX = new Map(CORE_CATEGORY_CONFIG.map((entry, index) => [entry.key, index]));

function categoryForOrder(order: number): CoreCategoryKey {
  const match = CORE_CATEGORY_CONFIG.find((entry) => order >= entry.min && order <= entry.max);
  return match?.key ?? "resilience-advanced";
}

function categoryLabel(key: CoreCategoryKey): string {
  return CORE_CATEGORY_CONFIG.find((entry) => entry.key === key)?.label ?? "Uncategorized";
}

function compareCategories(a: CoreCategoryKey, b: CoreCategoryKey): number {
  const aIndex = CORE_CATEGORY_INDEX.get(a) ?? Number.MAX_SAFE_INTEGER;
  const bIndex = CORE_CATEGORY_INDEX.get(b) ?? Number.MAX_SAFE_INTEGER;
  return aIndex - bIndex;
}

export function CoreConceptExplorer({ concepts, subtitle, hrefBase }: CoreConceptExplorerProps) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<CoreCategoryKey | "all">("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [viewMode, setViewMode] = useState<ViewMode>("grouped");
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [activeNoteConceptId, setActiveNoteConceptId] = useState<string | null>(null);
  const reset = useResetProgress(
    "hld-core-progress",
    "Your Core Concepts progress will be permanently deleted.",
  );

  const progress = useLocalStorageMap<ProgressMap>("hld-core-progress");
  const starred = useLocalStorageMap<StarredMap>("hld-core-starred");
  const notes = useLocalStorageMap<NotesMap>("hld-core-notes");

  const categoryOptions = useMemo(() => CORE_CATEGORY_CONFIG.map((entry) => entry.key), []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();

    return concepts
      .filter((concept) => {
        const cat = categoryForOrder(concept.order);
        const solved = isProgressCompleted(progress[concept.id]);
        const isStarred = Boolean(starred[concept.id]);

        if (category !== "all" && cat !== category) {
          return false;
        }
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

        const text = `${concept.title} ${concept.summary} ${categoryLabel(cat)}`.toLowerCase();
        return text.includes(q);
      })
      .sort((a, b) => a.order - b.order);
  }, [concepts, query, category, statusFilter, progress, starred]);

  const grouped = useMemo(() => {
    const groups = new Map<CoreCategoryKey, CoreConcept[]>();

    for (const concept of filtered) {
      const key = categoryForOrder(concept.order);
      const existing = groups.get(key) ?? [];
      existing.push(concept);
      groups.set(key, existing);
    }

    return Array.from(groups.entries()).sort((a, b) => compareCategories(a[0], b[0]));
  }, [filtered]);

  const solvedCount = concepts.filter((concept) => isProgressCompleted(progress[concept.id])).length;
  const completionPercent = concepts.length === 0 ? 0 : Math.round((solvedCount / concepts.length) * 100);

  const difficultyProgress = useMemo(() => {
    const solved = concepts.filter((concept) => isProgressCompleted(progress[concept.id])).length;
    const total = concepts.length;
    return [{ level: "default" as const, label: "Studied", solved, total }];
  }, [concepts, progress]);

  const donut = useMemo(() => {
    const radius = 46;
    const circumference = 2 * Math.PI * radius;
    const total = concepts.length;
    let consumed = 0;
    const segments = difficultyProgress.map((item) => {
      const length = total === 0 ? 0 : (item.solved / total) * circumference;
      const segment = {
        level: item.level,
        dasharray: `${length} ${circumference - length}`,
        dashoffset: -consumed,
      };
      consumed += length;
      return segment;
    });
    return { radius, segments };
  }, [difficultyProgress, concepts.length]);

  function toggleSolved(conceptId: string): void {
    const next = { ...progress };
    const prevVal = next[conceptId];
    const prevTime = getProgressTimeSpent(prevVal);

    if (isProgressCompleted(prevVal)) {
      // Uncheck: Keep accumulated time spent, set completedAt: 0
      const prevMetric = typeof prevVal === "object" && prevVal !== null ? prevVal : {};
      const weight = prevMetric.weightApplied || 1;
      next[conceptId] = {
        ...prevMetric,
        completedAt: 0,
        timeSpentSeconds: prevTime,
        weightedTimeSpentSeconds: Math.round(prevTime * weight),
      };
    } else {
      const concept = concepts.find((c) => c.id === conceptId);
      const estReadTime = 10;
      const metric = createProgressMetric({
        timeSpentSeconds: prevTime,
        estimatedReadTimeMinutes: estReadTime,
        difficulty: "easy",
        isCompleted: true,
      });
      next[conceptId] = metric;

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
    saveMap("hld-core-progress", next);
    emitLocalStorageUpdate();
  }

  function toggleStar(conceptId: string): void {
    const next = { ...starred, [conceptId]: !starred[conceptId] };
    saveMap("hld-core-starred", next);
    emitLocalStorageUpdate();
  }

  function updateNote(conceptId: string, value: string): void {
    const next = { ...notes, [conceptId]: value };
    saveMap("hld-core-notes", next);
    emitLocalStorageUpdate();
  }

  function toggleGroup(groupKey: CoreCategoryKey): void {
    setCollapsedGroups((current) => ({
      ...current,
      [groupKey]: !(current[groupKey] ?? true),
    }));
  }

  function openNote(conceptId: string): void {
    setActiveNoteConceptId(conceptId);
  }

  function closeNote(): void {
    setActiveNoteConceptId(null);
  }

  function clearProgress(): void {
    reset.open();
  }

  const activeConcept = activeNoteConceptId
    ? concepts.find((concept) => concept.id === activeNoteConceptId)
    : undefined;

  function renderTableRows(items: CoreConcept[], showCategory: boolean): React.ReactNode {
    return items.map((concept) => {
      const solved = isProgressCompleted(progress[concept.id]);
      const hasNote = (notes[concept.id] ?? "").trim().length > 0;
      const cat = categoryForOrder(concept.order);

      return (
        <tr key={concept.id}>
          <td className="col-center">
            <label className={solved ? "status-check status-check-on" : "status-check"} title={solved ? "Solved" : "Todo"}>
              <input
                type="checkbox"
                checked={solved}
                onChange={() => toggleSolved(concept.id)}
                aria-label={solved ? "Mark as todo" : "Mark as solved"}
                className="status-check-input"
              />
            </label>
          </td>
          <td className="col-center">
            <button
              type="button"
              className={starred[concept.id] ? "star-toggle star-on" : "star-toggle"}
              onClick={() => toggleStar(concept.id)}
              aria-label={starred[concept.id] ? "Unstar concept" : "Star concept"}
            >
              {starred[concept.id] ? "★" : "☆"}
            </button>
          </td>
          <td>
            <Link prefetch={false} href={`${hrefBase}/${concept.slug}`} className="problem-link">
              {concept.title}
            </Link>
            {/* <p className="muted" style={{ marginTop: "0.2rem" }}>{concept.summary}</p> */}
          </td>
          {showCategory ? (
            <td>
              <p className="muted">{categoryLabel(cat)}</p>
            </td>
          ) : null}
          <td className="col-center">
            <button
              type="button"
              className={hasNote ? "note-icon note-has-content" : "note-icon"}
              onClick={() => openNote(concept.id)}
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

  function renderTable(items: CoreConcept[], showCategory: boolean): React.ReactNode {
    return (
      <div className="problem-table-wrap">
        <table className="problem-table">
          <thead>
            <tr>
              <th className="col-center">Status</th>
              <th className="col-center">Star</th>
              <th>Concept</th>
              {showCategory ? <th>Category</th> : null}
              <th className="col-center">Notes</th>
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
        {subtitle ? <p className="lead sheet-subtitle">{subtitle}</p> : null}
        <ProgressPanel
          solvedCount={solvedCount}
          total={concepts.length}
          completionPercent={completionPercent}
          donutRadius={donut.radius}
          donutSegments={donut.segments}
          legend={difficultyProgress}
        />
      </header>

      <div className="controls-panel stack-sm">
        <div className="filter-grid">
          <label className="field">
            Search
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Try: consistency, kafka, tracing"
            />
          </label>

          <label className="field">
            Category
            <select value={category} onChange={(event) => setCategory(event.target.value as CoreCategoryKey | "all")}>
              <option value="all">All categories</option>
              {categoryOptions.map((option) => (
                <option key={option} value={option}>
                  {categoryLabel(option)}
                </option>
              ))}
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

        <ViewModeToggle viewMode={viewMode} onChange={setViewMode} onReset={clearProgress} onToggleCollapseAll={toggleAllGroups} allCollapsed={allGroupsCollapsed} />
      </div>

      {viewMode === "list" ? (
        renderTable(filtered, true)
      ) : (
        <div className="grouped-stack">
          {grouped.map(([categoryKey, items]) => {
            const solvedInCategory = items.filter((concept) => isProgressCompleted(progress[concept.id])).length;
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
                      <h3>{categoryLabel(categoryKey)}</h3>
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

          {grouped.length === 0 ? <p className="muted">No concepts match current filters.</p> : null}
        </div>
      )}

      {activeConcept ? (
        <NoteModal
          title={`Notes: ${activeConcept.title}`}
          value={notes[activeConcept.id] ?? ""}
          placeholder="Add your interview notes"
          onChange={(value) => updateNote(activeConcept.id, value)}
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
