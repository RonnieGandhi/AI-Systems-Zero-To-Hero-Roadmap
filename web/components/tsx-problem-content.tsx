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
import { VariantBanner } from "./variant-banner";
import { BuildThisAnswer } from "./build-this-answer";
import { PageFeedback } from "./page-feedback";
import { CommentsSection } from "./comments-section";

type Props = {
  content: ProblemContent;
  graph?: ProblemGraph;
  allowRelatedConcepts?: boolean;
  /** Pre-resolved related concept titles from the server to keep core-concepts registry out of client bundles. */
  relatedConcepts?: readonly RelatedConceptItem[];
  /** Server-rendered Markdown answer. When present it replaces the TSX sections entirely. */
  article?: { body: React.ReactNode; depth: DepthItem[] };
  footer?: React.ReactNode;
  /** Controls how `#N` references resolve (defaults to system-design). */
  section?: LinkSection;
};

import { DepthGroup, type DepthItem } from "./depth-group";
import { TableOfContents } from "./table-of-contents";

/** Senior-depth section types that collapse, with the line shown on the closed block. */
const DEPTH_SECTIONS: Record<string, Pick<DepthItem, "level" | "takeaway">> = {
  "senior-probes": { level: "Senior", takeaway: "Follow-up questions that test whether you understand the choices above." },
  "design-evolution": { level: "Senior", takeaway: "How the design grows from a first version to production, and what forces each step." },
  "operational-reality": { level: "Staff", takeaway: "Service targets, incidents, cost drivers and multi-region behaviour." },
};

/** From a full engineering article, only what the concise answer does not already cover. */
const FULL_ARTICLE_DEPTH: Record<string, string> = {
  "component-deep-dives": "How each hard component works inside.",
  "fault-tolerance": "What breaks, how you notice, and how it recovers.",
  "additional-considerations": "Security, operations and edge cases.",
};

function ProblemContentInner({
  content,
  allowRelatedConcepts,
  relatedConcepts,
  section,
  article,
  footer,
}: {
  content: ProblemContent;
  article?: Props["article"];
  footer?: React.ReactNode;
  allowRelatedConcepts: boolean;
  relatedConcepts?: readonly RelatedConceptItem[];
  section: LinkSection;
}) {
  const isHld = section === "system-design";
  // Problems with two authored versions show the concise one as core and keep the full article as depth.
  const selected = content.versions
    ? content.versions.interview
    : { sections: content.sections };
  const seniorSections = content.seniorDepth ? seniorDepthToSections(content.seniorDepth) : [];

  const normalize = (list: typeof selected.sections) =>
    normalizeProblemSections(list, { isSystemDesign: isHld, preserveTitles: Boolean(content.versions) });
  const merged = normalize(mergeWithSeniorDepth(selected.sections, seniorSections));
  const depthSectionsList = article ? [] : merged.filter((sec) => DEPTH_SECTIONS[sec.type]);
  let sections = article ? [] : merged.filter((sec) => !DEPTH_SECTIONS[sec.type]);
  const fullArticle = !article && content.versions
    ? normalize(content.versions["deep-dive"].sections).filter((sec) => FULL_ARTICLE_DEPTH[sec.type])
    : [];

  const depthItems: DepthItem[] = [
    ...(article?.depth ?? []),
    ...fullArticle.map((sec, i) => ({
      id: `depth-full-${i}`,
      level: "Senior+" as const,
      title: sec.title,
      takeaway: FULL_ARTICLE_DEPTH[sec.type],
      content: <RichText>{sec.content}</RichText>,
    })),
    ...depthSectionsList.map((sec) => ({
      id: `depth-${sec.type}`,
      ...DEPTH_SECTIONS[sec.type],
      title: sec.title,
      content: <RichText>{sec.content}</RichText>,
    })),
  ];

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

  const mappedConceptSlugs = new Set(content.curriculum?.concepts.map((link) => link.slug) ?? []);
  // A Markdown answer links its concepts inline, at the point of each decision.
  const resolvedRelatedConcepts = allowRelatedConcepts && !article
    ? (relatedConcepts ?? []).filter((concept) => !mappedConceptSlugs.has(concept.slug))
    : [];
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
          <ProblemCtas />
          {content.curriculum && <BuildThisAnswer curriculum={content.curriculum} />}
          {article?.body}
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
                defaultOpen={sec.defaultOpen}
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
          <DepthGroup items={depthItems} />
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
    </>
  );
}

export function TSXProblemContent({
  content,
  allowRelatedConcepts = true,
  relatedConcepts,
  section = "system-design",
  article,
  footer,
}: Props) {
  return (
    <InternalLinkProvider excludeSlug={content.slug} section={section}>
      <ProblemContentInner
          article={article}
          footer={footer}
          content={content}
          allowRelatedConcepts={allowRelatedConcepts}
          relatedConcepts={relatedConcepts}
          section={section}
        />
    </InternalLinkProvider>
  );
}
