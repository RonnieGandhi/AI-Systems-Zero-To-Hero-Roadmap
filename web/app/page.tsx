import type { Metadata } from "next";
import Link from "next/link";
import { SiteShell } from "@/components/site-shell";
import { getAllCoreConcepts, getAllProblems, getAllSheets, getCategories, getTags } from "@/lib/content";

export const metadata: Metadata = {
  title: "The Design Round – System Design & Machine Coding Interview Prep",
  description:
    "Structured interview prep for system design and machine coding rounds. Curated sheets — Arch30, Arch70, MaCo30, Design Patterns, Core Concepts — built for senior engineering interviews.",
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
  const sheets = getAllSheets();
  const categories = getCategories();
  const tags = getTags().slice(0, 18);
  const totalProblems = getAllProblems().length;
  const totalConcepts = getAllCoreConcepts().length;

  return (
    <SiteShell showSectionSwitcher={false}>
      <section className="home-hero">
        <div className="home-hero-main stack-md">
          <p className="eyebrow">For Software Engineers</p>
          <h1>Turn system design practice into interview-ready decision making.</h1>
          <p className="lead">
            The Design Round gives you a step-by-step preparation path for senior backend and
            distributed systems interviews: what to study first, how to expand coverage,
            and how to build confidence under real interview constraints.
          </p>
          <div className="home-hero-actions">
            <Link href="/system-design/sheets/arch30" className="home-cta home-cta-primary">
              Start Arch30
            </Link>
            <Link href="/system-design/core-concepts" className="home-cta">
              Review Core Concepts
            </Link>
          </div>
        </div>

        <aside className="home-hero-stats">
          <article className="home-stat-card">
            <p className="eyebrow">Problems</p>
            <h2>{totalProblems}</h2>
            <p className="muted">Curated HLD case studies</p>
          </article>
          <article className="home-stat-card">
            <p className="eyebrow">Core Concepts</p>
            <h2>{totalConcepts}</h2>
            <p className="muted">Foundational deep dives</p>
          </article>
          <article className="home-stat-card">
            <p className="eyebrow">Categories</p>
            <h2>{categories.length}</h2>
            <p className="muted">Coverage across domains</p>
          </article>
        </aside>
      </section>

      <section className="home-outcomes" style={{ marginTop: "1rem" }}>
        <article className="home-outcome-card stack-sm">
          <div className="home-outcome-head">
            <span className="home-outcome-icon" aria-hidden="true">▦</span>
            <h3>What You Get</h3>
          </div>
          <p className="muted">
            A practical curriculum, not a random feed of prompts.
          </p>
          <ul className="home-outcome-points">
            <li>Curated case studies mapped to real interview patterns.</li>
            <li>Progressive sheets from foundation to advanced depth.</li>
            <li>Core concept notes for stronger first-principles thinking.</li>
          </ul>
        </article>
        <article className="home-outcome-card stack-sm">
          <div className="home-outcome-head">
            <span className="home-outcome-icon" aria-hidden="true">◉</span>
            <h3>What You Can Achieve</h3>
          </div>
          <p className="muted">
            Interview performance that feels structured and repeatable.
          </p>
          <ul className="home-outcome-points">
            <li>Clearer architecture communication under time pressure.</li>
            <li>Stronger trade-off analysis on scale, consistency, and cost.</li>
            <li>Higher confidence for senior software engineering interviews.</li>
          </ul>
        </article>
        <article className="home-outcome-card stack-sm">
          <div className="home-outcome-head">
            <span className="home-outcome-icon" aria-hidden="true">→</span>
            <h3>How To Start</h3>
          </div>
          <p className="muted">
            Follow this flow and repeat weak sections until fluent.
          </p>
          <div className="home-start-flow" aria-label="Preparation flow">
            <span>Arch30</span>
            <span>Arch70</span>
            <span>Arch100</span>
            <span>Core Concepts</span>
          </div>
        </article>
      </section>

      <section className="stack-md" style={{ marginTop: "1.2rem" }}>
        <div className="home-section-head">
          <h2>Sheet Roadmap</h2>
          <p className="muted">Move in this order for best interview ROI.</p>
        </div>

        <div className="home-sheet-grid">
          {sheets.map((sheet) => (
            <Link key={sheet.key} href={`/system-design/sheets/${sheet.key}`} className="home-sheet-card stack-sm">
              <div className="home-sheet-top">
                <p className="eyebrow">{sheet.name}</p>
                <span className="home-sheet-count">{sheet.problemIds.length}</span>
              </div>
              <h3>{sheet.problemIds.length} problems</h3>
              <p className="muted">{sheet.description}</p>
            </Link>
          ))}
        </div>
      </section>

      <section className="home-lower-grid" style={{ marginTop: "1.1rem" }}>
        <div className="home-panel stack-md">
          <h2>Categories</h2>
          <div className="chip-row">
            {categories.map((category) => (
              <Link key={category.key} href={`/categories/${category.key}`} className="chip">
                {category.label} ({category.count})
              </Link>
            ))}
          </div>
        </div>

        <div className="home-panel stack-md">
          <h2>Top Tags</h2>
          <div className="chip-row">
            {tags.map((tag) => (
              <Link key={tag.key} href={`/tags/${tag.key}`} className="chip">
                {tag.key} ({tag.count})
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="home-panel stack-md" style={{ marginTop: "1rem" }}>
        <h2>Why Engineers Use The Design Round</h2>
        <ul className="home-benefits">
          <li>Builds consistent system design intuition instead of ad hoc memorization.</li>
          <li>Improves depth on reliability, scalability, and data consistency trade-offs.</li>
          <li>Provides focused coverage for practical, interview-relevant architecture patterns.</li>
        </ul>
      </section>
    </SiteShell>
  );
}
