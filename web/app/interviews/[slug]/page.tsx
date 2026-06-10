import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProblemExplorer } from "@/components/problem-explorer";
import { MachineCodingExplorer } from "@/components/machine-coding-explorer";
import { SiteShell } from "@/components/site-shell";
import { getAllProblems } from "@/lib/content";
import { getAllMachineCodingProblems } from "@/lib/machine-coding-content";

type Props = {
  params: Promise<{ slug: string }>;
};

// Map lowercase url-friendly company names to original case for HLD
function getHLDCompanyMap() {
  const map = new Map<string, string>();
  for (const problem of getAllProblems()) {
    if (problem.companies) {
      for (const c of problem.companies) {
        const slug = c.toLowerCase().replace(/\s+/g, "-");
        map.set(slug, c);
      }
    }
  }
  return map;
}

// Map lowercase url-friendly company names to original case for LLD
function getLLDCompanyMap() {
  const map = new Map<string, string>();
  for (const problem of getAllMachineCodingProblems()) {
    if (problem.companies) {
      for (const c of problem.companies) {
        const slug = c.toLowerCase().replace(/\s+/g, "-");
        map.set(slug, c);
      }
    }
  }
  return map;
}

export async function generateStaticParams() {
  const hldMap = getHLDCompanyMap();
  const lldMap = getLLDCompanyMap();
  
  const hldParams = Array.from(hldMap.keys()).map((slug) => ({ slug: `${slug}-system-design` }));
  const lldParams = Array.from(lldMap.keys()).map((slug) => ({ slug: `${slug}-machine-coding` }));
  
  return [...hldParams, ...lldParams];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  
  if (slug.endsWith("-system-design")) {
    const companySlug = slug.replace("-system-design", "");
    const map = getHLDCompanyMap();
    const realName = map.get(companySlug);

    if (!realName) return {};

    return {
      title: `${realName} System Design Interview Questions (2026)`,
      description: `Ace your ${realName} system design interview. Explore the most frequently asked system design questions by ${realName}, track your progress, and take interview notes.`,
    };
  }
  
  if (slug.endsWith("-machine-coding")) {
    const companySlug = slug.replace("-machine-coding", "");
    const map = getLLDCompanyMap();
    const realName = map.get(companySlug);

    if (!realName) return {};

    return {
      title: `${realName} Machine Coding Interview Questions (2026)`,
      description: `Ace your ${realName} machine coding (LLD) interview. Explore the most frequently asked machine coding questions by ${realName}, track your progress, and take interview notes.`,
    };
  }
  
  return {};
}

export default async function CompanyInterviewPage({ params }: Props) {
  const { slug } = await params;
  
  if (slug.endsWith("-system-design")) {
    const companySlug = slug.replace("-system-design", "");
    const map = getHLDCompanyMap();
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
  
  if (slug.endsWith("-machine-coding")) {
    const companySlug = slug.replace("-machine-coding", "");
    const map = getLLDCompanyMap();
    const realName = map.get(companySlug);

    if (!realName) {
      notFound();
    }

    const problems = getAllMachineCodingProblems();

    return (
      <SiteShell>
        <div style={{ marginTop: "2rem" }}>
          <MachineCodingExplorer
            items={problems}
            title={`${realName} Machine Coding Interview`}
            subtitle={`Top low-level design (LLD) and machine coding questions frequently asked in ${realName} interviews. Master these to clear the LLD round.`}
            hrefBase="/machine-coding/problems"
            storageKeyPrefix={`company-${companySlug}-machine-coding`}
            initialCompanyFilter={realName}
          />
        </div>
      </SiteShell>
    );
  }
  
  notFound();
}
