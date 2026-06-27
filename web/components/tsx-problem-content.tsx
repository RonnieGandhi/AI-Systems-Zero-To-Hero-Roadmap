"use client";

import { ContentSection } from "@/content/components/content-section";
import { RelatedConceptsBlock } from "@/content/components/related-concepts-block";
import type { ProblemContent } from "@/content/content-types";
import type { ProblemGraph } from "@/content/content-types";
import { mergeWithSeniorDepth, seniorDepthToSections } from "@/content/system-design/senior-depth/render";
import {
  getHldSectionDefaultOpen,
  getHldSectionOrder,
  getHldSectionWrapperClass,
  HLD_SECTION_META,
} from "@/content/system-design/hld-section-meta";
import { InternalLinkProvider, type LinkSection } from "@/lib/internal-links";
import { normalizeProblemSections, type NormalizedSection } from "@/lib/normalize-problem-sections";
import { RichText } from "@/components/rich-text";
import { ProblemCtas } from "./problem-ctas";

type Props = {
  content: ProblemContent;
  graph?: ProblemGraph;
  allowRelatedConcepts?: boolean;
  /** Controls how `#N` references resolve (defaults to system-design). */
  section?: LinkSection;
};

import { DepthProvider, useDepth } from "./depth-context";
import { DepthToggle } from "./depth-toggle";
import { TableOfContents } from "./table-of-contents";

function ProblemContentInner({
  content,
  allowRelatedConcepts,
  section,
}: {
  content: ProblemContent;
  allowRelatedConcepts: boolean;
  section: LinkSection;
}) {
  const { depth } = useDepth();
  
  const seniorDepth = content.seniorDepth;
  // Pass depth to seniorDepthToSections if needed, or filter here.
  // Actually, we can just filter the sections based on depth.
  let seniorSections = seniorDepth ? seniorDepthToSections(seniorDepth) : [];
  
  if (depth === "entry") {
    // Hide all senior sections except maybe preamble (which has scope)
    seniorSections = seniorSections.filter(s => s.type === "preamble");
  } else if (depth === "senior") {
    // Hide staff-only sections
    seniorSections = seniorSections.filter(s => s.type !== "design-evolution");
  }

  const merged = mergeWithSeniorDepth(content.sections, seniorSections);
  let sections = normalizeProblemSections(merged, {
    isSystemDesign: section === "system-design",
  });

  const relatedSlugs = allowRelatedConcepts ? (content.relatedConcepts || []) : [];
  if (relatedSlugs.length > 0) {
    const meta = HLD_SECTION_META["related-concepts"]!;
    const relatedSection: NormalizedSection = {
      type: "related-concepts",
      title: meta.title,
      icon: meta.icon,
      content: <RelatedConceptsBlock slugs={relatedSlugs} />,
      defaultOpen: getHldSectionDefaultOpen("related-concepts"),
      wrapperClass: getHldSectionWrapperClass("related-concepts"),
    };
    const insertAt = sections.findIndex(
      (s) => getHldSectionOrder(s.type) > getHldSectionOrder("related-concepts"),
    );
    sections =
      insertAt === -1
        ? [...sections, relatedSection]
        : [...sections.slice(0, insertAt), relatedSection, ...sections.slice(insertAt)];
  }

  return (
    <>
      <div className="flex flex-col lg:flex-row gap-12 items-start relative w-full">
        <div className="prose-layout problem-content-layout flex-1 min-w-0">
          <DepthToggle />
          <ProblemCtas />
          {sections.map((sec, i) => (
            <ContentSection
              key={`${sec.type}-${i}`}
              icon={sec.icon}
              title={sec.title}
              className={`problem-section-wrapper ${sec.wrapperClass}`}
            >
              <RichText>{sec.content}</RichText>
            </ContentSection>
          ))}
        </div>
        <TableOfContents />
      </div>
    </>
  );
}

export function TSXProblemContent({ content, allowRelatedConcepts = true, section = "system-design" }: Props) {
  return (
    <InternalLinkProvider excludeSlug={content.slug} section={section}>
      <DepthProvider>
        <ProblemContentInner content={content} allowRelatedConcepts={allowRelatedConcepts} section={section} />
      </DepthProvider>
    </InternalLinkProvider>
  );
}
