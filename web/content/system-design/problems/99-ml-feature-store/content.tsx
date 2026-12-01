import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Feature definitions", calculation: "Given", value: "10,000" },
  { metric: "Entities (users, items, etc.)", calculation: "Given", value: "1B" },
  { metric: "Features per entity", calculation: "Given", value: "50 to 200" },
  { metric: "Online feature retrievals / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "1M" },
  { metric: "Online store size", calculation: "Given", value: "2 TB (fits in Redis cluster)" },
  { metric: "Offline store size", calculation: "Given", value: "~100 TB (S3/Parquet)" },
  { metric: "Batch ingestion (daily)", calculation: "Given", value: "2 TB" },
  { metric: "Streaming ingestion", calculation: "Given", value: "100K events/sec → feature updates" },
];

const trainingServingSkew = `What it is: Features computed differently in training vs serving leads to degraded model performance.

Example:
  Training: avg_purchase computed with pandas (Python float64)
  Serving: avg_purchase computed in Java (Java double, different rounding)
  Result: 0.1% difference → model accuracy degrades

Prevention:
  1. Single transformation definition: same code for batch AND streaming
  2. Validation job: compute features both ways, compare → alert on divergence
  3. Feature logging: log online features at serving time → use THESE for training`;

const pointInTimeCorrectness = `Wrong approach:
  Join training data (March 1 prediction) with current features (March 14)
  → Model sees "future" information → fails in production

Correct approach:
  For training example at time T:
    feature_value = latest(feature WHERE timestamp <= T)

Implementation:
  1. Store features as (entity_id, timestamp, value) triples
  2. Training join: AS OF JOIN on timestamp
  3. Delta Lake / Apache Iceberg support time-travel queries natively`;

const freshness = `Batch (Spark, daily/hourly):
  user_age_bucket, user_avg_purchase_value_30d: recomputed daily
  ✓ Cheap
  ✗ Stale: feature value may be 24 hours old

Streaming (Flink, near real-time):
  user_clicks_last_5min, user_cart_total: updated every event
  ✓ Fresh (seconds latency)
  ✗ More infrastructure, higher cost

On-demand (at inference time):
  "Does this user follow the seller of this product?"
  ✓ Always fresh
  ✗ Adds latency to inference pipeline

Prioritization:
  Historical purchase categories: weekly batch
  Average order value last 30 days: daily batch
  Recent search queries: 5-minute streaming
  Current cart contents: on-demand (< 100ms)`;

const onlineStore = `Redis (most common choice):
  ✓ Sub-millisecond latency (memory-only, < 0.5ms p99)
  ✓ Flexible data types (Hash, String, List)
  ✓ TTL natively (features expire automatically)
  ✗ Memory-only: 10M users x 50 features x 50B = 25 GB RAM
  Best for: < 100M active users

DynamoDB (AWS managed):
  ✓ Auto-scaling, zero ops overhead
  ✗ Latency: 5-10ms without DAX
  Best for: AWS ecosystem, medium scale

Aerospike (Uber, Criteo, Twitter):
  ✓ NVMe SSD-optimized, < 1ms latency
  ✓ 10-100x cheaper than Redis for same data volume
  ✗ More complex to operate
  Best for: 1B+ entities where RAM is too expensive`;

const featuresApi = `# Feature definition
POST /api/features
{
  "name": "user_avg_purchase_30d",
  "entity": "user", "value_type": "FLOAT",
  "description": "Average purchase amount in last 30 days",
  "source": "transactions_table",
  "freshness_sla": "1h"
}

# Online serving
GET /api/features/online?entity=user&entity_id=123,456&features=avg_purchase_30d,click_rate_7d

# Training data generation (batch)
POST /api/features/historical
{
  "entity": "user",
  "entity_ids_with_timestamps": [
    {"entity_id": "123", "timestamp": "2026-03-01T10:00:00Z"}
  ],
  "features": ["avg_purchase_30d", "click_rate_7d"]
}`;

const pgSchema = `CREATE TABLE features (
    feature_id    UUID PRIMARY KEY,
    name          TEXT UNIQUE NOT NULL,
    entity_type   TEXT NOT NULL,
    value_type    TEXT NOT NULL,
    description   TEXT,
    transformation_code TEXT,
    freshness_sla INTERVAL,
    owner_team    TEXT,
    deprecated    BOOLEAN DEFAULT FALSE
);`;

const onlineFailure = `Redis cluster failure → feature retrieval fails → inference fails

Mitigations:
1. Redis Cluster with replicas (6-node: 3 masters + 3 replicas)
2. Local feature cache on inference servers (LRU, 5-min TTL)
3. Default values: if Redis unavailable, use population median for each feature
   (degrades accuracy, preserves availability)
4. Feature importance: top 10 features provide 80% of model accuracy
   → cache only critical features locally`;

const skewDeepDive = `Common causes of training-serving skew:

1. Different code paths:
   Training: SQL in Spark
   Serving: Python application code with different time window
   Fix: Feature Store shares ONE feature definition

2. Timestamp handling:
   Training: uses order creation time
   Serving: uses current time
   Fix: point-in-time joins (as-of join on timestamp)

3. Missing value handling:
   Training: NaN → fill with 0
   Serving: missing key → return None (not 0)
   Fix: feature store enforces consistent default values

4. Type mismatches:
   Training: integer feature [1, 2, 3]
   Serving: string feature ["1", "2", "3"]
   Fix: feature store enforces schema with type validation

Monitoring: Log feature values at serving time → compare distribution to training
KS test between training and serving distributions → alert on significant shift`;



const kafkaEventDesign = `Topic: feature-ingestion-stream
  Partitions: 128 (partition by entity_id: user_id / item_id)
  Retention: 24h (streaming materialization buffer)
  Producers: Flink/Spark Streaming jobs, Kafka Connect from warehouses
  Consumers: Online store materializer (Redis/DynamoDB HSET updates)

Topic: feature-definition-changes
  Partitions: 8 (low volume registry updates)
  Events: feature_registered, schema_version_bumped, pipeline_deployed
  Consumers: serving nodes cache invalidation, training job version pins

Topic: batch-feature-snapshots
  Daily partition by feature_group + date (S3 sink via Kafka Connect)
  Consumers: offline store (Parquet), point-in-time join for training

Online serve: GET /features/{entity} → Redis lookup only (< 5ms)
  Streaming path: source event → Flink transform → feature-ingestion-stream → Redis`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "99-ml-feature-store",
  quickCard: {
    kind: "hld",
    archetype: "A dual-store platform where one registry definition feeds a Redis online path and an S3 offline path, and as-of joins keep training data free of future leakage.",
    decisions: [
      { choice: "One transformation definition for batch and streaming", why: "Sharing code removes skew like pandas float64 versus Java double rounding, which alone can degrade model accuracy." },
      { choice: "Timestamped triples with an AS OF JOIN for training", why: "A label at time T takes the latest value at or before T, never the current one. Delta Lake or Iceberg supply time travel." },
      { choice: "Freshness tier assigned per feature", why: "Spark daily for 30-day averages, Flink for 5-minute counters, on-demand for cart contents. Streaming costs more infrastructure." },
      { choice: "Log online features at serving time and train on them", why: "Training on the exact served values removes skew. A KS test between serving and training distributions flags drift." },
    ],
    numbers: [
      { label: "online feature retrievals per second", value: "1M" },
      { label: "online retrieval latency target", value: "< 5ms" },
      { label: "online store size in Redis", value: "2 TB" },
      { label: "offline store size in S3 and Parquet", value: "~100 TB" },
    ],
    failures: [
      { what: "Offline AUC is 0.85 but online AUC is 0.75", fix: "Halt the model deploy, compare feature distributions with PSI, fix the materialization bug, then retrain on the corrected features." },
      { what: "Redis failure takes feature retrieval and inference down", fix: "Replicas with failover, a local cache of the top 10 features on inference servers, and population-median defaults for the rest." },
      { what: "Daily materialization job fails and batch features go stale", fix: "Alert feature owners, serve stale values with an age indicator, and trigger the job manually. Per-feature freshness SLAs flag the breach." },
    ],
    followUps: [
      "How do you roll out a changed feature definition without breaking models that still use the old one?",
      "Entities grow 10x and Redis memory runs out. What do you expire, tier or drop?",
      "When would you tell a team they do not need a feature store at all?",
    ],
  },
  category: "machine-learning",
  difficulty: "hard",
  companies: ["Uber", "Feast", "Tecton", "Airbnb", "Google"],
  relatedConcepts: ["12-caching-patterns-and-invalidation", "06-sql-vs-nosql", "18-kafka-architecture-and-guarantees", "20-stream-processing-basics"],
  seniorDepth: {
    "slug": "99-ml-feature-store",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "Online store (Redis, < 5ms) + offline store (S3/Parquet). Same feature definitions.",
      "arch50": "1M retrievals/sec, 2 TB online, 100 TB offline. 10K feature definitions.",
      "arch75": "Point-in-time correctness, streaming ingestion (100K events/sec), feature freshness SLAs."
    },
    "preamble": {
      "prompt": "Design an ML feature store serving 1M online feature retrievals/sec from a 2 TB Redis cluster, with 100 TB offline training data in S3 and point-in-time correct joins for 10K feature definitions.",
      "clarifyingQuestions": [
        { "question": "Online store latency budget: 1ms or 5ms?", "why": "1M retrievals/sec; 5ms budget allows batch fetch of 50 to 200 features per entity." },
        { "question": "Point-in-time correctness required for training?", "why": "Without it, training uses future data → inflated offline metrics, poor online performance." },
        { "question": "Batch features (daily aggregates) or streaming (real-time)?", "why": "100K streaming events/sec for real-time; 2 TB/day batch for historical aggregates." },
        { "question": "Feature sharing across teams: governance model?", "why": "10K definitions across teams needs registry, versioning, and access control." }
      ],
      "inScope": [
        "Online vs offline store",
        "Feature freshness",
        "Point-in-time correctness",
        "Feature serving latency",
        "Capacity estimation with shown math"
      ],
      "outOfScope": [
        "GPU cluster training and hyperparameter tuning",
        "Content moderation of recommended items",
        "Ad auction / sponsored placement ranking"
      ],
      "assumptions": [
        "Clarify scale (DAU, QPS, data volume) for ml feature store in the first 5 minutes",
        "Standard reliability target 99.9% to 99.99% unless problem implies higher (payments, booking)",
        "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
      ]
    },
    "probes": [
      { "question": "How would you design Online vs offline store?", "answer": "Invariant: training and serving read identical feature values. Online: Redis cluster (2 TB, < 5ms p99) for 1M retrievals/sec. Offline: S3/Parquet (100 TB) for batch training. Same feature definitions in registry; materialization jobs sync offline → online. Key: entity_id + feature_name → value. Alternative (single store) can't serve both 1M/sec reads and 100 TB batch scans.", "level": "senior" },
      { "question": "How would you design feature freshness?", "answer": "Invariant: online features reflect reality within SLA. Streaming features: Kafka → Flink → Redis (lag < 1 min). Batch features: daily Spark job → S3 → materialize to Redis (lag < 24h). Per-feature freshness SLA in registry. Alert when feature age exceeds SLA. 100K streaming events/sec update real-time features.", "level": "senior" },
      { "question": "How would you design point-in-time correctness?", "answer": "Invariant: training data has no future leakage. Offline store stores feature values with timestamps. Training join: for each label at time T, fetch feature value at T (not T+1). Implemented via ASOF JOIN in Spark or dedicated point-in-time join engine. Wrong join inflates offline AUC by 5-10% but model fails online.", "level": "senior" },
      { "question": "How would you design feature serving latency?", "answer": "Invariant: feature retrieval doesn't bottleneck inference. Batch fetch: MGET 50 to 200 features per entity in single Redis call < 5ms. 1M retrievals/sec across Redis cluster. Feature server SDK with local cache (30s TTL). Precompute aggregate features (user_7d_click_count) vs on-demand (current_page_category).", "level": "staff" },
      { "question": "What is the first thing that breaks as traffic grows 10x?", "answer": "Online store memory: 2 TB Redis becomes 20 TB at 10x entities. Fix: feature TTL (expire unused features), tiered storage (hot features in Redis, warm in ScyllaDB), feature selection (serve only top 50 features per model). Alert on Redis memory > 80%.", "level": "senior" },
      { "question": "How do you roll out a schema or API change without downtime?", "answer": "Feature registry versioning: add feature_v2 alongside feature_v1. Dual-materialize both versions. Models migrate to v2 individually. Deprecate v1 after all consumers migrated. Backfill offline store with v2 values. Rollback: point models back to v1 feature names.", "level": "staff" }
    ],
    "evolution": [
      { "phase": "Phase 1: Shared Redis cache", "description": "Teams store features in shared Redis. No registry, no point-in-time joins. Ad-hoc feature definitions.", "components": ["Shared Redis", "Manual feature writes", "Per-team conventions"], "trigger": "Training/serving skew causes model performance regression" },
      { "phase": "Phase 2: Feature store platform", "description": "Feature registry, online/offline stores, materialization pipelines. 10K definitions, 1M retrievals/sec.", "components": ["Feature registry", "Redis online store (2 TB)", "S3 offline store (100 TB)", "Materialization pipelines"], "trigger": "Point-in-time correctness bugs or feature freshness SLA breaches" },
      { "phase": "Phase 3: Enterprise feature platform", "description": "Streaming features (100K events/sec), point-in-time join engine, governance, feature monitoring.", "components": ["Flink streaming ingestion", "Point-in-time join engine", "Feature monitoring (PSI, drift)", "Access control + lineage"], "trigger": "Cross-team feature conflicts or regulatory audit of feature lineage" }
    ],
    "operational": {
      "slos": [
        { "metric": "Online feature retrieval p99", "target": "< 5ms", "rationale": "1M retrievals/sec; part of model inference budget" },
        { "metric": "Feature freshness (streaming)", "target": "< 1 minute lag", "rationale": "100K events/sec must reflect in online store quickly" },
        { "metric": "Training/serving skew", "target": "0% feature value mismatch", "rationale": "Same definitions, same materialization logic for online and offline" },
        { "metric": "Materialization job success", "target": "100% daily batch completion", "rationale": "Stale batch features degrade model accuracy" }
      ],
      "incidents": [
        { "scenario": "Training/serving skew detected", "detection": "Offline AUC 0.85 but online AUC 0.75; feature value comparison fails", "mitigation": "Halt model deployment; compare feature distributions (PSI); fix materialization bug; retrain with corrected features" },
        { "scenario": "Redis online store failover", "detection": "Feature retrieval errors; Redis cluster node failure", "mitigation": "Serve from replica; local SDK cache survives 30s; materialize critical features from offline store as emergency fallback" },
        { "scenario": "Materialization pipeline fails", "detection": "Daily batch job failure; feature freshness exceeds 24h SLA", "mitigation": "Alert feature owners; serve stale features with age indicator; manual trigger of materialization job" }
      ],
      "costDrivers": ["Redis cluster memory (2 TB online store)", "S3 storage (100 TB offline)", "Flink streaming compute (100K events/sec)", "Daily Spark materialization jobs (2 TB/day)"],
      "multiRegion": "Online store replicated per region for low-latency serving. Offline store centralized (S3 cross-region replication). Feature registry global. Materialization runs per region for regional features."
    }
  },
  title: "Design an ML Feature Store",
  order: 99,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer whether teams share features across models and whether point-in-time correctness is required for training joins. A feature store is the contract between data scientists and production: clarify online vs offline serving paths before listing registry capabilities.</p>
          <ul>
            <li><strong>Register feature definitions</strong> (name, type, entity, description, owner, SLA)</li>
            <li><strong>Ingest features</strong> from batch (Spark/Hive) and streaming (Flink/Kafka) sources</li>
            <li><strong>Serve features</strong> at low latency for online inference (&lt; 5ms p99)</li>
            <li><strong>Serve features in batch</strong> for model training (point-in-time correct joins)</li>
            <li><strong>Feature versioning</strong>: track schema changes, backward compatibility</li>
            <li><strong>Feature sharing</strong>: discover and reuse features across teams</li>
            <li><strong>Point-in-time correctness</strong>: no data leakage</li>
            <li><strong>Feature monitoring</strong>: drift detection, freshness alerts</li>
            <li><strong>Feature lineage</strong>: trace from raw data source → transformation → feature</li>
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
          <p>Your interviewer will stress-test the tension between online latency (&lt;5ms p99) and offline correctness, where point-in-time joins prevent data leakage while identical transformation logic in batch and stream pipelines prevents training-serving skew. They will also probe freshness SLAs per feature type.</p>
          <ul>
            <li><strong>Ultra-Low Latency (Online)</strong>: &lt; 5ms p99 for feature retrieval during inference</li>
            <li><strong>High Throughput (Online)</strong>: 1M+ feature lookups/sec</li>
            <li><strong>Training Correctness</strong>: Point-in-time joins must be exact (no future data leakage)</li>
            <li><strong>Freshness</strong>: Online features reflect latest state (&lt; 1 minute for streaming)</li>
            <li><strong>Consistency</strong>: Online and offline features must compute identically (no training-serving skew)</li>
            <li><strong>Scalability</strong>: 10K+ feature definitions, 1B+ entity rows</li>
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
          <p>Size the online store for 1M+ lookups/sec and the offline store for point-in-time training joins over billions of rows. Redis memory for hot features and S3/Parquet for historical snapshots are usually separate line items.</p>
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
          <p>Draw the dual-write path: batch materialization from Spark into S3/Parquet for training, and stream materialization from Flink into Redis for online inference. Both paths read from the same feature definitions in the registry, because that shared contract is the core purpose of a feature store.</p>
          <p>The online store serves 1M retrievals/sec at &lt;5ms via MGET on Redis. The offline store holds 100 TB of historical snapshots for point-in-time joins, because training must fetch feature values as they existed at label time rather than the latest value.</p>
          <p>Materialization pipelines sync offline to online on a schedule; streaming features update within minutes via Kafka. Feature monitoring (PSI, drift, freshness alerts) catches skew before it silently degrades model accuracy.</p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Ask whether point-in-time correctness is required, because without it, offline AUC looks great but the model fails in production when training data leaks future signals.</p>
          </div>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>Lead with training-serving skew as the primary production ML failure mode, followed by point-in-time correctness to prevent future data in labels, and materialization pipelines that keep batch and stream logic identical.</p>
          <section>
            <h3>Training-Serving Skew</h3>
            <p>Training-serving skew is the most common production ML bug. Highlight it early because interviewers expect you to know why identical feature logic matters more than store choice.</p>
            <CodeBlock language="text" code={trainingServingSkew} />
          </section>

          <section>
            <h3>Point-in-Time Correctness</h3>
            <p>Point-in-time correctness prevents data leakage, ensuring training labels at time T only join features computed at or before T rather than the latest value.</p>
            <CodeBlock language="text" code={pointInTimeCorrectness} />
          </section>

          <section>
            <h3>Feature Freshness: Batch vs Streaming vs On-Demand</h3>
            <p>Not every feature needs real-time freshness. Walk through batch, streaming, and on-demand compute, explaining how to assign SLAs per feature based on business impact.</p>
            <CodeBlock language="text" code={freshness} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>Kafka connects ingestion to materialization, allowing streaming events to update Redis in near real time while batch snapshots land in S3 for training joins.</p>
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
          <p>Present online retrieval as a batch GET by entity ID, emphasizing MGET for &lt;5ms p99 and local SDK caching. Offline APIs return historical snapshots keyed by event timestamp so training joins stay leakage-safe.</p>
          <section>
            <h3>Feature Management and Retrieval Endpoints</h3>
            <CodeBlock language="http" code={featuresApi} />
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
            <h3>Online Store (Redis)</h3>
            <CodeBlock language="text" code={`HSET user:123
  avg_purchase_30d "45.20"
  click_rate_7d "0.032"
  last_login_hours "2.5"
  _updated_at "2026-03-14T10:05:00Z"
EXPIRE user:123 86400`} />
          </section>
          <section>
            <h3>Offline Store (S3 / Delta Lake / Parquet)</h3>
            <CodeBlock language="text" code={`Path: s3://feature-store/user/avg_purchase_30d/
Partitioned by date: date=2026-03-14/part-00000.parquet
Schema: entity_id, timestamp, value, created_at`} />
          </section>
          <section>
            <h3>Feature Registry (PostgreSQL)</h3>
            <CodeBlock language="sql" code={pgSchema} />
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
          <section>
            <h3>Online Store Failure</h3>
            <CodeBlock language="text" code={onlineFailure} />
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
            <h3>Popular Feature Store Systems</h3>
            <ContentTable headers={["System", "Type", "Key Trait"]} rows={[
              { system: "Feast", type: "Open source", trait: "Most popular OSS, Redis/DynamoDB + S3/BigQuery" },
              { system: "Tecton", type: "SaaS", trait: "Founded by Uber Michelangelo team" },
              { system: "Hopsworks", type: "Open source", trait: "Feature pipeline as first-class citizen" },
              { system: "Vertex AI", type: "GCP managed", trait: "Integrated with Vertex AI" },
              { system: "SageMaker", type: "AWS managed", trait: "Integrated with SageMaker" },
            ]} />
          </section>
          <section>
            <h3>When You Need a Feature Store</h3>
            <p><strong>DON'T need:</strong> When managing fewer than 10 features for a single model and team, inline feature computation is sufficient. For batch-only machine learning, standard SQL views are typically enough.</p>
            <p><strong>DO need:</strong> Real-time serving under 10ms latency, multiple teams sharing features across models, ongoing training-serving skew issues, strict point-in-time correctness, or continuous streaming features.</p>
          </section>

          <section>
            <h3>Feast API Example</h3>
            <CodeBlock language="python" code={`# features.py: define feature view
from feast import Entity, FeatureView, Field, FileSource
from feast.types import Float32

user = Entity(name="user_id", join_keys=["user_id"])

user_stats = FeatureView(
    name="user_purchase_stats",
    entities=[user],
    schema=[Field(name="total_purchases_7d", dtype=Float32)],
    source=FileSource(path="s3://features/user_stats.parquet"),
    ttl=timedelta(days=1),
)

# Training (offline: point-in-time join)
training_df = store.get_historical_features(
    entity_df=labels_df,  # (user_id, event_timestamp, label)
    features=["user_purchase_stats:total_purchases_7d"],
).to_df()

# Serving (online: sub-5ms Redis lookup)
online_features = store.get_online_features(
    features=["user_purchase_stats:total_purchases_7d"],
    entity_rows=[{"user_id": "usr_123"}],
).to_dict()`} />
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>offline store and online store duality (5 min)</li>
                  <li>point-in-time correct joins (6 min)</li>
                  <li>feature versioning and lineage for reproducible training (5 min)</li>
                  <li>materialization pipeline from batch compute to online key-value serving (5 min)</li>
                  <li>training-serving skew detection and monitoring (4 min)</li>
                </ul>
              </li>
              <li>Explain the duality between the offline store for batch training on historical snapshots and the online store for low-latency serving.</li>
              <li>Cover point-in-time correct joins, ensuring features reflect state at prediction time rather than the latest value.</li>
              <li>Discuss feature versioning and lineage for reproducible training runs and governance.</li>
              <li>Mention the materialization pipeline: running batch computations and pushing feature records to an online key-value store for serving.</li>
              <li>Cover training-serving skew detection as a first-class monitoring concern with drift and stability metrics.</li>
              <li>Common pitfall: online serving reads the latest feature value while training used historical snapshots, causing silent model degradation.</li>
              <li>Downstream integration: features produced here feed directly into real-time prediction pipelines such as <Link prefetch={false} href="/system-design/problems/98-ad-click-prediction" className="content-internal-link">Ad Click Prediction</Link> and <Link prefetch={false} href="/system-design/problems/90-realtime-bidding-system" className="content-internal-link">Real-Time Bidding System</Link>.</li>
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
            <h3>Online Store: Redis vs DynamoDB vs Aerospike</h3>
            <CodeBlock language="text" code={onlineStore} />
          </section>

          <section>
            <h3>Training-Serving Skew: The Silent Killer</h3>
            <CodeBlock language="text" code={skewDeepDive} />
          </section>
        </div>
      ),
    },
  ],
};
