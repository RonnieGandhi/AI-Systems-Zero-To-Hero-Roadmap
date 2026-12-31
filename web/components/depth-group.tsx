"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

const KEY = "reading-depth-all";

export type DepthItem = {
  id: string;
  level: "Senior" | "Staff" | "Senior+";
  title: string;
  takeaway: string;
  content: ReactNode;
};

/** Optional senior and staff material. Native <details> keeps the text in server HTML. */
export function DepthGroup({ items }: { items: DepthItem[] }) {
  const root = useRef<HTMLElement>(null);
  const [showAll, setShowAll] = useState(false);

  function apply(open: boolean) {
    root.current?.querySelectorAll<HTMLDetailsElement>(":scope > details").forEach((el) => {
      el.open = open;
    });
    setShowAll(open);
  }

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      let saved: string | null = null;
      try {
        saved = localStorage.getItem(KEY);
        // Readers who had chosen the old deep-dive view keep seeing everything.
        if (saved === null && ["staff", "deep-dive"].includes(localStorage.getItem("preferred-depth") ?? "")) saved = "1";
      } catch {}
      if (saved === "1") apply(true);
      const target = window.location.hash ? document.getElementById(window.location.hash.slice(1)) : null;
      const details = target?.closest("details");
      if (details) {
        details.open = true;
        target?.scrollIntoView();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  if (items.length === 0) return null;

  return (
    <section className="depth-group" ref={root}>
      <div className="depth-group-head">
        <div>
          <h2>Senior and staff depth</h2>
          <p>Optional. Open any topic you want; everything above is already a complete answer.</p>
        </div>
        <button
          type="button"
          onClick={() => {
            try {
              localStorage.setItem(KEY, showAll ? "0" : "1");
            } catch {}
            apply(!showAll);
          }}
        >
          {showAll ? "Collapse all" : "Expand all"}
        </button>
      </div>
      {items.map((item) => (
        <details key={item.id} className="depth-item">
          <summary id={item.id} data-toc={item.title}>
            <span className="depth-level">{item.level}</span>
            <span className="depth-title">{item.title}</span>
            <span className="depth-takeaway">{item.takeaway}</span>
            <span className="depth-toggle-hint" aria-hidden="true" />
          </summary>
          <div className="prose-section-body">{item.content}</div>
        </details>
      ))}
    </section>
  );
}
