import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProblemExplorer } from "@/components/problem-explorer";
import { SiteShell } from "@/components/site-shell";
import { getAllProblems } from "@/lib/content";

type Props = {
  params: Promise<{ slug: string }>;
};

// Map lowercase url-friendly company names to original case
function getCompanyMap() {
  const map = new Map<string, string>();
  for (const problem of getAllProblems()) {
    if (problem.companies) {
      for (const c of problem.companies) {
        // e.g., "Amazon (AWS)" -> "amazon-(aws)"
        const slug = c.toLowerCase().replace(/\s+/g, "-");
        map.set(slug, c);
      }
    }
  }
  return map;
}

export async function generateStaticParams() {
  const map = getCompanyMap();
  return Array.from(map.keys()).map((slug) => ({ slug: `${slug}-system-design` }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  
  if (!slug.endsWith("-system-design")) return {};
  
  const companySlug = slug.replace("-system-design", "");
  const map = getCompanyMap();
  const realName = map.get(companySlug);

  if (!realName) return {};

  return {
    title: `${realName} System Design Interview Questions (2026)`,
    description: `Ace your ${realName} system design interview. Explore the most frequently asked system design questions by ${realName}, track your progress, and take interview notes.`,
  };
}

export default async function CompanySystemDesignPage({ params }: Props) {
  const { slug } = await params;
  
  if (!slug.endsWith("-system-design")) {
    notFound();
  }
  
  const companySlug = slug.replace("-system-design", "");
  const map = getCompanyMap();
  const realName = map.get(companySlug);

  if (!realName) {
    notFound();
  }

  const problems = getAllProblems();

  return (
    <SiteShell>
      <div style={{ marginTop: "2rem" }}>
        <ProblemExplorer
          problems={problems}
          title={`${realName} System Design Interview`}
          subtitle={`Top system design questions frequently asked in ${realName} interviews. Master these to clear the system design round.`}
          initialCompanyFilter={realName}
        />
      </div>
    </SiteShell>
  );
}
