import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Concurrent experiments", calculation: "Given", value: "1,000" },
  { metric: "Users", calculation: "Given", value: "500M" },
  { metric: "Variant assignment calls / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "500K" },
  { metric: "Experiment events / day", calculation: "Given", value: "50B" },
  { metric: "Event data storage / day", calculation: "50B events × ~100 B", value: "5 TB" },
];

const ftRows = [
  { concern: "Assignment service down", solution: "SDK caches last assignment locally; fall back to control variant" },
  { concern: "Event pipeline lag", solution: "ClickHouse backfill from Kafka replay; results delayed but not lost" },
  { concern: "Experiment degrades metrics", solution: "Guardrail auto-pause; manual kill switch" },
  { concern: "Hash collision causing uneven split", solution: "Chi-squared test on assignment counts; alert if > 2% deviation" },
  { concern: "Novelty effect", solution: "Run experiments for minimum 2 weeks; track metrics over time" },
];



const kafkaEventDesign = `Topic: ab_testing_platform-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "ab_testing_platform-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: ab_testing_platform-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design an A/B Testing and Experimentation Platform: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrorsForProblem("80-ab-testing-platform");
export const content: ProblemContent = {
  slug: "80-ab-testing-platform",
  title: "Design an A/B Testing and Experimentation Platform",
  order: 80,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Create experiments</strong>: Define experiment with name, hypothesis, variants, and traffic allocation</li>
          <li><strong>User assignment</strong>: Deterministically assign users to experiment variants</li>
          <li><strong>Feature flags</strong>: Toggle features on/off; gradual rollout</li>
          <li><strong>Metric tracking</strong>: Track conversion rates, revenue, engagement metrics per variant</li>
          <li><strong>Statistical analysis</strong>: Compute p-value, confidence interval, statistical significance</li>
          <li><strong>Mutual exclusion</strong>: Prevent conflicting experiments from overlapping</li>
          <li><strong>Experiment lifecycle</strong>: Draft → Running → Paused → Completed → Archived</li>
          <li><strong>Guardrail metrics</strong>: Auto-stop experiment if key metrics degrade</li>
          <li><strong>Segmentation</strong>: Run experiments on specific user segments</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Variant assignment in &lt; 5 ms</li>
          <li><strong>Consistency</strong>: Same user always sees same variant</li>
          <li><strong>Scale</strong>: 1000+ concurrent experiments, 500M+ users, 50B+ events/day</li>
          <li><strong>Statistical Rigor</strong>: Correct p-values; account for multiple comparisons</li>
          <li><strong>No Impact on Production</strong>: Experiment infrastructure must not slow down main services</li>
          <li><strong>Availability</strong>: 99.99% for assignment; analytics can tolerate minutes of lag</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <CapacityTable rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Deterministic User Assignment</h3>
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
              <li>Split the problem into two paths: synchronous variant assignment (&lt; 5 ms, must never block production) and asynchronous event analytics (50B+ events/day via Kafka → ClickHouse).</li>
              <li>Lead with hash-based deterministic assignment — <code>murmurhash3(experiment_id:user_id)</code> guarantees the same user always sees the same variant with no per-request randomness.</li>
              <li>Introduce experiment layers early to handle mutual exclusion — overlapping UI tests on checkout button color vs page layout must not share the same user pool.</li>
              <li>Walk through the statistical pipeline: conversion rate, relative lift, two-proportion z-test, and Bonferroni correction for multiple comparisons.</li>
              <li>Cover guardrail metrics with auto-pause — if crash_rate or p95_latency degrades beyond 2 std dev, stop the experiment before it damages production.</li>
              <li>Detect Sample Ratio Mismatch (SRM) with chi-squared tests on assignment counts — an uneven split invalidates the entire experiment.</li>
              <li>Common pitfall: checking p-values daily and stopping when significant — the peeking problem inflates false positives from 5% to 20–30%.</li>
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
