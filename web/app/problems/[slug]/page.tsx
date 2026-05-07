import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { SiteShell } from "@/components/site-shell";
import { getAllProblems, getProblemBySlug, getProblemMarkdown } from "@/lib/content";

type Props = {
  params: Promise<{ slug: string }>;
};

export function generateStaticParams() {
  return getAllProblems().map((problem) => ({ slug: problem.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const problem = getProblemBySlug(slug);
  if (!problem) return {};
  return {
    title: `${problem.title} – System Design Problem`,
    description: `${problem.title} system design deep dive — architecture, trade-offs, and interview walkthrough.`,
  };
}

export default async function ProblemDetailPage({ params }: Props) {
  const { slug } = await params;
  const problem = getProblemBySlug(slug);

  if (!problem) {
    notFound();
  }

  const markdown = getProblemMarkdown(problem);

  return (
    <SiteShell>
      <section className="stack-lg" style={{ marginTop: "1.3rem" }}>
        <div className="stack-sm">
          <p className="eyebrow">Problem {problem.id}</p>
          <h1>{problem.title}</h1>
          <p className="muted">Batch {problem.batch}</p>
          <div className="chip-row">
            <Link href={`/categories/${problem.category}`} className="chip">
              {problem.category.replace(/-/g, " ")}
            </Link>
            {problem.sheets.map((sheet) => (
              <Link key={sheet} href={`/sheets/${sheet}`} className="chip">
                {sheet}
              </Link>
            ))}
            {problem.tags.map((tag) => (
              <Link key={tag} href={`/tags/${tag}`} className="chip">
                {tag}
              </Link>
            ))}
          </div>
        </div>

        <article className="markdown">
          <Markdown remarkPlugins={[remarkGfm]}>{markdown}</Markdown>
        </article>
      </section>
    </SiteShell>
  );
}
