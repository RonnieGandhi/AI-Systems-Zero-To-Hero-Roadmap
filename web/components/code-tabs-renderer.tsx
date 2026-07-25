"use client";

import { useMemo, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Components } from "react-markdown";
import { CodeTabsBlock } from "./code-tabs";
import { DiagramImage } from "./diagram-image";
import { CodeBlock } from "@/content/components/code-block";
import { TableOfContents } from "./table-of-contents";
import { ContentSection } from "@/content/components/content-section";
import { PageFeedback } from "./page-feedback";
import { CommentsSection } from "./comments-section";

interface Tab {
  java: string;
  python: string;
  cpp: string;
}

interface Chunk {
  type: "markdown";
  text: string;
}

interface TabChunk {
  type: "tabs";
  tabs: Tab;
}

type ParsedChunk = Chunk | TabChunk;

const TAB_START = "<!-- @tabs --" + ">";
const TAB_END = "<!-- @endtabs --" + ">";

// Sections open by default
const DEFAULT_OPEN_SECTIONS = new Set([
  "why interviewers ask this",
  "the core idea",
  "concrete example",
  "implementation"
]);

function isDefaultOpen(heading: string): boolean {
  const h = heading.toLowerCase();
  return [...DEFAULT_OPEN_SECTIONS].some((k) => h.includes(k));
}

function sectionIcon(heading: string): string {
  const h = heading.toLowerCase();
  if (h.includes("why interviewers") || h.includes("why ask")) return "◎";
  if (h.includes("core idea") || h.includes("concept") || h.includes("pattern")) return "⬡";
  if (h.includes("example") || h.includes("concrete") || h.includes("implementation")) return "✦";
  if (h.includes("structure") || h.includes("diagram") || h.includes("uml")) return "◫";
  if (h.includes("trade-off") || h.includes("pros") || h.includes("cons") || h.includes("limitations")) return "⇆";
  if (h.includes("trap") || h.includes("mistake")) return "⚠️";
  if (h.includes("revision") || h.includes("card") || h.includes("summary")) return "⏱️";
  return "›";
}

function splitIntoSections(md: string): Array<{ heading: string | null; body: string }> {
  const lines = md.split("\n");
  const sections: Array<{ heading: string | null; body: string }> = [];
  let current: { heading: string | null; lines: string[] } = { heading: null, lines: [] };

  for (const line of lines) {
    if (line.startsWith("## ")) {
      if (current.lines.some((l) => l.trim())) {
        sections.push({ heading: current.heading, body: current.lines.join("\n") });
      }
      current = { heading: line.replace(/^## /, "").trim(), lines: [] };
    } else {
      current.lines.push(line);
    }
  }
  if (current.lines.some((l) => l.trim())) {
    sections.push({ heading: current.heading, body: current.lines.join("\n") });
  }

  return sections;
}

function stripH1(body: string): string {
  return body.replace(/^#\s+.+\n?/m, "").trimStart();
}

function parseChunks(raw: string): ParsedChunk[] {
  const chunks: ParsedChunk[] = [];
  let i = 0;

  while (i < raw.length) {
    const open = raw.indexOf(TAB_START, i);
    if (open === -1) {
      const tail = raw.slice(i).trim();
      if (tail) chunks.push({ type: "markdown", text: tail });
      break;
    }

    const before = raw.slice(i, open).trim();
    if (before) chunks.push({ type: "markdown", text: before });

    const close = raw.indexOf(TAB_END, open);
    if (close === -1) {
      chunks.push({ type: "markdown", text: raw.slice(open) });
      break;
    }

    const block = raw.slice(open + TAB_START.length, close);
    const parsed = parseTabBlock(block);
    if (parsed) chunks.push({ type: "tabs", tabs: parsed });

    i = close + TAB_END.length;
  }

  return chunks;
}

function parseTabBlock(block: string): Tab | null {
  const result: Record<string, string> = {};
  const lines = block.split("\n");
  let currentLang = "";
  let buf: string[] = [];

  for (const line of lines) {
    const m = line.match(/^\/\/\s*@(\w+)/);
    if (m) {
      if (currentLang && buf.length) {
        result[currentLang] = buf.join("\n").trim();
      }
      currentLang = m[1];
      buf = [];
      continue;
    }
    if (currentLang) {
      buf.push(line);
    }
  }
  if (currentLang && buf.length) {
    result[currentLang] = buf.join("\n").trim();
  }

  if (result["java"] && result["python"] && result["c++"]) {
    return {
      java: result["java"],
      python: result["python"],
      cpp: result["c++"],
    };
  }
  return null;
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
};

function InnerTabsRenderer({ content }: { content: string }) {
  const chunks = useMemo(() => parseChunks(content), [content]);

  return (
    <>
      {chunks.map((chunk, idx) => {
        if (chunk.type === "tabs") {
          return (
            <CodeTabsBlock
              key={idx}
              java={chunk.tabs.java}
              python={chunk.tabs.python}
              cpp={chunk.tabs.cpp}
            />
          );
        }
        return (
          <Markdown key={idx} remarkPlugins={[remarkGfm]} components={mdComponents}>
            {chunk.text}
          </Markdown>
        );
      })}
    </>
  );
}

export function CodeTabsRenderer({ markdown }: { markdown: string }) {
  const sections = useMemo(() => splitIntoSections(markdown), [markdown]);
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
                <InnerTabsRenderer content={cleaned} />
              </div>
            );
          }
          const displayHeading = section.heading.replace(/^\d+\.\s*/, "");
          const icon = sectionIcon(section.heading);

          return (
            <ContentSection
              key={i}
              title={displayHeading}
              icon={icon}
              className="problem-section-wrapper problem-section-default"
            >
              <InnerTabsRenderer content={section.body} />
            </ContentSection>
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