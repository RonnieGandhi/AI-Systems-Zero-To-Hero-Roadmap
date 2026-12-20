"use client";

import { ContentSection } from "@/content/components/content-section";
import { RelatedConceptsBlock, type RelatedConceptItem } from "@/content/components/related-concepts-block";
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
import { QuickCardView } from "./quick-card";
import { VariantBanner } from "./variant-banner";
import { PageFeedback } from "./page-feedback";
import { CommentsSection } from "./comments-section";

type Props = {
  content: ProblemContent;
  graph?: ProblemGraph;
  allowRelatedConcepts?: boolean;
  /** Pre-resolved related concept titles from the server to keep core-concepts registry out of client bundles. */
  relatedConcepts?: readonly RelatedConceptItem[];
  /** Controls how `#N` references resolve (defaults to system-design). */
  section?: LinkSection;
  /** Controls whether the Level Expected (Entry/Senior/Staff) toggle is shown. Defaults to true only for HLD problem articles. */
  showDepthToggle?: boolean;
};

import { DepthProvider, useDepth } from "./depth-context";
import { DepthToggle } from "./depth-toggle";
import { TableOfContents } from "./table-of-contents";

function ProblemContentInner({
  content,
  allowRelatedConcepts,
  relatedConcepts,
  section,
  showDepthToggle,
}: {
  content: ProblemContent;
  allowRelatedConcepts: boolean;
  relatedConcepts?: readonly RelatedConceptItem[];
  section: LinkSection;
  showDepthToggle?: boolean;
}) {
  const { depth } = useDepth();

  const isHldProblem = showDepthToggle ?? (section === "system-design" && Boolean(content?.seniorDepth));

  const seniorDepth = content.seniorDepth;
  // Pass depth to seniorDepthToSections if needed, or filter here.
  // Actually, we can just filter the sections based on depth.
  let seniorSections = seniorDepth ? seniorDepthToSections(seniorDepth) : [];

  if (isHldProblem) {
    if (depth === "entry") {
      // Hide all senior sections except maybe preamble (which has scope)
      seniorSections = seniorSections.filter(s => s.type === "preamble");
    } else if (depth === "senior") {
      // Hide staff-only sections
      seniorSections = seniorSections.filter(s => s.type !== "design-evolution");
    }
  }

  const merged = mergeWithSeniorDepth(content.sections, seniorSections);
  let sections = normalizeProblemSections(merged, {
    isSystemDesign: section === "system-design",
  });

  if (content.lldDepth && section === "machine-coding") {
    const probes = content.lldDepth.probes;
    const depthSection: NormalizedSection = {
      type: "additional-considerations",
      title: "Interview Probes and Follow-ups",
      icon: "🎯",
      content: (
        <div className="stack-md">
          {probes.map((p) => (
            <div key={p.question}>
              <h3>
                {p.question}
              </h3>
              <p>{p.answer}</p>
            </div>
          ))}
        </div>
      ),
      defaultOpen: false,
      wrapperClass: "problem-section-default",
    };
    const at = sections.findIndex((s) => s.type === "code-blueprint");
    sections = at === -1 ? [...sections, depthSection] : [...sections.slice(0, at + 1), depthSection, ...sections.slice(at + 1)];
  }

  const resolvedRelatedConcepts = allowRelatedConcepts ? (relatedConcepts ?? []) : [];
  if (resolvedRelatedConcepts.length > 0) {
    const meta = HLD_SECTION_META["related-concepts"]!;
    const relatedSection: NormalizedSection = {
      type: "related-concepts",
      title: meta.title,
      icon: meta.icon,
      content: null,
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
          {isHldProblem && <DepthToggle />}
          <ProblemCtas />
          {content.quickCard && <QuickCardView card={content.quickCard} />}
          {content.variantOf && (
            <VariantBanner variant={content.variantOf} area={section === "machine-coding" ? "machine-coding" : "system-design"} />
          )}
          {sections.map((sec, i) =>
            sec.type === "related-concepts" && resolvedRelatedConcepts.length > 0 ? (
              <RelatedConceptsBlock
                key={`${sec.type}-${i}`}
                concepts={resolvedRelatedConcepts}
                title={sec.title}
                icon={sec.icon}
              />
            ) : sec.type === "capacity-estimations" ? (
              <ContentSection
                key={`${sec.type}-${i}`}
                icon={sec.icon}
                title={sec.title}
                collapsible
                defaultOpen={false}
                hint="Traffic, storage, memory & bandwidth math"
                cardClassName="capacity-card"
              >
                <RichText>{sec.content}</RichText>
              </ContentSection>
            ) : (
              <ContentSection
                key={`${sec.type}-${i}`}
                icon={sec.icon}
                title={sec.title}
                className={`problem-section-wrapper ${sec.wrapperClass}`}
              >
                <RichText>{sec.content}</RichText>
              </ContentSection>
            ),
          )}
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
          key={isHldProblem ? depth : "default"}
          initialItems={sections.map((sec, i) => ({
            id: `toc-${sec.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${i}`,
            title: sec.title,
            level: 2,
            icon: sec.icon || null,
          }))}
        />
      </div>
    </>
  );
}

export function TSXProblemContent({
  content,
  allowRelatedConcepts = true,
  relatedConcepts,
  section = "system-design",
  showDepthToggle,
}: Props) {
  return (
    <InternalLinkProvider excludeSlug={content.slug} section={section}>
      <DepthProvider>
        <ProblemContentInner
          content={content}
          allowRelatedConcepts={allowRelatedConcepts}
          relatedConcepts={relatedConcepts}
          section={section}
          showDepthToggle={showDepthToggle}
        />
      </DepthProvider>
    </InternalLinkProvider>
  );
}
