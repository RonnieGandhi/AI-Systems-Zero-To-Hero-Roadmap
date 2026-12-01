import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Concurrent experiments", calculation: "Given", value: "1,000" },
  { metric: "Users", calculation: "Given", value: "500M" },
  { metric: "Variant assignment calls / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "500K" },
  { metric: "Experiment events / day", calculation: "Given", value: "50B" },
  { metric: "Event data storage / day", calculation: "50B events x ~100 B", value: "5 TB" },
];

const ftRows = [
  { concern: "Assignment service down", solution: "SDK caches last assignment locally; fall back to control variant" },
  { concern: "Event pipeline lag", solution: "ClickHouse backfill from Kafka replay; results delayed but not lost" },
  { concern: "Experiment degrades metrics", solution: "Guardrail auto-pause; manual kill switch" },
  { concern: "Hash collision causing uneven split", solution: "Chi-squared test on assignment counts; alert if > 2% deviation" },
  { concern: "Novelty effect", solution: "Run experiments for minimum 2 weeks; track metrics over time" },
];



const kafkaEventDesign = `Topic: experiment-events
  Partitions: 640 (50B events/day to scale Flink horizontally)
  Partition key: user_id (co-locate all events for one user)
  Retention: 7 days (replay for ClickHouse backfill)
  Replication factor: 3, min.insync.replicas: 2

Producer: Client SDK (idempotent producer, fire-and-forget)
  Event: { event_id, user_id, experiment_id, variant, event_type: "exposure"|"conversion", value, timestamp }

Consumer groups:
  1. metric-aggregator: Flink dedup by (user_id, event_type, experiment_id, timestamp_bucket)
     -> tumbling 1-min windows -> ClickHouse materialized views
  2. guardrail-monitor: crash_rate, p99_latency, error_rate per variant -> auto-pause if > 2σ
  3. srm-detector: chi-squared test on assignment counts (expected 50/50 vs actual)

Sync path: variant assignment is deterministic hash; no Kafka on read path (< 5ms)
Async path: 50B events/day (~500K/sec avg) -> Flink pre-aggregate before ClickHouse insert
DLQ: experiment-events-dlq; alert when consumer lag > 60s`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "80-ab-testing-platform",
  quickCard: {
    kind: "hld",
    archetype: "Two split paths: a pure-CPU sticky hash on the page-load read path, and an async Kafka, Flink and ClickHouse pipeline that turns raw events into trustworthy p-values.",
    decisions: [
      { choice: "MurmurHash3 on `experiment_id:user_id` for assignment", why: "It is deterministic and uniform, so a user always sees the same variant with no database lookup and no per-request randomness." },
      { choice: "Experiment layers for mutual exclusion", why: "Hashing `user_id` with a layer id puts each user in at most one experiment per layer, so overlapping UI tests cannot corrupt attribution." },
      { choice: "Kafka keyed by `user_id`, then Flink, then ClickHouse", why: "One user's events share a partition, so Flink can dedupe in tumbling windows and pre-aggregate before the OLAP store sees them." },
      { choice: "Hourly two-proportion z-test with Bonferroni or Benjamini-Hochberg correction", why: "It turns ClickHouse aggregates into lift, p-values and confidence intervals while correcting for multiple comparisons." },
    ],
    numbers: [
      { label: "variant assignment calls per second", value: "500K" },
      { label: "experiment events per day", value: "50B" },
      { label: "event data storage per day", value: "5 TB" },
      { label: "assignment latency target", value: "< 5ms" },
    ],
    failures: [
      { what: "Sample ratio mismatch on a 50/50 split", fix: "Run a chi-squared test on assignment counts and alert past 2% deviation. Treat results as invalid, find the cause, and re-run." },
      { what: "A treatment variant degrades revenue or crash rate", fix: "The guardrail consumer auto-pauses it past 2σ, with a manual kill switch as backup. Users revert to control within the SDK cache TTL of about 60s." },
      { what: "Kafka consumer lag leaves ClickHouse results stale", fix: "Scale Flink workers, add partitions, sample 1:10 for non-critical experiments, and backfill from the 7-day Kafka replay." },
    ],
    followUps: [
      "Two experiments both change checkout. How do you stop them contaminating each other?",
      "A PM checks the p-value daily and stops at p < 0.05. What goes wrong, and what do you use instead?",
      "How would you randomize an experiment on a social feature where users influence one another?",
    ],
  },
  category: "machine-learning",
  difficulty: "hard",
  companies: ["Netflix", "Meta", "Optimizely", "Google"],
  relatedConcepts: ["19-event-sourcing-and-cqrs", "20-stream-processing-basics", "07-cap-theorem-and-consistency-models", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "80-ab-testing-platform",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "Hash user_id to get a sticky bucket. Assignment sync path < 5ms. Events async to Kafka.",
      "arch50": "500K assignment calls/sec, 50B events/day to ClickHouse. Guardrail auto-pause on metric regression.",
      "arch75": "1,000 concurrent experiments, interaction detection, sequential testing for peeking correction."
    },
    "preamble": {
      "prompt": "Design an A/B testing platform for 500M users running 1,000 concurrent experiments, with deterministic variant assignment at 500K calls/sec and 50B experiment events/day for statistical analysis.",
      "clarifyingQuestions": [
        {
          "question": "Sticky assignment per user or per session? Can users switch variants mid-experiment?",
          "why": "Deterministic hashing on user_id ensures consistent experience; session-based breaks statistical validity."
        },
        {
          "question": "Real-time significance or batch daily reports?",
          "why": "50B events/day amount to 5 TB. Real-time needs streaming aggregation, while batch is simpler and cheaper."
        },
        {
          "question": "How many concurrent experiments can overlap on the same user?",
          "why": "1,000 experiments with interaction effects need factorial design or mutual exclusion groups."
        },
        {
          "question": "Guardrail metrics: auto-stop bad variants or alert only?",
          "why": "A checkout experiment degrading revenue 5% needs auto-pause within minutes, not next day's report."
        }
      ],
      "inScope": [
        "Experiment assignment (deterministic hashing)",
        "Metric pipeline",
        "Statistical significance engine",
        "Interaction effects",
        "Guardrail metrics",
        "Capacity estimation with shown math"
      ],
      "outOfScope": [
        "Detailed frontend/UI pixel implementation",
        "Org structure, staffing, and hiring plan"
      ],
      "assumptions": [
        "500M users, 1,000 concurrent experiments, 500K variant assignment calls/sec",
        "50B experiment events/day (~5 TB/day); assignment p99 < 5ms",
        "99.99% assignment availability; analytics pipeline may lag up to 5 minutes"
      ]
    },
    "probes": [
      {
        "question": "How would you design Experiment assignment (deterministic hashing)?",
        "answer": "Invariant: same user always sees same variant. hash(user_id + experiment_salt) % 100 gives the bucket, and buckets map to variants by allocation %. SDK caches experiment config locally; assignment is pure CPU (< 1ms). Chi-squared test on bucket counts alerts if deviation > 2%. Alternative (random per request) breaks stickiness and invalidates experiment results at 500K calls/sec.",
        "level": "senior"
      },
      {
        "question": "How would you design metric pipeline?",
        "answer": "Invariant: every exposure and conversion is counted exactly once. Client SDK fires events to Kafka (partition by user_id); Flink aggregates into ClickHouse materialized views. 50B events/day x ~100B = 5 TB/day. Dedup by (user_id, event_type, experiment_id, timestamp_bucket). Alert on Kafka consumer lag > 60s. Alternative (sync write to DB per event) breaks at 50B/day.",
        "level": "senior"
      },
      {
        "question": "How would you design statistical significance engine?",
        "answer": "Invariant: experimenters see trustworthy p-values. Batch job runs every hour on ClickHouse aggregates: two-proportion z-test for conversion rates, sequential testing (mSPRT) to correct for peeking. Minimum sample size gate before showing results. Alert when experiment reaches significance with < 1 week runtime (novelty effect risk).",
        "level": "senior"
      },
      {
        "question": "How would you design interaction effects?",
        "answer": "Invariant: overlapping experiments don't silently bias each other. Mutual exclusion groups for conflicting experiments (checkout UI + pricing). Factorial analysis for allowed overlaps. Layer system: hash(user_id + layer_id) so experiments in different layers are independent. At 1,000 concurrent experiments, ~10% need explicit exclusion rules.",
        "level": "staff"
      },
      {
        "question": "How would you design guardrail metrics?",
        "answer": "Invariant: bad variants auto-stop before damaging core metrics. Stream processor watches revenue, error rate, latency per variant. If treatment degrades guardrail > 2σ from control for 15 min, auto-pause experiment and notify owner. Manual kill switch for instant rollback. Alternative (daily batch check) lets a broken checkout experiment run 24 hours.",
        "level": "staff"
      },
      {
        "question": "What is the first thing that breaks as traffic grows 10x?",
        "answer": "ClickHouse ingestion: 50B events/day becomes 500B, where Flink consumer lag exceeds 1 hour and experiment results become stale. Fix: increase Kafka partitions from 64 to 640, scale Flink task managers, and pre-aggregate in Flink before ClickHouse insertion. Alert on event pipeline lag > 5 min.",
        "level": "senior"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: Single-experiment MVP",
        "description": "One experiment at a time, hash-based assignment in app code, events to PostgreSQL. Daily batch significance report.",
        "components": [
          "In-app hash assignment",
          "PostgreSQL event log",
          "Daily significance cron",
          "Admin UI for experiment config"
        ],
        "trigger": "Product wants 10+ concurrent experiments"
      },
      {
        "phase": "Phase 2: Platform scale",
        "description": "Assignment SDK, Kafka event pipeline, ClickHouse analytics. Guardrail auto-pause. 1,000 concurrent experiments.",
        "components": [
          "Assignment service (500K/sec)",
          "Kafka + Flink pipeline",
          "ClickHouse metric store",
          "Guardrail stream processor"
        ],
        "trigger": "Event volume exceeds 5B/day or significance reports lag > 4 hours"
      },
      {
        "phase": "Phase 3: Enterprise experimentation",
        "description": "Interaction detection, sequential testing, multi-region assignment. Experiment dependency graph and approval workflow.",
        "components": [
          "Mutual exclusion layer system",
          "Sequential testing engine",
          "Multi-region SDK relay",
          "Experiment approval workflow"
        ],
        "trigger": "Experiment interaction causes metric corruption or compliance audit"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Assignment latency p99",
          "target": "< 5ms",
          "rationale": "500K assignment calls/sec on critical path; must not slow page load"
        },
        {
          "metric": "Event pipeline lag",
          "target": "< 5 minutes",
          "rationale": "50B events/day; guardrails and dashboards need near-real-time data"
        },
        {
          "metric": "Assignment consistency",
          "target": "100% sticky per user",
          "rationale": "Same user_id + experiment_id always returns same variant"
        },
        {
          "metric": "Guardrail auto-pause latency",
          "target": "< 15 minutes from regression",
          "rationale": "Bad variant must stop before significant revenue impact"
        }
      ],
      "incidents": [
        {
          "scenario": "Assignment service down",
          "detection": "SDK fallback rate spikes; assignment API 5xx",
          "mitigation": "SDK serves cached config + control variant fallback; assignment is stateless so horizontal scale recovers quickly"
        },
        {
          "scenario": "Experiment degrades revenue guardrail",
          "detection": "Guardrail stream processor flags treatment variant > 2σ below control",
          "mitigation": "Auto-pause experiment; notify owner; all users revert to control within SDK cache TTL (~60s)"
        },
        {
          "scenario": "Kafka consumer lag on experiment events",
          "detection": "Consumer lag > 5 min; ClickHouse insert rate drops",
          "mitigation": "Scale Flink workers; increase partitions; temporarily sample events (1:10) for non-critical experiments"
        }
      ],
      "costDrivers": [
        "ClickHouse storage (5 TB/day event data; 90-day retention = ~450 TB)",
        "Kafka cluster (50B events/day, 7-day retention)",
        "Flink compute for real-time aggregation",
        "Assignment SDK bandwidth (config push to 500M clients)"
      ],
      "multiRegion": "Experiment config authoritative in primary region; SDK relay servers per region push config via SSE. Events routed to regional Kafka, aggregated globally in ClickHouse. Assignment is deterministic with no cross-region state because the same hash computation works everywhere."
    }
  },
  title: "Design an A/B Testing and Experimentation Platform",
  order: 80,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer what belongs in scope. For an A/B platform, confirm experiment assignment, guardrail metrics, and whether statistical significance testing is in-band for this round.</p>
          <ul>
            <li><strong>Create experiments</strong>: Define experiment with name, hypothesis, variants, and traffic allocation</li>
            <li><strong>User assignment</strong>: Deterministically assign users to experiment variants</li>
            <li><strong>Feature flags</strong>: Toggle features on and off for gradual rollouts, integrating with our <Link prefetch={false} href="/system-design/problems/89-feature-flag-system" className="content-internal-link">Feature Flag System</Link>.</li>
            <li><strong>Metric tracking</strong>: Track conversion rates, revenue, engagement metrics per variant</li>
            <li><strong>Statistical analysis</strong>: Compute p-value, confidence interval, statistical significance</li>
            <li><strong>Mutual exclusion</strong>: Prevent conflicting experiments from overlapping</li>
            <li><strong>Experiment lifecycle</strong>: An experiment moves from Draft to Running to Paused to Completed and finally Archived.</li>
            <li><strong>Guardrail metrics</strong>: Auto-stop experiment if key metrics degrade</li>
            <li><strong>Segmentation</strong>: Run experiments on specific user segments</li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will care most about sticky assignment and zero production impact. Variant lookup must stay under 5 ms with no Kafka on the read path; analytics lag is acceptable, but incorrect bucketing is not.</p>
          <ul>
            <li><strong>Low Latency</strong>: Variant assignment in &lt; 5 ms</li>
            <li><strong>Consistency</strong>: Same user always sees same variant</li>
            <li><strong>Scale</strong>: 1000+ concurrent experiments, 500M+ users, 50B+ events/day</li>
            <li><strong>Statistical Rigor</strong>: Correct p-values; account for multiple comparisons</li>
            <li><strong>No Impact on Production</strong>: Experiment infrastructure must not slow down main services</li>
            <li><strong>Availability</strong>: 99.99% for assignment; analytics can tolerate minutes of lag</li>
          </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <p>Run this math before you split assignment from analytics. Assignment QPS and events per day tell you why the read path is pure CPU hashing while Kafka handles 50B events/day asynchronously.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: draw assignment (sync hash, &lt;5ms) separately from analytics (async Kafka), ensuring the hot path never blocks on event logging.</p>
          </div>

          <p>
            Walk your interviewer through the assignment vs analytics split first. Every page load triggers a synchronous variant lookup: the client SDK hashes <code>user_id + experiment_id</code> to
            a sticky bucket and returns config in under 5 ms without Kafka on the read path. Exposure and conversion events
            fire asynchronously into Kafka, where Flink pre-aggregates before ClickHouse stores them for significance testing
            and guardrail monitoring.
          </p>
          <p>
            In the interview, draw these two paths separately: assignment must never block production traffic, while the
            analytics pipeline can tolerate minutes of lag. At 500K assignment calls/sec and 50B events/day (~5 TB), the
            diagram below shows how config flows down and events flow up without conflating the hot and cold paths.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            Next we examine each component in the architecture. We start with deterministic assignment because sticky bucketing serves as the foundation of statistical validity; if users flip variants on refresh, the experiment becomes meaningless.
          </p>
          <p>
            The platform splits into a read path (variant assignment on every page load) and a write path (event
            ingestion for metrics). Assignment is pure CPU computation through a deterministic hash with no network round-trip on the
            critical path, while the event pipeline handles 50B records/day through Kafka and Flink. The sections
            below walk through stickiness guarantees, experiment layering, statistical rigor, and the async bus that
            feeds guardrail auto-pause.
          </p>
          <section>
            <h3>Deterministic User Assignment</h3>
            <p>
              Sticky assignment is the foundation of statistical validity: if the same user sees different variants on
              refresh, conversion lift becomes meaningless. MurmurHash3 on <code>experiment_id:user_id</code> gives
              uniform, reproducible bucketing in under 100 ns without per-request randomness or assignment database lookups.
            </p>
            <CodeBlock language="python" code={`User must ALWAYS see the same variant. No randomness per request.

Algorithm: hash-based assignment

  def get_variant(user_id, experiment_id, variants, traffic_percent):
      hash_input = f"{experiment_id}:{user_id}"
      # Gate: is this user in the experiment at all?
      if murmurhash3(hash_input) % 10000 >= traffic_percent * 100:
          return None
      
      # Independent hash for the variant split so it's uniform
      # across the in-experiment population (not just the gated range).
      variant_hash = murmurhash3(hash_input + ":variant") % 10000
      cumulative = 0
      for variant_name, weight in variants:
          cumulative += weight * 100
          if variant_hash < cumulative:
              return variant_name
      
      return variants[-1][0]

Properties:
  - Deterministic: same user + experiment -> same variant
  - Uniform: murmurhash3 is uniformly distributed
  - Independent: adding/removing experiments doesn't change other assignments
  - Fast: murmurhash3 is < 100 ns`} />
          </section>
          <section>
            <h3>Mutual Exclusion (Experiment Layers)</h3>
            <p>
              With 1,000 concurrent experiments, overlapping tests on the same surface corrupt attribution, making it impossible to determine whether the green button or the new layout drove the conversion lift. Experiment layers partition the
              hash space so each user enters at most one experiment per layer, while independent layers (UI vs backend)
              can run in parallel without interaction.
            </p>
            <CodeBlock language="text" code={`Problem: Experiment A tests checkout button color. Experiment B tests checkout page layout.
If same user is in both: which caused the conversion improvement?

Solution: Experiment Layers (Google's Overlapping Experiment Infrastructure)

  Layer 1 (UI experiments):
    Experiment A: button color (control: blue, treatment: green)
    Experiment B: header layout (control: v1, treatment: v2)
    Within a layer: user is in AT MOST one experiment
    
  Layer 2 (Backend experiments):
    Experiment C: recommendation algorithm (control: v1, treatment: v2)
    Independent of Layer 1

Implementation:
  Each experiment belongs to a layer.
  Assignment: hash(user_id + layer_id) % total_traffic
  Each experiment "owns" a non-overlapping range of hash values.`} />
          </section>
          <section>
            <h3>Statistical Analysis Engine</h3>
            <p>
              Raw event counts are not experiment results; product teams need lift, confidence intervals, and guardrail
              checks before shipping. An hourly batch job on ClickHouse aggregates runs two-proportion z-tests, applies
              multiple-comparison correction, and auto-pauses variants that degrade crash rate or latency beyond 2σ.
            </p>
            <CodeBlock language="text" code={`1. Conversion rate per variant
2. Relative lift = (treatment_rate - control_rate) / control_rate
3. Statistical significance (two-proportion z-test):
   p_pooled = total_conversions / total_impressions
   se = sqrt(p_pooled * (1-p_pooled) * (1/n_control + 1/n_treatment))
   z = (treatment_rate - control_rate) / se
   p_value = 2 * (1 - norm_cdf(abs(z)))
4. Confidence interval (95%): CI = diff ± 1.96 * se
5. Multiple comparison correction: Bonferroni or Benjamini-Hochberg
6. Guardrail metrics: auto-pause experiment if degraded > 2 std dev`} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              The event bus decouples fire-and-forget SDK telemetry from analytics compute, leveraging the stream processing patterns detailed in <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">Stream Processing Basics</Link>. Partitioning by <code>user_id</code>
              co-locates all events for one user so Flink can deduplicate exposures and conversions within tumbling windows
              before inserting pre-aggregated rows into ClickHouse, ensuring that raw 50B events/day never hit the OLAP store directly.
            </p>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>

        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <CodeBlock language="http" code={`POST /api/v1/experiments
{
  "name": "checkout_button_color",
  "hypothesis": "Green button increases conversion by 5%",
  "layer": "checkout_ui",
  "traffic_percent": 20,
  "variants": [
    { "name": "control", "weight": 50, "config": { "button_color": "blue" } },
    { "name": "treatment", "weight": 50, "config": { "button_color": "green" } }
  ],
  "primary_metric": "checkout_conversion_rate",
  "guardrail_metrics": ["crash_rate", "p95_latency"]
}

GET /api/v1/experiments/{id}/assignment?user_id=user-uuid
-> { "variant": "treatment", "config": { "button_color": "green" } }

POST /api/v1/experiments/{id}/events
{ "user_id": "user-uuid", "event_type": "conversion", "value": 1 }

GET /api/v1/experiments/{id}/results
-> {
  "status": "running", "days_running": 7,
  "variants": {
    "control": { "impressions": 50000, "conversions": 2500, "rate": 0.0500 },
    "treatment": { "impressions": 49800, "conversions": 2750, "rate": 0.0552 }
  },
  "lift": 0.104, "p_value": 0.0023, "significant": true,
  "confidence_interval": [0.032, 0.176],
  "recommended_action": "Ship treatment (statistically significant improvement)"
}`} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section>
            <h3>PostgreSQL: Experiment Configuration</h3>
            <CodeBlock language="sql" code={`CREATE TABLE experiments (
    experiment_id UUID PRIMARY KEY, name VARCHAR(100), hypothesis TEXT,
    layer VARCHAR(50), traffic_percent DECIMAL(5,2),
    primary_metric VARCHAR(100), guardrail_metrics JSONB,
    status ENUM('draft','running','paused','completed','archived'),
    started_at TIMESTAMPTZ, ended_at TIMESTAMPTZ,
    owner VARCHAR(100), created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE experiment_variants (
    variant_id UUID PRIMARY KEY, experiment_id UUID NOT NULL,
    name VARCHAR(50), weight INT, config JSONB
);`} />
          </section>
          <section>
            <h3>Redis: Fast Assignment</h3>
            <CodeBlock language="text" code={`exp_config:{experiment_id}  -> JSON (experiment config)
TTL: 60 (refreshed from PostgreSQL)

active_experiments:{layer}  -> LIST of experiment_ids
TTL: 60`} />
          </section>
          <section>
            <h3>ClickHouse: Event Analytics</h3>
            <CodeBlock language="sql" code={`CREATE TABLE experiment_events (
    experiment_id UUID, variant String, user_id UUID,
    event_type String, value Float64,
    timestamp DateTime, date Date MATERIALIZED toDate(timestamp)
) ENGINE = MergeTree() PARTITION BY toYYYYMM(timestamp)
  ORDER BY (experiment_id, variant, timestamp);`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <ContentTable
          headers={["Concern", "Solution"]}
          rows={ftRows}
        />
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Hash user_id to sticky bucket for deterministic assignment (8 min)</li>
                  <li>Assignment sync path in &lt; 5ms without Kafka on the read path (9 min)</li>
                  <li>Exposure and conversion events async to Kafka (8 min)</li>
                </ul>
              </li>
              <li>Split the problem into two paths: synchronous variant assignment (&lt; 5 ms, must never block production) and asynchronous event analytics (50B+ events/day via Kafka to ClickHouse).</li>
              <li>Lead with hash-based deterministic assignment: <code>murmurhash3(experiment_id:user_id)</code> guarantees the same user always sees the same variant with no per-request randomness.</li>
              <li>Introduce experiment layers early to handle mutual exclusion, ensuring that overlapping UI tests on checkout button color vs page layout do not share the same user pool.</li>
              <li>Walk through the statistical pipeline: conversion rate, relative lift, two-proportion z-test, and Bonferroni correction for multiple comparisons.</li>
              <li>Cover guardrail metrics with auto-pause: if crash_rate or p95_latency degrades beyond 2 standard deviations, stop the experiment before it damages production.</li>
              <li>Detect Sample Ratio Mismatch (SRM) with chi-squared tests on assignment counts, because an uneven split invalidates the entire experiment.</li>
              <li>Common pitfall: checking p-values daily and stopping when significant, where the peeking problem inflates false positives from 5% to 20% to 30%.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>Peeking Problem</h3>
            <p>A/B platforms trade assignment stickiness against experiment velocity, balancing deterministic hashing against dynamic re-bucketing.</p>
            <CodeBlock language="text" code={`Problem: checking p-value daily and stopping when p < 0.05.
  This inflates false positive rate from 5% to 20-30%!
  
Why? Statistical tests assume you look at data ONCE at predetermined sample size.

Solution:
  1. Pre-determine sample size. Don't look until reached.
  2. Sequential testing with adjusted boundaries (O'Brien-Fleming).
  3. Bayesian approach: compute posterior probability continuously.`} />
          </section>
          <section>
            <h3>Sample Ratio Mismatch (SRM) Detection</h3>
            <CodeBlock language="text" code={`Experiment configured for 50/50 split. After 1 week:
  Control: 502,000 users. Treatment: 498,000 users.

Chi-squared test:
  Expected: 500,000 each. Observed: 502,000 / 498,000.
  chi2 = 16.0, p-value < 0.001 -> SIGNIFICANT MISMATCH

Causes: bot traffic filtered differently, treatment causes more crashes,
  redirect-based experiment with slower redirect, hash function not uniform.

Impact: SRM invalidates the experiment. Results cannot be trusted.
Action: investigate root cause. Fix. Re-run experiment.`} />
          </section>
          <section>
            <h3>Network Effects: When User Independence Breaks</h3>
            <CodeBlock language="text" code={`A/B tests assume: user A's behavior is independent of user B's assignment.
This breaks with network effects (social features).

Solutions:
  1. Cluster randomization: assign entire friend clusters to same variant
  2. Geo-based randomization: assign entire cities to variants
  3. Time-based (switchback): alternate treatment by time period

For social platforms: cluster or geo randomization is necessary.
For independent features (checkout UI): standard user-level randomization is fine.`} />
          </section>
          <section>
            <h3>Feature Flags vs A/B Tests</h3>
            <p>While both control feature delivery, feature flags focus on operational release management, as detailed in our <Link prefetch={false} href="/system-design/problems/89-feature-flag-system" className="content-internal-link">Feature Flag System</Link>, whereas A/B testing platforms prioritize statistical inference and experiment rigor.</p>
            <CodeBlock language="text" code={`Feature flag: binary (on/off). Used for gradual rollout, kill switches.
  No statistical analysis needed. Just monitoring.

A/B test: controlled experiment with statistical rigor.
  Requires control group, sufficient sample size, statistical analysis.

In practice: same infrastructure serves both.
  Feature flag = experiment with 1 variant + 100% traffic + no metrics.
  A/B test = experiment with 2+ variants + metrics + statistical analysis.`} />
          </section>
        </div>
      ),
    },
  ],
};
