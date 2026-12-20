"use client";

import Link from "@/components/link";
import { useMemo, useState } from "react";
import { emitLocalStorageUpdate, saveMap, useLocalStorageMap } from "@/components/explorer/local-state";
import { ConfirmDeleteModal, NoteModal } from "@/components/explorer/modals";
import { ViewModeToggle } from "@/components/explorer/view-mode-toggle";
import { ProgressPanel } from "@/components/explorer/progress-panel";
import { useResetProgress } from "@/components/explorer/use-reset-progress";
import type { MachineCodingItem } from "@/lib/machine-coding-content";

import { isProgressCompleted, createProgressMetric, calculateReadingDepthTier, getProgressTimeSpent } from "@/lib/progress-utils";
import { showReadingDepthToast } from "@/components/reading-depth-toast";

type ExplorerProps = {
  items: MachineCodingItem[];
  title: string;
  subtitle: string;
  hrefBase: string;
  storageKeyPrefix: string;
  initialCompanyFilter?: string;
};

type ProgressMap = Record<string, any>;
type StarredMap = Record<string, boolean>;
type NotesMap = Record<string, string>;
type StatusFilter = "all" | "unsolved" | "solved" | "starred";
type ViewMode = "list" | "grouped";

const CATEGORY_PRIORITY: string[] = [
  // Design patterns
  "SOLID Principles", "Creational Patterns", "Structural Patterns", "Behavioral Patterns", "Additional Patterns",
  "Concurrency Primitives", "Interview Framework",
  // Problems — core categories (MaCo30)
  "Utility", "Games", "Infrastructure", "Fintech", "Commerce",
  "Real-time", "Marketplace", "Productivity", "Search", "Social", "Geo", "Education",
  // Extended categories (MaCo60 / MaCoAll)
  "IoT", "Messaging", "Resilience", "Ads", "Security",
  "Media", "Lifestyle", "Management", "DevOps", "ML", "Web Services",
  "Other", "Problems",
];
const CATEGORY_PRIORITY_INDEX = new Map(CATEGORY_PRIORITY.map((value, index) => [value, index]));

function compareCategories(a: string, b: string): number {
  const aRank = CATEGORY_PRIORITY_INDEX.get(a);
  const bRank = CATEGORY_PRIORITY_INDEX.get(b);

  if (aRank !== undefined && bRank !== undefined) {
    return aRank - bRank;
  }
  if (aRank !== undefined) {
    return -1;
  }
  if (bRank !== undefined) {
    return 1;
  }

  return a.localeCompare(b);
}

function renderDifficulty(n: number): React.ReactNode {
  const label = n <= 2 ? "easy" : n === 3 ? "medium" : "hard";
  return <span className={`difficulty-level difficulty-${label}`}>{label.charAt(0).toUpperCase() + label.slice(1)}</span>;
}

export function MachineCodingExplorer({ items, title, subtitle, hrefBase, storageKeyPrefix, initialCompanyFilter }: ExplorerProps) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | "all">("all");
  const [companyFilter, setCompanyFilter] = useState<string>(initialCompanyFilter ?? "all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [viewMode, setViewMode] = useState<ViewMode>("grouped");
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [activeItemId, setActiveItemId] = useState<string | null>(null);
  const reset = useResetProgress(
    `${storageKeyPrefix}-progress`,
    title === "Design Patterns"
      ? "Your Design Patterns progress will be permanently deleted."
      : "Your Machine Coding progress will be permanently deleted.",
  );
  const progress = useLocalStorageMap<ProgressMap>(`${storageKeyPrefix}-progress`);
  const starred = useLocalStorageMap<StarredMap>(`${storageKeyPrefix}-starred`);
  const notes = useLocalStorageMap<NotesMap>(`${storageKeyPrefix}-notes`);

  const isPatterns = title === "Design Patterns";

  const categoryOptions = useMemo(() => {
    return Array.from(new Set(items.map((item) => item.category))).sort(compareCategories);
  }, [items]);

  const hasMultiCategory = categoryOptions.length > 1;

  const companyOptions = useMemo(() => {
    if (isPatterns) return [];
    const companiesSet = new Set<string>();
    for (const item of items) {
      if (item.companies) {
        for (const c of item.companies) {
          companiesSet.add(c);
        }
      }
    }
    return Array.from(companiesSet).sort();
  }, [items, isPatterns]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .filter((item) => {
        if (category !== "all" && item.category !== category) {
          return false;
        }

        if (companyFilter !== "all" && (!item.companies || !item.companies.includes(companyFilter))) {
          return false;
        }

        const solved = isProgressCompleted(progress[item.id]);
        const isStarred = Boolean(starred[item.id]);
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

        const companiesText = item.companies ? item.companies.join(" ") : "";
        return `${item.title} ${item.category} ${companiesText}`.toLowerCase().includes(q);
      })
      .sort((a, b) => {
        const diffDiff = a.difficulty - b.difficulty;
        return diffDiff !== 0 ? diffDiff : a.order - b.order;
      });
  }, [items, query, category, companyFilter, statusFilter, progress, starred]);

  const grouped = useMemo(() => {
    const groups = new Map<string, MachineCodingItem[]>();
    for (const item of filtered) {
      const existing = groups.get(item.category) ?? [];
      existing.push(item);
      groups.set(item.category, existing);
    }

    return Array.from(groups.entries()).sort((a, b) => compareCategories(a[0], b[0]));
  }, [filtered]);

  const solvedCount = items.filter((item) => isProgressCompleted(progress[item.id])).length;
  const completionPercent = items.length === 0 ? 0 : Math.round((solvedCount / items.length) * 100);

  const difficultyProgress = useMemo(() => {
    if (isPatterns) {
      return [{ level: "default" as const, label: "Studied", solved: solvedCount, total: items.length }];
    }
    const levels: Array<{ label: "easy" | "medium" | "hard"; test: (n: number) => boolean }> = [
      { label: "easy", test: (n) => n > 0 && n <= 2 },
      { label: "medium", test: (n) => n === 3 },
      { label: "hard", test: (n) => n >= 4 },
    ];
    return levels.map(({ label, test }) => {
      const total = items.filter((item) => test(item.difficulty)).length;
      const solved = items.filter((item) => test(item.difficulty) && isProgressCompleted(progress[item.id])).length;
      return { level: label, total, solved };
    });
  }, [isPatterns, items, progress, solvedCount]);

  const donut = useMemo(() => {
    const radius = 46;
    const circumference = 2 * Math.PI * radius;
    const total = items.length;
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
  }, [difficultyProgress, items.length]);

  const activeItem = activeItemId ? items.find((item) => item.id === activeItemId) : undefined;
  const hasDifficulty = !isPatterns && items.some((item) => item.difficulty > 0);
  const hasKeyFocus = items.some((item) => item.keyFocus);

  function toggleSolved(itemId: string): void {
    const next = { ...progress };
    const prevVal = next[itemId];
    const prevTime = getProgressTimeSpent(prevVal);

    if (isProgressCompleted(prevVal)) {
      // Uncheck: Keep accumulated time spent, set completedAt: 0
      const prevMetric = typeof prevVal === "object" && prevVal !== null ? prevVal : {};
      const weight = prevMetric.weightApplied || 1;
      next[itemId] = {
        ...prevMetric,
        completedAt: 0,
        timeSpentSeconds: prevTime,
        weightedTimeSpentSeconds: Math.round(prevTime * weight),
      };
    } else {
      const item = items.find((i) => i.id === itemId);
      const estReadTime = 15;
      const metric = createProgressMetric({
        timeSpentSeconds: prevTime,
        estimatedReadTimeMinutes: estReadTime,
        difficulty: item?.difficulty,
        isCompleted: true,
      });
      next[itemId] = metric;

      const depthInfo = calculateReadingDepthTier(prevTime, estReadTime);
      showReadingDepthToast({
        badge: depthInfo.badge,
        label: depthInfo.label,
        description: depthInfo.description,
        xp: storageKeyPrefix === "machine-coding-problems" ? depthInfo.xp : 0,
        timeSpentSeconds: prevTime,
        variant: metric.variant,
        weightApplied: metric.weightApplied,
      });
    }
    saveMap(`${storageKeyPrefix}-progress`, next);
    emitLocalStorageUpdate();
  }

  function toggleStar(itemId: string): void {
    const next = { ...starred, [itemId]: !starred[itemId] };
    saveMap(`${storageKeyPrefix}-starred`, next);
    emitLocalStorageUpdate();
  }

  function updateNote(itemId: string, value: string): void {
    const next = { ...notes, [itemId]: value };
    saveMap(`${storageKeyPrefix}-notes`, next);
    emitLocalStorageUpdate();
  }

  function toggleGroup(groupKey: string): void {
    setCollapsedGroups((current) => ({
      ...current,
      [groupKey]: !(current[groupKey] ?? true),
    }));
  }

  function clearProgress(): void {
    reset.open();
  }

  function renderTableRows(tableItems: MachineCodingItem[], showCategory: boolean): React.ReactNode {
    return tableItems.map((item) => {
      const solved = isProgressCompleted(progress[item.id]);
      const hasNote = (notes[item.id] ?? "").trim().length > 0;

      return (
        <tr key={item.id}>
          <td className="col-center">
            <label className={solved ? "status-check status-check-on" : "status-check"} title={solved ? "Completed" : "Todo"}>
              <input
                type="checkbox"
                checked={solved}
                onChange={() => toggleSolved(item.id)}
                aria-label={solved ? "Mark as todo" : "Mark as completed"}
                className="status-check-input"
              />
            </label>
          </td>
          <td className="col-center">
            <button
              type="button"
              className={starred[item.id] ? "star-toggle star-on" : "star-toggle"}
              onClick={() => toggleStar(item.id)}
              aria-label={starred[item.id] ? "Unstar topic" : "Star topic"}
            >
              {starred[item.id] ? "★" : "☆"}
            </button>
          </td>
          <td>
            <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
              <Link prefetch={false} href={`${hrefBase}/${item.slug}`} className="problem-link">
                {item.title}
              </Link>
              {item.companies && item.companies.length > 0 ? (
                <div className="companies-list">
                  <span className="companies-label">Asked by:</span>
                  {item.companies.slice(0, 3).map((company) => (
                    <span key={company} className="badge-company">
                      {company}
                    </span>
                  ))}
                  {item.companies.length > 3 ? (
                    <span className="badge-company badge-company-more" title={item.companies.slice(3).join(", ")}>
                      +{item.companies.length - 3} more
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>
          </td>
          {item.difficulty > 0 ? (
            <td>{renderDifficulty(item.difficulty)}</td>
          ) : null}
          {item.keyFocus ? (
            <td className="col-key-focus"><p className="muted">{item.keyFocus}</p></td>
          ) : null}
          {showCategory ? (
            <td className="col-category">
              <p className="muted">{item.category}</p>
            </td>
          ) : null}
          <td className="col-center">
            <button
              type="button"
              className={hasNote ? "note-icon note-has-content" : "note-icon"}
              onClick={() => setActiveItemId(item.id)}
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

  function renderTable(tableItems: MachineCodingItem[], showCategory: boolean): React.ReactNode {
    const colLabel = title === "Design Patterns" ? "Pattern" : "Problem";

    return (
      <div className="problem-table-wrap">
        <table className="problem-table">
          <thead>
            <tr>
              <th className="col-center" style={{ width: "40px" }}>Status</th>
              <th className="col-center" style={{ width: "40px" }}>Star</th>
              <th>{colLabel}</th>
              {hasDifficulty ? <th style={{ width: "140px" }}>Difficulty</th> : null}
              {hasKeyFocus ? <th className="col-key-focus" style={{ width: "200px" }}>Key Focus</th> : null}
              {showCategory ? <th className="col-category" style={{ width: "160px" }}>Category</th> : null}
              <th className="col-center" style={{ width: "52px" }}>Notes</th>
            </tr>
          </thead>
          <tbody>{renderTableRows(tableItems, showCategory)}</tbody>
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
          <p className="eyebrow">Machine Coding Sheet</p>
          <h1 className="sheet-title">{title}</h1>
        </div>
        {subtitle ? <p className="lead sheet-subtitle">{subtitle}</p> : null}

        <ProgressPanel
          solvedCount={solvedCount}
          total={items.length}
          completionPercent={completionPercent}
          donutRadius={donut.radius}
          donutSegments={donut.segments}
          legend={difficultyProgress}
          centerLabel={title === "Design Patterns" ? "Studied" : "Solved"}
        />
      </header>

      <div className="controls-panel stack-md">
        <div className="filter-grid">
          {hasMultiCategory ? (
            <label className="field">
              Category
              <select value={category} onChange={(event) => setCategory(event.target.value as string | "all")}>
                <option value="all">All categories</option>
                {categoryOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {!isPatterns && companyOptions.length > 0 ? (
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
          ) : null}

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
                placeholder={isPatterns ? "Search by pattern, category..." : "Search by name, company, category..."}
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
        renderTable(filtered, hasMultiCategory)
      ) : (
        <div className="grouped-stack">
          {grouped.map(([categoryKey, groupItems]) => {
            const solvedInCategory = groupItems.filter((item) => isProgressCompleted(progress[item.id])).length;
            const percent = groupItems.length === 0 ? 0 : Math.round((solvedInCategory / groupItems.length) * 100);
            const isCollapsed = collapsedGroups[categoryKey] ?? false;

            return (
              <section
                key={categoryKey}
                className="group-card group-card-toggle stack-sm"
                role="button"
                tabIndex={0}
                aria-expanded={!isCollapsed}
                aria-controls={`group-${storageKeyPrefix}-${categoryKey}`}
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
                      <h3>{categoryKey}</h3>
                    </div>
                    <p className="muted">
                      {solvedInCategory}/{groupItems.length} solved
                    </p>
                  </div>
                </header>
                <div
                  id={`group-${storageKeyPrefix}-${categoryKey}`}
                  className={isCollapsed ? "group-content group-collapsed" : "group-content"}
                  onClick={(event) => event.stopPropagation()}
                  onKeyDown={(event) => event.stopPropagation()}
                >
                  <div className="progress-track">
                    <span className="progress-fill" style={{ width: `${percent}%` }} />
                  </div>
                  {renderTable(groupItems, false)}
                </div>
              </section>
            );
          })}
          {grouped.length === 0 ? <p className="muted">No problems match current filters.</p> : null}
        </div>
      )}

      {activeItem ? (
        <NoteModal
          title={`Notes: ${activeItem.title}`}
          value={notes[activeItem.id] ?? ""}
          placeholder="Add your interview notes, edge cases, and implementation reminders..."
          onChange={(value) => updateNote(activeItem.id, value)}
          onClose={() => setActiveItemId(null)}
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
