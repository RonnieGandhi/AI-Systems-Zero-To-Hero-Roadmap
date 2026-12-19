import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FormulaList, FlowList } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Concurrent experiments", calculation: "Given", value: "1,000" },
  { metric: "Users", calculation: "Given", value: "500M" },
  { metric: "Variant assignment decisions / sec", calculation: "Given peak. Mostly evaluated in-process by SDKs from cached config, so only thin clients make a network call", value: "500K/s" },
  { metric: "Experiment events / day", calculation: "Given", value: "50B" },
  { metric: "Event rate", calculation: "50B ÷ 86,400", value: "~580K/s average" },
  { metric: "Raw event volume / day", calculation: "50B events x ~100 B", value: "5 TB" },
  { metric: "Kafka storage", calculation: "5 TB x 7 days x replication factor 3", value: "~105 TB" },
  { metric: "Raw archive in object storage", calculation: "5 TB x 90 days, before compression", value: "~450 TB" },
  { metric: "ClickHouse rollup rows / day", calculation: "~100M daily active users x ~5 enrolled experiments (assumed)", value: "~500M rows" },
  { metric: "ClickHouse storage / day", calculation: "500M rows x ~60 B", value: "~30 GB" },
];

const ftRows = [
  { concern: "Assignment service down", solution: "Server SDKs keep evaluating from the last config snapshot, and thin clients keep their last assignments and otherwise fall back to control" },
  { concern: "Event pipeline lag", solution: "Kafka holds 7 days, so ClickHouse backfills by replay and results are delayed but not lost" },
  { concern: "Experiment degrades metrics", solution: "Guardrail auto-pause after a sustained z > 3 regression, plus a manual kill switch" },
  { concern: "Hash bias or a logging bug causing an uneven split", solution: "Chi-squared test on assignment counts, and an alert and results hold when p < 0.001" },
  { concern: "Novelty effect", solution: "Run experiments for at least 14 days (two weekly cycles) and track the lift over time" },
  { concern: "Duplicate or replayed events", solution: "Collector stamps event_id, Flink dedupes on it, and ClickHouse upserts keep the latest version, so a replay is idempotent" },
];

export const content: ProblemContent = {
  slug: "80-ab-testing-platform",
  quickCard: {
    kind: "hld",
    archetype: "A pure-CPU sticky hash on the read path, plus an async Kafka, Flink and ClickHouse pipeline that turns events into trustworthy p-values.",
    decisions: [
      { choice: "MurmurHash3 on a layer salt and `user_id`", why: "It is deterministic and uniform, so a user always sees the same variant with no database lookup and no per-request randomness." },
      { choice: "Experiment layers for mutual exclusion", why: "Each experiment owns a bucket range of the layer hash, so a user is in at most one experiment per layer." },
      { choice: "Collector, then Kafka keyed by `user_id`, then Flink, then ClickHouse", why: "One user's events share a partition, so Flink can dedupe on `event_id` and upsert per-user rollups before the OLAP store sees them." },
      { choice: "Hourly two-proportion z-test with Bonferroni or Benjamini-Hochberg correction", why: "It turns rollups into lift, p-values and intervals, and early looks use an always-valid sequential test." },
    ],
    numbers: [
      { label: "variant assignment decisions per second", value: "500K" },
      { label: "experiment events per day", value: "50B" },
      { label: "raw event data per day", value: "5 TB" },
      { label: "assignment latency target", value: "< 5ms" },
    ],
    failures: [
      { what: "Sample ratio mismatch on a 50/50 split", fix: "Chi-squared test on assignment counts, flag p < 0.001, then fix the cause and re-run." },
      { what: "A treatment variant degrades revenue or crash rate", fix: "Auto-pause after a sustained z > 3 regression, with a manual kill switch. Users revert within the 60s SDK cache TTL." },
      { what: "Kafka consumer lag leaves ClickHouse results stale", fix: "Scale Flink, add partitions, sample 1:10, and backfill from the 7-day replay." },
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
      "arch25": "Hash the layer salt and user_id into a sticky bucket, then hash again for the variant. Assignment is pure CPU on the read path and events go async through a collector to Kafka.",
      "arch50": "500K assignment decisions per second evaluated in SDKs from a cached config snapshot, 50B events per day through Kafka and Flink into ClickHouse rollups, and guardrail auto-pause on a sustained regression.",
      "arch75": "1,000 concurrent experiments in layers, sample ratio mismatch checks, sequential testing for peeking, ramping that never reshuffles users, and cluster randomization for social features."
    },
    "preamble": {
      "prompt": "Design an A/B testing platform for 500M users running 1,000 concurrent experiments. Variant assignment must be deterministic and fast at 500K decisions per second, and 50B experiment events per day must feed trustworthy statistics and guardrail alerts.",
      "clarifyingQuestions": [
        {
          "question": "Is assignment sticky per user across sessions and devices, or per session? Can a user change variant mid-experiment?",
          "why": "Hashing a stable user_id gives a consistent experience and valid statistics. A per-session hash would show one user several variants and break the independence the test assumes, and logged-out traffic needs a device id with a clear merge rule."
        },
        {
          "question": "Must results be real time or is an hourly report enough?",
          "why": "50B events per day is about 5 TB. Real-time dashboards need streaming aggregation, but significance testing only needs hourly batches, and only guardrails need minutes of latency."
        },
        {
          "question": "How many experiments can touch the same user and the same surface?",
          "why": "With 1,000 concurrent experiments, experiments on one surface need mutual exclusion in a layer, while independent surfaces can overlap in different layers."
        },
        {
          "question": "Should a bad variant auto-stop or only alert?",
          "why": "A checkout test that cuts revenue needs a pause within minutes and not at the next daily report, which sets the guardrail design and the 60-second config TTL."
        }
      ],
      "inScope": [
        "Deterministic bucketing with layers, traffic ramps and holdouts",
        "Config distribution to SDKs and a thin-client assignment endpoint",
        "Event collector, Kafka and Flink pipeline with dedup",
        "Statistics engine with sample ratio mismatch checks, sequential testing and multiple-comparison correction",
        "Guardrail metrics with auto-pause and a kill switch"
      ],
      "outOfScope": [
        "Frontend pixel work in the experiment dashboard",
        "Feature flag rollout mechanics, covered in the Feature Flag System problem",
        "Bayesian bandit allocation",
        "Org structure, staffing and hiring"
      ],
      "assumptions": [
        "500M users, 1,000 concurrent experiments, 500K assignment decisions per second at peak, mostly in-process",
        "50B events per day, which is about 580K per second on average and about 5 TB per day at 100 B each",
        "About 100M daily active users enrolled in about 5 running experiments each, so about 500M ClickHouse rollup rows and about 30 GB per day",
        "Assignment p99 under 5 ms, availability 99.99%, event pipeline lag under 5 minutes",
        "Experiments run at least 14 days before a ship decision"
      ]
    },
    "probes": [
      {
        "question": "How do you guarantee the same user always sees the same variant with no database lookup?",
        "answer": "Hash MurmurHash3 of the layer salt and user_id into 10,000 buckets, and each experiment owns a bucket range in its layer. A second, independent hash of experiment_id, user_id and a variant suffix picks the variant by cumulative weights. Everything depends only on the config and the user, so SDKs evaluate in under 1 ms with no network call, and a thin client can request the same answer from a stateless service. Per-request randomness would show one user several variants and invalidate the test.",
        "level": "senior"
      },
      {
        "question": "How do you make sure every exposure and conversion is counted exactly once at 50B events a day?",
        "answer": "SDKs batch events to a stateless collector that stamps an event_id and produces to Kafka with an idempotent producer, keyed by user_id across 64 partitions. Flink dedupes on event_id, keeps only the first exposure per experiment and user, and upserts per-user daily running totals to ClickHouse every minute. A replay after a failure is safe because ClickHouse keeps the row with the latest version. A synchronous database write per event would not survive about 580K writes per second.",
        "level": "senior"
      },
      {
        "question": "Your 50/50 test shows 502,000 users in control and 498,000 in treatment. Do you trust the results?",
        "answer": "No. The chi-squared statistic is (2000^2 / 500,000) x 2 = 16, which gives a p-value near 0.00006, so this sample ratio mismatch is far beyond chance. Typical causes are bot filtering that differs by variant, a treatment that crashes before exposure logging, a slow redirect, or a biased hash. The srm-detector flags p < 0.001 and the dashboard hides the lift until the cause is fixed and the experiment re-runs. A fixed 2% deviation rule would be wrong at both small and large sample sizes.",
        "level": "senior"
      },
      {
        "question": "A product manager checks the p-value every day and ships when it drops below 0.05. What goes wrong, and what do you build?",
        "answer": "Repeated looks inflate false positives, since the chance of at least one p < 0.05 grows to about 19% after 10 looks and about 32% after 50. The platform sets a planned sample size from a power analysis (about 31K users per arm to detect a 5.0% to 5.5% lift at 80% power) and shows the fixed-horizon z-test only then. Before that it shows an always-valid mSPRT p-value, and results are corrected across metrics and variants with Bonferroni or Benjamini-Hochberg. A minimum runtime of 14 days also covers novelty effects and weekly cycles.",
        "level": "senior"
      },
      {
        "question": "What breaks first when traffic grows 10x?",
        "answer": "The event pipeline breaks first, because assignment is stateless and scales with SDK instances. At 500B events per day (about 5.8M per second) Flink consumer lag passes an hour and results go stale. Raise Kafka partitions from 64 to 640, scale Flink task managers, pre-aggregate in the collector, and sample 1:10 for non-critical experiments. Alert on lag above 60 seconds and page above 5 minutes. ClickHouse is protected because it only receives rollups of about 30 GB a day.",
        "level": "senior"
      },
      {
        "question": "Two teams change checkout at the same time. How do you stop them contaminating each other, and what is the catch?",
        "answer": "Put them in the same layer, where each experiment owns a disjoint bucket range of the layer hash, so a user is in at most one of them. Independent surfaces use different layers with different salts, so assignments are independent and can overlap. The catch is capacity, since a layer's 10,000 buckets are shared, so two 50% experiments cannot both run at full size. Reusing a range after an experiment ends also carries over behavior from the old treatment, so rotate the layer salt or leave a washout period.",
        "level": "staff"
      },
      {
        "question": "How do guardrails auto-pause without pausing healthy experiments all day?",
        "answer": "Checking a 2-sigma threshold every minute across 1,000 experiments and several guardrails would fire false alarms constantly, since about 2.3% of healthy one-sided checks exceed it. The guardrail-monitor uses a one-sided z > 3 and requires 3 consecutive 5-minute windows, so evidence takes 15 minutes. With up to 5 minutes of pipeline lag, auto-pause lands within about 20 minutes, and the SDK's 60-second config TTL then reverts users. A manual kill switch bypasses statistics for known disasters like a crash spike.",
        "level": "staff"
      },
      {
        "question": "Product wants to ramp an experiment from 5% to 20% traffic mid-flight. How do you do it without reshuffling users?",
        "answer": "The range grows and the hash never changes. If the experiment owns buckets 0 to 499 at 5%, ramping to 20% extends it to 0 to 1,999, so users already inside keep their buckets, and the variant hash is independent of the range, so they keep their variant. Users who join later are analyzed from their exposure time. Never change the layer salt or the variant weights on a running experiment, because both move users between variants. The config version in each event lets analysis detect an invalid change.",
        "level": "staff"
      },
      {
        "question": "Why log exposure events instead of analyzing everyone who was assigned?",
        "answer": "Assignment covers users who never reached the changed surface, and counting them dilutes the lift toward zero and adds noise. Logging the exposure when the user actually sees the treatment lets analysis restrict to exposed users, with the same rule applied to control. The cost is an exposure event for each decision, so the collector samples repeated exposures and Flink keeps the first per user and experiment. A mismatch between exposures and assignment counts also becomes a second SRM check.",
        "level": "staff"
      },
      {
        "question": "How do you randomize a social-network feature where one user's variant affects their friends?",
        "answer": "Standard user-level randomization breaks, because control users are influenced by treated friends and the measured lift is biased. Use cluster randomization, where a whole friend cluster shares a variant, or geo randomization with whole cities, or switchback tests that alternate treatment by time period. The cost is far fewer independent units, so power drops and runtime grows, and clusters need a precomputed graph partition. Independent features such as checkout UI stay with user-level hashing.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: Single-experiment MVP",
        "description": "One experiment at a time, hash-based assignment in app code, events to PostgreSQL. A daily batch significance report.",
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
        "description": "Assignment SDK with config snapshots, an event collector, Kafka and Flink, ClickHouse rollups, layers and guardrail auto-pause for 1,000 concurrent experiments.",
        "components": [
          "Config service and SDKs",
          "Event Collector and Kafka (64 partitions)",
          "Flink pipeline",
          "ClickHouse rollups",
          "Guardrail stream processor"
        ],
        "trigger": "Event volume exceeds 5B per day or significance reports lag more than 4 hours"
      },
      {
        "phase": "Phase 3: Enterprise experimentation",
        "description": "Sequential testing, sample ratio mismatch gates, cluster randomization and multi-region config relays, with an experiment approval workflow.",
        "components": [
          "Layer and holdout management",
          "Sequential testing engine",
          "Multi-region config relay",
          "Experiment approval workflow"
        ],
        "trigger": "Experiment interaction or invalid results cause a wrong ship decision, or a compliance audit"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Assignment latency p99",
          "target": "< 5ms",
          "rationale": "A thin-client call to the stateless assignment service must not slow page load, and in-process SDK evaluation is far below this."
        },
        {
          "metric": "Event pipeline lag",
          "target": "< 5 minutes",
          "rationale": "Guardrails and dashboards need near-real-time data from about 580K events per second."
        },
        {
          "metric": "Assignment consistency",
          "target": "100% sticky per user",
          "rationale": "The same user_id and config version always return the same variant."
        },
        {
          "metric": "Guardrail auto-pause latency",
          "target": "< 20 minutes from regression onset",
          "rationale": "That is 15 minutes of sustained evidence plus up to 5 minutes of pipeline lag, and users then revert within about 60 seconds."
        }
      ],
      "incidents": [
        {
          "scenario": "Assignment service down",
          "detection": "SDK fallback rate spikes and the assignment endpoint returns 5xx",
          "mitigation": "Server SDKs continue from the cached config snapshot and thin clients use their last assignments or control. The service is stateless, so horizontal scale recovers it quickly."
        },
        {
          "scenario": "Experiment degrades the revenue guardrail",
          "detection": "The guardrail processor sees a sustained one-sided z > 3 regression against control",
          "mitigation": "Auto-pause the experiment, notify the owner, and users revert to control within the SDK cache TTL of about 60 seconds."
        },
        {
          "scenario": "Kafka consumer lag on experiment events",
          "detection": "Lag above 60 seconds warns and above 5 minutes pages, and the ClickHouse insert rate drops",
          "mitigation": "Scale Flink workers, increase partitions, and temporarily sample events 1:10 for non-critical experiments."
        }
      ],
      "costDrivers": [
        "Kafka storage of about 105 TB (5 TB per day, 7 days, replication factor 3)",
        "Raw event archive in object storage, about 450 TB for 90 days before compression",
        "Flink compute for dedup and per-user rollups",
        "ClickHouse rollups at about 30 GB per day, which is small next to the raw volume"
      ],
      "multiRegion": "Experiment config is authoritative in the primary region, and regional relay servers push versioned snapshots to SDKs through SSE or polling. Events go to regional Kafka and are aggregated globally in ClickHouse. Assignment needs no cross-region state because the same hash computation works everywhere."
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
          <p>Start by asking your interviewer what belongs in scope. For an A/B platform, confirm experiment assignment, guardrail metrics, and whether statistical significance testing is in scope for this round.</p>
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
          <p>Your interviewer will care most about sticky assignment and zero production impact. Variant lookup must stay under 5 ms with no Kafka on the read path, and analytics lag is acceptable, but incorrect bucketing is not.</p>
          <ul>
            <li><strong>Low Latency</strong>: Variant assignment in &lt; 5 ms</li>
            <li><strong>Consistency</strong>: Same user always sees same variant</li>
            <li><strong>Scale</strong>: 1,000+ concurrent experiments, 500M+ users, 50B+ events/day</li>
            <li><strong>Statistical Rigor</strong>: Correct p-values, with a correction for multiple comparisons and for repeated looks</li>
            <li><strong>No Impact on Production</strong>: Experiment infrastructure must not slow down main services</li>
            <li><strong>Availability</strong>: 99.99% for assignment, while analytics can tolerate minutes of lag</li>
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
          <p>Run this math before you split assignment from analytics. Assignment is a cheap hash that SDKs run locally, while 50B events per day is about 580K per second and 5 TB of raw data, which is why Kafka and Flink sit on the write path.</p>
          <CapacityTable rows={capacityRows} />
          <p>The key insight is that ClickHouse stores per-user rollups and not raw events, so its storage is about 30 GB per day. The 5 TB per day lives in Kafka for 7 days and in cheap object storage after that.</p>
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
            <p className="text-sm text-muted">In the room: draw assignment (sync hash, &lt;5ms) separately from analytics (async Kafka), so the hot path never blocks on event logging.</p>
          </div>

          <p>
            Walk your interviewer through the assignment and analytics split first. A server SDK evaluates the hash locally from a cached config snapshot, while a thin client calls a stateless assignment service that does the same evaluation. Exposure and conversion events go to an event collector and then into Kafka, where Flink dedupes and rolls them up before ClickHouse stores them for significance testing and guardrail monitoring.
          </p>
          <p>
            In the interview, draw these two paths separately. Assignment must never block production traffic, while the analytics pipeline can tolerate minutes of lag. At 500K assignment decisions per second and 50B events per day (about 5 TB), the diagram below shows how config flows down and events flow up without mixing the hot and cold paths.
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
            Next we examine each component in the architecture. We start with deterministic assignment because sticky bucketing is the foundation of statistical validity. If users flip variants on refresh, the experiment becomes meaningless.
          </p>
          <p>
            The platform splits into a read path (variant assignment on every page load) and a write path (event ingestion for metrics). Assignment is pure CPU computation through a deterministic hash with no network round-trip on the critical path, while the event pipeline handles 50B records per day through Kafka and Flink. The sections below walk through stickiness guarantees, experiment layering, statistical rigor, and the async bus that feeds guardrail auto-pause.
          </p>
          <section>
            <h3>Deterministic User Assignment</h3>
            <p>
              Sticky assignment is the foundation of statistical validity, because conversion lift is meaningless if the same user sees different variants on refresh. MurmurHash3 over a layer salt and the user id gives uniform, reproducible bucketing in well under a microsecond, with no per-request randomness or assignment database lookups.
            </p>
            <CodeBlock language="typescript" code={`type Variant = { name: string; weight: number }; // weights sum to 100
type Experiment = {
  experimentId: string;
  layerSalt: string;                      // shared by every experiment in the layer
  bucketStart: number; bucketEnd: number; // owned range inside 0..9999
  variants: Variant[];
};

function getVariant(userId: string, exp: Experiment): string | null {
  // 1. Layer bucket. Experiments in one layer own disjoint ranges of this hash.
  const bucket = murmur3(\`\${exp.layerSalt}:\${userId}\`) % 10000;
  if (bucket < exp.bucketStart || bucket >= exp.bucketEnd) return null;

  // 2. Independent hash for the variant, so the split is uniform inside the owned range.
  const v = murmur3(\`\${exp.experimentId}:\${userId}:variant\`) % 10000;
  let cumulative = 0;
  for (const { name, weight } of exp.variants) {
    cumulative += weight * 100;
    if (v < cumulative) return name;
  }
  return exp.variants[exp.variants.length - 1].name;
}

// Properties:
//  - Deterministic: same user + config -> same variant
//  - Uniform: MurmurHash3 spreads users evenly over the 10,000 buckets
//  - Ramp-safe: raising bucketEnd keeps every existing user in place
//  - Fast: no network call, a few hundred nanoseconds at most`} />
          </section>
          <section>
            <h3>Mutual Exclusion (Experiment Layers)</h3>
            <p>
              With 1,000 concurrent experiments, overlapping tests on the same surface corrupt attribution, because it becomes impossible to tell whether the green button or the new layout drove the conversion lift. Experiment layers partition the hash space so each user enters at most one experiment per layer, while independent layers (UI vs backend) run in parallel without interaction.
            </p>
            <p>The problem is Experiment A testing checkout button color while Experiment B tests checkout page layout. If the same user is in both, which caused the conversion improvement? The solution is Experiment Layers (Google&apos;s Overlapping Experiment Infrastructure).</p>
            <ContentTable
              headers={["Layer", "Salt", "Experiments and bucket ranges"]}
              rows={[
                { layer: "Layer 1 (UI experiments)", salt: "checkout_ui", "Experiments and bucket ranges": "Experiment A: button color, owns buckets 0-1999. Experiment B: header layout, owns buckets 2000-3999. Within a layer: a user is in AT MOST one experiment" },
                { layer: "Layer 2 (Backend experiments)", salt: "recs", "Experiments and bucket ranges": "Experiment C: recommendation algorithm. Independent of Layer 1 because the salt differs" },
              ]}
            />
            <FormulaList items={[
              { label: "Layer bucket", formula: String.raw`\mathrm{bucket} = \operatorname{hash}(\mathrm{layer\_salt} + \mathrm{user\_id}) \bmod 10000` },
            ]} />
            <p>Each experiment owns a non-overlapping range of buckets. An experiment alone on a surface simply gets its own layer.</p>
            <p>The catch is that a layer&apos;s 10,000 buckets are shared, so two 50% experiments cannot both run. When a range is reused after an experiment ends, rotate the salt or wait out a washout period.</p>
          </section>
          <section>
            <h3>Statistical Analysis Engine</h3>
            <p>
              Raw event counts are not experiment results, because product teams need lift, confidence intervals, and guardrail checks before shipping. An hourly batch job on ClickHouse rollups runs two-proportion z-tests and applies multiple-comparison correction. Streaming guardrail checks run separately and pause variants that degrade crash rate or latency.
            </p>
            <FormulaList items={[
              { label: "0. Planned sample size per arm", formula: String.raw`n = 2 \times (1.96 + 0.84)^2 \times p(1-p) / \delta^2 = 2 \times 7.84 \times 0.0497 / 0.005^2 \approx 31\mathrm{K\ users\ per\ arm}`, note: "80% power, alpha 0.05, baseline 5.0%, detect 5.5%, with p = 5.25% (the average rate)." },
              { label: "1. Conversion rate", formula: String.raw`\mathrm{conversion\_rate} = \mathrm{conversions} / \mathrm{impressions}`, note: "Calculated per variant." },
              { label: "2. Relative lift", formula: String.raw`\mathrm{relative\_lift} = (\mathrm{treatment\_rate} - \mathrm{control\_rate}) / \mathrm{control\_rate}` },
              { label: "3. Pooled proportion", formula: String.raw`p_{\mathrm{pooled}} = \mathrm{total\_conversions} / \mathrm{total\_impressions}` },
              { label: "3. Standard error", formula: String.raw`\mathrm{se} = \sqrt{p_{\mathrm{pooled}}(1-p_{\mathrm{pooled}})(1/n_{\mathrm{control}} + 1/n_{\mathrm{treatment}})}` },
              { label: "3. Two-proportion z-test", formula: String.raw`z = (\mathrm{treatment\_rate} - \mathrm{control\_rate}) / \mathrm{se}` },
              { label: "3. p-value", formula: String.raw`p_{\mathrm{value}} = 2(1 - \operatorname{norm\_cdf}(|z|))` },
              { label: "4. Confidence interval (95%)", formula: String.raw`\mathrm{CI} = \mathrm{diff} \pm 1.96 \times \mathrm{se}` },
            ]} />
            <p>5. Apply multiple-comparison correction across metrics and variants with Bonferroni or Benjamini-Hochberg.</p>
            <p>6. Before the planned sample size is reached, show an always-valid (mSPRT) p-value instead.</p>
            <p>7. Guardrail metrics auto-pause after a sustained one-sided z &gt; 3 regression.</p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              The event bus decouples fire-and-forget SDK telemetry from analytics compute, using the stream processing patterns in <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">Stream Processing Basics</Link>. Partitioning by <code>user_id</code> co-locates all events for one user so Flink can dedupe exposures and conversions and build per-user rollups before inserting them into ClickHouse. That way the raw 50B events per day never hit the OLAP store directly.
            </p>
            <p><strong>Topic: experiment-events.</strong> 64 partitions (about 9K events/s each at the 580K/s average, scale to 640 at 10x). Partition key: <code>user_id</code> (co-locate all events for one user). Retention: 7 days (replay for ClickHouse backfill). Replication factor: 3, <code>min.insync.replicas: 2</code>.</p>
            <p><strong>Producer:</strong> Event Collector (stateless HTTP service, idempotent producer). SDKs batch events and POST them to the collector, never to Kafka directly. Event: <code>{'{ event_id, user_id, experiment_id, variant, event_type: "exposure"|"conversion", value, timestamp }'}</code>.</p>
            <FlowList items={[
              { title: "metric-aggregator.", children: "Flink dedupes on event_id, keeps the first exposure per (experiment_id, user_id), keeps per-user daily running totals in state and upserts them to ClickHouse every minute." },
              { title: "guardrail-monitor.", children: "crash_rate, p99_latency, error_rate per variant, auto-pause after a sustained one-sided z > 3 regression." },
              { title: "srm-detector.", children: "chi-squared test on assignment counts (expected 50/50 vs actual)." },
            ]} />
            <p>Sync path: assignment is a deterministic hash with no Kafka on the read path (&lt; 5 ms).</p>
            <p>Async path: 50B events/day (~580K/s average) -&gt; Flink pre-aggregates before ClickHouse insert.</p>
            <p>DLQ: <code>experiment-events-dlq</code>. Alert on consumer lag &gt; 60 s, page above 5 min.</p>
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
            <p>Server SDKs do not call these endpoints for assignment, since they evaluate the config snapshot locally. The assignment endpoint exists for thin clients and returns every assignment for a user in one call, and events go to the collector.</p>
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
  "guardrail_metrics": ["crash_rate", "p99_latency"]
}
-> { "experiment_id": "exp-uuid", "bucket_range": [0, 1999], "status": "draft" }

GET /api/v1/assignments?user_id=user-uuid
-> { "config_version": 4812,
     "assignments": { "exp-uuid": { "variant": "treatment", "config": { "button_color": "green" } } } }

POST /api/v1/events
{ "events": [ { "event_id": "ev-uuid", "user_id": "user-uuid", "experiment_id": "exp-uuid",
                "variant": "treatment", "event_type": "conversion", "value": 1,
                "timestamp": "2026-03-14T11:15:00Z" } ] }

GET /api/v1/experiments/{id}/results
-> {
  "status": "running", "days_running": 7,
  "variants": {
    "control": { "impressions": 50000, "conversions": 2500, "rate": 0.0500 },
    "treatment": { "impressions": 49800, "conversions": 2750, "rate": 0.0552 }
  },
  "lift": 0.104, "p_value": 0.0002, "significant": true,
  "lift_confidence_interval": [0.049, 0.160],
  "recommended_action": "Ship treatment (statistically significant improvement)"
}`} />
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
            <p>PostgreSQL is the source of truth for definitions, layers and bucket ranges. A config service compiles it into one versioned snapshot for all running experiments.</p>
            <CodeBlock language="sql" code={`CREATE TABLE layers (
    layer VARCHAR(50) PRIMARY KEY, salt VARCHAR(50) NOT NULL
);

CREATE TABLE experiments (
    experiment_id UUID PRIMARY KEY, name VARCHAR(100), hypothesis TEXT,
    layer VARCHAR(50) REFERENCES layers(layer),
    bucket_start INT, bucket_end INT,  -- owned range inside 0..9999, exclusive end
    primary_metric VARCHAR(100), guardrail_metrics JSONB,
    status VARCHAR(10) CHECK (status IN ('draft','running','paused','completed','archived')),
    started_at TIMESTAMPTZ, ended_at TIMESTAMPTZ,
    owner VARCHAR(100), created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE experiment_variants (
    variant_id UUID PRIMARY KEY, experiment_id UUID NOT NULL,
    name VARCHAR(50), weight INT, config JSONB
);`} />
          </section>
          <section>
            <h3>Redis: Config Snapshot Cache</h3>
            <p>The snapshot is small (1,000 experiments at a few KB each is a few MB), so it is cached in Redis and served through regional relays. SDKs poll or stream it and refresh at least every 60 seconds.</p>
            <CodeBlock language="redis" code={`SET exp_snapshot:{version} <json of all running experiments>
SET exp_snapshot:latest {version}
EXPIRE exp_snapshot:{version} 3600`} />
          </section>
          <section>
            <h3>ClickHouse: Per-User Rollups</h3>
            <p>Flink upserts one row per user, experiment and day every minute with a rising version, and ReplacingMergeTree keeps the latest, so uniques and variance can be computed without scanning raw events and a replay cannot double count. Deduplication happens during background merges, so the hourly queries read with <code>FINAL</code> or take the row with the highest version per key.</p>
            <CodeBlock language="sql" code={`CREATE TABLE experiment_user_rollups (
    experiment_id UUID, variant LowCardinality(String), user_id UUID,
    date Date, exposures UInt32, conversions UInt32, revenue Float64,
    revenue_sq Float64,  -- sum of squares, for variance
    version UInt64       -- rises with every upsert, the latest wins
) ENGINE = ReplacingMergeTree(version)
  PARTITION BY toYYYYMM(date)
  ORDER BY (experiment_id, variant, user_id, date);`} />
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
              <li>Split the problem into two paths. Synchronous variant assignment (&lt; 5 ms) must never block production, and asynchronous event analytics handles 50B+ events/day through a collector and Kafka into ClickHouse.</li>
              <li>Lead with hash-based deterministic assignment. A layer salt plus <code>user_id</code> picks the bucket, so the same user always sees the same variant with no per-request randomness.</li>
              <li>Introduce experiment layers early to handle mutual exclusion, so that overlapping UI tests on checkout button color and page layout do not share the same user pool.</li>
              <li>Walk through the statistical pipeline. It covers conversion rate, relative lift, a two-proportion z-test, and Bonferroni or Benjamini-Hochberg correction for multiple comparisons.</li>
              <li>Cover guardrail metrics with auto-pause. If crash_rate or p99_latency shows a sustained one-sided z &gt; 3 regression, stop the experiment before it damages production.</li>
              <li>Detect Sample Ratio Mismatch (SRM) with chi-squared tests on assignment counts, because an uneven split invalidates the entire experiment.</li>
              <li>Common pitfall: checking p-values daily and stopping when significant. Repeated looks inflate false positives from 5% to about 19% after 10 looks and about 32% after 50.</li>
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
            <p>A/B platforms trade experiment velocity against statistical validity, because the faster a team wants an answer, the more it has to pay for sequential methods.</p>
            <p>The problem is checking p-value daily and stopping when p &lt; 0.05. The chance of at least one false p &lt; 0.05 grows with every look: about 19% after 10 looks and about 32% after 50 looks (nominal 5%). Fixed-horizon tests assume you look at the data ONCE at a predetermined sample size.</p>
            <FlowList items={[
              { title: "Pre-determine sample size.", children: "Use a power analysis. Don't decide until it is reached." },
              { title: "Use sequential testing.", children: "mSPRT always-valid p-values allow any number of looks, and group sequential designs (O'Brien-Fleming) allow planned looks." },
              { title: "Use a Bayesian approach.", children: "Compute posterior probability continuously." },
            ]} />
          </section>
          <section>
            <h3>Sample Ratio Mismatch (SRM) Detection</h3>
            <p>The experiment is configured for a 50/50 split. After 1 week, control has 502,000 users and treatment has 498,000 users. The chi-squared test expects 500,000 each and observes 502,000 / 498,000.</p>
            <FormulaList items={[
              { label: "Chi-squared statistic", formula: String.raw`\chi^2 = 2000^2/500000 + 2000^2/500000 = 16.0` },
              { label: "Significance", formula: String.raw`p_{\mathrm{value}} \approx 0.00006 \rightarrow \mathrm{SIGNIFICANT\ MISMATCH}` },
            ]} />
            <p>Causes include bot traffic filtered differently, treatment causing more crashes, a redirect-based experiment with slower redirect, and a hash function that is not uniform.</p>
            <p>SRM invalidates the experiment, so results cannot be trusted. Investigate the root cause, fix it, and re-run the experiment. Alert at p &lt; 0.001, not a fixed percentage, which is wrong at small and large samples.</p>
          </section>
          <section>
            <h3>Network Effects: When User Independence Breaks</h3>
            <p>A/B tests assume user A&apos;s behavior is independent of user B&apos;s assignment. This breaks with network effects (social features).</p>
            <FlowList items={[
              { title: "Cluster randomization.", children: "Assign entire friend clusters to the same variant." },
              { title: "Geo-based randomization.", children: "Assign entire cities to variants." },
              { title: "Time-based (switchback).", children: "Alternate treatment by time period." },
            ]} />
            <p>For social platforms, cluster or geo randomization is necessary. For independent features (checkout UI), standard user-level randomization is fine.</p>
          </section>
          <section>
            <h3>Feature Flags vs A/B Tests</h3>
            <p>Both control feature delivery, but feature flags focus on operational release management, as detailed in our <Link prefetch={false} href="/system-design/problems/89-feature-flag-system" className="content-internal-link">Feature Flag System</Link>, whereas A/B testing platforms prioritize statistical inference and experiment rigor.</p>
            <ContentTable
              headers={["Feature flag", "A/B test"]}
              rows={[
                { "Feature flag": "Binary (on/off). Used for gradual rollout, kill switches", "A/B test": "Controlled experiment with statistical rigor" },
                { "Feature flag": "No statistical analysis needed. Just monitoring", "A/B test": "Requires control group, sufficient sample size, statistical analysis" },
              ]}
            />
            <p>In practice, the same infrastructure serves both. A feature flag is an experiment with 1 variant + 100% traffic + no metrics. An A/B test is an experiment with 2+ variants + metrics + statistical analysis.</p>
          </section>
        </div>
      ),
    },
  ],
};
