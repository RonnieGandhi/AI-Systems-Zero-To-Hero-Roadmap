"use client";

import React from "react";
import { useDepth } from "./depth-context";

export function DepthToggle() {
  const { depth, setDepth } = useDepth();

  return (
    <div className="flex items-center gap-6 border-b border-[var(--line)] mb-6">
      <span className="text-sm font-semibold text-[var(--text-secondary)] uppercase tracking-wider hidden sm:inline-block">Level Expected:</span>
      <div className="flex gap-4">
        <button
          onClick={() => setDepth("entry")}
          className={`py-2 px-1 text-sm font-medium transition-colors border-b-2 ${
            depth === "entry"
              ? "border-[var(--primary)] text-[var(--primary)]"
              : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--line)]"
          }`}
        >
          Entry Level
        </button>
        <button
          onClick={() => setDepth("senior")}
          className={`py-2 px-1 text-sm font-medium transition-colors border-b-2 ${
            depth === "senior"
              ? "border-[var(--primary)] text-[var(--primary)]"
              : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--line)]"
          }`}
        >
          Senior Level
        </button>
        <button
          onClick={() => setDepth("staff")}
          className={`py-2 px-1 text-sm font-medium transition-colors border-b-2 ${
            depth === "staff"
              ? "border-[var(--primary)] text-[var(--primary)]"
              : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--line)]"
          }`}
        >
          Staff Level
        </button>
      </div>
    </div>
  );
}
