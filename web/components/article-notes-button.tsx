"use client";

import { useState } from "react";
import { useLocalStorageMap, saveMap, emitLocalStorageUpdate, type StringMap, type BooleanMap } from "@/components/explorer/local-state";
import { NoteModal } from "@/components/explorer/modals";
import { isTrackKey, type TrackKey } from "@/lib/tracks";

interface ArticleNotesButtonProps {
  id: string;
  round: "system-design" | "machine-coding" | TrackKey;
  contentType?: "hld-problem" | "core-concept" | "machine-coding-problem" | "design-pattern";
}

export function ArticleNotesButton({ id, round, contentType }: ArticleNotesButtonProps) {
  const [isNotesOpen, setIsNotesOpen] = useState(false);

  const storagePrefix = contentType === "core-concept"
    ? "hld-core"
    : contentType === "design-pattern"
    ? "machine-coding-patterns"
    : isTrackKey(round)
    ? round
    : round === "system-design"
    ? "hld"
    : "machine-coding-problems";

  const notesKey = `${storagePrefix}-notes`;
  const notesMap = useLocalStorageMap<StringMap>(notesKey);
  const currentNote = notesMap[id] || "";

  const starredKey = `${storagePrefix}-starred`;
  const starredMap = useLocalStorageMap<BooleanMap>(starredKey);
  const isStarred = !!starredMap[id];

  const handleNotesChange = (value: string) => {
    saveMap(notesKey, { ...notesMap, [id]: value });
    emitLocalStorageUpdate();
  };

  const toggleStar = () => {
    saveMap(starredKey, { ...starredMap, [id]: !isStarred });
    emitLocalStorageUpdate();
  };

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={toggleStar}
        className={`flex items-center gap-1.5 px-3.5 py-1.5 text-[0.8125rem] font-semibold rounded-full transition-all border ${
          isStarred
            ? "border-[#e0a100]/30 bg-[#e0a100]/10 text-[#e0a100] hover:bg-[#e0a100]/20"
            : "border-[var(--line)] text-[var(--muted)] hover:bg-[var(--bg-panel-hover)] hover:text-[#e0a100]"
        }`}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill={isStarred ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
        </svg>
        {isStarred ? "Starred" : "Star"}
      </button>

      <button 
        type="button"
        onClick={() => setIsNotesOpen(true)}
        className={`flex items-center gap-1.5 px-3.5 py-1.5 text-[0.8125rem] font-semibold rounded-full transition-all border ${
          currentNote
            ? "border-[var(--primary)]/30 bg-[var(--primary)]/10 text-[var(--primary)] hover:bg-[var(--primary)]/20"
            : "border-[var(--line)] text-[var(--muted)] hover:bg-[var(--bg-panel-hover)] hover:text-[var(--primary)]"
        }`}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill={currentNote ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
        Notes
      </button>

      {isNotesOpen && (
        <NoteModal
          title={isTrackKey(round) ? "Topic Notes" : "Problem Notes"}
          value={currentNote}
          placeholder={
            isTrackKey(round)
              ? "Add your implementation notes, experiments, benchmarks and references..."
              : "Jot down key takeaways, patterns, or ideas for this problem..."
          }
          onChange={handleNotesChange}
          onClose={() => setIsNotesOpen(false)}
        />
      )}
    </div>
  );
}
