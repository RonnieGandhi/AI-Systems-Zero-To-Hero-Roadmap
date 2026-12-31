"use client";

import Link from "@/components/link";
import { useDepth } from "@/components/depth-context";
import { RichText } from "@/components/rich-text";
import { ContentTable } from "@/content/components/content-table";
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
              In-scope items are listed in <strong>Functional Requirements</strong> above, so use that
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
  const { view } = useDepth();

  const seniorProbes = probes.filter((p) => p.level !== "staff");
  const staffProbes = probes.filter((p) => p.level === "staff");

  const visibleSenior = seniorProbes;
  const visibleStaff = view === "deep-dive" ? staffProbes : [];

  if (visibleSenior.length === 0 && visibleStaff.length === 0) return null;

  /** Build a stable DOM id from a question string */
  const toId = (q: string) =>
    `probe-${q.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;

  return (
    <div className="stack-lg">
      {visibleSenior.length > 0 && (
        <div className="stack-md">
          <p className="senior-section-lead">
            These are the follow-ups senior interviewers ask after the baseline design.
          </p>
          {visibleSenior.map((p) => (
            <section key={toId(p.question)} className="prose-section-open">
              <h3
                id={toId(p.question)}
                className="flex items-center gap-3 text-base font-bold mb-3 pb-2 border-b border-[var(--line)] text-[var(--text-primary)]"
              >
                {p.question}
              </h3>
              <div className="prose-section-body">
                <RichText>{p.answer}</RichText>
              </div>
            </section>
          ))}
        </div>
      )}

      {visibleStaff.length > 0 && (
        <div className="stack-md">
          {visibleSenior.length > 0 && <hr className="my-2 border-[var(--line)]" />}
          <p className="senior-section-lead">
            Staff-level candidates are expected to handle these advanced follow-ups:
          </p>
          {visibleStaff.map((p) => (
            <section key={toId(p.question)} className="prose-section-open">
              <h3
                id={toId(p.question)}
                className="flex items-center gap-3 text-base font-bold mb-3 pb-2 border-b border-[var(--line)] text-[var(--text-primary)]"
              >
                {p.question}
              </h3>
              <div className="prose-section-body">
                <RichText>{p.answer}</RichText>
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

export function EvolutionContent({ phases }: { phases: EvolutionPhase[] }) {
  return (
    <div className="stack-md senior-evolution">
      <p className="senior-section-lead">
        Staff interviews expect you to articulate how the system evolves under real growth,
        rather than jumping straight to the final architecture.
      </p>
      {phases.map((phase) => (
        <section key={phase.phase} className="senior-evolution-phase">
          <h3>{phase.phase}</h3>
          <div className="flex flex-wrap items-center gap-1.5 my-2">
            <strong>Key components:</strong>
            {phase.components.map((component, idx) => (
              <span
                key={`${component}-${idx}`}
                className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs sm:text-[13px] font-medium bg-[color-mix(in_srgb,var(--line),transparent_45%)] text-[var(--fg)] border border-[var(--line)]"
              >
                <RichText>{component}</RichText>
              </span>
            ))}
          </div>
          <p>
            <RichText>{phase.description}</RichText>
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
  const { view } = useDepth();
  const showStaff = view === "deep-dive";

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
