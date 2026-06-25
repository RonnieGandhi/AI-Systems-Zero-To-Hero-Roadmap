import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Predictions / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "50M" },
  { metric: "Feature lookup latency budget", calculation: "Given", value: "< 2ms" },
  { metric: "Model inference latency budget", calculation: "Given", value: "< 5ms" },
  { metric: "Features per prediction", calculation: "Given", value: "100–200" },
  { metric: "Training data / day", calculation: "~10 TB ÷ 86400", value: "~10 TB" },
  { metric: "Model size", calculation: "Given", value: "100 MB – 2 GB" },
  { metric: "Feature store (online)", calculation: "Given", value: "~2 TB (Redis cluster)" },
  { metric: "Training data (offline)", calculation: "Given", value: "~100 TB (S3/Parquet)" },
];

const ftRows = [
  { concern: "Model serving failure", solution: "Fall back to simpler model (logistic regression) or last-known-good" },
  { concern: "Feature store unavailable", solution: "Use default features (population medians); reduces accuracy, not availability" },
  { concern: "Stale features", solution: "TTL enforcement; degrade gracefully with confidence reduction" },
  { concern: "Training failure", solution: "Don't deploy; keep serving current model; alert ML team" },
  { concern: "Canary deployment", solution: "New model serves 5% traffic; monitor AUC, calibration -> promote or rollback" },
  { concern: "Redis shard failure", solution: "Redis Cluster auto-failover; missing features for ~1% of users during failover" },
];



const kafkaEventDesign = `Topic: ad_click_prediction-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "ad_click_prediction-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: ad_click_prediction-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design an Ad Click Prediction System: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "98-ad-click-prediction",
  category: "machine-learning",
  difficulty: "hard",
  companies: ["Google","Meta","TradeDesk","ByteDance"],
  relatedConcepts: ["20-stream-processing-basics","01-back-of-the-envelope-estimation","18-kafka-architecture-and-guarantees","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "98-ad-click-prediction",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch75": "Staff level: multi-region, cost at scale, migration path, and production metrics."
  },
  "preamble": {
    "prompt": "Design Ad Click Prediction System.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Feature engineering at serving time, Model serving latency, Click-through rate prediction?",
        "why": "Forces scope negotiation — senior candidates trim before drawing boxes."
      },
      {
        "question": "What scale should we design for — DAU, QPS, data volume?",
        "why": "Drives every capacity decision; shows structured thinking."
      },
      {
        "question": "What are the read vs write patterns on the critical path?",
        "why": "Determines caching, DB choice, and replication topology."
      },
      {
        "question": "What consistency and durability guarantees are required?",
        "why": "Separates strong-consistency paths from eventual ones — a senior differentiator."
      }
    ],
    "inScope": [
      "Feature engineering at serving time",
      "Model serving latency",
      "Click-through rate prediction",
      "Bid optimization",
      "Feedback loop",
      "Online learning"
    ],
    "outOfScope": [
      "GPU cluster training and hyperparameter tuning",
      "Content moderation of recommended items",
      "Ad auction / sponsored placement ranking"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for ad click prediction in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design Feature engineering at serving time?",
      "answer": "Feature engineering at serving time: When designing feature engineering at serving time in ad click prediction, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare feature engineering at serving time to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design model serving latency?",
      "answer": "model serving latency: When designing model serving latency in ad click prediction, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare model serving latency to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design click-through rate prediction?",
      "answer": "click-through rate prediction: GBDT or logistic baseline; calibrate predicted CTR. <10ms inference budget for auction.",
      "level": "senior"
    },
    {
      "question": "How would you design bid optimization?",
      "answer": "bid optimization: When designing bid optimization in ad click prediction, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare bid optimization to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "How would you design feedback loop?",
      "answer": "feedback loop: When designing feedback loop in ad click prediction, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare feedback loop to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core ad click prediction flows. Optimize for shipping speed and correctness over scale.",
      "components": [
        "Single region",
        "Primary DB + Redis cache",
        "Synchronous core path",
        "Basic monitoring"
      ],
      "trigger": "p99 latency exceeds SLO or DB CPU sustained above 70%"
    },
    {
      "phase": "Phase 2: Growth (100K to 10M users)",
      "description": "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      "components": [
        "Read replicas or CQRS",
        "Message queue for async work",
        "CDN / edge caching",
        "Service-level SLOs"
      ],
      "trigger": "Hot keys, fan-out bottlenecks, or ops toil from manual scaling"
    },
    {
      "phase": "Phase 3: Scale (10M+ users)",
      "description": "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      "components": [
        "Database sharding / partitioning",
        "Multi-region replication",
        "Auto-scaling + chaos testing",
        "Dedicated platform/SRE ownership"
      ],
      "trigger": "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Core user-facing availability",
        "target": "99.95%",
        "rationale": "Budget for planned maintenance + unplanned failures without user-visible outage."
      },
      {
        "metric": "p99 latency (critical path)",
        "target": "Problem-specific — state target early and tie to capacity math",
        "rationale": "Interview credibility comes from connecting SLO to architecture choices."
      },
      {
        "metric": "Error rate (5xx)",
        "target": "< 0.1%",
        "rationale": "Distinguishes transient blips from systemic failure requiring rollback."
      },
      {
        "metric": "Data durability",
        "target": "99.999999999% (11 nines) for committed writes",
        "rationale": "Define which operations require fsync/quorum vs async replication."
      }
    ],
    "incidents": [
      {
        "scenario": "Primary database unavailable",
        "detection": "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        "mitigation": "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists"
      },
      {
        "scenario": "Traffic spike (10× normal)",
        "detection": "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        "mitigation": "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations"
      },
      {
        "scenario": "Bad deploy causing elevated errors",
        "detection": "Canary metric regression, error budget burn, deployment correlation",
        "mitigation": "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility"
      }
    ],
    "costDrivers": [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off"
    ],
    "multiRegion": "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly."
  }
} as any,
  title: "Design an Ad Click Prediction System",
  order: 98,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li>Predict probability a user will click an ad (CTR prediction) in &lt; 10ms</li>
          <li>Feature engineering from user profile, ad creative, context (page, time, device)</li>
          <li>Model training pipeline: daily retraining on latest click data</li>
          <li>Online learning: model adapts to recent patterns within hours</li>
          <li>A/B testing: compare model versions on live traffic</li>
          <li>Feature store: consistent features between training and serving</li>
          <li>Calibration: predicted probabilities must match actual click rates</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Ultra-Low Latency</strong>: &lt; 10ms p99 for prediction</li>
          <li><strong>High Throughput</strong>: 1M+ predictions/sec</li>
          <li><strong>Freshness</strong>: Model reflects behavior from last 24h</li>
          <li><strong>Accuracy</strong>: 0.1% CTR improvement = millions in revenue</li>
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
      title: "Key Design Decisions & Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Model Choice</h3>
            <CodeBlock language="text" code={`LightGBM (gradient boosted trees):
  ✅ Fast inference (< 1ms), interpretable, handles sparse features
  ❌ Can't learn complex interactions automatically

Deep & Cross Network (DCN):
  ✅ Automatically learns feature interactions (crossing layers)
  ❌ Slower inference (~5ms), needs GPU for serving

Practice: Two-stage
  Stage 1: LightGBM for candidate scoring (fast, high recall)
  Stage 2: DNN for final ranking (slow but accurate, only top 50 candidates)`} />
          </section>
          <section>
            <h3>Calibration (Critical for Bidding)</h3>
            <CodeBlock language="text" code={`Why: If model says P(click)=0.05 but actual CTR is 0.03 -> overbid by 67%

How: Isotonic regression or Platt scaling maps raw scores to calibrated probabilities

Monitoring: Expected calibration error (ECE) < 0.01
  Bucket predictions into deciles -> compare predicted vs actual CTR`} />
          </section>
          <section>
            <h3>Position Bias Correction</h3>
            <CodeBlock language="text" code={`Problem: Ads in position 1 get clicked more regardless of relevance

Solution: Train on "position-aware" features, but serve WITHOUT position
  Training: include position as feature -> model learns position bias
  Serving: set position=1 for all -> model predicts "click if shown in position 1"

Alternative: IPW (Inverse Propensity Weighting)
  Weight each sample by 1/P(position), reducing position bias`} />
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
            <CodeBlock language="text" code={`# Real-time prediction (called by ad exchange in auction path)
POST /api/predict
{
  "user_id": "u_abc123",
  "ad_candidates": ["ad_001", "ad_002", "ad_003"],
  "context": { "page_url": "...", "device": "mobile", "geo": "US" }
}
-> {
  "predictions": [
    {"ad_id": "ad_001", "p_click": 0.032, "calibrated": true},
    {"ad_id": "ad_002", "p_click": 0.018, "calibrated": true}
  ],
  "latency_ms": 8
}

# Model management
POST /api/models/deploy      -> Deploy new model version (canary)
GET  /api/models/active       -> Current model version + metrics
POST /api/models/rollback     -> Revert to previous model`} />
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
            <h3>Redis (Online Feature Store)</h3>
            <CodeBlock language="text" code={`HSET user:features:{user_id}
  avg_ctr_7d "0.032"
  click_count_30d "145"
  top_category "electronics"
  session_depth "3"
  last_click_hours "2.5"
  _updated_at "2026-03-14T10:05:00Z"
EXPIRE user:features:{user_id} 86400

HSET ad:features:{ad_id}
  historical_ctr "0.025"
  category "travel"
  creative_size "300x250"`} />
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <CodeBlock language="text" code={`Topic: ad-impressions (partitioned by user_id, RF=3)
  { "user_id": "u_abc", "ad_id": "ad_001", "position": 2, "p_click": 0.032, "clicked": false }

Topic: ad-clicks (partitioned by user_id, RF=3)
  { "user_id": "u_abc", "ad_id": "ad_001", "click_timestamp": "..." }

-> Flink joins impressions + clicks -> training labels`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />
          <section>
            <h3>Model Redundancy</h3>
            <CodeBlock language="text" code={`Two models always warm in memory on every serving host:
  Champion (current production model, v47)
  Challenger (candidate model, v48, or last-known-good v46)

Routing: config flag determines active model
  Normal: champion serves 100%
  Canary: champion 95%, challenger 5%
  Rollback: instant config flip -> challenger active, <60 seconds

Both models score EVERY request (dual scoring):
  Active model's score -> used for auction
  Inactive model's score -> logged for offline comparison`} />
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Redis Cluster Architecture</h3>
            <CodeBlock language="text" code={`Scale: 1B users x 2 KB features = 2 TB online feature store

Redis Cluster: 32 primary shards + 32 replicas = 64 nodes
Sharding: CRC16(user_id) % 16384 -> slot -> shard

Read path (per prediction):
  1. Hash user_id -> HGETALL user:features (0.5ms)
  2. Hash ad_id -> HGETALL ad:features (0.5ms)
  3. Context features in-process (0.1ms)
  4. Assemble 200-dim feature vector (0.2ms)
  Total: < 2ms (parallel Redis calls)

Hot-key problem: viral user -> millions of impressions
  Solution: rate-limit feature updates per user
  If user_id seen > 100 times in last minute -> skip update`} />
          </section>
          <section>
            <h3>Race Conditions in Online Feature Updates</h3>
            <CodeBlock language="text" code={`Race 1: Flink writes while prediction reads
  HSET and HGETALL are serialized (Redis single-threaded)
  For multi-field: use MULTI/EXEC for atomic updates

Race 2: Two Flink workers updating same user
  Solution: Partition Kafka by user_id
  All events for same user -> same partition -> same Flink subtask -> single writer`} />
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Separate online inference (p(click) in &lt;10ms) from offline training (batch on historical logs).</li>
              <li>Explain feature store for consistent online/offline features — training-serving skew ruins model quality.</li>
              <li>Cover logistic regression or GBDT as baseline before jumping to deep learning — interviewers want pragmatic choices.</li>
              <li>Discuss exploration vs exploitation (multi-armed bandit) for new ads without click history.</li>
              <li>Mention model versioning and shadow deployment before promoting a new model to production traffic.</li>
              <li>Common pitfall: training on click labels without correcting for position bias — top slots get clicks regardless of relevance.</li>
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
            <h3>LightGBM vs Deep Neural Network</h3>
            <CodeBlock language="text" code={`LightGBM:
  Inference: < 1ms (single CPU core)
  Training: 2 hours on 1B samples
  AUC: 0.785
  Best for: Candidate scoring (fast, high recall)

Deep & Cross Network (DCN-v2):
  Inference: 3-5ms (GPU-accelerated)
  Training: 12 hours on 1B samples (8 GPUs)
  AUC: 0.795 (+1% -> millions in revenue)
  Best for: Final ranking (accurate, only top 50)

Two-stage: LightGBM scores 200 candidates (1ms) -> DCN re-ranks top 50 (5ms) = 6ms total`} />
          </section>
          <section>
            <h3>Negative Downsampling</h3>
            <CodeBlock language="text" code={`Problem: CTR ~1% -> 99% negative samples
  Model sees 99 negatives per positive -> predicts 0 for everything

Solution: Downsample negatives
  Keep ALL positives, keep 1-in-10 negatives (1:10 ratio)
  Calibration correction: p_calibrated = p_model x rate / (p_model x rate + (1-p_model))

Industry standard: 1:10 to 1:20 ratio`} />
          </section>
          <section>
            <h3>Online Learning vs Daily Batch Retraining</h3>
            <CodeBlock language="text" code={`Daily Batch: stable but 24-48h behind
Online Learning: adapts within hours but risk of catastrophic forgetting

Hybrid (recommended):
  Base model: daily batch retrain (stable foundation)
  Delta model: hourly online updates (captures recent trends)
  Final score = 0.7 x base_score + 0.3 x delta_score
  Weekly: merge delta into base -> fresh start for delta

If delta model degrades -> coefficient automatically reduces to 0 -> graceful fallback`} />
          </section>
        </div>
      ),
    },
  ],
};
