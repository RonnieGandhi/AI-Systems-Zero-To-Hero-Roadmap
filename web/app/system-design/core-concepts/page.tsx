import Link from "next/link";
import { SiteShell } from "@/components/site-shell";
import { getAllCoreConcepts } from "@/lib/content";

export default function SystemDesignCoreConceptsPage() {
  const concepts = getAllCoreConcepts();

  return (
    <SiteShell>
      <section className="hero stack-lg">
        <p className="eyebrow">Core Concepts</p>
        <h1>Foundational system design concepts.</h1>
        <p className="lead">
          Build a strong mental model before jumping into full case studies.
          These concept notes are ordered for progressive depth.
        </p>
      </section>

      <section className="stack-md" style={{ marginTop: "1rem" }}>
        <div className="problem-grid">
          {concepts.map((concept) => (
            <Link key={concept.slug} href={`/system-design/core-concepts/${concept.slug}`} className="problem-card stack-sm">
              <p className="eyebrow">Concept {concept.order === Number.MAX_SAFE_INTEGER ? "-" : concept.order}</p>
              <h2>{concept.title}</h2>
              <p className="muted">{concept.summary}</p>
            </Link>
          ))}
        </div>
      </section>
    </SiteShell>
  );
}
