import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList, Formula } from "@/content/components";

const capacityRows = [
  { metric: "Feature definitions", calculation: "Given", value: "10,000" },
  { metric: "Entities (users, items, etc.)", calculation: "Given", value: "1B" },
  { metric: "Features per entity", calculation: "Given", value: "50 to 200" },
  { metric: "Online feature retrievals / sec", calculation: "Derived from daily volume ÷ 86400 seconds, times a peak factor. One retrieval reads one entity's feature vector", value: "1M" },
  { metric: "Bytes per entity vector", calculation: "50 to 200 features × 50 B per value = 2.5 KB to 10 KB", value: "2.5 to 10 KB" },
  { metric: "Online read bandwidth (if every retrieval reaches Redis)", calculation: "1M retrievals/sec × 2.5 KB to 10 KB", value: "2.5 to 10 GB/s" },
  { metric: "Active entities held in Redis", calculation: "Redis ceiling from the store comparison. The other entities of the 1B stay offline", value: "~100M" },
  { metric: "Online store size (baseline)", calculation: "100M active entities × 200 features × 50 B = 1 TB of raw values, provisioned at 2x for hash overhead and growth", value: "2 TB (fits in Redis cluster)" },
  { metric: "Online store size (stress case: all 1B entities in RAM)", calculation: "1B entities × 50 features × 50 B = 2.5 TB raw, and 1B × 200 features × 50 B = 10 TB raw, before replicas", value: "2.5 TB to 10 TB raw (too much RAM)" },
  { metric: "Batch ingestion (daily)", calculation: "Given. 2 TB ÷ 86400 seconds is about 23 MB/s if spread evenly", value: "2 TB" },
  { metric: "Streaming ingestion", calculation: "Given. Each event becomes a feature update. Across 128 Kafka partitions that is about 780 events/sec per partition", value: "100K events/sec" },
  { metric: "Streaming rows landed offline / day", calculation: "100K events/sec × 86,400 s = 8.64B rows × 32 B (entity_id, timestamp, value and created_at at 8 B each, before Parquet encoding)", value: "~0.28 TB/day" },
  { metric: "Offline growth / day", calculation: "2 TB batch + 0.28 TB streaming rows", value: "~2.3 TB/day" },
  { metric: "Offline retention (decision)", calculation: "Full history, deleted by whole date partition, oldest first. Longer horizons keep frozen training sets instead of raw history", value: "45 days" },
  { metric: "Offline store size", calculation: "45 days × 2.28 TB/day = 102.6 TB, which is the ~100 TB budget. A full year would be 365 × 2.28 = 832 TB, about 8x more", value: "~100 TB (S3/Parquet)" },
  { metric: "Online key TTL (decision)", calculation: "24 hour batch SLA + 12 hour repair window, renewed on every write", value: "36 h (129,600 s)" },
  { metric: "Online feature TTL, streaming window", calculation: "3 × the 5 minute window of a feature such as user_clicks_last_5min", value: "15 min" },
];



const registerFeatureApi = `POST /api/features HTTP/1.1
Content-Type: application/json

{
  "name": "user_avg_purchase_30d",
  "entity": "user",
  "value_type": "FLOAT",
  "description": "Average purchase amount in last 30 days",
  "source": "transactions_table",
  "freshness_sla": "24h",
  "ttl": "36h"
}`;

const onlineRetrievalApi = `GET /api/features/online?entity=user&entity_id=123,456&features=avg_purchase_30d,click_rate_7d HTTP/1.1`;

const onlineRetrievalResponse = `HTTP/1.1 200 OK
Content-Type: application/json

{
  "entity": "user",
  "results": [
    {
      "entity_id": "123",
      "features": { "avg_purchase_30d": 45.20, "click_rate_7d": 0.032 },
      "updated_at": "2026-03-14T10:05:00Z"
    },
    {
      "entity_id": "456",
      "features": { "avg_purchase_30d": 12.75, "click_rate_7d": 0.008 },
      "updated_at": "2026-03-14T10:04:30Z"
    }
  ]
}`;

const historicalApi = `POST /api/features/historical HTTP/1.1
Content-Type: application/json

{
  "entity": "user",
  "entity_ids_with_timestamps": [
    { "entity_id": "123", "timestamp": "2026-03-01T10:00:00Z" }
  ],
  "features": ["avg_purchase_30d", "click_rate_7d"]
}`;

const sdkSignatures = `// Online path: one call per request, one hash read per entity
getOnlineFeatures(entity: string, entityIds: string[], features: string[]): Promise<FeatureVector[]>;

// Training path: as-of join of each label timestamp against the offline store
getHistoricalFeatures(labels: LabelRow[], features: string[]): Promise<Dataset>;

interface LabelRow {
  entityId: string;
  timestamp: string; // ISO 8601, the moment the prediction was made
  label: number;
}

interface FeatureVector {
  entityId: string;
  values: Record<string, number | string>; // registry default value when the key is missing
  updatedAt: string | null; // drives the age indicator, null when a default was returned
}`;

const pgSchema = `CREATE TABLE features (
    feature_id    UUID PRIMARY KEY,
    name          TEXT UNIQUE NOT NULL,
    entity_type   TEXT NOT NULL,
    value_type    TEXT NOT NULL,
    description   TEXT,
    transformation_code TEXT,
    freshness_sla INTERVAL,
    ttl           INTERVAL NOT NULL,  -- max age of a value, online expiry and as-of join bound
    owner_team    TEXT,
    deprecated    BOOLEAN DEFAULT FALSE
);`;



const kafkaEventDesign = `topics:
  feature-ingestion-stream:
    partitions: 128            # keyed by entity_id (user_id or item_id), about 780 events/sec each at 100K events/sec
    retention: 24h             # streaming materialization buffer
    producers:
      - Flink or Spark Streaming jobs
      - Kafka Connect from warehouses
    consumers:
      - Online store materializer   # Redis HSET and HEXPIRE updates (or DynamoDB item updates)
      - Offline sink                # appends the about 0.28 TB/day of streaming rows to S3 and Parquet

  feature-definition-changes:
    partitions: 8              # low volume registry updates
    events: [feature_registered, schema_version_bumped, pipeline_deployed]
    consumers:
      - Serving nodes            # cache invalidation
      - Training jobs            # version pins

  batch-feature-snapshots:
    partitioning: feature_group and date, one partition per day   # S3 sink via Kafka Connect
    consumers:
      - Offline store (Parquet)
      - Point-in-time join for training`;

export const content: ProblemContent = {
  slug: "99-ml-feature-store",
  quickCard: {
    kind: "hld",
    archetype: "A dual-store platform where one registry definition feeds a Redis online path and an S3 offline path, and as-of joins keep training data free of future leakage.",
    decisions: [
      { choice: "One transformation definition for batch and streaming", why: "Sharing code removes skew like pandas float64 vs Java double rounding, which alone can degrade model accuracy." },
      { choice: "As-of join bounded by a per-feature ttl", why: "A label at T takes the latest value within the ttl, never the current one. 45 days at 2.3 TB/day is the 100 TB offline store." },
      { choice: "Freshness tier assigned per feature", why: "Spark daily for 30-day averages, Flink for 5-minute counters, on-demand for cart contents. Streaming costs more infrastructure." },
      { choice: "Log online features at serving time and train on them", why: "Training on the exact served values removes skew. A KS test between serving and training distributions flags drift." },
    ],
    numbers: [
      { label: "online feature retrievals per second", value: "1M" },
      { label: "online retrieval latency target", value: "< 5ms" },
      { label: "Redis tier for 100M active entities", value: "2 TB" },
      { label: "offline store size in S3 and Parquet", value: "~100 TB" },
    ],
    failures: [
      { what: "Offline AUC is 0.85 but online AUC is 0.75", fix: "Halt the model deploy, compare feature distributions with PSI, fix the materialization bug, then retrain on the corrected features." },
      { what: "Redis failure takes feature retrieval and inference down", fix: "Replicas, a 30s local cache that serves the top 10 features stale for 5 minutes, and population-median defaults for the rest." },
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
    slug: "99-ml-feature-store",
    targetLevel: "staff",
    sheetGuidance: {
      arch25:
        "Show the dual store. A Redis online tier holds about 100M active entities in 2 TB and answers in under 5ms p99, while an S3 and Parquet offline tier keeps about 100 TB of timestamped history. Both are fed from one registry definition so training and serving compute the same values.",
      arch50:
        "Walk the capacity math. A retrieval reads one entity vector of 2.5 to 10 KB, so 1M retrievals per second is 2.5 to 10 GB/s if every call reaches Redis, which is why a 30 second local cache matters. Add the freshness tier per feature (daily Spark, Flink at 100K events per second, on-demand) and the online store sizing against the 1B entity universe.",
      arch75:
        "For staff level, cover as-of joins for point-in-time correctness and how the 45 day offline retention and the per-feature ttl bound them, training on logged serving values to remove skew, versioned feature rollout, and the Redis to Aerospike tiering decision when active entities grow from 100M toward 1B.",
    },
    preamble: {
      prompt:
        "Design an ML feature store that serves 1M online feature retrievals per second at under 5ms p99 from a 2 TB Redis tier, keeps about 100 TB of timestamped history in S3 and Parquet for point-in-time correct training joins, and shares 10K feature definitions across teams so training and serving compute identical values.",
      clarifyingQuestions: [
        {
          question: "Which features must be fresh within seconds, and which can be a day old?",
          why: "Freshness picks the compute tier per feature. Daily Spark is cheap but up to 24 hours stale, Flink at 100K events per second is fresh but costs more infrastructure, and on-demand compute adds latency to inference, so the answer decides how much we pay for streaming.",
        },
        {
          question: "Must training sets be point-in-time correct, or is the latest feature value acceptable?",
          why: "Point-in-time correctness forces timestamped (entity_id, timestamp, value) storage and as-of joins in the offline store. Skipping it is cheaper but leaks future data, which inflates offline AUC and fails in production.",
        },
        {
          question: "How many of the 1B entities are active in a day, and how many features does each have?",
          why: "Only active entities need RAM. About 100M active entities at 200 features and 50 B each is 1 TB of raw values and fits a 2 TB Redis tier, while all 1B entities would need 2.5 TB to 10 TB raw and push the online store toward Aerospike on NVMe.",
        },
        {
          question: "Can inference tolerate default or slightly stale feature values when the online store is unavailable?",
          why: "If it can, we keep serving through a Redis failover using a short local cache and population median defaults, which trades some accuracy for availability. If it cannot, we must pay for deeper replication instead of failing open.",
        },
      ],
      inScope: [
        "Feature registry with one shared definition for batch and streaming",
        "Redis online store and S3 offline store, including online sizing for 1B entities",
        "Batch, streaming and on-demand freshness tiers",
        "Point-in-time correct training joins and training-serving skew detection",
        "Feature versioning, rollout and Redis failure handling",
      ],
      outOfScope: [
        "Model training, hyperparameter tuning and GPU scheduling",
        "The model serving runtime that consumes the features",
        "Upstream data warehouse design and ETL for the raw source tables",
      ],
      assumptions: [
        "10,000 feature definitions, 1B registered entities, and 50 to 200 features per entity at about 50 B per value",
        "About 100M active entities in Redis (1 TB raw, 2 TB provisioned), 1M retrievals per second, 100K streaming events per second, 2 TB of batch output per day, and about 100 TB of offline history, which is 45 days at about 2.3 TB per day",
        "Online TTL is set per feature in the registry, 36 hours for daily batch features and 3 times the window for streaming features, and the same ttl bounds the as-of join in training",
        "Under 5ms p99 per entity retrieval, under 1 minute freshness for streaming features, and daily batch features allowed to be up to 24 hours old",
      ],
    },
    probes: [
      {
        question: "Why keep separate online and offline stores instead of one database for both?",
        answer:
          "The two access patterns pull in opposite directions. Online inference needs 1M single-entity lookups per second inside a 5ms p99, which calls for an in-memory hash per entity, while training scans huge historical ranges where 100 TB of timestamped Parquet on S3 is far cheaper than 100 TB of RAM. One registry definition and one transformation codebase feed both, so the stores stay consistent by construction. The cost is a materialization pipeline between them, and its lag is exactly what the freshness alerts must watch.",
        level: "senior",
      },
      {
        question: "There are 1B entities but the online store is only 2 TB. How is that sized?",
        answer:
          "One entity vector is 50 to 200 features at about 50 B each, so 2.5 KB to 10 KB. Holding all 1B entities in RAM would take 2.5 TB to 10 TB of raw values before replicas, so Redis holds only the active set. 100M active entities at 200 features is 1 TB raw, and the 2 TB provisioned is twice that for hash overhead and growth. Keys carry a 36 hour TTL that every write renews, so idle entities age out within 36 hours of their last write, and the trade-off is that an entity returning after expiry has no vector until the next streaming event or daily batch write refreshes it, so it reads registry defaults.",
        level: "senior",
      },
      {
        question: "How do you guarantee point-in-time correct training data?",
        answer:
          "The offline store keeps (entity_id, timestamp, value, created_at) rows rather than overwriting the latest value. For a label at time T the as-of join takes the latest value with a timestamp at or before T and no older than the feature's ttl, using a native ASOF JOIN where the engine has one or a range join in Spark. A naive join against current values leaks future information, so offline AUC looks good, such as 0.85, while online AUC drops to something like 0.75. The cost is storing every historical version and running a heavier join than a plain lookup.",
        level: "senior",
      },
      {
        question: "How long do you keep offline history, and how does retention interact with point-in-time joins?",
        answer:
          "Offline retention is 45 days of full history. Batch output is 2 TB per day and streaming adds about 0.28 TB per day of rows (100K events per second × 86,400 s × 32 B), so 45 days × 2.28 TB is about 100 TB, and a full year would be about 832 TB. Retention deletes whole date partitions and never compacts history to the latest row per entity, because an as-of join needs a row at or before every label time and any fallback to the latest value leaks the future. The same registry ttl bounds the join and the online expiry, so a value older than its ttl at label time reads as the default in training exactly as it does in serving. The earliest trainable label is about 43.5 days old, which is 45 days minus a 36 hour ttl, and models that need a longer horizon save their joined training sets as versioned datasets instead of keeping more raw history.",
        level: "staff",
      },
      {
        question: "How do you stop batch and streaming computation from drifting apart, and how do you prove it?",
        answer:
          "Skew comes from different code paths, timestamp handling, missing value defaults and type mismatches, and even a 0.1% rounding difference between pandas float64 and a Java double can degrade accuracy. The registry holds one versioned transformation definition that Spark runs in batch and Flink runs as a sliding window, and it enforces the schema and default values. The decisive control is feature logging, where we log the values the online store actually served and train on those, so training sees exactly what production saw. A validation job that computes features both ways and a KS test between serving and training distributions alert on any divergence. The trade-off is that logged data only covers features that were already live, so a new feature still needs an offline backfill.",
        level: "staff",
      },
      {
        question: "How does the streaming path keep 100K events per second inside a one minute freshness SLA?",
        answer:
          "Producers write to the feature-ingestion-stream topic, which has 128 partitions keyed by entity_id, so each partition carries about 780 events per second and all updates for one entity stay ordered. Flink applies the same transformation as the batch job in a sliding window, and the materializer writes the result into the Redis hash with HSET and refreshes the _updated_at field. The 24 hour topic retention lets a failed materializer replay instead of dropping updates. Streaming costs more infrastructure than daily Spark, so only features whose value changes within minutes, such as clicks in the last 5 minutes, use it.",
        level: "staff",
      },
      {
        question: "What breaks first when the system grows 10x?",
        answer:
          "Online store memory breaks first. At 10x active entities, 1B entities at 200 features is 10 TB of raw values, so the 2 TB tier would become about 20 TB at the same 2x headroom, which is too expensive in RAM. Keep the hot entities and the top features in Redis, move the long tail to Aerospike on NVMe, which costs far less per GB than RAM at about 1ms, and serve fewer features per model. If the 10x is traffic instead, 10M retrievals per second means 25 to 100 GB/s of reads when every call reaches Redis, so the 30 second local cache and more read replicas absorb it. Alert at 80% Redis memory so the move happens before evictions.",
        level: "senior",
      },
      {
        question: "How do you roll out a changed feature definition without breaking models that use the old one?",
        answer:
          "Register the change as a new version such as user_avg_purchase_30d_v2 and publish schema_version_bumped on the feature-definition-changes topic. Dual-materialize v1 and v2, backfill v2 history into the offline store, and let each model migrate on its own schedule while training jobs pin the version they trained on. Deprecate v1 only after the registry shows no remaining consumers, and roll back by pointing a model back to the v1 name. The trade-off is extra online memory for that one feature during the overlap, which has to fit inside the 2 TB budget.",
        level: "staff",
      },
      {
        question: "Redis fails over at peak traffic. What do inference servers see and how are they protected?",
        answer:
          "Retrievals fail until a replica is promoted, so every master has a replica and the SDK keeps a local LRU cache with a 30 second TTL that rides out a short failover. For the top 10 features, which this design assumes carry about 80% of model accuracy (measure the real share per model), the cache serves expired entries for up to 5 minutes as a stale-if-error fallback, and every other feature falls back to its population median. That trades accuracy for availability, and because 5 minutes is far beyond the 1 minute streaming SLA, the freshness alert must fire while the fallback is active.",
        level: "staff",
      },
      {
        question: "Why not compute every feature on demand and skip the precomputed online store?",
        answer:
          "On-demand compute is always fresh but adds latency to the inference pipeline, and a 5ms p99 budget leaves no room to aggregate 30 days of purchases on each request. Precomputed aggregates such as the 30 day average purchase are read from Redis in under 0.5ms p99 at the store. Reserve on-demand for values that cannot be precomputed, such as current cart contents, which have their own budget of under 100ms.",
        level: "senior",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Shared Redis with team-owned features",
        description:
          "Each team writes its own features into a shared Redis with ad hoc batch scripts and per-team naming conventions. There is no registry, no timestamped history and no point-in-time joins, so training reads whatever the notebook computed.",
        components: ["Shared Redis", "Per-team batch scripts", "Wiki of feature names"],
        trigger: "A model regresses in production because training and serving compute the same feature differently, or two teams define avg_purchase in conflicting ways.",
      },
      {
        phase: "Phase 2: Registry plus dual store (10K definitions, 1M retrievals/sec)",
        description:
          "A PostgreSQL feature registry holds one transformation definition per feature. Spark materializes it daily into an S3 and Parquet offline store (about 100 TB) for as-of training joins and into a Redis online store (2 TB) read with one hash read per entity.",
        components: ["Feature registry (PostgreSQL)", "Spark batch materialization", "Redis online store (2 TB)", "S3 and Parquet offline store (~100 TB)", "As-of join for training"],
        trigger: "Features such as clicks in the last 5 minutes need to be fresher than the daily batch, or freshness SLA breaches from stale daily features start hurting model accuracy.",
      },
      {
        phase: "Phase 3: Streaming, monitoring and tiered online storage",
        description:
          "Flink streams 100K events per second through a 128 partition Kafka topic into Redis within a 1 minute SLA. Feature monitoring tracks PSI drift, freshness and online vs offline mismatches, and an Aerospike tier takes the long tail once active entities outgrow RAM.",
        components: ["Kafka feature-ingestion-stream (128 partitions)", "Flink streaming transformations", "Feature monitoring (PSI, KS test, freshness)", "Access control and lineage", "Aerospike warm tier"],
        trigger: "Active entities approach 1B so Redis memory passes 80%, or a regulatory audit requires full feature lineage.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Online feature retrieval p99",
          target: "< 5ms per entity vector",
          rationale: "Feature fetch sits inside the model inference budget, and DynamoDB without DAX at single-digit milliseconds can already miss it",
        },
        {
          metric: "Streaming feature freshness",
          target: "< 1 minute from event to Redis",
          rationale: "A feature like clicks in the last 5 minutes loses value if lag is a large share of its window, and 100K events per second must drain as fast as they arrive",
        },
        {
          metric: "Batch feature freshness",
          target: "Daily features refreshed within 24 hours",
          rationale: "The key TTL is 36 hours, 12 hours beyond the 24 hour limit, so a late job pages before keys expire and retrieval falls back to defaults",
        },
        {
          metric: "Training-serving mismatch",
          target: "0 mismatches in the sampled online vs offline validation",
          rationale: "One definition and logged serving values should make mismatches impossible, so any nonzero count signals a pipeline bug rather than noise",
        },
        {
          metric: "Redis memory utilization",
          target: "Below 80% of the 2 TB tier",
          rationale: "Leaves room for hash overhead, growth and the dual-materialization window during a feature version rollout",
        },
      ],
      incidents: [
        {
          scenario: "Training-serving skew reaches production",
          detection: "Offline AUC is 0.85 but online AUC is 0.75, and the validation job or PSI comparison shows serving distributions diverging from training",
          mitigation:
            "Halt the model deploy, compare feature distributions to find the divergent feature (code path, timestamp, default or type), fix the materialization bug, and retrain on the corrected or logged features.",
        },
        {
          scenario: "Redis primary fails during peak traffic",
          detection: "Retrieval error rate and latency jump, a cluster node is reported down, and the SDK cache miss counter and default-value counter rise",
          mitigation:
            "Promote the replica, let the 30 second local cache absorb the failover, serve the top 10 features stale for up to 5 minutes, use population medians for the rest, and materialize critical features from the offline store as an emergency fallback.",
        },
        {
          scenario: "Daily materialization job fails",
          detection: "Job failure alert plus feature age (now minus _updated_at) exceeding the 24 hour freshness SLA",
          mitigation:
            "Alert feature owners, serve stale values with an age indicator, extend the key TTL if the repair will outlast the 36 hour expiry, and trigger the job manually.",
        },
        {
          scenario: "Materializer consumer lag on the ingestion topic",
          detection: "Consumer lag on feature-ingestion-stream grows and _updated_at on streaming features is older than 1 minute",
          mitigation:
            "Scale materializer consumers up to the 128 partition limit, pause non-critical features, and let the 24 hour topic retention cover the replay once the backlog is cleared.",
        },
      ],
      costDrivers: [
        "Redis memory for the 2 TB online tier plus replicas, which is why only the roughly 100M active entities of the 1B live in RAM",
        "S3 storage for about 100 TB of timestamped history and the scan cost of as-of joins at training time",
        "Flink streaming compute for 100K events per second, the main reason to assign streaming only to features that need it",
        "Daily Spark materialization of 2 TB per day",
      ],
      multiRegion:
        "Replicate the online store per region so inference reads stay under 5ms, with each regional Redis fed by its own materializers from the same registry definitions. Keep the offline store in one region with S3 cross-region replication because training is batch and tolerates distance, and keep the registry global as a small read-heavy PostgreSQL. Features that matter only to one region are materialized only there, which keeps each regional tier below the 2 TB footprint.",
    },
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
          <p>Start by asking your interviewer whether teams share features across models and whether point-in-time correctness is required for training joins. A feature store is the contract between data scientists and production, so clarify the online and offline serving paths before listing registry capabilities.</p>
          <ul>
            <li><strong>Register feature definitions</strong> (name, type, entity, description, owner, SLA)</li>
            <li><strong>Ingest features</strong> from batch (Spark/Hive) and streaming (Flink/Kafka) sources</li>
            <li><strong>Serve features</strong> at low latency for online inference (&lt; 5ms p99)</li>
            <li><strong>Serve features in batch</strong> for model training (point-in-time correct joins)</li>
            <li><strong>Feature versioning</strong>: track schema changes, backward compatibility</li>
            <li><strong>Feature sharing</strong>: discover and reuse features across teams</li>
            <li><strong>Point-in-time correctness</strong>: no data leakage</li>
            <li><strong>Feature monitoring</strong>: drift detection, freshness alerts</li>
            <li><strong>Feature lineage</strong>: trace each feature back through its transformation to the raw data source</li>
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
          <p>Size the online store for 1M+ lookups/sec and the offline store for point-in-time training joins over billions of rows. Redis memory for hot features and S3/Parquet for historical snapshots are usually separate line items. The arithmetic below follows the method in <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">Back-of-the-Envelope Estimation</Link>.</p>
          <CapacityTable rows={capacityRows} />
          <p>The online store is the row that needs care. All 1B entities are registered and kept offline, but Redis holds only the active ones. At 50 B per value, one entity vector is 2.5 KB to 10 KB, so putting every one of the 1B entities in RAM would take 2.5 TB to 10 TB of raw values before replicas. The 2 TB baseline is sized for about 100M active entities at 200 features, which is 1 TB raw, with 2x headroom for hash overhead and growth. The 100M figure counts the entities written inside one key TTL window. The materializer writes only entities that were active in the last 24 hours and the key TTL is 36 hours, so an entity that goes idle leaves RAM within 36 hours of its last write and is still available in the offline store.</p>
          <p>The offline store is sized from a retention decision and not from a given total. Batch output of 2 TB per day plus about 0.28 TB per day of streaming rows grows the store by about 2.3 TB per day, so 45 days of full history is about 100 TB. History older than 45 days is deleted by whole date partition, because a model that needs a longer horizon is better served by frozen training sets (the joined output, kept with the model version) than by 8x more raw history. The point-in-time rules that depend on this retention are covered under Retention, TTL and Point-in-Time Correctness.</p>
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
          <p>The online store serves 1M retrievals/sec at &lt;5ms by reading each entity&apos;s Redis hash with a single HMGET, pipelined when a request names several entities. A local SDK cache with a 30 second TTL sits in front of Redis on each inference server, which is shorter than the 1 minute streaming freshness SLA. The offline store holds 100 TB of historical snapshots for point-in-time joins, because training must fetch feature values as they existed at label time rather than the latest value.</p>
          <p>Materialization pipelines sync offline to online on a schedule, and streaming features reach Redis within the 1 minute freshness SLA through Kafka and Flink (see <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture and Guarantees</Link> and <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">Stream Processing Basics</Link>). Feature monitoring (PSI, drift, freshness alerts) catches skew before it silently degrades model accuracy.</p>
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
            <p>Features computed differently in training and serving degrade model performance. For example, training might compute <code>avg_purchase</code> with pandas (Python float64) while serving computes it in Java (Java double, different rounding). The resulting 0.1% difference can degrade model accuracy.</p>
            <FlowList items={[
              { title: "Single transformation definition.", children: "Use the same code for batch AND streaming." },
              { title: "Validation job.", children: "Compute features both ways, compare them and alert on divergence." },
              { title: "Feature logging.", children: "Log online features at serving time and use THESE for training." },
            ]} />
          </section>

          <section>
            <h3>Point-in-Time Correctness</h3>
            <p>Point-in-time correctness prevents data leakage, ensuring training labels at time T only join features computed at or before T rather than the latest value.</p>
            <p><strong>The wrong approach</strong> joins training data from a March 1 prediction with current features from March 14. The model sees &quot;future&quot; information and fails in production.</p>
            <p><strong>The correct approach</strong> resolves each training example at its own time <Formula inline>T</Formula>, returning the registry default when no such row exists, which is the same value serving returns after expiry.</p>
            <Formula>{String.raw`\mathrm{feature\_value} = \mathrm{latest}(\mathrm{feature}\ \mathrm{WHERE}\ \mathrm{timestamp} \leq T\ \mathrm{AND}\ \mathrm{timestamp} > T - \mathrm{ttl})`}</Formula>
            <FlowList items={[
              { title: "Store timestamped history.", children: <>Store features as <code>(entity_id, timestamp, value, created_at)</code> rows.</> },
              { title: "Run the bounded as-of join.", children: <>Join on <code>timestamp</code>, bounded by the feature&apos;s <code>ttl</code>: use a native <code>ASOF JOIN</code> in Snowflake, ClickHouse and DuckDB, or a range join in Spark.</> },
              { title: "Retain complete history.", children: "Delete history by whole date partition, never by keeping only the latest row per entity." },
              { title: "Keep time travel in its proper role.", children: "Delta Lake / Apache Iceberg time travel reads older table versions only while their files are retained, so it helps reproducibility and does not replace the timestamp column." },
            ]} />
          </section>

          <section>
            <h3>Retention, TTL and Point-in-Time Correctness</h3>
            <p>Retention decides how far back training can reach, and TTL decides how long a stored value is still trusted. Both need one rule on the offline and the online side, otherwise training and serving see different values for the same feature. The registry holds a <code>ttl</code> per feature next to its freshness SLA, and every number below follows from the capacity table.</p>
            <ContentTable
              headers={["Store and scope", "Retention or TTL", "What it implies"]}
              rows={[
                { scope: "Offline store (S3, Parquet), every row", retention: "45 days, deleted by whole date partition", implies: "45 days × 2.28 TB/day ≈ 100 TB. A full year would be about 832 TB" },
                { scope: "Online entity hash, the whole vector", retention: "36 hours, renewed on every write", implies: "Redis holds entities written in the last 36 hours, about 100M × 200 features × 50 B = 1 TB raw and 2 TB provisioned" },
                { scope: "Online daily batch feature, such as user_avg_purchase_value_30d", retention: "36 hours", implies: "24 hour cadence plus a 12 hour repair window, so one late job does not blank the store" },
                { scope: "Online streaming window feature, such as user_clicks_last_5min", retention: "15 minutes", implies: "3 × the 5 minute window, so a user who stops clicking reads as the default 0 instead of a stale count" },
              ]}
            />
            <p>A single TTL on the entity hash would keep a 5 minute click count alive for 36 hours, which is why each field carries its own expiry. Redis 7.4 and later support this with <code>HEXPIRE</code> on individual hash fields, while the entity key keeps its own 36 hour <code>EXPIRE</code> as the outer limit. A write that overwrites a field clears that field&apos;s TTL, so the materializer re-issues <code>HEXPIRE</code> after each <code>HSET</code>. On a store with item-level TTL only, the SDK enforces the same <code>ttl</code> at read time by comparing a per-feature update time.</p>
            <p>These rules keep retention and TTL from reintroducing label leakage or skew.</p>
            <ul>
              <li><strong>One ttl on both sides</strong>: the as-of join ignores a value older than the feature&apos;s <code>ttl</code> at label time T and returns the registry default, exactly as serving does after the online field expires. Without that rule, training would see a 3 day old value where serving saw a default.</li>
              <li><strong>A retention floor</strong>: a label at T is trainable only if retained history reaches back to T minus the feature ttl. With 45 days retained and a 36 hour ttl, the earliest usable label is about 43.5 days old, before subtracting the label&apos;s own maturation delay.</li>
              <li><strong>Missing history stays missing</strong>: when T is older than the oldest retained row, the join returns the default or drops the example. It never falls back to the latest value, because that fallback is the future leak the as-of join exists to prevent.</li>
              <li><strong>Retention never rewrites history</strong>: dropping whole date partitions leaves every remaining row untouched. Compacting history down to the latest row per entity would leave no row at or before an old label time, and any fallback to that row hands the model its future.</li>
              <li><strong>Online expiry does not delete offline rows</strong>: the online TTL only frees RAM, and the offline store keeps the full 45 days for training.</li>
              <li><strong>Late and corrected data</strong>: each row keeps its event <code>timestamp</code> and its <code>created_at</code>. A backfill keeps an old timestamp and gets a new created_at, so filtering on created_at at or before the build time reproduces an earlier training set exactly, and ignoring it lets corrected history into new sets on purpose.</li>
              <li><strong>Time travel is not retention</strong>: Delta Lake and Iceberg can read older table versions, but only while their files are retained, which is 7 days by default for Delta deleted files. Correctness comes from the timestamp column, not from table versions.</li>
              <li><strong>Longer horizons use frozen training sets</strong>: a model that needs more than the retained 45 days saves the output of its as-of join as a versioned Parquet dataset beside the model version. Those datasets are sized per model and sit outside the 100 TB budget.</li>
            </ul>
          </section>

          <section>
            <h3>Feature Freshness: Batch vs Streaming vs On-Demand</h3>
            <p>Not every feature needs real-time freshness. Walk through batch, streaming, and on-demand compute, explaining how to assign SLAs per feature based on business impact.</p>
            <ContentTable
              headers={["Tier", "Examples and update cadence", "Benefit", "Cost"]}
              rows={[
                { tier: "Batch (Spark, daily/hourly)", examples: "user_age_bucket, user_avg_purchase_value_30d: recomputed daily", benefit: "Cheap", cost: "Stale: feature value may be 24 hours old" },
                { tier: "Streaming (Flink, near real-time)", examples: "user_clicks_last_5min, user_cart_total: updated every event", benefit: "Fresh (seconds latency)", cost: "More infrastructure, higher cost" },
                { tier: "On-demand (at inference time)", examples: "Does this user follow the seller of this product?", benefit: "Always fresh", cost: "Adds latency to inference pipeline" },
              ]}
            />
            <ContentTable
              caption="Freshness prioritization"
              headers={["Feature", "Assigned tier"]}
              rows={[
                { feature: "Historical purchase categories", tier: "Weekly batch" },
                { feature: "Average order value last 30 days", tier: "Daily batch" },
                { feature: "Recent search queries", tier: "5-minute streaming" },
                { feature: "Current cart contents", tier: "On-demand (< 100ms, outside the 5ms budget for stored features)" },
              ]}
            />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>Kafka connects ingestion to materialization, allowing streaming events to update Redis in near real time while batch snapshots land in S3 for training joins.</p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
            <p>On the streaming path, a source event goes through the Flink transform into feature-ingestion-stream and then into Redis. On the serving path, <code>GET /api/features/online</code> reads Redis only and returns in under 5ms. Partitioning by entity_id keeps all updates for one entity in order, and the 24 hour retention lets a failed materializer replay its backlog. For the broker guarantees behind this, see <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture and Guarantees</Link>.</p>
          </section>
          <section>
            <h3>Feature Versioning and Rollout</h3>
            <p>A changed definition ships as a new feature version beside the old one, because models trained on the old definition must keep reading the old values until each one migrates.</p>
            <p>Rolling out <code>user_avg_purchase_30d_v2</code> next to v1:</p>
            <FlowList items={[
              { title: "Register _v2.", children: <>Publish <code>schema_version_bumped</code> on <code>feature-definition-changes</code>.</> },
              { title: "Dual-materialize v1 and v2.", children: "Write both versions into the online store (extra memory for this one feature during the overlap) and the offline store." },
              { title: "Backfill v2 history.", children: "Populate the offline store so training can build as-of joins for v2." },
              { title: "Migrate models independently.", children: "Training jobs pin the version they trained on, and each model migrates to v2 on its own schedule." },
              { title: "Deprecate v1 once no consumer remains.", children: <>Set <code>deprecated = TRUE</code> in the registry.</> },
            ]} />
            <p><strong>Rollback</strong>: point the model back to the v1 feature name. Nothing was deleted, so no data restore is needed.</p>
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
          <p>Present online retrieval as a batch GET by entity ID, emphasizing one HMGET per entity hash for &lt;5ms p99 and local SDK caching. Offline APIs return historical snapshots keyed by event timestamp so training joins stay leakage-safe.</p>
          <section>
            <h3>Register a Feature Definition</h3>
            <p>The registry stores one definition per feature, including its source, the freshness SLA that the monitoring layer enforces and the <code>ttl</code> that bounds both online expiry and the as-of join. This daily batch feature carries a 24 hour SLA and a 36 hour ttl, while a streaming window feature would carry a 1 minute SLA and a ttl of 3 times its window.</p>
            <CodeBlock language="http" code={registerFeatureApi} />
          </section>
          <section>
            <h3>Online Retrieval</h3>
            <p>One request names the entity IDs and features, and the server returns one vector per entity from Redis along with the update timestamp used for the age indicator.</p>
            <CodeBlock language="http" code={onlineRetrievalApi} />
            <CodeBlock language="http" code={onlineRetrievalResponse} />
          </section>
          <section>
            <h3>Historical Retrieval for Training</h3>
            <p>The caller sends each entity with the timestamp of its label, and the offline store answers with the latest feature value at or before that timestamp.</p>
            <CodeBlock language="http" code={historicalApi} />
          </section>
          <section>
            <h3>SDK Signatures</h3>
            <p>The SDK wraps both paths behind typed calls so training code and serving code request features by the same names.</p>
            <CodeBlock language="typescript" code={sdkSignatures} />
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
            <p>Each active entity is one Redis hash holding all of its feature values plus an <code>_updated_at</code> field, so a single HMGET returns the vector. The key carries a 36 hour EXPIRE (129,600 seconds) that is renewed on every write, which removes idle entities and keeps the store at the active set of about 100M entities. Each feature field also carries its own TTL from the registry, 36 hours for daily batch features and 15 minutes for a 5 minute streaming window, set with <code>HEXPIRE</code> (Redis 7.4 or later).</p>
            <CodeBlock language="redis" code={`HSET user:123 avg_purchase_30d "45.20" click_rate_7d "0.032" last_login_hours "2.5" clicks_last_5min "7" _updated_at "2026-03-14T10:05:00Z"
HEXPIRE user:123 129600 FIELDS 3 avg_purchase_30d click_rate_7d last_login_hours
HEXPIRE user:123 900 FIELDS 1 clicks_last_5min
EXPIRE user:123 129600
HMGET user:123 avg_purchase_30d click_rate_7d`} />
          </section>
          <section>
            <h3>Offline Store (S3 / Delta Lake / Parquet)</h3>
            <p>Each feature has its own folder of timestamped rows, partitioned by date, which is what lets the as-of join find the value that was current at label time. Retention deletes whole date partitions once they are 45 days old and never rewrites the rows that remain.</p>
            <CodeBlock language="yaml" code={`path: s3://feature-store/user/avg_purchase_30d/
partitioned_by_date: date=2026-03-14/part-00000.parquet
schema: [entity_id, timestamp, value, created_at]
retention: 45 days, delete oldest date partition first`} />
          </section>
          <section>
            <h3>Feature Registry (PostgreSQL)</h3>
            <p>The registry is a small, read-heavy metadata store, so a relational table with a unique feature name fits better than a key-value layout (compare <Link prefetch={false} href="/system-design/core-concepts/06-sql-vs-nosql" className="content-internal-link">SQL vs NoSQL</Link>).</p>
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
            <p>A Redis failure takes feature retrieval down and, without a fallback, inference with it. The local cache has two TTLs that serve two different scenarios. In normal operation entries live for 30 seconds, which keeps cached values inside the 1 minute streaming freshness SLA. When Redis is unreachable, only the top 10 features are served stale for up to 5 minutes, because the design assumes they carry about 80% of model accuracy and a 5 minute old value is better than none.</p>
            <p><strong>Failure chain</strong>: a Redis cluster failure prevents feature retrieval, which then prevents inference.</p>
            <FlowList items={[
              { title: "Replicate every master.", children: "Redis Cluster uses a replica for every master. The smallest shape is 6 nodes: 3 masters + 3 replicas, and the 2 TB store is sharded across more masters than that." },
              { title: "Cache locally on inference servers (LRU) with two TTLs.", children: "Normal operation uses a 30s TTL, which stays inside the < 1 minute streaming freshness SLA. When Redis is unreachable, the top 10 features are served stale for up to 5 minutes (stale-if-error)." },
              { title: "Return defaults when Redis is unavailable.", children: "Use the population median for each feature. This degrades accuracy but preserves availability." },
              { title: "Prioritize critical features.", children: "Assume the top 10 features carry about 80% of model accuracy (measure it per model), and keep only these critical features in the 5-minute stale-if-error window." },
            ]} />
          </section>
          <section>
            <h3>Materialization Job Failure</h3>
            <p>If the daily job fails, batch features go stale rather than missing, as long as their keys do not expire first. The key TTL is 36 hours, which leaves 12 hours between the 24 hour SLA breach and expiry, so the response is to alert, keep serving with an age indicator and extend the TTL only if the repair will outlast that window.</p>
            <p>When the daily materialization job fails, batch features stop refreshing.</p>
            <FlowList items={[
              { title: "Raise a freshness alert.", children: <>The age (now minus <code>_updated_at</code>) exceeds the feature&apos;s <code>freshness_sla</code> (24h for daily batch features).</> },
              { title: "Engage the owners.", children: "Notify the feature owners and trigger the job manually." },
              { title: "Keep serving stale values with an age indicator.", children: <>Expose <code>_updated_at</code> to consumers.</> },
              { title: "Protect the repair window.", children: <>The batch feature TTL and the key TTL are 36 hours (129,600 seconds), leaving a 12 hour repair window after the 24 hour SLA breach. If the repair will take longer, extend the TTL (<code>EXPIRE</code> and <code>HEXPIRE</code>) on the affected keys; otherwise they expire and retrieval falls back to default values.</> },
              { title: "Leave streaming features unaffected.", children: <>Replay <code>feature-ingestion-stream</code> (24h retention) if the materializer itself was the failing part.</> },
            ]} />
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
            <p>Most teams adopt one of these before building their own, and each one implements the same online and offline split described above.</p>
            <ContentTable headers={["System", "Type", "Key Trait"]} rows={[
              { system: "Feast", type: "Open source", trait: "Widely used open source, Redis or DynamoDB online with S3 or BigQuery offline" },
              { system: "Tecton", type: "SaaS", trait: "Founded by Uber Michelangelo team" },
              { system: "Hopsworks", type: "Open source", trait: "Feature pipeline as first-class citizen" },
              { system: "Vertex AI", type: "GCP managed", trait: "Integrated with Vertex AI" },
              { system: "SageMaker", type: "AWS managed", trait: "Integrated with SageMaker" },
            ]} />
          </section>
          <section>
            <h3>When You Need a Feature Store</h3>
            <p><strong>DON&apos;T need:</strong> When managing fewer than 10 features for a single model and team, inline feature computation is sufficient. For batch-only machine learning, standard SQL views are typically enough.</p>
            <p><strong>DO need:</strong> Real-time serving under 10ms latency, multiple teams sharing features across models, ongoing training-serving skew issues, strict point-in-time correctness, or continuous streaming features.</p>
          </section>

          <section>
            <h3>Feast API Example</h3>
            <p>Feast shows the same dual-path contract in code. One feature view feeds both the point-in-time join for training and the Redis lookup for serving.</p>
            <CodeBlock language="python" code={`# features.py: define feature view
from datetime import timedelta
from feast import Entity, FeatureStore, FeatureView, Field, FileSource
from feast.types import Float32

store = FeatureStore(repo_path=".")

user = Entity(name="user_id", join_keys=["user_id"])

user_stats = FeatureView(
    name="user_purchase_stats",
    entities=[user],
    schema=[Field(name="total_purchases_7d", dtype=Float32)],
    source=FileSource(path="s3://features/user_stats.parquet"),
    ttl=timedelta(hours=36),  # 24 h daily cadence + 12 h repair window, bounds the as-of join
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
              <li>Size the online store from the active set: about 100M active entities at 200 features and 50 B is 1 TB raw in a 2 TB Redis tier, because all 1B entities would need 2.5 TB to 10 TB raw. Redis hash and TTL patterns are covered in <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">Redis Patterns for Interview Systems</Link>.</li>
              <li>State the retention explicitly: 45 days of full offline history is about 100 TB at 2.3 TB per day, online TTLs are set per feature (36 hours for daily batch, 3 times the window for streaming), and the same ttl bounds the as-of join so training and serving agree on what counts as missing.</li>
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
            <p>Redis suits the active set of up to about 100M entities, which is how a 1B entity universe fits in a 2 TB Redis tier. Holding all 1B entities in RAM would take 2.5 TB to 10 TB of raw values, and that is the point where Aerospike on NVMe becomes the cheaper home for the long tail. DynamoDB without DAX answers in single-digit milliseconds, so its p99 can already exceed the 5ms retrieval budget.</p>
            <ContentTable
              headers={["Store", "Strengths", "Limitations and sizing", "Best for"]}
              rows={[
                { store: "Redis (most common choice)", strengths: "Sub-millisecond latency (memory-only, < 0.5ms p99), flexible data types (Hash, String, List), and native TTL (features expire automatically)", limitations: "Memory-only: 10M users x 50 features x 50B = 25 GB RAM. Sizing at the ceiling: 100M active entities x 200 features x 50B = 1 TB raw, 2 TB provisioned", best: "< 100M active users (the active set, not the full 1B entity universe)" },
                { store: "DynamoDB (AWS managed)", strengths: "Auto-scaling, zero ops overhead", limitations: "Latency: single-digit milliseconds without DAX, so the p99 can already pass the 5ms budget", best: "AWS ecosystem, medium scale" },
                { store: "Aerospike (used by ad platforms such as Criteo)", strengths: "NVMe SSD-optimized, the index in RAM and the data on flash, about 1ms latency, and much cheaper per GB than RAM-only Redis because the values sit on NVMe", limitations: "More complex to operate. Sizing: 1B entities x 50 features x 50B = 2.5 TB raw (10 TB at 200 features)", best: "1B+ entities where RAM is too expensive" },
              ]}
            />
          </section>

          <section>
            <h3>Training-Serving Skew: The Silent Killer</h3>
            <p>The deep dive above covered the prevention design. This list covers where skew comes from in practice and how to monitor for it.</p>
            <ContentTable
              headers={["Cause", "Training", "Serving", "Fix"]}
              rows={[
                { cause: "Different code paths", training: "SQL in Spark", serving: "Python application code with different time window", fix: "Feature Store shares ONE feature definition" },
                { cause: "Timestamp handling", training: "Uses order creation time", serving: "Uses current time", fix: "Point-in-time joins (as-of join on timestamp)" },
                { cause: "Missing value handling", training: "NaN → fill with 0", serving: "Missing key → return None (not 0)", fix: "Feature store enforces consistent default values" },
                { cause: "Type mismatches", training: "Integer feature [1, 2, 3]", serving: 'String feature ["1", "2", "3"]', fix: "Feature store enforces schema with type validation" },
              ]}
            />
            <p><strong>Monitoring</strong>: log feature values at serving time and compare their distribution to training. Run a KS test between training and serving distributions and alert on significant shift.</p>
          </section>
        </div>
      ),
    },
  ],
};
