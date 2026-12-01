import type { ProblemContent } from "@/content/content-types";
import Link from "@/components/link";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Predictions / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "50M" },
  { metric: "Feature lookup latency budget", calculation: "Given", value: "< 2ms" },
  { metric: "Model inference latency budget", calculation: "Given", value: "< 5ms" },
  { metric: "Features per prediction", calculation: "Given", value: "100 to 200" },
  { metric: "Training data / day", calculation: "~10 TB ÷ 86400", value: "~10 TB" },
  { metric: "Model size", calculation: "Given", value: "100 MB to 2 GB" },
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



const kafkaEventDesign = `Topic: ad-impressions
  Partitions: 256 (partition by user_id)
  Retention: 7 days (feature freshness + attribution window)
  Producers: Ad server at serve time (features used + model version logged)
  Consumers: Flink real-time feature updater, training label joiner

Topic: click-events
  Partitions: 256 (partition by user_id)
  Events: click, conversion (with 24h attribution window)
  Consumers: daily Spark retrain pipeline, online weight updater, PSI drift monitor

Topic: prediction-logs
  Sampling: 0.1% of predictions for offline calibration checks
  Payload: {user_id, ad_id, predicted_ctr, model_version, features_hash}

Serve path: feature lookup (Redis < 2ms) → LightGBM inference (< 5ms) → log impression async
  Click feedback loop: click-events → feature store update → next-day model retrain on 10 TB`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "98-ad-click-prediction",
  quickCard: {
    kind: "hld",
    archetype: "A millisecond-budget predict path inside an RTB auction, fed by an async click feedback loop, where calibrated probabilities matter more than raw ranking quality.",
    decisions: [
      { choice: "Two-stage model, LightGBM then DCN on the top 50", why: "LightGBM scores 200 candidates in about 1ms and the slower DCN re-ranks only 50, keeping the pair near 6ms total." },
      { choice: "Precomputed features in a Redis cluster", why: "Parallel `HGETALL` calls on user and ad hashes fit the 2ms budget. Computing 200 features at serving time would not." },
      { choice: "Isotonic regression calibration, monitored by ECE", why: "Predicting 0.05 when the true rate is 0.03 overbids by 67%, so good offline ranking alone still loses money." },
      { choice: "Train with position as a feature, serve with position set to 1", why: "The model absorbs slot bias in training, then predicts click if shown in slot 1. IPW weighting by 1/P(position) is the alternative." },
    ],
    numbers: [
      { label: "predictions per second", value: "50M" },
      { label: "feature lookup latency budget", value: "< 2ms" },
      { label: "model inference latency budget", value: "< 5ms" },
      { label: "online feature store size", value: "~2 TB" },
    ],
    failures: [
      { what: "Model AUC drops after a nightly retrain", fix: "An offline AUC gate and PSI above 0.2 trigger rollback. Champion and challenger stay warm, so the config flip takes under 60 seconds." },
      { what: "Redis feature store fails over or goes down", fix: "Serve population-median defaults, trading accuracy for availability, while a 60s local cache on inference servers rides out the gap." },
      { what: "Calibration drifts after a traffic shift", fix: "ECE above 0.01 triggers recalibration on recent clicks and a temporary bid adjustment while the new traffic source is investigated." },
    ],
    followUps: [
      "Traffic grows 10x and feature store reads become the bottleneck. What do you add?",
      "How do you score a new ad that has no click history?",
      "Two Flink workers update the same user's features at once. How do you avoid the race?",
    ],
  },
  category: "machine-learning",
  difficulty: "hard",
  companies: ["Google", "Meta", "TradeDesk", "ByteDance"],
  relatedConcepts: ["20-stream-processing-basics", "01-back-of-the-envelope-estimation", "18-kafka-architecture-and-guarantees", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "98-ad-click-prediction",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "Feature lookup < 2ms + inference < 5ms = 7ms budget. LightGBM for speed.",
      "arch50": "50M predictions/sec, 100-200 features each. Redis feature store ~2 TB.",
      "arch75": "Calibration (ECE < 0.01), position bias correction, daily retrain on 10 TB data."
    },
    "preamble": {
      "prompt": "Design an ad click prediction system serving 50M CTR predictions/sec with < 7ms total latency (2ms feature lookup + 5ms inference), using 100-200 features per prediction from a 2 TB online feature store.",
      "clarifyingQuestions": [
        { "question": "GBDT (LightGBM) or deep model (DCN) for serving?", "why": "LightGBM < 1ms inference; DCN ~5ms but learns feature crosses. Two-stage common." },
        { "question": "Feature store: precomputed or computed at serving time?", "why": "50M predictions/sec x 200 features = 10B feature lookups/sec; must be precomputed in Redis." },
        { "question": "Model retraining frequency: daily batch or online learning?", "why": "10 TB training data/day; daily retrain captures trends; online learning for hour-level adaptation." },
        { "question": "Calibration required for bid optimization?", "why": "Uncalibrated CTR → overbid/underbid; ECE < 0.01 required for RTB integration." }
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
        "Standard reliability target 99.9% to 99.99% unless problem implies higher (payments, booking)",
        "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
      ]
    },
    "probes": [
      { "question": "How would you design Feature engineering at serving time?", "answer": "Invariant: training and serving use identical feature values. 100-200 features per prediction precomputed in Redis feature store (2 TB). Serving: batch-fetch features for (user_id, ad_id, context) in < 2ms. Real-time features (time_of_day, device) computed inline. Feature definitions versioned in registry. Alternative (compute all at serving) exceeds 7ms budget at 50M predictions/sec.", "level": "senior" },
      { "question": "How would you design model serving latency?", "answer": "Invariant: prediction completes within RTB auction deadline. LightGBM: < 1ms for 200 features. Two-stage: LightGBM scores all candidates (fast), DCN re-ranks top 50 (< 5ms). Model loaded in memory on GPU/CPU inference servers. 50M predictions/sec = ~500 servers at 100K each. Batch predictions (32 per call) for GPU efficiency.", "level": "senior" },
      { "question": "How would you design click-through rate prediction?", "answer": "Invariant: predicted CTR is calibrated probability. LightGBM trained on 10 TB daily click data. Features: user history, ad creative, page context, device. Calibrate with isotonic regression (ECE < 0.01). Position bias correction: train with position feature, serve without. AUC monitoring; alert on drop > 0.01.", "level": "senior" },
      { "question": "How would you design bid optimization?", "answer": "Invariant: bid maximizes expected value. bid = predicted_CTR x conversion_value x target_ROAS. Calibrated CTR is critical because predicting 0.05 vs an actual 0.03 leads to a 67% overbid. Budget pacing integration. Explore/exploit: 5% traffic to new model version for A/B test.", "level": "staff" },
      { "question": "How would you design feedback loop?", "answer": "Invariant: model reflects clicks from last 24 hours. Click events → Kafka → feature store update + training pipeline. Daily batch retrain on 10 TB data. Online learning: hourly weight update for trending features. Feedback delay: clicks appear in model within 24h (batch) or 1h (online). Monitor prediction drift via PSI (Population Stability Index).", "level": "staff" },
      { "question": "What is the first thing that breaks as traffic grows 10x?", "answer": "Feature store read latency: 50M predictions/sec x 200 features equals 10B Redis reads/sec at 10x scale. Mitigation: local feature cache (60s TTL) on inference servers, batch feature fetching via MGET, and feature compression. Alert on feature lookup p99 > 2ms.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1: Logistic regression", "description": "Simple logistic model, batch features from PostgreSQL. Daily retrain.", "components": ["Logistic regression", "PostgreSQL features", "Daily batch training"], "trigger": "AUC plateaus; need feature interactions" },
      { "phase": "Phase 2: GBDT and feature store", "description": "LightGBM, Redis feature store, 50M predictions/sec. Calibrated CTR.", "components": ["LightGBM serving", "Redis feature store (2 TB)", "Calibration pipeline", "Kafka click feedback"], "trigger": "Feature lookup exceeds 2ms or model staleness > 24h" },
      { "phase": "Phase 3: Two-stage ranking", "description": "LightGBM recall + DCN precision. Online learning. Position bias correction.", "components": ["Two-stage model serving", "Online learning pipeline", "Position bias correction", "A/B testing framework"], "trigger": "0.1% CTR improvement worth millions in revenue" }
    ],
    "operational": {
      "slos": [
        { "metric": "Prediction latency p99", "target": "< 7ms (2ms features + 5ms inference)", "rationale": "50M predictions/sec within RTB auction budget" },
        { "metric": "Calibration error (ECE)", "target": "< 0.01", "rationale": "Bid optimization requires accurate probability estimates" },
        { "metric": "Model freshness", "target": "< 24 hours", "rationale": "Daily retrain on 10 TB click data" },
        { "metric": "Feature store availability", "target": "99.99%", "rationale": "Missing features → default values → degraded predictions" }
      ],
      "incidents": [
        { "scenario": "Model AUC drops after retrain", "detection": "Offline AUC evaluation fails threshold; online CTR prediction drift (PSI > 0.2)", "mitigation": "Auto-rollback to previous model version; investigate training data quality; shadow mode for new models" },
        { "scenario": "Feature store outage", "detection": "Redis cluster failover; feature lookup errors spike", "mitigation": "Serve with default feature values (degraded mode); local cache on inference servers survives 60s; alert but don't halt predictions" },
        { "scenario": "Calibration drift after traffic shift", "detection": "ECE exceeds 0.01; predicted CTR systematically over/under actual", "mitigation": "Recalibrate with recent click data; investigate new traffic source; temporary bid adjustment factor" }
      ],
      "costDrivers": ["Redis feature store cluster (2 TB in-memory)", "Inference server fleet (500+ servers at 50M pred/sec)", "Daily training compute (10 TB data)", "Kafka click event pipeline"],
      "multiRegion": "Feature store replicated per region. Model served from regional inference fleet. Training centralized; model artifacts pushed to all regions. Click feedback aggregated globally for training."
    }
  },
  title: "Design an Ad Click Prediction System",
  order: 98,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer for the latency budget inside the RTB auction (typically under 10ms total) and the prediction QPS at peak. Clarify whether calibrated probabilities are required for bid optimization and whether you own the feature store or consume an existing one.</p>
          <ul>
            <li>Predict probability a user will click an ad (CTR prediction) in &lt; 10ms</li>
            <li>Feature engineering from user profile, ad creative, context (page, time, device)</li>
            <li>Model training pipeline: daily retraining on latest click data</li>
            <li>Online learning: model adapts to recent patterns within hours</li>
            <li>A/B testing: compare model versions on live traffic</li>
            <li>Feature store: consistent features between training and serving</li>
            <li>Calibration: predicted probabilities must match actual click rates</li>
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
          <p>Your interviewer will stress-test the latency budget split (~2ms feature lookup, ~5ms inference, ~3ms overhead) and whether miscalibrated probabilities cause overbidding. They will also probe training-serving skew and how click feedback closes the loop within 24 hours.</p>
          <ul>
            <li><strong>Ultra-Low Latency</strong>: &lt; 10ms p99 for prediction</li>
            <li><strong>High Throughput</strong>: 1M+ predictions/sec</li>
            <li><strong>Freshness</strong>: Model reflects behavior from last 24h</li>
            <li><strong>Accuracy</strong>: 0.1% CTR improvement = millions in revenue</li>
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
          <p>At 50M+ predictions/sec, Redis feature-store memory and inference fleet size dominate. Daily training on 10 TB of click logs justifies the offline/online split: never block the auction path on a Spark job.</p>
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
          <p>Draw two paths on the whiteboard: synchronous predict and async feedback. The auction path must complete in under 7ms (spanning feature store lookup, LightGBM inference, and probability calibration) because the exchange will not wait for a batch Spark job.</p>
          <p>Everything else is eventually consistent: impressions and clicks flow to Kafka, Flink updates real-time features, and a daily batch retrains on 10 TB of click logs. Model deploy follows canary with automatic rollback on AUC or ECE regression.</p>
          <p>At 50M predictions/sec, the feature store is the bottleneck before GPU inference; use batch MGET per user and ad, alongside local caching on inference servers to absorb hot-key traffic.</p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Ask whether you need calibrated probabilities for bidding: if yes, plan for isotonic regression and ECE monitoring from the start, not as an afterthought.</p>
          </div>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Key Design Decisions & Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>Staff-level depth here is calibration and position bias, because models that rank well offline but overbid in production fail silently. Walk model choice, then calibration, then bias correction in that order.</p>
          <section>
            <h3>Model Choice: Fast Trees vs Deep Architectures</h3>
            <p>Model selection establishes the hard latency ceiling. Comparing LightGBM and Deep &amp; Cross Networks demonstrates why a two-stage funnel is standard practice at auction scale.</p>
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
            <h3>Probability Calibration for Bidding</h3>
            <p>Calibration is a critical evaluation topic: a model that ranks candidates accurately offline but overestimates CTR by even 67% will systematically overbid and exhaust advertiser budgets.</p>
            <CodeBlock language="text" code={`Why: If model says P(click)=0.05 but actual CTR is 0.03 -> overbid by 67%

How: Isotonic regression or Platt scaling maps raw scores to calibrated probabilities

Monitoring: Expected calibration error (ECE) < 0.01
  Bucket predictions into deciles -> compare predicted vs actual CTR`} />
          </section>
          <section>
            <h3>Position Bias Correction</h3>
            <p>Position bias is a pervasive confounding variable in click logs: ads displayed in slot 1 receive clicks regardless of relevance, so training and serving pipelines must decouple position signals.</p>
            <CodeBlock language="text" code={`Problem: Ads in position 1 get clicked more regardless of relevance

Solution: Train on "position-aware" features, but serve WITHOUT position
  Training: include position as feature -> model learns position bias
  Serving: set position=1 for all -> model predicts "click if shown in position 1"

Alternative: IPW (Inverse Propensity Weighting)
  Weight each sample by 1/P(position), reducing position bias`} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>Kafka closes the feedback loop between serving and learning: impression events record model predictions, while click events provide attribution labels over a 24-hour window.</p>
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
          <p>Walk the predict endpoint as sitting inside the RTB auction: batch multiple ad candidates in one call to amortize feature lookup, and keep click feedback fully async so it never blocks the response.</p>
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
            <CodeBlock language="text" code={`Topic: ad-impressions (partition by user_id, RF=3)
  { "user_id": "u_abc", "ad_id": "ad_001", "position": 2, "p_click": 0.032, "model_version": "v42" }

Topic: click-events (partition by user_id, RF=3)
  { "user_id": "u_abc", "ad_id": "ad_001", "click_timestamp": "..." }

Flink joins impressions + click-events → training labels with 24h attribution window`} />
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

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Separate online inference (p(click) in &lt;10ms) from… (5 min)</li>
                  <li>feature store for consistent online/offline features (6 min)</li>
                  <li>logistic regression or GBDT as baseline before jumping… (5 min)</li>
                  <li>exploration vs exploitation (multi-armed bandit) for… (5 min)</li>
                  <li>model versioning and shadow deployment before… (4 min)</li>
                </ul>
              </li>
              <li>Separate online inference (p(click) in &lt;10ms) from offline training (batch on historical logs).</li>
              <li>Explain feature store for consistent online/offline features, because training-serving skew degrades model quality.</li>
              <li>Cover logistic regression or GBDT as baseline before jumping to deep learning, demonstrating pragmatic engineering choices.</li>
              <li>Discuss exploration vs exploitation (multi-armed bandit) for new ads without click history.</li>
              <li>Mention model versioning and shadow deployment before promoting a new model to production traffic.</li>
              <li>Scope boundary: CTR prediction and calibration for bid input is in scope, whereas full RTB auction mechanics are handled separately in <Link prefetch={false} href="/system-design/problems/90-realtime-bidding-system" className="content-internal-link">Real-Time Bidding System</Link>.</li>
              <li>Common pitfall: training on click labels without correcting for position bias, where top slots receive clicks regardless of relevance.</li>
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
