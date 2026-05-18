"use client";

import { ContentSection } from "@/content/components/content-section";
import type { ConceptContent } from "@/content/content-types";
import { parseMarkdownBold } from "@/lib/react-parser";

type Props = {
  content: ConceptContent;
};

export function TSXConceptContent({ content }: Props) {
  console.log("TSXConceptContent rendering, sections:", content.sections.map(s => s.title));
  return (
    <div className="prose-layout">
      {content.sections.map((section, i) => {
        // Keep the first two sections ("Significance & Core Principles" and "Core Architecture & Design Details") open by default
        const defaultOpen = i === 0 || i === 1;
        return (
          <ContentSection key={i} icon={section.icon} title={section.title} defaultOpen={defaultOpen}>
            {parseMarkdownBold(section.content)}
          </ContentSection>
        );
      })}
    </div>
  );
}
