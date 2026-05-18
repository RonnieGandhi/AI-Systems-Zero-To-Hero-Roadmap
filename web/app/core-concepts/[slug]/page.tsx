import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteShell } from "@/components/site-shell";
import { CoreConceptRenderer } from "@/components/core-concept-renderer";
import { TSXConceptContent } from "@/components/tsx-concept-content";
import { FloatingContentNavigator } from "@/components/floating-content-navigator";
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

export default async function CoreConceptDetailPage({ params }: Props) {
  const { slug } = await params;
  const concept = getCoreConceptBySlug(slug);

  if (!concept) {
    notFound();
  }

  const tsxContent = getCoreConceptTSX(slug);
  const markdown = getCoreConceptMarkdown(concept);

  const allConcepts = getAllCoreConcepts();
  const currentIndex = allConcepts.findIndex((c) => c.slug === slug);
  const prevConcept = currentIndex > 0 ? allConcepts[currentIndex - 1] : null;
  const nextConcept = currentIndex < allConcepts.length - 1 ? allConcepts[currentIndex + 1] : null;

  return (
    <SiteShell>
      <section className="stack-lg" style={{ marginTop: "1.3rem" }}>
        <div className="stack-sm">
          <p className="eyebrow">Core Concept</p>
          <h1>{concept.title}</h1>
          <p className="muted">{concept.summary}</p>
        </div>

        <article>
          {tsxContent ? (
            <TSXConceptContent content={tsxContent} />
          ) : (
            <CoreConceptRenderer markdown={markdown} />
          )}
        </article>

        <FloatingContentNavigator
          prevHref={prevConcept ? `/core-concepts/${prevConcept.slug}` : null}
          prevTitle={prevConcept ? prevConcept.title : null}
          nextHref={nextConcept ? `/core-concepts/${nextConcept.slug}` : null}
          nextTitle={nextConcept ? nextConcept.title : null}
        />
      </section>
    </SiteShell>
  );
}
