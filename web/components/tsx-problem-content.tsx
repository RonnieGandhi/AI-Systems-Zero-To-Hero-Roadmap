"use client";

import { useState } from "react";
import { ContentSection } from "@/content/components/content-section";
import type { ProblemContent } from "@/content/content-types";
import type { ProblemGraph } from "@/content/content-types";
import { parseMarkdownBold } from "@/lib/react-parser";

type Props = {
  content: ProblemContent;
  graph?: ProblemGraph;
};

export function TSXProblemContent({ content, graph }: Props) {
  const graphs = graph
    ? [graph.architecture, graph.writePath, graph.readPath].filter(Boolean) as any
    : [];

  return (
    <div className="prose-layout problem-content-layout">
      {content.sections.map((section, i) => {
        const defaultOpen = [
          "functional-requirements",
          "non-functional-requirements",
          "high-level-design",
          "component-deep-dive",
          "requirements-scope",
          "class-diagram",
          "design-patterns"
        ].includes(section.type);
        
        let wrapperClass = "problem-section-default";
        if (section.type === "functional-requirements" || section.type === "requirements-scope") {
          wrapperClass = "problem-section-functional";
        } else if (section.type === "non-functional-requirements") {
          wrapperClass = "problem-section-non-functional";
        } else if (section.type === "capacity-estimations") {
          wrapperClass = "problem-section-capacity";
        } else if (section.type === "fault-tolerance" || section.type === "concurrency-strategy") {
          wrapperClass = "problem-section-fault-tolerance";
        } else if (section.type === "trade-offs" || section.type === "design-patterns") {
          wrapperClass = "problem-section-trade-offs";
        } else if (section.type === "data-model" || section.type === "class-diagram") {
          wrapperClass = "problem-section-data-model";
        } else if (section.type === "api-design" || section.type === "execution-workflows") {
          wrapperClass = "problem-section-api";
        } else if (section.type === "additional-considerations") {
          wrapperClass = "problem-section-additional";
        }

        return (
          <ContentSection key={i} icon={section.icon} title={section.title} defaultOpen={defaultOpen || section.type === "high-level-design"}>
            <div className={`problem-section-wrapper ${wrapperClass}`}>
              {parseMarkdownBold(section.content)}
            </div>
          </ContentSection>
        );
      })}
    </div>
  );
}