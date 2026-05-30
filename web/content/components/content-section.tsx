"use client";

import { useState, useEffect, useRef, type ReactNode } from "react";

type Props = {
  icon: string;
  title: string;
  defaultOpen?: boolean;
  children: ReactNode;
};

function walkAndBoldDOM(element: HTMLElement) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const parentTag = node.parentNode?.nodeName.toLowerCase();
    if (parentTag !== "code" && parentTag !== "pre" && parentTag !== "textarea") {
      textNodes.push(node);
    }
  }

  for (const node of textNodes) {
    const text = node.nodeValue;
    if (text && text.includes("**")) {
      const parts = text.split("**");
      const fragment = document.createDocumentFragment();
      for (let i = 0; i < parts.length; i++) {
        if (i % 2 === 1) {
          if (parts[i]) {
            const strong = document.createElement("strong");
            strong.className = "font-bold";
            strong.textContent = parts[i];
            fragment.appendChild(strong);
          }
        } else {
          if (parts[i]) {
            fragment.appendChild(document.createTextNode(parts[i]));
          }
        }
      }
      node.parentNode?.replaceChild(fragment, node);
    }
  }
}

export function ContentSection({ icon, title, defaultOpen = false, children }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  const id = `section-${title.toLowerCase().replace(/\s+/g, "-")}`;
  const sectionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleToggleAll = (e: Event) => {
      const customEvent = e as CustomEvent<{ open: boolean }>;
      setOpen(customEvent.detail.open);
    };
    window.addEventListener("toggle-all-sections", handleToggleAll);
    return () => {
      window.removeEventListener("toggle-all-sections", handleToggleAll);
    };
  }, []);

  useEffect(() => {
    if (open && sectionRef.current) {
      walkAndBoldDOM(sectionRef.current);
    }
  }, [open, children]);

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
        <div id={id} className="prose-section-body" ref={sectionRef}>
          {children}
        </div>
      ) : (
        <div id={id} className="prose-section-body prose-section-body-collapsed" hidden aria-hidden="true">
          {children}
        </div>
      )}
    </section>
  );
}