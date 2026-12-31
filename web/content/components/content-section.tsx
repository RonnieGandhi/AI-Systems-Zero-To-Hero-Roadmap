"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { CollapsibleCard } from "@/components/collapsible-card";

type Props = {
  icon: string;
  title: string;
  children: ReactNode;
  className?: string;
  collapsible?: boolean;
  defaultOpen?: boolean;
  hint?: string;
  cardClassName?: string;
};

function walkAndBoldDOM(element: HTMLElement) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    // closest(), not the direct parent: syntax highlighting nests code text in spans, where "**" is an operator.
    if (!node.parentElement?.closest("code, pre, textarea")) {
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

export function ContentSection({
  icon,
  title,
  children,
  className = "",
  collapsible = false,
  defaultOpen = true,
  hint = "",
  cardClassName = "",
}: Props) {
  const id = `section-${title.toLowerCase().replace(/\s+/g, "-")}`;
  const sectionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (sectionRef.current) {
      walkAndBoldDOM(sectionRef.current);
    }
  }, [children]);

  if (collapsible) {
    return (
      <CollapsibleCard
        as="section"
        className={cardClassName}
        headingId={id}
        ariaLabel={title}
        icon={icon}
        badge={title}
        hint={hint}
        defaultOpen={defaultOpen}
        keepMounted
      >
        <div className="prose-section-body" ref={sectionRef}>
          {children}
        </div>
      </CollapsibleCard>
    );
  }

  return (
    <section id={id} className={`prose-section-open ${className}`}>
      <h2 className="flex items-center gap-3 text-xl font-bold mb-4 border-b border-[var(--line)] pb-2 text-[var(--text-primary)]">
        <span className="text-2xl prose-section-icon" aria-hidden="true">{icon}</span>
        <span className="prose-section-title">{title}</span>
      </h2>
      <div className="prose-section-body" ref={sectionRef}>
        {children}
      </div>
    </section>
  );
}