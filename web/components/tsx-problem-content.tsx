"use client";

import { useState } from "react";
import { ContentSection } from "@/content/components/content-section";
import type { ProblemContent } from "@/content/content-types";
import type { ProblemGraph } from "@/content/content-types";

type Props = {
  content: ProblemContent;
  graph?: ProblemGraph;
};

export function TSXProblemContent({ content, graph }: Props) {
  const graphs = graph
    ? [graph.architecture, graph.writePath, graph.readPath].filter(Boolean) as any
    : [];

  return (
    <div className="prose-layout">
      {content.sections.map((section, i) => {
        if (section.type === "high-level-design") {
          return (
            <ContentSection key={i} icon={section.icon} title={section.title} defaultOpen={true}>
              {section.content}
            </ContentSection>
          );
        }
        const defaultOpen = ["functional-requirements", "non-functional-requirements", "high-level-design", "component-deep-dive"].includes(section.type);
        return (
          <ContentSection key={i} icon={section.icon} title={section.title} defaultOpen={defaultOpen}>
            {section.content}
          </ContentSection>
        );
      })}
    </div>
  );
}