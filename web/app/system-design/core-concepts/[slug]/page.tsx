import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteShell } from "@/components/site-shell";
import { CoreConceptRenderer } from "@/components/core-concept-renderer";
import { TSXConceptContent } from "@/components/tsx-concept-content";
import { FloatingContentNavigator } from "@/components/floating-content-navigator";
import { ContentMetaHeader } from "@/components/content-meta-header";
import { getAllCoreConcepts, getCoreConceptBySlug, getCoreConceptMarkdown, getCoreConceptTSX } from "@/lib/content";
import { generateSEOKeywords } from "@/lib/seo";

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
  const pageTitle = `${concept.title} – System Design Core Concept`;
  const pageDesc = concept.summary || `${concept.title} system design core concepts and fundamental architecture details.`;
  const pageUrl = `https://thedesignround.com/system-design/core-concepts/${slug}`;
  const keywords = generateSEOKeywords(concept.title, "concept", [slug]);
  
  return {
    title: pageTitle,
    description: pageDesc,
    keywords,
    alternates: {
      canonical: pageUrl,
    },
    openGraph: {
      title: pageTitle,
      description: pageDesc,
      url: pageUrl,
      siteName: "The Design Round",
      locale: "en_US",
      type: "article",
    },
    twitter: {
      card: "summary_large_image",
      title: pageTitle,
      description: pageDesc,
    },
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
          <ContentMetaHeader
            author={concept.author}
            creationDate={concept.creationDate}
            readTime={concept.readTime}
          />
        </div>
        <hr />

        <article>
          {tsxContent ? (
            <TSXConceptContent content={tsxContent} />
          ) : (
            <CoreConceptRenderer markdown={markdown} />
          )}
        </article>

        <FloatingContentNavigator
          prevHref={prevConcept ? `/system-design/core-concepts/${prevConcept.slug}` : null}
          prevTitle={prevConcept ? prevConcept.title : null}
          nextHref={nextConcept ? `/system-design/core-concepts/${nextConcept.slug}` : null}
          nextTitle={nextConcept ? nextConcept.title : null}
        />
      </section>
    </SiteShell>
  );
}
