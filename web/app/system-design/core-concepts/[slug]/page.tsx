import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteShell } from "@/components/site-shell";
import { CoreConceptRenderer } from "@/components/core-concept-renderer";
import { TSXConceptContent } from "@/components/tsx-concept-content";
import { getAllCoreConcepts, getCoreConceptBySlug, getCoreConceptMarkdown, getCoreConceptTSX } from "@/lib/content";

type Props = {
  params: Promise<{ slug: string }>;
};

export function generateStaticParams() {
  return getAllCoreConcepts().map((concept) => ({ slug: concept.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const concept = getCoreConceptBySlug(slug);
  if (!concept) return {};
  return {
    title: `${concept.title} – Core Concept`,
    description: concept.summary,
  };
}

export default async function SystemDesignCoreConceptDetailPage({ params }: Props) {
  const { slug } = await params;
  const concept = getCoreConceptBySlug(slug);

  if (!concept) {
    notFound();
  }

  const tsxContent = getCoreConceptTSX(slug);
  const markdown = getCoreConceptMarkdown(concept);

  return (
    <SiteShell>
      <section className="stack-lg" style={{ marginTop: "1.3rem" }}>
        <div className="problem-hero">
          <div className="problem-hero-meta">
            <span className="problem-hero-category">Core Concept</span>
          </div>
          <h1 className="problem-hero-title">{concept.title}</h1>
          <p className="muted" style={{ marginTop: "0.25rem", fontSize: "0.95rem" }}>{concept.summary}</p>
        </div>

        <article>
          {tsxContent ? (
            <TSXConceptContent content={tsxContent} />
          ) : (
            <CoreConceptRenderer markdown={markdown} />
          )}
        </article>
      </section>
    </SiteShell>
  );
}
