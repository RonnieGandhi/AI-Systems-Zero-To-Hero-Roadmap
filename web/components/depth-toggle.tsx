"use client";

import { useDepth } from "./depth-context";
import type { ContentView } from "@/content/content-types";

const options: Array<{ value: ContentView; label: string; description: string }> = [
  { value: "interview", label: "Interview", description: "The complete 45-minute answer" },
  { value: "deep-dive", label: "Engineering Deep Dive", description: "Every implementation, trade-off, and operational detail" },
];

export function DepthToggle() {
  const { view, setView } = useDepth();

  return (
    <div className="content-view-switcher" role="tablist" aria-label="Choose how much engineering detail to read">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={view === option.value}
          className={`content-view-option${view === option.value ? " content-view-option-active" : ""}`}
          onClick={() => setView(option.value)}
        >
          <span className="content-view-label">{option.label}</span>
          <span className="content-view-description">{option.description}</span>
        </button>
      ))}
    </div>
  );
}
