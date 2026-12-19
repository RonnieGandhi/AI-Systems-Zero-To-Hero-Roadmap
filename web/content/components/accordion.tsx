"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

type AccordionProps = {
  title: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
};

type AccordionGroupProps = {
  children: ReactNode;
  className?: string;
};

/** A single disclosure row for supplementary article content. */
export function Accordion({ title, children, defaultOpen = false, className = "" }: AccordionProps) {
  const [open, setOpen] = useState(defaultOpen);
  const contentId = useId();

  return (
    <section className={`content-accordion${open ? " content-accordion-open" : ""}${className ? ` ${className}` : ""}`}>
      <h3 className="content-accordion-heading">
        <button
          type="button"
          className="content-accordion-toggle"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls={contentId}
        >
          <span>{title}</span>
          <ChevronDown className="content-accordion-chevron" size={17} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </h3>
      <div id={contentId} className="content-accordion-body" hidden={!open}>
        {children}
      </div>
    </section>
  );
}

/** Groups related disclosure rows with simple dividers instead of nested cards. */
export function AccordionGroup({ children, className = "" }: AccordionGroupProps) {
  return <div className={`content-accordion-group${className ? ` ${className}` : ""}`}>{children}</div>;
}
