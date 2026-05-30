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
        // Keep the first two sections ("Significance & Core Principles" and "Core Architecture & Design Details") open by default
        const defaultOpen = i === 0 || i === 1;
        return (
          <ContentSection key={i} icon={section.icon} title={section.title} defaultOpen={defaultOpen}>
            <RichText>{section.content}</RichText>
          </ContentSection>
        );
      })}
    </div>
  );
}
