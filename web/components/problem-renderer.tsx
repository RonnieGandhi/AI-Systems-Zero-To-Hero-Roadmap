"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Components } from "react-markdown";
import { RichText } from "@/components/rich-text";
import { DiagramImage } from "./diagram-image";
import { CodeBlock } from "@/content/components/code-block";
import { TableOfContents } from "./table-of-contents";
import { PageFeedback } from "./page-feedback";
import { CommentsSection } from "./comments-section";

type Props = {
  markdown: string;
};

function sectionIcon(heading: string): string {
  const h = heading.toLowerCase();
  if (h.includes("functional") && !h.includes("non")) return "✦";
  if (h.includes("non-functional")) return "◈";
  if (h.includes("capacity") || h.includes("estimat")) return "⊞";
  if (h.includes("high-level") || h.includes("hld")) return "⬡";
  if (h.includes("api")) return "{ }";
  if (h.includes("data model")) return "◫";
  if (h.includes("fault") || h.includes("resilien")) return "⛨";
  if (h.includes("trade") || h.includes("deep dive")) return "⇌";
  if (h.includes("additional") || h.includes("consider")) return "◎";
  return "›";
}

/** Match hld-section-meta: FR + HLD open; everything else collapsed on load. */
function isDefaultOpen(heading: string): boolean {
  const h = heading.toLowerCase();
  if (h.includes("non-functional")) return false;
  if (h.includes("functional")) return true;
  if (h.includes("high-level") || h.includes("hld")) return true;
  return false;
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

// Strip the H1 from preamble — it's already shown in the page header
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
    return (
      <CodeBlock
        language={match[1]}
        code={String(children).replace(/\n$/, "")}
      />
    );
  },
  p({ children }) {
    return (
      <p>
        <RichText>{children}</RichText>
      </p>
    );
  },
  li({ children }) {
    return (
      <li>
        <RichText>{children}</RichText>
      </li>
    );
  },
  td({ children }) {
    return (
      <td>
        <RichText>{children}</RichText>
      </td>
    );
  },
  th({ children }) {
    return (
      <th>
        <RichText>{children}</RichText>
      </th>
    );
  },
};

function SectionAccordion({ heading, body, index }: { heading: string; body: string; index: number }) {
  const [open, setOpen] = useState(() => isDefaultOpen(heading));
  const displayHeading = heading.replace(/^\d+\.\s*/, "");
  const icon = sectionIcon(heading);
  const id = `section-${index}`;

  const h = heading.toLowerCase();
  let wrapperClass = "problem-section-default";
  if (h.includes("functional") && !h.includes("non")) {
    wrapperClass = "problem-section-functional";
  } else if (h.includes("non-functional")) {
    wrapperClass = "problem-section-non-functional";
  } else if (h.includes("capacity") || h.includes("estimat")) {
    wrapperClass = "problem-section-capacity";
  } else if (h.includes("fault") || h.includes("resilien")) {
    wrapperClass = "problem-section-fault-tolerance";
  } else if (h.includes("trade") || h.includes("deep dive")) {
    wrapperClass = "problem-section-trade-offs";
  } else if (h.includes("api")) {
    wrapperClass = "problem-section-api";
  } else if (h.includes("data model")) {
    wrapperClass = "problem-section-data-model";
  }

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
          <div className={`problem-section-wrapper ${wrapperClass}`}>
            <Markdown remarkPlugins={[remarkGfm]} components={mdComponents}>{body}</Markdown>
          </div>
        </div>
      ) : null}
    </section>
  );
}

export function ProblemRenderer({ markdown }: Props) {
  const sections = splitIntoSections(markdown);
  const pathname = usePathname();

  return (
    <div className="flex flex-col lg:flex-row gap-12 items-start relative w-full">
      <div className="prose-layout problem-content-layout flex-1 min-w-0">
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
            <SectionAccordion
              key={i}
              heading={section.heading}
              body={section.body}
              index={i}
            />
          );
        })}
        <div className="mt-4 pt-4 border-t border-[var(--line)]">
          <h2 id="feedback" className="sr-only">
            <span className="prose-section-icon">💬</span>
            <span className="prose-section-title">Review</span>
          </h2>
          <PageFeedback />
          <div className="mt-8">
            <CommentsSection />
          </div>
        </div>
      </div>
      <TableOfContents
        key={pathname}
        initialItems={sections
          .filter((sec) => sec.heading)
          .map((sec, i) => {
            const displayHeading = sec.heading!.replace(/^\d+\.\s*/, "");
            return {
              id: `toc-${displayHeading.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${i}`,
              title: displayHeading,
              level: 2,
              icon: sectionIcon(sec.heading!) || null,
            };
          })}
      />
    </div>
  );
}
