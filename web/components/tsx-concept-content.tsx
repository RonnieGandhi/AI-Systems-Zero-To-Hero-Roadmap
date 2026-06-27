"use client";

import { ContentSection } from "@/content/components/content-section";
import type { ConceptContent } from "@/content/content-types";
import { RichText } from "@/components/rich-text";
import { TableOfContents } from "./table-of-contents";

type Props = {
  content: ConceptContent;
};

export function TSXConceptContent({ content }: Props) {
  return (
    <div className="flex flex-col lg:flex-row gap-12 items-start relative w-full">
      <div className="prose-layout problem-content-layout flex-1 min-w-0">
        {content.sections.map((section, i) => {
          return (
            <ContentSection key={i} icon={section.icon} title={section.title} className="problem-section-wrapper problem-section-default">
              <RichText>{section.content}</RichText>
            </ContentSection>
          );
        })}
      </div>
      <TableOfContents />
    </div>
  );
}
