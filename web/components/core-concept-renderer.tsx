"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Components } from "react-markdown";
import { DiagramImage } from "./diagram-image";
import { CodeBlock } from "@/content/components/code-block";

import { AsciiDiagram } from "./ascii-diagram";
import { MermaidDiagram } from "./mermaid-diagram";
import Link from "@/components/link";
import { TableOfContents } from "./table-of-contents";
import { ContentSection } from "@/content/components/content-section";
import { PageFeedback } from "./page-feedback";
import { CommentsSection } from "./comments-section";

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

  let inFence = false;

  for (const line of lines) {
    if (line.trimStart().startsWith("```")) inFence = !inFence;
    if (!inFence && line.startsWith("## ")) {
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
  a({ href, children }) {
    if (href?.startsWith("/")) {
      return <Link prefetch={false} href={href} className="content-internal-link">{children}</Link>;
    }
    return <a href={href}>{children}</a>;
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
    if (lang === "mermaid") {
      return <MermaidDiagram chart={String(children).replace(/\n$/, "")} />;
    }
    return (
      <CodeBlock
        language={lang}
        code={String(children).replace(/\n$/, "")}
      />
    );
  },
};

export function CoreConceptRenderer({ markdown }: Props) {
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
          const displayHeading = section.heading.replace(/^\d+\.\s*/, "");
          const icon = conceptIcon(section.heading);
          
          return (
            <ContentSection
              key={i}
              title={displayHeading}
              icon={icon}
              className="problem-section-wrapper problem-section-default"
            >
              <Markdown remarkPlugins={[remarkGfm]} components={mdComponents}>{section.body}</Markdown>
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
              icon: conceptIcon(sec.heading!) || null,
            };
          })}
      />
    </div>
  );
}
