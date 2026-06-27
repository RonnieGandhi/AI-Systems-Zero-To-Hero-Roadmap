import type { Metadata } from "next";
import Link from "@/components/link";
import { SiteShell } from "@/components/site-shell";
import { StructuredData } from "@/components/structured-data";
import { getAllCoreConcepts, getAllProblems, getAllSheets } from "@/lib/content";
import { getAllMachineCodingDesignPatterns, getAllMachineCodingProblems, getAllMachineCodingSheets } from "@/lib/machine-coding-content";

export const metadata: Metadata = {
  title: "The Design Round – System Design & Machine Coding Interview Prep",
  description:
    "Structured interview prep for system design and machine coding rounds. Curated sheets — Arch 25, Arch 50, Arch 75, Arch All, MaCo 30, Design Patterns, Core Concepts — built for senior engineering interviews.",
  keywords: [
    "system design interview prep",
    "machine coding interview",
    "software engineer interview",
    "distributed systems interview",
    "system design roadmap",
    "architecture interview questions",
    "hld interview preparation",
    "lld interview preparation",
  ],
};

export default function HomePage() {
  const hldSheets = getAllSheets();
  const macoSheets = getAllMachineCodingSheets();
  const totalHldProblems = getAllProblems().length;
  const totalMacoProblems = getAllMachineCodingProblems().length;
  const totalConcepts = getAllCoreConcepts().length;
  const totalPatterns = getAllMachineCodingDesignPatterns().length;

  const websiteSchema = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "url": "https://thedesignround.com",
    "name": "The Design Round",
    "potentialAction": {
      "@type": "SearchAction",
      "target": "https://thedesignround.com/search?q={search_term_string}",
      "query-input": "required name=search_term_string"
    }
  };

  return (
    <SiteShell showSectionSwitcher={false} isHomePage={true}>
      <StructuredData data={websiteSchema} />

      <div className="flex flex-col gap-12 items-center relative w-full max-w-5xl mx-auto px-4 py-12 lg:py-20">
        
        {/* ── HERO ── */}
        <section className="home-hero w-full">
          <div className="home-hero-main stack-md text-center flex flex-col items-center">
            <p className="eyebrow">The Design Round</p>
            <h1>Crack the design round. Every time.</h1>
            <p className="lead max-w-2xl mx-auto">
              Curated problem sheets and core concept deep dives for system design and machine coding
              interviews. Track progress, build intuition, ship confidence.
            </p>
            <div className="home-hero-actions mt-6 justify-center">
              <Link prefetch={false} href="/system-design/sheets/arch25" className="home-cta home-cta-primary">
                Start with Arch 25
              </Link>
              <Link prefetch={false} href="/machine-coding/sheets/maco30" className="home-cta home-cta-secondary">
                Machine Coding
              </Link>
            </div>
          </div>
          
          {/* STATS ROW (Moved from aside) */}
          <div className="flex flex-row flex-wrap justify-center gap-x-8 gap-y-6 sm:gap-x-12 mt-12 pt-8 border-t border-[color-mix(in_srgb,var(--line),transparent_80%)] w-full max-w-3xl mx-auto">
            <div className="flex flex-col items-center gap-1">
              <span className="text-2xl font-mono tracking-tight text-[var(--fg)]">{totalHldProblems}</span>
              <span className="text-xs font-medium uppercase tracking-widest text-[color-mix(in_srgb,var(--fg),transparent_40%)]">HLD Cases</span>
            </div>
            <div className="flex flex-col items-center gap-1">
              <span className="text-2xl font-mono tracking-tight text-[var(--fg)]">{totalMacoProblems}</span>
              <span className="text-xs font-medium uppercase tracking-widest text-[color-mix(in_srgb,var(--fg),transparent_40%)]">LLD Problems</span>
            </div>
            <div className="flex flex-col items-center gap-1">
              <span className="text-2xl font-mono tracking-tight text-[var(--fg)]">{totalConcepts}</span>
              <span className="text-xs font-medium uppercase tracking-widest text-[color-mix(in_srgb,var(--fg),transparent_40%)]">Concepts</span>
            </div>
            <div className="flex flex-col items-center gap-1">
              <span className="text-2xl font-mono tracking-tight text-[var(--fg)]">{totalPatterns}</span>
              <span className="text-xs font-medium uppercase tracking-widest text-[color-mix(in_srgb,var(--fg),transparent_40%)]">Patterns</span>
            </div>
          </div>
        </section>

        {/* Main Content Column */}
        <div className="w-full flex flex-col gap-10 mt-8">
          {/* ── TWO TRACKS ── */}
          <div className="home-tracks">
            {/* System Design track */}
            <section className="home-track stack-sm">
              <header className="home-track-head text-center sm:text-left">
                <p className="eyebrow">System Design</p>
                <h2>HLD Sheets</h2>
                <p className="muted">Progress from foundation to full coverage.</p>
              </header>
              <div className="home-sheet-grid">
                {hldSheets.map((sheet) => (
                  <Link prefetch={false} key={sheet.key} href={`/system-design/sheets/${sheet.key}`} className="home-sheet-card stack-sm">
                    <div className="home-sheet-top">
                      <p className="eyebrow">{sheet.name}</p>
                      <span className="home-sheet-count">{sheet.problemIds.length}</span>
                    </div>
                    <p className="muted">{sheet.description}</p>
                  </Link>
                ))}
              </div>
              <div className="flex justify-center sm:justify-start">
                <Link prefetch={false} href="/system-design/core-concepts" className="home-track-footer-link">
                  + Core Concepts ({totalConcepts} deep dives) →
                </Link>
              </div>
            </section>

            {/* Machine Coding track */}
            <section className="home-track stack-sm">
              <header className="home-track-head text-center sm:text-left">
                <p className="eyebrow">Machine Coding</p>
                <h2>LLD Sheets</h2>
                <p className="muted">OOP design, LLD patterns, and interview implementation.</p>
              </header>
              <div className="home-sheet-grid">
                {macoSheets.map((sheet) => (
                  <Link prefetch={false}
                    key={sheet.key}
                    href={`/machine-coding/sheets/${sheet.key}`}
                    className="home-sheet-card stack-sm"
                  >
                    <div className="home-sheet-top">
                      <p className="eyebrow">{sheet.name}</p>
                      <span className="home-sheet-count">{sheet.itemIds.length}</span>
                    </div>
                    <p className="muted">{sheet.description}</p>
                  </Link>
                ))}
              </div>
              <div className="flex justify-center sm:justify-start">
                <Link prefetch={false} href="/machine-coding/design-patterns" className="home-track-footer-link">
                  + Design Patterns ({totalPatterns} patterns) →
                </Link>
              </div>
            </section>
          </div>

          {/* ── BOTTOM STRIP ── */}
          <section className="home-bottom-strip">
            <article className="home-bottom-card">
              <span className="home-outcome-icon" aria-hidden="true">⚡</span>
              <div>
                <h3>Progressive difficulty</h3>
                <p className="muted">Start with the highest-ROI 25 problems. Expand when you’re ready.</p>
              </div>
            </article>
            <article className="home-bottom-card">
              <span className="home-outcome-icon" aria-hidden="true">◎</span>
              <div>
                <h3>Track what you’ve studied</h3>
                <p className="muted">Progress is saved locally — checkmarks, stars, and notes persist in your browser.</p>
              </div>
            </article>
            <article className="home-bottom-card">
              <span className="home-outcome-icon" aria-hidden="true">⇄</span>
              <div>
                <h3>Both rounds covered</h3>
                <p className="muted">System design HLD and machine coding LLD — one place, structured prep.</p>
              </div>
            </article>
          </section>
        </div>
      </div>

    </SiteShell>
  );
}
