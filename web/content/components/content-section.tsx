"use client";

import { useState, type ReactNode } from "react";

type Props = {
  icon: string;
  title: string;
  defaultOpen?: boolean;
  children: ReactNode;
};

export function ContentSection({ icon, title, defaultOpen = false, children }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  const id = `section-${title.toLowerCase().replace(/\s+/g, "-")}`;

  return (
    <section className={`prose-section-card${open ? " prose-section-open" : ""}`}>
      <button
        type="button"
        className="prose-section-heading"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={id}
      >
        <span className="prose-section-icon" aria-hidden="true">{icon}</span>
        <span className="prose-section-title">{title}</span>
        <span className="prose-section-caret" aria-hidden="true">
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M4 6l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </button>
      {open ? (
        <div id={id} className="prose-section-body">
          {children}
        </div>
      ) : null}
    </section>
  );
}