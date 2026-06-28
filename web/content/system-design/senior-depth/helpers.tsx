"use client";
import { useState } from "react";

import Link from "@/components/link";
import { useDepth } from "@/components/depth-context";
import { RichText } from "@/components/rich-text";
import { ContentTable } from "@/content/components";
import type {
  ClarifyingQuestion,
  EvolutionPhase,
  IncidentScenario,
  SeniorProbe,
  SheetGuidance,
  SloEntry,
} from "@/content/content-types";
import { isGenericFallbackOutOfScope, isLegacyGenericPreamble } from "./preamble-defaults";

const SHEET_HREF: Record<string, string> = {
  "Arch 25": "/system-design/sheets/arch25",
  "Arch 50": "/system-design/sheets/arch50",
  "Arch 75": "/system-design/sheets/arch75",
};

export function SheetGuidanceBlock({ guidance }: { guidance: SheetGuidance }) {
  const rows = [
    guidance.arch25 ? { track: "Arch 25", focus: guidance.arch25 } : null,
    guidance.arch50 ? { track: "Arch 50", focus: guidance.arch50 } : null,
    guidance.arch75 ? { track: "Arch 75", focus: guidance.arch75 } : null,
  ].filter(Boolean) as { track: string; focus: string }[];

  if (rows.length === 0) return null;

  return (
    <div className="senior-sheet-guidance">
      <p className="senior-section-lead">
        This problem appears in multiple sheets. Depth expectations increase as you progress:
      </p>
      <ContentTable
        headers={["Track", "What to demonstrate"]}
        rows={rows.map((row) => ({
          track: SHEET_HREF[row.track] ? (
            <Link prefetch={false} href={SHEET_HREF[row.track]} className="content-internal-link">
              {row.track}
            </Link>
          ) : (
            row.track
          ),
          focus: row.focus,
        }))}
      />
    </div>
  );
}

export function PreambleContent({
  prompt,
  clarifyingQuestions,
  inScope,
  outOfScope,
  assumptions,
}: {
  prompt: string;
  clarifyingQuestions: ClarifyingQuestion[];
  inScope: string[];
  outOfScope: string[];
  assumptions: string[];
}) {
  const legacyScope = isLegacyGenericPreamble({ inScope, outOfScope, assumptions });
  const genericOutOfScope = isGenericFallbackOutOfScope(outOfScope);

  return (
    <div className="stack-md senior-preamble">
      <section>
        <h3>Interview Prompt</h3>
        <p>
          <RichText>{prompt}</RichText>
        </p>
      </section>
      <section>
        <h3>Clarifying Questions (ask before designing)</h3>
        <ContentTable
          headers={["Question", "Why it matters"]}
          rows={clarifyingQuestions.map((q) => ({ question: q.question, why: q.why }))}
        />
      </section>
      <section>
        <h3>Scope</h3>
        {legacyScope || genericOutOfScope ? (
          <>
            <p className="senior-section-lead">
              In-scope items are listed in <strong>Functional Requirements</strong> above — use that
              as your checklist. State adjacent systems you are <em>not</em> designing unless the
              interviewer expands scope.
            </p>
            {!genericOutOfScope ? (
              <div>
                <h4>Out of scope (state explicitly)</h4>
                <ul>
                  {outOfScope.map((item) => (
                    <li key={item}>
                      <RichText>{item}</RichText>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        ) : (
          <div className="senior-scope-grid">
            <div>
              <h4>In scope</h4>
              <ul>
                {inScope.map((item) => (
                  <li key={item}>
                    <RichText>{item}</RichText>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h4>Out of scope (state explicitly)</h4>
              <ul>
                {outOfScope.map((item) => (
                  <li key={item}>
                    <RichText>{item}</RichText>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

export function SeniorProbesContent({ probes }: { probes: SeniorProbe[] }) {
  const { depth } = useDepth();
  const [showStaffOverride, setShowStaffOverride] = useState(false);

  const seniorProbes = probes.filter((p) => p.level !== "staff");
  const staffProbes = probes.filter((p) => p.level === "staff");

  if (seniorProbes.length === 0 && staffProbes.length === 0) return null;

  /** Build a stable DOM id from a question string */
  const toId = (q: string) =>
    `probe-${q.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;

  return (
    <div className="stack-lg">
      {seniorProbes.length > 0 && (
        <div className="stack-md">
          <p className="senior-section-lead">
            These are the follow-ups senior interviewers ask after the baseline design.
          </p>
          {seniorProbes.map((p) => (
            <section key={toId(p.question)} className="prose-section-open">
              <h3
                id={toId(p.question)}
                className="flex items-center gap-3 text-base font-bold mb-3 pb-2 border-b border-[var(--line)] text-[var(--text-primary)]"
              >
                <span className="text-[10px] uppercase font-bold px-2 py-1 rounded bg-blue-500/20 text-blue-700 dark:text-blue-400 leading-none shrink-0">
                  Senior
                </span>
                {p.question}
              </h3>
              <div className="prose-section-body text-[15px] text-[var(--muted)] leading-relaxed">
                <RichText>{p.answer}</RichText>
              </div>
            </section>
          ))}
        </div>
      )}

      {staffProbes.length > 0 && (
        <div className="stack-md">
          {depth === "senior" && !showStaffOverride ? (
            <button
              onClick={() => setShowStaffOverride(true)}
              className="text-sm font-medium text-[var(--muted)] hover:text-[var(--fg)] border border-[var(--line)] rounded-md px-4 py-2 w-full transition-colors flex items-center justify-center gap-2 bg-[var(--bg-subtle)] mt-2 cursor-pointer"
            >
              Show {staffProbes.length} Staff-level Probes
            </button>
          ) : (
            <>
              {seniorProbes.length > 0 && <hr className="my-2 border-[var(--line)]" />}
              <p className="senior-section-lead">
                Staff-level candidates are expected to handle these advanced follow-ups:
              </p>
              {staffProbes.map((p) => (
                <section key={toId(p.question)} className="prose-section-open">
                  <h3
                    id={toId(p.question)}
                    className="flex items-center gap-3 text-base font-bold mb-3 pb-2 border-b border-[var(--line)] text-[var(--text-primary)]"
                  >
                    <span className="text-[10px] uppercase font-bold px-2 py-1 rounded bg-purple-500/20 text-purple-700 dark:text-purple-400 leading-none shrink-0">
                      Staff
                    </span>
                    {p.question}
                  </h3>
                  <div className="prose-section-body text-[15px] text-[var(--muted)] leading-relaxed">
                    <RichText>{p.answer}</RichText>
                  </div>
                </section>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function EvolutionContent({ phases }: { phases: EvolutionPhase[] }) {
  return (
    <div className="stack-md senior-evolution">
      <p className="senior-section-lead">
        Staff interviews expect you to articulate how the system evolves under real growth —
        not jump straight to the final architecture.
      </p>
      {phases.map((phase) => (
        <section key={phase.phase} className="senior-evolution-phase">
          <h3>{phase.phase}</h3>
          <p>
            <RichText>{phase.description}</RichText>
          </p>
          <p>
            <strong>Key components:</strong> <RichText>{phase.components.join(" · ")}</RichText>
          </p>
          <p>
            <strong>Move to next phase when:</strong> <RichText>{phase.trigger}</RichText>
          </p>
        </section>
      ))}
    </div>
  );
}

export function OperationalContent({
  slos,
  incidents,
  costDrivers,
  multiRegion,
}: {
  slos: SloEntry[];
  incidents: IncidentScenario[];
  costDrivers?: string[];
  multiRegion?: string;
}) {
  const { depth } = useDepth();
  const showStaff = depth === "staff";

  return (
    <div className="stack-md">
      <section>
        <h3>SLOs &amp; Error Budgets</h3>
        <ContentTable
          headers={["Metric", "Target", "Rationale"]}
          rows={slos.map((s) => ({ metric: s.metric, target: s.target, rationale: s.rationale }))}
        />
      </section>
      <section>
        <h3>Incident Scenarios (2am reality)</h3>
        <ContentTable
          headers={["Scenario", "How you detect", "Mitigation"]}
          rows={incidents.map((i) => ({
            scenario: i.scenario,
            detection: i.detection,
            mitigation: i.mitigation,
          }))}
        />
      </section>
      {showStaff && costDrivers && costDrivers.length > 0 ? (
        <section>
          <h3>Cost Drivers (Staff lens)</h3>
          <ul>
            {costDrivers.map((c) => (
              <li key={c}>
                <RichText>{c}</RichText>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {multiRegion ? (
        <section>
          <h3>Multi-Region &amp; DR</h3>
          <p>
            <RichText>{multiRegion}</RichText>
          </p>
        </section>
      ) : null}
    </div>
  );
}
