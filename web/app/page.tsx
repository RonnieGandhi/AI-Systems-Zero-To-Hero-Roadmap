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

      <div className="w-full max-w-[100vw] overflow-x-clip flex flex-col items-center">
        <div className="flex flex-col gap-12 items-center relative w-full max-w-5xl mx-auto px-4 py-12 lg:py-20">
          
          {/* ── HERO ── */}
          <section className="home-hero w-full relative flex flex-col items-center justify-center min-h-[60vh] pt-12 lg:pt-20">
            {/* Ring Animation Background */}
            <div className="absolute inset-0 z-0 flex items-center justify-center pointer-events-none -translate-y-16 sm:-translate-y-24">
              <div className="hero-ring ring-1"></div>
              <div className="hero-ring ring-2"></div>
              <div className="hero-ring ring-3"></div>
              <div className="hero-ring ring-4"></div>
              <div className="hero-ring ring-5"></div>
            </div>
            
            <div className="home-hero-main stack-md text-center flex flex-col items-center z-10 relative -mt-16 sm:-mt-24">
              <p className="eyebrow">The Design Round</p>
              <h1 className="max-w-4xl mx-auto">Crack the design round. Every time.</h1>
              <p className="lead max-w-2xl mx-auto">
                Curated problem sheets and core concept deep dives for system design and machine coding
                interviews. Track progress, build intuition, ship confidence.
              </p>
              <div className="home-hero-actions mt-12 lg:mt-16 justify-center w-full flex flex-row flex-wrap gap-4">
                <Link prefetch={false} href="/system-design/sheets/arch25" className="home-cta home-cta-primary">
                  Start with Arch 25
                </Link>
                <Link prefetch={false} href="/machine-coding/sheets/maco30" className="home-cta home-cta-secondary">
                  Machine Coding
                </Link>
              </div>
            </div>

            {/* STATS ROW */}
            <div className="flex flex-row flex-wrap justify-center gap-x-8 gap-y-6 sm:gap-x-16 mt-6 lg:mt-8 pt-8 border-t border-[color-mix(in_srgb,var(--line),transparent_80%)] w-full max-w-3xl mx-auto relative z-10">
              <div className="flex flex-col items-center gap-1">
                <span className="text-3xl font-mono tracking-tight text-[var(--fg)]">{totalHldProblems}</span>
                <span className="text-xs font-medium uppercase tracking-widest text-[color-mix(in_srgb,var(--fg),transparent_40%)]">HLD Cases</span>
              </div>
              <div className="flex flex-col items-center gap-1">
                <span className="text-3xl font-mono tracking-tight text-[var(--fg)]">{totalMacoProblems}</span>
                <span className="text-xs font-medium uppercase tracking-widest text-[color-mix(in_srgb,var(--fg),transparent_40%)]">LLD Problems</span>
              </div>
              <div className="flex flex-col items-center gap-1">
                <span className="text-3xl font-mono tracking-tight text-[var(--fg)]">{totalConcepts}</span>
                <span className="text-xs font-medium uppercase tracking-widest text-[color-mix(in_srgb,var(--fg),transparent_40%)]">Concepts</span>
              </div>
              <div className="flex flex-col items-center gap-1">
                <span className="text-3xl font-mono tracking-tight text-[var(--fg)]">{totalPatterns}</span>
                <span className="text-xs font-medium uppercase tracking-widest text-[color-mix(in_srgb,var(--fg),transparent_40%)]">Patterns</span>
              </div>
            </div>
          </section>

          {/* Main Content Column */}
          <div className="w-full flex flex-col gap-10 mt-8">
            
            {/* HLD Section */}
            <div className="flex flex-col gap-5 w-full bg-[color-mix(in_srgb,var(--line),transparent_70%)] rounded-2xl p-6 sm:p-10 lg:p-12 border border-[var(--line)]">
              <div className="flex flex-col gap-2 relative z-10 w-full mb-2">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div>
                    <h2 className="text-2xl sm:text-3xl font-bold flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-[var(--primary)] text-white flex items-center justify-center shadow-sm">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="3" width="20" height="14" rx="2" ry="2" /><line x1="8" y1="21" x2="16" y2="21" /><line x1="12" y1="17" x2="12" y2="21" /></svg>
                      </div>
                      System Design (HLD)
                    </h2>
                    <p className="text-sm sm:text-base text-[var(--muted)] mt-2 font-medium max-w-xl">
                      Master large-scale distributed systems. Learn how to design scalable architectures that handle millions of users.
                    </p>
                  </div>
                </div>
              </div>
              
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <Link prefetch={false} href="/system-design/sheets/arch25" className="group block bg-[var(--bg-panel)] border border-[var(--line)] hover:border-[var(--primary)] rounded-xl overflow-hidden transition-all duration-300 hover:shadow-lg hover:shadow-[color-mix(in_srgb,var(--primary),transparent_85%)] hover:-translate-y-1">
                  <div className="p-5 sm:p-6 flex flex-col h-full">
                    <div className="flex items-center gap-3 mb-3">
                      <div className="w-8 h-8 rounded-lg bg-[color-mix(in_srgb,var(--primary),transparent_90%)] text-[var(--primary)] flex items-center justify-center">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2" /><polyline points="2 17 12 22 22 17" /><polyline points="2 12 12 17 22 12" /></svg>
                      </div>
                      <h3 className="text-xl font-bold group-hover:text-[var(--primary)] transition-colors">Arch 25 Sheet</h3>
                    </div>
                    <p className="text-sm text-[var(--muted)] mb-4 flex-grow font-medium leading-relaxed">
                      A curated list of 25 core system design problems. From URL shorteners to globally distributed databases. Build your intuition.
                    </p>
                    <div className="text-sm font-bold text-[var(--primary)] flex items-center gap-1 mt-auto">
                      Start Practice <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>
                    </div>
                  </div>
                </Link>
                
                <Link prefetch={false} href="/system-design/problems" className="group block bg-[var(--bg-panel)] border border-[var(--line)] hover:border-[var(--primary)] rounded-xl overflow-hidden transition-all duration-300 hover:shadow-lg hover:shadow-[color-mix(in_srgb,var(--primary),transparent_85%)] hover:-translate-y-1">
                  <div className="p-5 sm:p-6 flex flex-col h-full">
                    <div className="flex items-center gap-3 mb-3">
                      <div className="w-8 h-8 rounded-lg bg-[color-mix(in_srgb,var(--primary),transparent_90%)] text-[var(--primary)] flex items-center justify-center">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2" /><line x1="3" y1="9" x2="21" y2="9" /><line x1="9" y1="21" x2="9" y2="9" /></svg>
                      </div>
                      <h3 className="text-xl font-bold group-hover:text-[var(--primary)] transition-colors">All HLD Problems</h3>
                    </div>
                    <p className="text-sm text-[var(--muted)] mb-4 flex-grow font-medium leading-relaxed">
                      Browse the complete database of system design questions. Filter by difficulty, company tags, and specific architectural patterns.
                    </p>
                    <div className="text-sm font-bold text-[var(--primary)] flex items-center gap-1 mt-auto">
                      Explore All <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>
                    </div>
                  </div>
                </Link>
              </div>
            </div>

            {/* LLD Section */}
            <div className="flex flex-col gap-5 w-full bg-[color-mix(in_srgb,var(--line),transparent_70%)] rounded-2xl p-6 sm:p-10 lg:p-12 border border-[var(--line)]">
              <div className="flex flex-col gap-2 relative z-10 w-full mb-2">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div>
                    <h2 className="text-2xl sm:text-3xl font-bold flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-[var(--primary)] text-white flex items-center justify-center shadow-sm">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="16 18 22 12 16 6" /><polyline points="8 6 2 12 8 18" /></svg>
                      </div>
                      Machine Coding (LLD)
                    </h2>
                    <p className="text-sm sm:text-base text-[var(--muted)] mt-2 font-medium max-w-xl">
                      Nail the low-level design and machine coding rounds. Object-oriented design, design patterns, and clean code principles.
                    </p>
                  </div>
                </div>
              </div>
              
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <Link prefetch={false} href="/machine-coding/sheets/maco30" className="group block bg-[var(--bg-panel)] border border-[var(--line)] hover:border-[var(--primary)] rounded-xl overflow-hidden transition-all duration-300 hover:shadow-lg hover:shadow-[color-mix(in_srgb,var(--primary),transparent_85%)] hover:-translate-y-1">
                  <div className="p-5 sm:p-6 flex flex-col h-full">
                    <div className="flex items-center gap-3 mb-3">
                      <div className="w-8 h-8 rounded-lg bg-[color-mix(in_srgb,var(--primary),transparent_90%)] text-[var(--primary)] flex items-center justify-center">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" /><polyline points="10 9 9 9 8 9" /></svg>
                      </div>
                      <h3 className="text-xl font-bold group-hover:text-[var(--primary)] transition-colors">MaCo 30 Sheet</h3>
                    </div>
                    <p className="text-sm text-[var(--muted)] mb-4 flex-grow font-medium leading-relaxed">
                      30 essential machine coding problems carefully selected to cover core design patterns, concurrency, and SOLID principles.
                    </p>
                    <div className="text-sm font-bold text-[var(--primary)] flex items-center gap-1 mt-auto">
                      Start Practice <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>
                    </div>
                  </div>
                </Link>
                
                <Link prefetch={false} href="/machine-coding/problems" className="group block bg-[var(--bg-panel)] border border-[var(--line)] hover:border-[var(--primary)] rounded-xl overflow-hidden transition-all duration-300 hover:shadow-lg hover:shadow-[color-mix(in_srgb,var(--primary),transparent_85%)] hover:-translate-y-1">
                  <div className="p-5 sm:p-6 flex flex-col h-full">
                    <div className="flex items-center gap-3 mb-3">
                      <div className="w-8 h-8 rounded-lg bg-[color-mix(in_srgb,var(--primary),transparent_90%)] text-[var(--primary)] flex items-center justify-center">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" /></svg>
                      </div>
                      <h3 className="text-xl font-bold group-hover:text-[var(--primary)] transition-colors">All LLD Problems</h3>
                    </div>
                    <p className="text-sm text-[var(--muted)] mb-4 flex-grow font-medium leading-relaxed">
                      The full collection of low-level design problems. From designing a Parking Lot to building a concurrent Web Crawler.
                    </p>
                    <div className="text-sm font-bold text-[var(--primary)] flex items-center gap-1 mt-auto">
                      Explore All <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>
                    </div>
                  </div>
                </Link>
              </div>
            </div>

          </div>
        </div>
      </div>
    </SiteShell>
  );
}
