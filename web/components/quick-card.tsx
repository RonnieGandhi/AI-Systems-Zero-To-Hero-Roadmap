"use client";

import type { ReactNode } from "react";
import type { HldQuickCard, LldQuickCard, QuickCard } from "@/content/content-types";
import { CollapsibleCard } from "./collapsible-card";

/** Renders `code` spans so identifiers in card text keep their monospace look. */
function inline(text: string): ReactNode[] {
  return text.split("`").map((part, i) => (i % 2 === 1 ? <code key={i}>{part}</code> : part));
}

function Label({ children }: { children: ReactNode }) {
  return <p className="quick-card-label">{children}</p>;
}

function HldCard({ card }: { card: HldQuickCard }) {
  return (
    <>
      <p className="quick-card-lead">{inline(card.archetype)}</p>
      <div className="quick-card-grid">
        <div>
          <Label>Key decisions</Label>
          <ul className="quick-card-list">
            {card.decisions.map((d) => (
              <li key={d.choice}>
                <strong>{inline(d.choice)}</strong> {inline(d.why)}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <Label>Say these numbers</Label>
          <dl className="quick-card-numbers">
            {card.numbers.map((n) => (
              <div key={n.label}>
                <dd>{n.value}</dd>
                <dt>{n.label}</dt>
              </div>
            ))}
          </dl>
          <Label>Name these failures</Label>
          <ul className="quick-card-list">
            {card.failures.map((f) => (
              <li key={f.what}>
                <strong>{inline(f.what)}</strong> {inline(f.fix)}
              </li>
            ))}
          </ul>
        </div>
      </div>
      <Label>Likely follow-ups</Label>
      <ul className="quick-card-list quick-card-followups">
        {card.followUps.map((q) => (
          <li key={q}>{inline(q)}</li>
        ))}
      </ul>
    </>
  );
}

function LldCard({ card }: { card: LldQuickCard }) {
  return (
    <div className="quick-card-lld-content">
      <p className="quick-card-lld-lead">{inline(card.keyIdea)}</p>
      <div className="quick-card-lld-classes">
        <span className="quick-card-lld-label">Core classes</span>
        <div>
          {card.entities.map((entity) => <code key={entity}>{entity}</code>)}
        </div>
      </div>
      <div className="quick-card-lld-grid">
        <section>
          <h3>Design</h3>
          <ul>
            {card.patterns.map((p) => (
              <li key={p.pattern}>
                <strong>{inline(p.pattern)}</strong>
                <span>{inline(p.where)}</span>
              </li>
            ))}
          </ul>
        </section>
        <div className="quick-card-lld-side">
          <section>
            <h3>Main risk</h3>
            <p>{inline(card.hazard)}</p>
          </section>
          <section>
            <h3>Next steps</h3>
            <ul>
              {card.extensions.map((extension) => (
                <li key={extension}>{inline(extension)}</li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}

export function QuickCardView({ card }: { card: QuickCard }) {
  const badge = "60-second recall";
  const hint =
    card.kind === "hld"
      ? "Key decisions, numbers, failures & follow-ups"
      : "Core classes, design, main risk & next steps";

  return (
    <CollapsibleCard
      className={`quick-card-${card.kind}`}
      ariaLabel={badge}
      badge={badge}
      hint={hint}
    >
      {card.kind === "hld" ? <HldCard card={card} /> : <LldCard card={card} />}
    </CollapsibleCard>
  );
}
