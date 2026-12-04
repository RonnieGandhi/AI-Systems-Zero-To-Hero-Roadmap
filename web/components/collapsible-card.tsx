"use client";

import { useId, useState, type ReactNode } from "react";

type Props = {
  badge: ReactNode;
  hint: ReactNode;
  children: ReactNode;
  icon?: ReactNode;
  className?: string;
  ariaLabel?: string;
  headingId?: string;
  as?: "aside" | "section";
  defaultOpen?: boolean;
  keepMounted?: boolean;
};

/**
 * Shared collapsible accordion card shell used by QuickCardView,
 * RelatedConceptsBlock, and collapsible ContentSection blocks.
 */
export function CollapsibleCard({
  badge,
  hint,
  children,
  icon,
  className = "",
  ariaLabel,
  headingId,
  as: Tag = "aside",
  defaultOpen = false,
  keepMounted = false,
}: Props) {
  const [open, setOpen] = useState(defaultOpen);
  const contentId = useId();

  const toggle = (
    <button
      type="button"
      className="quick-card-toggle"
      onClick={() => setOpen((v) => !v)}
      aria-expanded={open}
      aria-controls={contentId}
    >
      {icon ? (
        <span className="prose-section-icon quick-card-icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <span className="quick-card-badge">
        {headingId ? <span className="prose-section-title">{badge}</span> : badge}
      </span>
      <span className="quick-card-hint">{hint}</span>
      <span className="quick-card-caret" aria-hidden="true">
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M4 6l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    </button>
  );

  return (
    <Tag
      className={`quick-card${className ? ` ${className}` : ""}${open ? " quick-card-open" : ""}`}
      aria-label={ariaLabel}
    >
      {headingId ? (
        <h2 id={headingId} className="quick-card-heading">
          {toggle}
        </h2>
      ) : (
        toggle
      )}
      {keepMounted ? (
        <div id={contentId} className="quick-card-body" hidden={!open}>
          {children}
        </div>
      ) : open ? (
        <div id={contentId} className="quick-card-body">
          {children}
        </div>
      ) : null}
    </Tag>
  );
}
