"use client";

import { useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Components } from "react-markdown";
import { DiagramImage } from "./diagram-image";
import { CodeBlock } from "@/content/components/code-block";

import { AsciiDiagram } from "./ascii-diagram";

type Props = {
  markdown: string;
};

// Core concept sections open by default
const DEFAULT_OPEN_SECTIONS = new Set([
  "why interviewers ask this",
  "the core idea",
  "concrete example",
  "the core idea (explained in 2 minutes)"
]);

function conceptIcon(heading: string): string {
  const h = heading.toLowerCase();
  if (h.includes("why interviewers") || h.includes("why ask")) return "◎";
  if (h.includes("core idea") || h.includes("core concept")) return "⬡";
  if (h.includes("example") || h.includes("concrete")) return "✦";
  if (h.includes("virtual node") || h.includes("vnode")) return "◫";
  if (h.includes("replication") || h.includes("failover")) return "⛨";
  if (h.includes("when to use") || h.includes("avoid") || h.includes("limitations") || h.includes("trade-off")) return "⇆";
  if (h.includes("how to explain") || h.includes("interview")) return "💬";
  if (h.includes("trap") || h.includes("mistake")) return "⚠️";
  if (h.includes("where this appears") || h.includes("problems")) return "⇌";
  if (h.includes("revision") || h.includes("card") || h.includes("summary")) return "⏱️";
  return "›";
}

function isDefaultOpen(heading: string): boolean {
  const h = heading.toLowerCase();
  return [...DEFAULT_OPEN_SECTIONS].some((k) => h.includes(k));
}

function splitIntoSections(md: string): Array<{ heading: string | null; body: string }> {
  const lines = md.split("\n");
  const sections: Array<{ heading: string | null; body: string }> = [];
  let current: { heading: string | null; lines: string[] } = { heading: null, lines: [] };

  for (const line of lines) {
    if (line.startsWith("## ")) {
      if (current.lines.some((l) => l.trim())) {
        sections.push({ heading: current.heading, body: current.lines.join("\n").trim() });
      }
      current = { heading: line.replace(/^## /, "").trim(), lines: [] };
    } else {
      current.lines.push(line);
    }
  }
  if (current.lines.some((l) => l.trim())) {
    sections.push({ heading: current.heading, body: current.lines.join("\n").trim() });
  }

  return sections;
}

function stripH1(body: string): string {
  return body.replace(/^#\s+.+\n?/m, "").trimStart();
}

const mdComponents: Components = {
  img({ src, alt }) {
    if (!src || typeof src !== "string") return null;
    return <DiagramImage src={src} alt={alt ?? ""} />;
  },
  pre({ children }) {
    return <>{children}</>;
  },
  code({ className, children }) {
    const match = /language-(\w+)/.exec(className || "");
    const inline = !match;
    if (inline) {
      return <code className={className}>{children}</code>;
    }
    const lang = match[1];
    if (lang === "ascii") {
      return <AsciiDiagram diagram={String(children).replace(/\n$/, "")} />;
    }
    return (
      <CodeBlock
        language={lang}
        code={String(children).replace(/\n$/, "")}
      />
    );
  },
};

function ConceptSectionAccordion({ heading, body, index }: { heading: string; body: string; index: number }) {
  const [open, setOpen] = useState(() => isDefaultOpen(heading));
  const displayHeading = heading.replace(/^\d+\.\s*/, "");
  const icon = conceptIcon(heading);
  const id = `concept-section-${index}`;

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
        <span className="prose-section-title">{displayHeading}</span>
        <span className="prose-section-caret" aria-hidden="true">
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M4 6l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </button>
      {open ? (
        <div id={id} className="prose-section-body">
          <Markdown remarkPlugins={[remarkGfm]} components={mdComponents}>{body}</Markdown>
        </div>
      ) : null}
    </section>
  );
}

export function CoreConceptRenderer({ markdown }: Props) {
  const sections = splitIntoSections(markdown);

  return (
    <div className="prose-layout">
      {sections.map((section, i) => {
        if (!section.heading) {
          const cleaned = stripH1(section.body);
          if (!cleaned.trim()) return null;
          return (
            <div key={i} className="prose-preamble">
              <Markdown remarkPlugins={[remarkGfm]} components={mdComponents}>{cleaned}</Markdown>
            </div>
          );
        }
        return (
          <ConceptSectionAccordion
            key={i}
            heading={section.heading}
            body={section.body}
            index={i}
          />
        );
      })}
    </div>
  );
}
