export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                    DATA SOURCES                                        │
│                                                                        │
│  Batch: Data Warehouse (Hive/BigQuery/Snowflake) → Spark jobs          │
│  Streaming: Kafka topics → Flink/Spark Streaming                       │
│  Request-time: computed on-the-fly during inference (e.g., time of day)│
└───────────────────────┬────────────────────────────────────────────────┘
                        │
┌───────────────────────▼────────────────────────────────────────────────┐
│                TRANSFORMATION LAYER                                    │
│                                                                        │
│  ┌────────────────────────────────────────────────────────────┐        │
│  │  Feature Transformation Engine                             │        │
│  │                                                            │        │
│  │  SAME CODE runs for both batch and streaming:              │        │
│  │  (This is the key to avoiding training-serving skew)       │        │
│  │                                                            │        │
│  │  @feature(entity="user", name="user_avg_purchase_30d")     │        │
│  │  def avg_purchase_30d(transactions):                       │        │
│  │      return transactions                                   │        │
│  │          .filter(last_30_days)                             │        │
│  │          .agg(avg("amount"))                               │        │
│  │                                                            │        │
│  │  Batch mode: Spark processes full history daily            │        │
│  │  Streaming mode: Flink maintains sliding window            │        │
│  │  Both produce IDENTICAL results for same input             │        │
│  └──────────────┬─────────────────────┬───────────────────────┘        │
│                 │                     │                                │
│        (materialized to)     (materialized to)                         │
│                 │                     │                                │
└─────────────────│─────────────────────│────────────────────────────────┘
                  │                     │
┌─────────────────│─────────────────────│────────────────────────────────┐
│          STORAGE LAYER                │                                │
│                 │                     │                                │
│  ┌──────────────▼───────────┐  ┌──────▼───────────────────────┐        │
│  │  OFFLINE STORE           │  │  ONLINE STORE (2 TB)         │        │
│  │  (S3 / Parquet / Delta)  │  │  Redis, DynamoDB, Aerospike  │        │
│  │                          │  │                              │        │
│  │  For training:           │  │  For serving:                │        │
│  │  - Historical feature    │  │  - Latest values, active set │        │
│  │    values with timestamps│  │  - Key: entity_id (a hash)   │        │
│  │  - Partitioned by date   │  │  - Value: feature vector     │        │
│  │  - Enables point-in-time │  │  - TTL per feature, key 36h  │        │
│  │    correct joins         │  │  - Sub-5ms retrieval         │        │
│  │  - Columnar format for   │  │                              │        │
│  │    efficient scans       │  │  Key design:                 │        │
│  │  - Retention: 45 days    │  │  HSET user:123               │        │
│  │  Per-feature rows:       │  │    avg_purchase_30d "45.20"  │        │
│  │  entity_id │ timestamp   │  │    click_rate_7d "0.032"     │        │
│  │  │ value │ created_at    │  │    last_login_hours "2.5"    │        │
│  └──────────────────────────┘  └──────────────────────────────┘        │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│                SERVING LAYER                                           │
│                                                                        │
│  ┌────────────────────────────────────────────────────────────┐        │
│  │  Feature Serving API                                       │        │
│  │                                                            │        │
│  │  Online: GET /api/features/online                          │        │
│  │    ?entity=user&entity_id=123                              │        │
│  │    &features=avg_purchase_30d,click_rate_7d                │        │
│  │    → SDK local cache (30s TTL), on a miss one HMGET per    │        │
│  │      entity hash in Redis, return vector in < 5ms          │        │
│  │    → Several entities: entity_id=123,456 in one GET        │        │
│  │    → Redis down: top 10 features served stale up to 5 min, │        │
│  │      then population-median defaults                       │        │
│  │                                                            │        │
│  │  Training: get_historical_features(labels, features)       │        │
│  │    → As-of join against the offline store                  │        │
│  │    → Returns: training dataset with correct historical     │        │
│  │      feature values (no future leakage)                    │        │
│  └────────────────────────────────────────────────────────────┘        │
│                                                                        │
│  ┌────────────────────────────────────────────────────────────┐        │
│  │  Feature Registry (Metadata Service)                       │        │
│  │                                                            │        │
│  │  PostgreSQL:                                               │        │
│  │  - Feature name, type, entity, description                 │        │
│  │  - Owner team, SLA, freshness requirement                  │        │
│  │  - Transformation code (versioned)                         │        │
│  │  - Data source lineage                                     │        │
│  │  - Schema version history                                  │        │
│  │  - Access control (who can read/write)                     │        │
│  │                                                            │        │
│  │  Discovery UI:                                             │        │
│  │  - Search features by name, entity, description            │        │
│  │  - View feature stats (distribution, null rate, freshness) │        │
│  │  - "Add to my model" workflow                              │        │
│  └────────────────────────────────────────────────────────────┘        │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│                MONITORING LAYER                                        │
│                                                                        │
│  ┌────────────────────────────────────────────────────────────┐        │
│  │  Feature Monitoring                                        │        │
│  │                                                            │        │
│  │  Freshness: Is the feature up to date?                     │        │
│  │  - Track last_updated_at per feature per entity            │        │
│  │  - Alert if stale > SLA (1 min streaming, 24h daily batch) │        │
│  │                                                            │        │
│  │  Drift: Has feature distribution changed?                  │        │
│  │  - Compare current distribution vs training distribution   │        │
│  │  - KL divergence, PSI (Population Stability Index)         │        │
│  │  - Alert if drift > threshold → model may need retraining  │        │
│  │                                                            │        │
│  │  Quality: Are features correct?                            │        │
│  │  - Null rate, out-of-range values, type mismatches         │        │
│  │  - Compare online vs offline values (should match)         │        │
│  │  - Training-serving skew detection                         │        │
│  └────────────────────────────────────────────────────────────┘        │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘
`;
