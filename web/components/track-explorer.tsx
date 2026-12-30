"use client";

import { useState } from "react";
import Link from "@/components/link";
import {
  emitLocalStorageUpdate,
  saveMap,
  useLocalStorageMap,
  type BooleanMap,
  type StringMap,
} from "@/components/explorer/local-state";
import { ConfirmDeleteModal, NoteModal } from "@/components/explorer/modals";
import { ProgressPanel } from "@/components/explorer/progress-panel";
import { useResetProgress } from "@/components/explorer/use-reset-progress";
import { ViewModeToggle } from "@/components/explorer/view-mode-toggle";
import { showReadingDepthToast } from "@/components/reading-depth-toast";
import {
  calculateReadingDepthTier,
  createProgressMetric,
  getProgressTimeSpent,
  isProgressCompleted,
} from "@/lib/progress-utils";
import type { ProgressMap } from "@/lib/types";
import { getTrackXpWeight, TRACK_SERIES_NAME, type TrackMeta, type TrackTopic } from "@/lib/tracks";

type StatusFilter = "all" | "todo" | "completed" | "starred";

const DONUT_RADIUS = 46;

export function TrackExplorer({ track, topics }: { track: TrackMeta; topics: readonly TrackTopic[] }) {
  const progressKey = `${track.key}-progress`;
  const starredKey = `${track.key}-starred`;
  const notesKey = `${track.key}-notes`;

  const [query, setQuery] = useState("");
  const [chapter, setChapter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [viewMode, setViewMode] = useState<"list" | "grouped">("grouped");
  const [collapsed, setCollapsed] = useState<Record<number, boolean>>({});
  const [activeSlug, setActiveSlug] = useState<string | null>(null);
  const reset = useResetProgress(progressKey, `Your ${track.name} progress will be permanently deleted.`);
  const progress = useLocalStorageMap<ProgressMap>(progressKey);
  const starred = useLocalStorageMap<BooleanMap>(starredKey);
  const notes = useLocalStorageMap<StringMap>(notesKey);

  const chapterTitles = new Map(topics.map((topic) => [topic.chapter, topic.chapterTitle]));
  const chapterPurposes = new Map(topics.map((topic) => [topic.chapter, topic.chapterPurpose]));
  const needle = query.trim().toLowerCase();
  const filtered = topics.filter((topic) => {
    if (chapter !== "all" && topic.chapter !== Number(chapter)) return false;
    const done = isProgressCompleted(progress[topic.slug]);
    if (statusFilter === "completed" && !done) return false;
    if (statusFilter === "todo" && done) return false;
    if (statusFilter === "starred" && !starred[topic.slug]) return false;
    return !needle || `${topic.title} ${topic.chapterTitle}`.toLowerCase().includes(needle);
  });
  const groups = [...chapterTitles.keys()]
    .map((number) => ({ number, items: filtered.filter((topic) => topic.chapter === number) }))
    .filter((group) => group.items.length > 0);

  const doneCount = topics.filter((topic) => isProgressCompleted(progress[topic.slug])).length;
  const percent = topics.length ? Math.round((doneCount / topics.length) * 100) : 0;
  const circumference = 2 * Math.PI * DONUT_RADIUS;
  const doneArc = topics.length ? (doneCount / topics.length) * circumference : 0;

  function toggleDone(topic: TrackTopic): void {
    const previous = progress[topic.slug];
    const timeSpentSeconds = getProgressTimeSpent(previous);
    const next = { ...progress };
    if (isProgressCompleted(previous)) {
      const metric = typeof previous === "object" && previous !== null ? previous : {};
      next[topic.slug] = { ...metric, completedAt: 0, timeSpentSeconds };
    } else {
      const estimate = topic.readTime || 10;
      const { level, weight } = getTrackXpWeight(track.key, topic.chapter);
      const metric = createProgressMetric({
        timeSpentSeconds,
        estimatedReadTimeMinutes: estimate,
        preferredDepth: level,
        customWeight: weight,
      });
      next[topic.slug] = metric;
      const depth = calculateReadingDepthTier(timeSpentSeconds, estimate);
      showReadingDepthToast({
        badge: depth.badge,
        label: depth.label,
        description: depth.description,
        xp: depth.xp,
        timeSpentSeconds,
        variant: metric.variant,
        weightApplied: metric.weightApplied,
      });
    }
    saveMap(progressKey, next);
    emitLocalStorageUpdate();
  }

  function toggleStar(slug: string): void {
    saveMap(starredKey, { ...starred, [slug]: !starred[slug] });
    emitLocalStorageUpdate();
  }

  function updateNote(slug: string, value: string): void {
    saveMap(notesKey, { ...notes, [slug]: value });
    emitLocalStorageUpdate();
  }

  const allCollapsed = groups.length > 0 && groups.every((group) => collapsed[group.number]);
  const activeTopic = topics.find((topic) => topic.slug === activeSlug);

  function renderTable(items: readonly TrackTopic[], showChapter: boolean) {
    return (
      <div className="problem-table-wrap">
        <table className="problem-table">
          <thead>
            <tr>
              <th className="col-center" style={{ width: "40px" }}>Status</th>
              <th className="col-center" style={{ width: "40px" }}>Star</th>
              <th>Topic</th>
              {showChapter ? <th className="col-category" style={{ width: "220px" }}>Chapter</th> : null}
              <th className="col-center" style={{ width: "52px" }}>Notes</th>
            </tr>
          </thead>
          <tbody>
            {items.map((topic) => {
              const done = isProgressCompleted(progress[topic.slug]);
              const hasNote = (notes[topic.slug] ?? "").trim().length > 0;
              return (
                <tr key={topic.slug}>
                  <td className="col-center">
                    <label className={done ? "status-check status-check-on" : "status-check"} title={done ? "Completed" : "Todo"}>
                      <input
                        type="checkbox"
                        checked={done}
                        onChange={() => toggleDone(topic)}
                        aria-label={done ? "Mark as todo" : "Mark as completed"}
                        className="status-check-input"
                      />
                    </label>
                  </td>
                  <td className="col-center">
                    <button
                      type="button"
                      className={starred[topic.slug] ? "star-toggle star-on" : "star-toggle"}
                      onClick={() => toggleStar(topic.slug)}
                      aria-label={starred[topic.slug] ? "Unstar topic" : "Star topic"}
                    >
                      {starred[topic.slug] ? "★" : "☆"}
                    </button>
                  </td>
                  <td>
                    {topic.hasNotes ? (
                      <Link prefetch={false} href={`${track.href}/${topic.slug}`} className="problem-link">
                        {topic.title}
                      </Link>
                    ) : (
                      <span>{topic.title} <span className="muted">(notes coming soon)</span></span>
                    )}
                  </td>
                  {showChapter ? (
                    <td className="col-category">
                      <p className="muted">{topic.chapterTitle}</p>
                    </td>
                  ) : null}
                  <td className="col-center">
                    <button
                      type="button"
                      className={hasNote ? "note-icon note-has-content" : "note-icon"}
                      onClick={() => setActiveSlug(topic.slug)}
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
            })}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <section className="stack-lg">
      <header className="sheet-hero stack-sm">
        <div className="sheet-heading">
          <p className="eyebrow">{TRACK_SERIES_NAME}</p>
          <h1 className="sheet-title">{track.title}</h1>
        </div>
        <p className="lead sheet-subtitle">{track.description}</p>

        <ProgressPanel
          solvedCount={doneCount}
          total={topics.length}
          completionPercent={percent}
          donutRadius={DONUT_RADIUS}
          donutSegments={[{ level: "default", dasharray: `${doneArc} ${circumference - doneArc}`, dashoffset: 0 }]}
          legend={[{ level: "default", label: "Studied", solved: doneCount, total: topics.length }]}
          centerLabel="Studied"
        />
      </header>

      <div className="controls-panel stack-md">
        <div className="filter-grid">
          <label className="field">
            Chapter
            <select value={chapter} onChange={(event) => setChapter(event.target.value)}>
              <option value="all">All chapters</option>
              {[...chapterTitles].map(([number, title]) => (
                <option key={number} value={number}>
                  {number}. {title}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Status
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}>
              <option value="all">All Status</option>
              <option value="todo">to study</option>
              <option value="completed">completed</option>
              <option value="starred">starred</option>
            </select>
          </label>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "1rem", flexWrap: "wrap", marginTop: "1.25rem" }}>
          <div style={{ flex: "1", minWidth: "220px", maxWidth: "480px" }}>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search by topic or chapter..."
              aria-label="Search topics"
              style={{
                width: "100%",
                padding: "0.55rem 0.75rem",
                fontSize: "0.86rem",
                borderRadius: "10px",
                border: "1px solid var(--line)",
                background: "color-mix(in srgb, var(--bg-panel), transparent 12%)",
                color: "var(--fg)",
              }}
            />
          </div>
          <ViewModeToggle
            viewMode={viewMode}
            onChange={setViewMode}
            onReset={reset.open}
            onToggleCollapseAll={() =>
              setCollapsed(Object.fromEntries(groups.map((group) => [group.number, !allCollapsed])))
            }
            allCollapsed={allCollapsed}
          />
        </div>
      </div>

      {viewMode === "list" ? (
        renderTable(filtered, true)
      ) : (
        <div className="grouped-stack">
          {groups.map((group) => {
            const done = group.items.filter((topic) => isProgressCompleted(progress[topic.slug])).length;
            const isCollapsed = collapsed[group.number] ?? false;
            const toggle = () => setCollapsed((current) => ({ ...current, [group.number]: !isCollapsed }));
            return (
              <section key={group.number} id={`chapter-${group.number}`} className="group-card group-card-toggle stack-sm">
                <header
                  className="group-head"
                  role="button"
                  tabIndex={0}
                  aria-expanded={!isCollapsed}
                  onClick={toggle}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      toggle();
                    }
                  }}
                >
                  <div className="group-head-main">
                    <div className="group-toggle">
                      <span className={isCollapsed ? "caret" : "caret caret-open"} aria-hidden="true">▸</span>
                      <h3>{group.number}. {chapterTitles.get(group.number)}</h3>
                    </div>
                    <p className="muted">{done}/{group.items.length} completed</p>
                  </div>
                </header>
                {chapterPurposes.get(group.number) ? (
                  <p className="muted">{chapterPurposes.get(group.number)}</p>
                ) : null}
                <div className={isCollapsed ? "group-content group-collapsed" : "group-content"}>
                  <div className="progress-track">
                    <span className="progress-fill" style={{ width: `${Math.round((done / group.items.length) * 100)}%` }} />
                  </div>
                  {renderTable(group.items, false)}
                </div>
              </section>
            );
          })}
          {groups.length === 0 ? <p className="muted">No topics match current filters.</p> : null}
        </div>
      )}

      {activeTopic ? (
        <NoteModal
          title={`Notes: ${activeTopic.title}`}
          value={notes[activeTopic.slug] ?? ""}
          placeholder="Add your implementation notes, experiments, benchmarks and references..."
          onChange={(value) => updateNote(activeTopic.slug, value)}
          onClose={() => setActiveSlug(null)}
        />
      ) : null}

      {reset.isOpen ? (
        <ConfirmDeleteModal message={reset.message} onCancel={reset.close} onConfirm={reset.confirm} />
      ) : null}
    </section>
  );
}
