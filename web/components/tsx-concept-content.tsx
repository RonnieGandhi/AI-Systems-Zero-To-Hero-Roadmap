"use client";

import { ContentSection } from "@/content/components/content-section";
import type { ConceptContent } from "@/content/content-types";
import { RichText } from "@/components/rich-text";
import { TableOfContents } from "./table-of-contents";
import { PageFeedback } from "./page-feedback";
import { CommentsSection } from "./comments-section";
import { DepthGroup, type DepthItem } from "./depth-group";

function CurriculumApplicationsBridge({ children }: { children: React.ReactNode }) {
  return <div className="curriculum-applications-bridge">{children}</div>;
}

type Props = {
  content: ConceptContent;
  applications?: React.ReactNode;
  /** Server-rendered Markdown page. When present it replaces the TSX sections. */
  article?: { body: React.ReactNode; depth: DepthItem[] };
  footer?: React.ReactNode;
};

export function TSXConceptContent({ content, applications, article, footer }: Props) {
  const sections = article ? [] : content.sections;
  return (
    <div className="flex flex-col lg:flex-row gap-12 items-start relative w-full">
      <div className="prose-layout problem-content-layout flex-1 min-w-0">
        {sections.map((section, i) => {
          return (
            <ContentSection key={i} icon={section.icon} title={section.title} className="problem-section-wrapper problem-section-default">
              <RichText>{section.content}</RichText>
            </ContentSection>
          );
        })}
        {article?.body}
        {article ? <DepthGroup items={article.depth} /> : null}
        {applications ? <CurriculumApplicationsBridge>{applications}</CurriculumApplicationsBridge> : null}
        {footer}
        <div className="article-feedback mt-4 pt-4 border-t border-[var(--line)]">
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
        initialItems={sections.map((sec, i) => ({
          id: `toc-${sec.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${i}`,
          title: sec.title,
          level: 2,
          icon: sec.icon || null,
        }))}
      />
    </div>
  );
}
