import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";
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

const commonApiErrors = buildApiErrorsForProblem("98-ad-click-prediction");
export const content: ProblemContent = {
  slug: "98-ad-click-prediction",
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
