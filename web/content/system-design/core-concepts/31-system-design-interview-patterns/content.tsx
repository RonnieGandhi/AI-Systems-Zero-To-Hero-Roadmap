import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2, diagram3 } from "./ascii";

export const title = "System Design Interview Patterns";
export const summary =
  "A repeatable interview loop—clarify scope, estimate scale, sketch one coherent HLD, then deep-dive bottlenecks with explicit trade-offs, failure modes, and clear communication.";

const tablePhases = [
  {
    phase: "Clarify & Scope",
    mechanic: "List functional requirements, non-functional targets, and explicit assumptions before drawing boxes.",
    role: "Prevents designing the wrong system; shows product thinking under ambiguity.",
  },
  {
    phase: "Back-of-the-Envelope",
    mechanic: "Derive QPS, storage, bandwidth, and cache size from DAU/MAU and read:write ratios.",
    role: "Grounds architecture in physical limits; justifies sharding, CDN, and async layers.",
  },
  {
    phase: "HLD Sketch",
    mechanic: "One diagram: clients → gateway → services → storage/queues with labeled read/write paths.",
    role: "Gives the interviewer a map to probe; anchors the rest of the session.",
  },
  {
    phase: "Deep Dives",
    mechanic: "Pick 2–3 hot spots: partitioning, caching, consistency, fan-out, or failure recovery.",
    role: "Demonstrates senior depth beyond generic boxes-and-arrows.",
  },
];

const tableSignals = [
  {
    signal: "Requirements discipline",
    strong: "Separates FR vs NFR; states assumptions (DAU, retention, geo scope).",
    weak: "Jumps to databases without defining what the system must do.",
  },
  {
    signal: "Estimation linkage",
    strong: "Numbers drive design (e.g., 20 GB/s egress → CDN + precompute).",
    weak: "Random “millions of users” with no QPS or storage follow-through.",
  },
  {
    signal: "Trade-off narration",
    strong: "Names consistency, cost, and ops trade-offs when choosing SQL vs NoSQL, sync vs async.",
    weak: "Lists technologies without explaining why they fit this problem.",
  },
];

const tableUsage = [
  {
    scenario: "45-minute product HLD (e.g., news feed)",
    pattern: "Clarify → Estimate fan-out → HLD → deep-dive ranking/caching",
    rationale: "Fan-out math often dominates; interviewers expect push vs pull and hot-user mitigation.",
  },
  {
    scenario: "60-minute infra-heavy (e.g., rate limiter)",
    pattern: "Clarify → Estimate QPS → HLD → deep-dive Redis/token bucket + HA",
    rationale: "Low-latency path and correctness under multi-region failure are the scoring center.",
  },
  {
    scenario: "Staff loop with probing",
    pattern: "Shorter HLD, longer deep dives on evolution and operations",
    rationale: "Senior loops test how the design behaves at 10× scale and during incidents.",
  },
];

const tableTradeoffs = [
  {
    benefit:
      "**Structured narrative** (interviewer can follow your reasoning and coach in real time)",
    cost: "**Time pressure** (over-clarifying can leave no room for deep dives—balance with checkpoints)",
  },
  {
    benefit:
      "**Estimation credibility** (shows you can connect product scale to hardware and cost)",
    cost: "**Precision trap** (spending 15 minutes on math when the bottleneck is already obvious)",
  },
  {
    benefit:
      "**Focused deep dives** (demonstrates real engineering judgment on one hard problem)",
    cost: "**Tunnel vision** (ignoring API, data model, or ops if you only talk about caching)",
  },
];

const interviewChecklist = `FUNCTIONAL (5 min)
- Core user actions (create, read, update, delete)
- Who are the actors? (users, admins, other services)
- Out of scope items (explicitly list 2–3)

NON-FUNCTIONAL (3 min)
- Latency target (p99)
- Availability / consistency preference
- Scale anchors (DAU, items/day, retention)

ASSUMPTIONS (write on board)
- Read:write ratio
- Average payload size
- Geographic distribution

ESTIMATION (5 min)
- QPS (avg + peak multiplier)
- Storage/year
- Cache working set (if read-heavy)

HLD (12 min)
- One diagram, numbered components
- Separate read path vs write path

DEEP DIVES (pick 2)
- Hot key / partitioning
- Cache + invalidation
- Failure: retries, idempotency, degradation`;

export const content: ConceptContent = {
  slug: "31-system-design-interview-patterns",
  title,
  summary,
  order: 31,
  sections: [
    {
      type: "section-1",
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">
                A time-boxed communication and problem-solving framework for system design interviews—not a
                single algorithm, but how you run the session end to end.
              </p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">
                Demonstrate structured thinking: scope control, quantitative grounding, coherent architecture,
                and depth on the riskiest components.
              </p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">
                SDE2–Staff HLD rounds, architecture reviews, and internal design doc walkthroughs that mirror
                interview format.
              </p>
            </div>
          </div>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Mental Model",
      icon: "🧠",
      content: (
        <div className="stack-md">
          <p className="text-sm text-muted mb-2">How should I think about this inside interview rooms?</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🎯 One narrative thread</p>
              <p className="text-xs mt-1">
                Every box on the board should trace back to a requirement or a number you wrote earlier. If it
                does not, cut it.
              </p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📐 Estimation gates design</p>
              <p className="text-xs mt-1">
                QPS and storage are not trivia—they decide whether you need sharding, CDN, async pipelines, or
                can stay monolithic.
              </p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔬 Deep dive = risk</p>
              <p className="text-xs mt-1">
                Spend depth where the system breaks: hot keys, split brain, cache stampede, not on naming every
                microservice.
              </p>
            </div>
          </div>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Why It Matters in HLD",
      icon: "🎯",
      content: (
        <div className="stack-md">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">
                Any timed design round where the prompt is intentionally underspecified (feed, chat, payments,
                storage).
              </p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">
                Technology laundry lists, diagrams disconnected from scale, and silent whiteboarding that
                loses the interviewer.
              </p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">
                Signal per minute: clarity, judgment, and ability to adapt when probed on failures or 10× growth.
              </p>
            </div>
          </div>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Architecture & Data Flow",
      icon: "🗺️",
      content: (
        <div className="stack-md">
          <p className="text-sm">Typical session flow and where depth should concentrate:</p>
          <AsciiDiagram diagram={diagram1} />
          <AsciiDiagram diagram={diagram2} />
          <p className="text-sm text-muted">After HLD is stable, selective deep dives:</p>
          <AsciiDiagram diagram={diagram3} />
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Interview phase map</strong>—what each segment must produce:</li>
          </ul>
          <ContentTable
            headers={["Phase", "What You Produce", "Why It Scores"]}
            rows={tablePhases}
          />
          <ul className="list-disc pl-4 space-y-1 text-sm mt-4">
            <li><strong>Interviewer signal matrix</strong>—strong vs weak behaviors:</li>
          </ul>
          <ContentTable headers={["Signal", "Strong", "Weak"]} rows={tableSignals} />
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Benefit", "Cost"]} rows={tableTradeoffs} />
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Failure / Bottleneck Awareness",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🕳️ The Premature Deep Dive</span>
            <p className="text-xs text-muted mt-1 mb-2">
              <strong>Problem:</strong> Candidate spends 20 minutes on Redis internals before defining read:write
              ratio or consistency needs—interviewer cannot assess fit to the problem.
            </p>
            <p className="text-xs">
              <strong>Mitigation:</strong> Checkpoint aloud: “I will assume 100:1 reads, strong consistency on
              writes—does that match your intent?” then proceed.
            </p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">📉 Estimation Without Conclusion</span>
            <p className="text-xs text-muted mt-1 mb-2">
              <strong>Problem:</strong> Correct arithmetic but no design impact (“10 GB/s” with no CDN, queue, or
              partitioning called out).
            </p>
            <p className="text-xs">
              <strong>Mitigation:</strong> End every estimation block with “Therefore we need…” linking numbers
              to components.
            </p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🔇 Silent Drawing</span>
            <p className="text-xs text-muted mt-1 mb-2">
              <strong>Problem:</strong> Interviewer loses context; cannot steer when you go off track.
            </p>
            <p className="text-xs">
              <strong>Mitigation:</strong> Narrate arrows as you draw: “Write path hits API → validator → partition
              by user_id.”
            </p>
          </div>
        </div>
      ),
    },
    {
      type: "section-8",
      title: "8. Common HLD Usage",
      icon: "💼",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Interview shape", "Recommended pattern", "Rationale"]}
            rows={tableUsage}
          />
        </div>
      ),
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Use this framework when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>The prompt is open-ended and you have 45–60 minutes total.</li>
              <li>You need to show both breadth (full HLD) and depth (one hard component).</li>
              <li>The interviewer is probing “what if traffic 10×” or “what breaks first.”</li>
            </ul>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent block mb-2">⏭️ Skip or shorten when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>The round is explicitly coding-only or narrow (e.g., “design only the rate limiter API”).</li>
              <li>Requirements are fully specified—move faster to deep dive on the given bottleneck.</li>
            </ul>
          </div>
        </div>
      ),
    },
    {
      type: "section-10",
      title: "10. Related Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Back-of-the-Envelope Estimation</strong>: Quantitative grounding before HLD.</li>
            <li><strong>CAP Theorem and Consistency Models</strong>: Trade-offs interviewers probe after your first data store choice.</li>
            <li><strong>Caching Patterns & Invalidation</strong>: Frequent deep-dive topic on read-heavy systems.</li>
            <li><strong>Observability & Distributed Tracing</strong>: Operational maturity signal for Staff-level loops.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>Whiteboard Checklist (Copy Mental Template)</h3>
          <p className="text-sm">
            Use this as a silent guide—do not read it verbatim. Adapt sections to the problem; skip irrelevant
            blocks.
          </p>
          <CodeBlock language="text" code={interviewChecklist} />
          <h3>Handling “Scale 10×” Probes</h3>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li>Identify the first saturated resource (DB connections, partition leader, egress bandwidth).</li>
            <li>State one horizontal scale lever (shards, replicas, workers) and one efficiency lever (batching, cache, denormalization).</li>
            <li>Mention operational cost: more nodes, rebalance, or consistency relaxation—pick explicitly.</li>
          </ol>
        </div>
      ),
    },
  ],
};
