import type { Metadata } from "next";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { SiteShell } from "@/components/site-shell";
import { ProblemSidebar } from "@/components/problem-sidebar";
import { TSXProblemContent } from "@/components/tsx-problem-content";
import { ContentMetaHeader } from "@/components/content-meta-header";
import { ArticleNotesButton } from "@/components/article-notes-button";
import { KeepReading } from "@/components/keep-reading";
import { articleMetadata, ArticleSchema } from "@/lib/article-seo";
import { neighbours, relatedByTags } from "@/lib/related";
import {
  getAllMachineCodingProblems,
  getMachineCodingProblemBySlug,
} from "@/lib/machine-coding-content";
import { getProblem } from "@/content/machine-coding/problems/registry";
import { generateSEOKeywords } from "@/lib/seo";

type Props = {
  params: Promise<{ slug: string }>;
};

export function generateStaticParams() {
  return getAllMachineCodingProblems().map((item) => ({ slug: item.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const item = getMachineCodingProblemBySlug(slug);
  if (!item) return {};
  return articleMetadata({
    name: item.title,
    suffixes: [" – LLD and Machine Coding Interview", " – LLD Interview"],
    description: lldDescription(item),
    path: `/machine-coding/problems/${slug}`,
    keywords: generateSEOKeywords(item.title, "lld", [slug, ...(item.tags || [])]),
  });
}

const lldDescription = (item: { title: string; summary?: string }) =>
  item.summary || `${item.title}: class design, patterns, APIs and runnable code for the machine coding round.`;

export default async function MachineCodingProblemDetailPage({ params }: Props) {
  const { slug } = await params;
  const item = getMachineCodingProblemBySlug(slug);

  if (!item) {
    notFound();
  }

  const rawProblem = getProblem(slug);
  const isTsx = rawProblem && typeof rawProblem.content !== "string";

  const allProblems = getAllMachineCodingProblems();
  const currentIndex = allProblems.findIndex((p) => p.slug === slug);
  const link = (p: (typeof allProblems)[number]) => ({ href: `/machine-coding/problems/${p.slug}`, title: p.title });

  return (
    <SiteShell showSectionSwitcher={false} sidebar={<ProblemSidebar round="machine-coding" activeSlug={slug} />}>
      <ArticleSchema
        headline={item.title}
        description={lldDescription(item)}
        path={`/machine-coding/problems/${slug}`}
        trail={[["Machine Coding", "/machine-coding/sheets/macoAll"]]}
      />
      <section className="stack-lg" >
        <div className="stack-sm">
          <p className="eyebrow"><Link prefetch={false} href="/machine-coding/sheets/macoAll">Machine Coding Problem</Link></p>
          <h1 className="!mb-0">{item.title}</h1>
          <div className="article-meta flex flex-wrap items-center gap-4 mt-3">
            <ContentMetaHeader
              author={item.author}
              creationDate={item.creationDate}
              readTime={item.readTime}
              slug={slug}
              domain="machine-coding"
            />
            <ArticleNotesButton id={item.id} round="machine-coding" />
          </div>
          {item.sheets && item.tags && (
            <div className="chip-row" style={{ marginTop: "0.85rem" }}>
              {item.sheets.map((sheet) => (
                <Link prefetch={false} key={sheet} href={`/machine-coding/sheets/${sheet}`} className="chip">
                  {sheet}
                </Link>
              ))}
              {item.tags.map((tag) => (
                <span key={tag} className="chip select-none cursor-default">
                  {tag}
                </span>
              ))}
            </div>
          )}
          {item.companies && item.companies.length > 0 ? (
            <div className="companies-list" style={{ marginTop: "0.85rem" }}>
              <span className="companies-label">Commonly Asked By:</span>
              {item.companies.map((company) => (
                <span key={company} className="badge-company" style={{ cursor: "default" }}>
                  {company}
                </span>
              ))}
            </div>
          ) : null}
        </div>
        <hr />

        <article>
          {isTsx ? (
            <TSXProblemContent content={rawProblem.content} allowRelatedConcepts={false} section="machine-coding" footer={
              <KeepReading
                heading="Similar problems"
                related={relatedByTags(allProblems, currentIndex, link)}
                {...neighbours(allProblems, currentIndex, link)}
              />
            } />
          ) : null}
        </article>
      </section>
    </SiteShell>
  );
}
