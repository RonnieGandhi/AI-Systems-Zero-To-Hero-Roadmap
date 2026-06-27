"use client";

import { ContentSection } from "@/content/components/content-section";
import type { ConceptContent } from "@/content/content-types";
import { RichText } from "@/components/rich-text";

type Props = {
  content: ConceptContent;
};

export function TSXConceptContent({ content }: Props) {
  return (
    <div className="prose-layout">
      {content.sections.map((section, i) => {
        return (
          <ContentSection key={i} icon={section.icon} title={section.title} className="problem-section-wrapper problem-section-default">
            <RichText>{section.content}</RichText>
          </ContentSection>
        );
      })}
    </div>
  );
}
