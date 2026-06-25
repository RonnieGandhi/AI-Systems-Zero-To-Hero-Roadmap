import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Feature definitions", calculation: "Given", value: "10,000" },
  { metric: "Entities (users, items, etc.)", calculation: "Given", value: "1B" },
  { metric: "Features per entity", calculation: "Given", value: "50-200" },
  { metric: "Online feature retrievals / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "1M" },
  { metric: "Online store size", calculation: "Given", value: "2 TB (fits in Redis cluster)" },
  { metric: "Offline store size", calculation: "Given", value: "~100 TB (S3/Parquet)" },
  { metric: "Batch ingestion (daily)", calculation: "Given", value: "2 TB" },
  { metric: "Streaming ingestion", calculation: "Given", value: "100K events/sec → feature updates" },
];

const trainingServingSkew = `What it is: Features computed differently in training vs serving ? model performs worse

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
  ? Cheap
  ✗ Stale: feature value may be 24 hours old

Streaming (Flink, near real-time):
  user_clicks_last_5min, user_cart_total: updated every event
  ✓ Fresh (seconds latency)
  ? More infrastructure, higher cost

On-demand (at inference time):
  "Does this user follow the seller of this product?"
  ? Always fresh
  ✗ Adds latency to inference pipeline

Prioritization:
  Historical purchase categories ? weekly batch
  Average order value last 30 days ? daily batch
  Recent search queries ? 5-minute streaming
  Current cart contents ? on-demand (< 100ms)`;

const onlineStore = `Redis (most common choice):
  ✓ Sub-millisecond latency (memory-only, < 0.5ms p99)
  ✓ Flexible data types (Hash, String, List)
  ✓ TTL natively (features expire automatically)
  ✗ Memory-only: 10M users × 50 features × 50B = 25 GB RAM
  Best for: < 100M active users

DynamoDB (AWS managed):
  ? Auto-scaling, zero ops overhead
  ? Latency: 5-10ms without DAX
  Best for: AWS ecosystem, medium scale

Aerospike (Uber, Criteo, Twitter):
  ? NVMe SSD-optimized, < 1ms latency
  ✓ 10-100× cheaper than Redis for same data volume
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
   ? cache only critical features locally`;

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
KS test between training and serving distributions ? alert on significant shift`;



const kafkaEventDesign = `Topic: ml_feature_store-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "ml_feature_store-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: ml_feature_store-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design an ML Feature Store: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "99-ml-feature-store",
  category: "machine-learning",
  difficulty: "hard",
  companies: ["Uber","Feast","Tecton","Airbnb","Google"],
  relatedConcepts: ["12-caching-patterns-and-invalidation","06-sql-vs-nosql","18-kafka-architecture-and-guarantees","20-stream-processing-basics"],
  seniorDepth: {
  "slug": "99-ml-feature-store",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch75": "Staff level: multi-region, cost at scale, migration path, and production metrics."
  },
  "preamble": {
    "prompt": "Design ML Feature Store.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Online vs offline store, Feature freshness, Point-in-time correctness?",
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
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design Online vs offline store?",
      "answer": "Online vs offline store: When designing online vs offline store in ml feature store, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare online vs offline store to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design feature freshness?",
      "answer": "feature freshness: When designing feature freshness in ml feature store, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare feature freshness to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design point-in-time correctness?",
      "answer": "point-in-time correctness: When designing point-in-time correctness in ml feature store, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare point-in-time correctness to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design feature serving latency?",
      "answer": "feature serving latency: When designing feature serving latency in ml feature store, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare feature serving latency to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    },
    {
      "question": "How do you roll out a schema or API change without downtime?",
      "answer": "Expand → dual-write/dual-read → backfill → contract. For ml feature store: version APIs (v1/v2 parallel), feature-flag new paths, maintain backward compatibility for in-flight clients. Database: add nullable column first, backfill async, then enforce NOT NULL in phase 2. Rollback plan: flip flag off within 5 minutes.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core ml feature store flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design an ML Feature Store",
  order: 99,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Ultra-Low Latency (Online)</strong>: &lt; 5ms p99 for feature retrieval during inference</li>
          <li><strong>High Throughput (Online)</strong>: 1M+ feature lookups/sec</li>
          <li><strong>Training Correctness</strong>: Point-in-time joins must be exact (no future data leakage)</li>
          <li><strong>Freshness</strong>: Online features reflect latest state (&lt; 1 minute for streaming)</li>
          <li><strong>Consistency</strong>: Online and offline features must compute identically (no training-serving skew)</li>
          <li><strong>Scalability</strong>: 10K+ feature definitions, 1B+ entity rows</li>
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
            <h3>Training-Serving Skew: The #1 Problem</h3>
            <CodeBlock language="text" code={trainingServingSkew} />
          </section>

          <section>
            <h3>Point-in-Time Correctness</h3>
            <CodeBlock language="text" code={pointInTimeCorrectness} />
          </section>

          <section>
            <h3>Feature Freshness: Batch vs Streaming vs On-Demand</h3>
            <CodeBlock language="text" code={freshness} />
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
            <p><strong>DON'T need:</strong> &lt; 10 features, 1 model, 1 team → inline feature computation is fine. Batch-only ML → just use SQL views.</p>
            <p><strong>DO need:</strong> Real-time serving (&lt; 10ms), multiple teams sharing features, training-serving skew issues, point-in-time correctness matters, streaming features.</p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Explain offline store (batch training on historical snapshots) vs online store (low-latency serving) duality.</li>
              <li>Cover point-in-time correct joins — features must reflect state at prediction time, not latest value.</li>
              <li>Discuss feature versioning and lineage for reproducible training runs.</li>
              <li>Mention materialization pipeline: batch compute → push to online KV store for serving.</li>
              <li>Cover training-serving skew detection as a first-class monitoring concern.</li>
              <li>Common pitfall: online serving reads latest feature value while training used historical snapshot — silent model degradation.</li>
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
