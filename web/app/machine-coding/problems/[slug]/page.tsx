import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteShell } from "@/components/site-shell";
import { ProblemRenderer } from "@/components/problem-renderer";
import { FloatingContentNavigator } from "@/components/floating-content-navigator";
import {
  getAllMachineCodingProblems,
  getMachineCodingProblemBySlug,
  getMachineCodingProblemMarkdown,
} from "@/lib/machine-coding-content";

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
  const pageTitle = `${item.title} – LLD / Machine Coding walkthrough`;
  const pageDesc = item.summary || `${item.title} machine coding deep dive — Object-Oriented OOP design, class diagram, design pattern application, API interface, and clean runnable code implementation.`;
  const pageUrl = `https://thedesignround.com/machine-coding/problems/${slug}`;
  return {
    title: pageTitle,
    description: pageDesc,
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

export default async function MachineCodingProblemDetailPage({ params }: Props) {
  const { slug } = await params;
  const item = getMachineCodingProblemBySlug(slug);

  if (!item) {
    notFound();
  }

  const markdown = getMachineCodingProblemMarkdown(item);

  const allProblems = getAllMachineCodingProblems();
  const currentIndex = allProblems.findIndex((p) => p.slug === slug);
  const prevProblem = currentIndex > 0 ? allProblems[currentIndex - 1] : null;
  const nextProblem = currentIndex < allProblems.length - 1 ? allProblems[currentIndex + 1] : null;

  return (
    <SiteShell>
      <section className="stack-lg" style={{ marginTop: "1.3rem" }}>
        <div className="stack-sm">
          <p className="eyebrow">Machine Coding Problem</p>
          <h1>{item.title}</h1>
          <p className="muted">Practice-focused standalone content.</p>
        </div>

        <article>
          <ProblemRenderer markdown={markdown} />
        </article>

        <FloatingContentNavigator
          prevHref={prevProblem ? `/machine-coding/problems/${prevProblem.slug}` : null}
          prevTitle={prevProblem ? prevProblem.title : null}
          nextHref={nextProblem ? `/machine-coding/problems/${nextProblem.slug}` : null}
          nextTitle={nextProblem ? nextProblem.title : null}
        />
      </section>
    </SiteShell>
  );
}
