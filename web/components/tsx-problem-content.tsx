"use client";

import { ContentSection } from "@/content/components/content-section";
import { RelatedConceptsBlock } from "@/content/components/related-concepts-block";
import type { ProblemContent } from "@/content/content-types";
import type { ProblemGraph } from "@/content/content-types";
import { getSeniorDepth } from "@/content/system-design/senior-depth/registry";
import { mergeWithSeniorDepth, seniorDepthToSections } from "@/content/system-design/senior-depth/render";
import { getRelatedConceptSlugs } from "@/content/system-design/related-concepts";
import {
  getHldSectionDefaultOpen,
  getHldSectionOrder,
  getHldSectionWrapperClass,
  HLD_SECTION_META,
} from "@/content/system-design/hld-section-meta";
import { InternalLinkProvider, type LinkSection } from "@/lib/internal-links";
import { normalizeProblemSections, type NormalizedSection } from "@/lib/normalize-problem-sections";
import { RichText } from "@/components/rich-text";

type Props = {
  content: ProblemContent;
  graph?: ProblemGraph;
  allowRelatedConcepts?: boolean;
  /** Controls how `#N` references resolve (defaults to system-design). */
  section?: LinkSection;
};

export function TSXProblemContent({ content, allowRelatedConcepts = true, section = "system-design" }: Props) {
  const seniorDepth = getSeniorDepth(content.slug);
  const seniorSections = seniorDepth ? seniorDepthToSections(seniorDepth) : [];
  const merged = mergeWithSeniorDepth(content.sections, seniorSections);
  let sections = normalizeProblemSections(merged, {
    isSystemDesign: section === "system-design",
  });

  const relatedSlugs = allowRelatedConcepts ? getRelatedConceptSlugs(content.slug) : [];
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
    <InternalLinkProvider excludeSlug={content.slug} section={section}>
      <div className="prose-layout problem-content-layout">
        {sections.map((section, i) => (
          <ContentSection
            key={`${section.type}-${i}`}
            icon={section.icon}
            title={section.title}
            defaultOpen={section.defaultOpen}
          >
            <div className={`problem-section-wrapper ${section.wrapperClass}`}>
              <RichText>{section.content}</RichText>
            </div>
          </ContentSection>
        ))}
      </div>
    </InternalLinkProvider>
  );
}
