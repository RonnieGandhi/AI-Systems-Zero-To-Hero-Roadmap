import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Baseline users", calculation: "Given in prompt", value: "100M" },
  { metric: "Baseline catalog", calculation: "Given in prompt", value: "10M products" },
  { metric: "Baseline user item interactions / day", calculation: "Given in prompt scale", value: "1B" },
  { metric: "Planning DAU", calculation: "Growth planning assumption", value: "300M" },
  { metric: "Recommendation requests / sec", calculation: "Planning peak target", value: "100K" },
  { metric: "Planning recommendation requests / day", calculation: "100K x 86,400", value: "8.64B" },
  { metric: "Planning recommendation requests / DAU / day", calculation: "8.64B ÷ 300M", value: "~28.8" },
  { metric: "Planning catalog size", calculation: "Growth planning assumption", value: "100M items" },
  { metric: "Planning user item interactions / day", calculation: "Growth planning assumption", value: "10B" },
  { metric: "Average planning interaction ingest rate", calculation: "10B ÷ 86,400", value: "~115.7K events/sec" },
  { metric: "Model artifact size", calculation: "Given planning range, excluding large embedding tables", value: "10-50 GB" },
  { metric: "Feature store planning scale", calculation: "Given planning scale", value: "300M users + 100M items" },
  { metric: "Hot user embedding working set", calculation: "1M active users x 512B", value: "~512 MB raw" },
  { metric: "Ranking candidate score throughput", calculation: "100K requests/sec x 500 ranked candidates", value: "50M candidate scores/sec" },
  { metric: "Illustrative GPU worker capacity", calculation: "5,000 scores ÷ 0.05 sec", value: "100K scores/sec per benchmark worker" },
  { metric: "Illustrative ranking workers before headroom", calculation: "50M ÷ 100K", value: "~500 workers" },
  { metric: "Candidate generation latency", calculation: "Given target", value: "< 50 ms" },
  { metric: "Ranking latency budget", calculation: "Given target", value: "< 100 ms" },
];

const faultToleranceRows = [
  { concern: "Model serving failure", solution: "Fallback to the previous validated model artifact through blue green deployment routing" },
  { concern: "Feature store down", solution: "Serve candidates from an independently replicated or local cache when available, then degrade gracefully to popularity and catalog based recommendations. Final eligibility checks still validate stock, region, price, and policy." },
  { concern: "ANN index unavailable or stale", solution: "Use the last validated index snapshot when healthy, accept fresh catalog items through incremental inserts, fall back to cached candidate sets and popularity retrieval when necessary, and monitor index version, coverage, and freshness" },
  { concern: "Training data poisoning", solution: "Filter automated bot, spam, anomalous, and policy violating interactions before training dataset compilation" },
  { concern: "Cold start", solution: "Use regional popularity, onboarding preferences, content and catalog attributes, and exploration slots" },
  { concern: "Filter bubble", solution: "Reserve 10% of recommendation slots for randomized exploration and novelty injection" },
  { concern: "User deletion or privacy request", solution: "Propagate deletion to online features and vector indexes, tombstone affected offline interactions, and rebuild or retrain derived artifacts when policy requires it" },
];

const kafkaEventDesign = `topic: user-events
partitions: 256
partition_key: user_id for logged in users, session_id for anonymous users # preserves per-viewer ordering. Downstream Flink jobs can re-key when item aggregates are needed
retention_days: 14     # supports offline training windows and streaming feature updates
replication_factor: 3
min_insync_replicas: 2
producer_acks: all

producers:
  source: API gateway and client telemetry services
  triggers: User actions including impression, view, click, rating, add_to_cart, purchase, wishlist, and skip
  payload:
    event_id: string
    user_id: string | null
    session_id: string | null
    item_id: string
    action: impression | view | rating | click | add_to_cart | purchase | wishlist | skip
    engagement_duration_ms: integer | null
    context: structured request context
    occurred_at: ISO8601 timestamp
    schema_version: string
  idempotency: event_id is the stable deduplication key for retried telemetry

consumer_groups:
  feature_updater:
    engine: Apache Flink
    action: Updates Redis user profile, session features, and rolling item aggregates
  training_etl:
    engine: Apache Spark
    action: Batches events into Amazon S3 Parquet files for offline retrieval and ranking model retraining
  embedding_trainer:
    schedule: daily
    action: Refreshes collaborative filtering and retrieval embeddings

routing:
  online_read_path: GET /recommendations reads the Redis online feature store directly without a Kafka dependency and can use the batch candidate cache as an acceleration or fallback path
  offline_train_path: Raw events to batch training to versioned model artifacts and canary deployment
  dead_letter_queue:
    topic: user-events-dlq
    alert_condition: feature_updater consumer lag exceeds 120 seconds
    policy: Retry bounded transient failures first, sending only malformed or persistently unprocessable events to the DLQ`;

const threeStagePipelineText = `1. Candidate Generation (ANN Retrieval): ~3,000 candidates in ~30ms
   Two-Tower Model: dot_product(user_embedding, item_embeddings) via HNSW in Faiss
   Scale: Filters 100M catalog items down to top candidates
   Latency note: The vector index lookup itself can complete in ~5-10ms, while ~30ms represents the end-to-end candidate-generation budget including feature preparation, filtering, and service overhead

2. Ranking (Deep Neural Network): ~500 items ranked in ~40ms representative target via GPU batch inference
   Serving capacity: The ranking tier can score batches of up to ~5,000 items in the stated benchmark, whereas this request path ranks the selected 500 candidates returned after retrieval and eligibility filtering
   Scoring: Evaluates ~200 real time and batch features per (user, item) pair

3. Re-ranking (Business Rules): Top 20 items selected in ~10ms
   Enforcement: Deduplication, category diversity, exploration injection, and eligibility checks for inventory, region, policy, and other catalog constraints`;

const twoTowerDesign = `tower_1_user_encoder:
  inputs:
    - user interaction history sequence
    - user demographics (country, age group, language)
    - explicit category preferences
    - request context such as device and current session
  output: user_embedding (128 dimensional float vector)
  architecture: Transformer encoder over the user interaction sequence

tower_2_item_encoder:
  inputs:
    - item metadata (category, tags, title, description, price)
    - aggregate engagement and conversion statistics
  output: item_embedding (128 dimensional float vector)
  architecture: Multi-layer perceptron (MLP) over concatenated dense features

training:
  objective: Contrastive loss with in-batch negatives
  positive_label: Product purchase, add to cart, or strong engagement such as high dwell time
  negative_label: Unclicked eligible impressions for supervised negatives, and sampled eligible catalog items for contrastive negatives

online_inference:
  query_vector: user_embedding generated in real time
  catalog_lookup: dot_product(user_embedding, item_embeddings)
  index: HNSW approximate nearest neighbor search in Faiss
  performance: Top 3,000 candidates retrieved in under 10ms at the index layer
  note: HNSW offers sublinear approximate search behavior in practice, though exact latency and recall depend on index parameters and workload`;

const coldStartDesign = `new_user_strategies:
  demographics_based:
    description: Recommend popular products filtered by approved broad demographic, language, and geographic segments
  onboarding_survey:
    description: Capture initial category, brand, and price range selections during signup to seed baseline preferences
  exploration_allocation:
    description: Allocate a high exploration budget across varied categories and price bands, learning quickly from the first 10 user interactions
  multi_armed_bandits:
    description: Deploy multi armed bandit policies to select among diverse candidate pools while balancing conversion quality and retention

anonymous_user_strategies:
  session_context:
    description: Use current session views, clicks, cart actions, device context, and regional popularity without requiring a persistent user profile
  popularity_fallback:
    description: Serve regional and category popularity baselines until sufficient session signals accumulate

new_item_strategies:
  content_based_features:
    description: Predict candidate similarity from category, tags, descriptions, price, and other catalog attributes via the item tower
  seller_brand_reputation_signal:
    description: Boost new item visibility when seller or brand history demonstrates strong engagement or conversion quality
  guaranteed_exposure:
    description: Target at least 1,000 eligible impressions for each sufficiently trafficked new item through exploration slots when sufficient qualified traffic exists
  freshness_boost:
    description: Apply an explicit score multiplier in the re ranking stage during the item's first 48 hours`;

const domainTypesCode = `type UserId = string;
type AnonymousSessionId = string;
type ItemId = string;
type EventId = string;
type Cursor = string;
type ISO8601Timestamp = string;
type RecommendationCount = number;
type RecommendationScore = number;

type RecommendationSurface = "home" | "detail" | "trending" | "category" | "promotion";
type DeviceType = "web" | "ios" | "android" | "other";
type RequestId = string;
type ExperimentId = string;
type ModelVersion = string;
type ImpressionId = string;
type RecommendationReasonCode =
  | "similar_to_recent_view"
  | "popular_in_category"
  | "trending_in_region"
  | "exploration";
type InteractionAction =
  | "impression"
  | "view"
  | "rating"
  | "click"
  | "add_to_cart"
  | "purchase"
  | "wishlist"
  | "skip";
type ViewerIdentity =
  | { userId: UserId }
  | { sessionId: AnonymousSessionId };

export interface RecommendationItem {
  itemId: ItemId;
  title: string;
  score: RecommendationScore;
  reasonCode: RecommendationReasonCode;
}

export interface GetRecommendationsRequest {
  viewer: ViewerIdentity;
  surface: RecommendationSurface;
  count?: RecommendationCount; // validated by the service, for example 1 to 100
  cursor?: Cursor; // opaque cursor bound to viewer, surface, and the serving snapshot or version
  context?: {
    lastViewedItemId?: ItemId;
    deviceType?: DeviceType;
  };
}

export interface GetRecommendationsResponse {
  items: RecommendationItem[];
  nextCursor?: Cursor;
  requestId: RequestId;
  modelVersion: ModelVersion;
  experimentId?: ExperimentId;
}

export interface InteractionEvent {
  eventId: EventId;
  viewer: ViewerIdentity;
  itemId: ItemId;
  action: InteractionAction;
  engagementDurationMs?: number;
  position?: number;
  surface?: RecommendationSurface;
  requestId?: RequestId;
  impressionId?: ImpressionId;
  experimentId?: ExperimentId;
  modelVersion?: ModelVersion;
  occurredAt: ISO8601Timestamp;
}

export interface RecommendationService {
  // Retrieve personalized top-K recommendations for a target surface
  getRecommendations(req: GetRecommendationsRequest): Promise<GetRecommendationsResponse>;

  // Asynchronously ingest user interaction telemetry for real time feature updates
  recordEvent(event: InteractionEvent): Promise<{ accepted: boolean; eventId: EventId }>;
}`;

const apiEndpointsCode = `GET /api/v1/recommendations?surface=home&count=20&cursor=eyJvZmZzZXQiOjIwLCJ2IjoxfQ HTTP/1.1
Host: api.recservice.internal
Authorization: Bearer <jwt-token>
# Anonymous requests omit Authorization and send a server issued or validated session token:
# X-Session-Id: <anonymous-session-id>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "items": [
    {
      "item_id": "item-123",
      "title": "Noise Cancelling Headphones",
      "score": 0.95,
      "reason_code": "similar_to_recent_view"
    }
  ],
  "next_cursor": "eyJvZmZzZXQiOjQwLCJ2IjoxfQ",
  "request_id": "req-9ab2",
  "model_version": "v15",
  "experiment_id": "exp-42"
}

POST /api/v1/events HTTP/1.1
Host: api.recservice.internal
Content-Type: application/json
Idempotency-Key: evt-7f3a
Authorization: Bearer <jwt-token>
# Anonymous requests omit Authorization and send a server issued or validated session token:
# X-Session-Id: <anonymous-session-id>

{
  "event_id": "evt-7f3a",
  "user_id": "u1",
  "item_id": "item-123",
  "action": "view",
  "engagement_duration_ms": 3600,
  "surface": "home",
  "request_id": "req-9ab2",
  "impression_id": "imp-31cd",
  "position": 1,
  "experiment_id": "exp-42",
  "model_version": "v15",
  "occurred_at": "2026-09-06T12:00:00Z"
}

HTTP/1.1 202 Accepted
Content-Type: application/json

{
  "status": "queued",
  "event_id": "evt-7f3a"
}`;

const redisSchemaYaml = `# User Feature Entities
user:{uid}:embedding:
  type: Binary
  size: 512 bytes (128 floats * 4 bytes)
  scope: Hot active users only
  description: Dense user preference vector generated by the user tower for the active serving profile
user:{uid}:history:
  type: List
  scope: Hot active users only
  capacity: Last 100 interacted item IDs
  description: Recent product views, clicks, and purchases for session feature generation
user:{uid}:profile:
  type: Hash
  fields: { country: string, age_group: string, language: string, signup_date: string }
  description: Broad approved demographic segments for cold start and segment filtering

# Item Feature Entities
item:{iid}:embedding:
  type: Binary
  size: 512 bytes (128 floats * 4 bytes)
  description: Dense item attribute vector for hot catalog items. Full catalog vectors live in the ANN index
item:{iid}:stats:
  type: Hash
  fields: { conversion_rate: float, add_to_cart_rate: float, view_count: integer }
  description: Rolling engagement and conversion statistics updated asynchronously

# Ephemeral Operational Keys
recent_items:{uid}:
  type: Set
  ttl: 30 days
  description: Recently interacted item IDs used for recommendation deduplication
recommendation_candidates:{uid}:
  type: List
  ttl: 30 minutes
  description: Precomputed top candidate item IDs for active users`;

const modelArtifactsTree = `s3://models/retrieval-two-tower/v42/
  ├── user_embeddings.npy     (300M x 128 x 4 = ~150 GB)
  ├── item_embeddings.npy     (100M x 128 x 4 = ~50 GB)
  └── model_metadata.json

s3://models/collaborative-filtering/v42/
  └── matrix_factorization_embeddings.npy

s3://models/ranking-dnn/v15/
  ├── saved_model.pb
  └── model_config.json`;

const vectorIndexYaml = `vector_index_configuration:
  engine: Faiss / Milvus (HNSW index)
  catalog_size: 100M item embeddings (128 dimensional vectors)
  build_time: ~2 hours on a batch cluster (illustrative planning benchmark)
  search_latency: ~5ms for top-3,000 nearest neighbors at the index layer (illustrative benchmark)
  memory_footprint: ~65-75 GB per full index replica before replication, depending on HNSW parameters, allocator overhead, and metadata
  update_strategy: Nightly batch rebuild with streaming incremental inserts and updates for new or materially changed catalog items
  freshness_and_deletion: Versioned rebuilds, tombstones for removed items, and atomic index version swap with rollback to the previous validated version
  compatibility: Retrieval model version and ANN index version are validated as a pair before rollout or rollback`;

const featureStalenessYaml = `failure_scenario:
  event: User views "Noise Cancelling Headphones" at T=0
  action: Refreshes feed at T=5s while stream processing pipeline has not completed
  impact: Online feature store still reflects older preferences

mitigation_strategies:
  1_client_context:
    strategy: Client passes last_viewed_item_id directly in request context
    advantage: Ranking model consumes immediate interaction context without stream ingestion lag
  2_session_reranking:
    strategy: Re-ranking stage boosts items sharing categories, brands, or price bands with recently viewed products
    advantage: Instant adaptation to fast session interest shifts
  3_bounded_freshness_sla:
    strategy: Target streaming propagation under 30 seconds via Apache Flink
    advantage: Stale intervals remain brief for the majority of active sessions`;

const popularityBiasYaml = `exploration_budget:
  exploitation_allocation: "90% of feed slots assigned to model scored recommendations maximizing expected reward"
  exploration_allocation: "10% of feed slots reserved for exploratory items from underexposed catalog tiers"

bandit_strategy:
  algorithm: Thompson Sampling with Bayesian multi armed bandits
  state: Each eligible exploration arm or item tracks a Beta distribution parameterized by observed successes and failures
  selection: Draw random sample from each item posterior distribution and rank by sampled value
  outcome: Balances exploration of uncertain items against exploitation of proven high performers`;

const batchVsRealtimeYaml = `hybrid_serving_tier:
  batch_generation: Precomputes candidate sets of 500 items every 30 minutes for active users or high traffic segments as a fast path and fallback
  real_time_scoring: Re-scores candidates using fresh contextual features on every request
  business_reranking: Applies diversity, deduplication, inventory, region, price, and policy eligibility filters per request

performance_profile:
  total_serving_latency: ~150 ms for an uncached representative planning path including service and network overhead, while production SLO is enforced separately
  component_latency_budget: ~110 ms for an illustrative component benchmark of feature fetch, ANN retrieval, GPU ranking, and business re ranking
  feature_freshness: Ranking consumes real time signals including last viewed item, session interaction history, and time of day`;

const gpuInferenceYaml = `inference_batching:
  strategy: Vectorized tensor scoring of 5,000 candidate items in a single forward pass
  gpu_parallelism: 5,000 item scores completed in ~50ms (compared to sequential CPU evaluation requiring ~5s, stated as a benchmark assumption)

benchmark_latency_breakdown:
  redis_feature_fetch: 20ms
  ann_candidate_generation: 30ms
  gpu_batch_ranking: 50ms
  business_reranking: 10ms
  total_benchmark_path: ~110ms
  note: This 110ms figure is a separate large batch benchmark, not the production p95 end to end SLO`;

const realtimeFeaturePipelineYaml = `stream_processing_pipeline:
  event_ingestion: User action published to Kafka topic
  stream_computation: Apache Flink consumes event and executes three incremental updates:
    1_embedding_update: Adjusts lightweight user session embedding features in under 5ms and writes to Redis
    2_counter_increment: After atomic event_id deduplication and mutation, increments user:{uid}:category_interaction_count:electronics once per accepted event
    3_session_append: After atomic event_id deduplication and mutation, appends item_id to user:{uid}:session_history once per accepted event

replay_safety:
  deduplication_key: event_id
  strategy: For Flink, keep deduplication state and derived feature updates in checkpointed operator state where possible. For Redis, apply the deduplication marker and dependent counter or list mutation in one atomic Lua function or transaction so a crash cannot mark an event processed before its mutation succeeds
  external_write_rule: Do not claim exactly once for a non transactional external sink unless the mutation is idempotent or atomically coupled to deduplication. Kafka retries must not double count or duplicate session history
  dedupe_retention: Retain deduplication state for at least the event replay or retry window, and extend it when the source retention policy permits long replay

downstream_impact:
  subsequent_request: If the pipeline remains degraded until T+1 minute, the query service still reads the previous Redis embeddings and falls back to request context and cached candidates
  candidate_retrieval: Vector search retrieves candidates related to recent category and brand interactions
  ranking_execution: Ranker consumes updated interaction counts to adjust product scores

feature_freshness_tiers:
  real_time: Sub-minute latency for last viewed items, session history, and request time
  near_real_time: Sub-30-minute latency for updated user embeddings and rolling category preferences
  batch: Daily offline refreshes for broad demographics and long term historical aggregates`;

const abTestingYaml = `experiment_setup:
  control_group: 50% routed to current production model (v14)
  treatment_group: 50% routed to new candidate ranking model (v15)
  traffic_split: Deterministic hashing where hash(experiment_id + assignment_key) % 100 < 50
  duration: Minimum 7 days to account for day of week seasonality
  statistical_significance: p < 0.05 with minimum detectable effect of 0.5%
  assignment_key: user_id for logged in users or anonymous_session_id for anonymous users
  assignment: Sticky across sessions and supported devices for logged in users. For anonymous users, sticky within the anonymous session or an approved first party identifier
  integrity_checks: Sample ratio mismatch, assignment stickiness, bot and spam exclusion, complete exposure logging, and model version attribution
  analysis_plan: Predefine attribution windows and stopping rules. Use sequential testing controls if results are inspected before the planned horizon

metric_framework:
  primary_metric: Conversion rate per eligible recommendation session
  secondary_metric: Click-through rate across recommendation surfaces
  guardrail_metric: Next-day user retention rate
  counter_metric: Catalog category diversity entropy

pitfall_mitigation:
  risk: Engagement trap where model over-optimizes for clickbait
  solution: Optimize for conversion quality, dwell time, explicit satisfaction, revenue, and retention rather than raw clicks`;

const evaluationReleaseYaml = `offline_evaluation:
  retrieval_metrics: Recall@100, Recall@500, Recall@3,000
  ranking_metrics: NDCG@20, conversion rate, revenue per session, calibration
  catalog_metrics: coverage, novelty, category diversity, eligibility coverage
  validation_set: Time based holdout with point in time feature reconstruction
  leakage_checks: Verify that features and labels only use information available before the prediction timestamp
  slice_checks: Region, device, user lifecycle stage, category, and traffic cohort performance
  policy_checks: Monitor recommendation coverage and outcome disparities across approved cohorts where applicable

release_gates:
  schema_compatibility: Feature schemas and model inputs must match the trained contract
  model_index_pair: Retrieval model version and ANN index version must be validated together
  shadow_validation: Compare candidate model outputs with production outputs before exposure
  canary: Start with a small traffic percentage and verify quality, latency, error rate, and guardrails
  rollback: Keep the previous validated model and index versions immediately available`;

const feedbackLoopsYaml = `bias_and_feedback_challenges:
  position_bias:
    observation: In a measured cohort, items displayed at slot 1 receive 10x more clicks than slot 5 even at similar relevance
    mitigation: Log exposure position and serving propensity, use counterfactual or inverse propensity weighting during training, and exclude displayed position from online predictive features unless the same feature semantics are intentionally reproduced at serving time

  popularity_feedback_loop:
    observation: Highly ranked items receive disproportionate exposure, accumulating engagement that inflates future scores
    mitigation: Deploy an exploration budget alongside inverse propensity weighting to normalize training sample weights

  rabbit_hole_effect:
    observation: A single niche interaction causes the model to dominate recommendations with similar products
    mitigation: Enforce catalog diversity constraints during re ranking, limiting consecutive same-category items to 3 and capping single-category representation at 40% of the feed`;

const privacyDataLifecycleYaml = `privacy_lifecycle:
  online_features: Delete user embeddings, history, profile attributes, recent interaction keys, and cached candidates for the affected identity
  vector_index: Tombstone deleted catalog items immediately where applicable, while removing user embeddings from online feature stores and rebuilding derived user or item artifacts when required
  offline_events: Apply the approved deletion or tombstone policy to interaction logs and exclude deleted identities from future training datasets
  derived_models: Rebuild or retrain artifacts when policy requires removal of deleted user influence
  data_minimization: Use only policy approved demographic and behavioral features for recommendation decisions
  access_control: Restrict raw interaction data and feature stores to the services and operators that require access`;

const observabilityYaml = `serving_observability:
  latency: p50, p95, p99 for feature fetch, ANN retrieval, ranking, reranking, and total request
  retrieval_quality: Sampled or offline Recall@K, candidate fill rate, ANN timeout rate, index version, and index freshness
  eligibility: Rejection rate by inventory, region, price, policy, and unavailable catalog metadata
  personalization: Feature freshness, fallback rate, cache hit rate, model score drift, and segment coverage
  experimentation: Traffic assignment integrity, guardrail regressions, conversion lift, diversity, and retention
  incident_alerts: Trigger alerts on sustained latency, feature staleness, index corruption, high fallback rate, or abnormal cohort behavior`;

const catalogEligibilityYaml = `eligibility_pipeline:
  prefilter: Apply cheap stable request constraints such as region, category, and policy before expensive ranking when possible
  ranking: Score candidates using the feature store and model features
  authoritative_check: Revalidate inventory, price, region, policy, and catalog active status immediately before response
  stale_data_policy: Never use a stale availability cache as the final purchase eligibility authority
  purchase_authority: Checkout or order placement must revalidate stock, price, and other purchase constraints because recommendation-time eligibility can become stale after the response
  fallback: If authoritative eligibility checks fail, remove affected items and fill from a validated fallback candidate pool`;

const commonApiErrors = buildApiErrors(["search"], []);
export const content: ProblemContent = {
  slug: "48-recommendation-system",
  quickCard: {
    kind: "hld",
    archetype: "A retrieve then rank funnel that cuts 100M catalog items to a top 20 without scoring the full catalog, with the latency budget split across Redis, ANN and GPU stages.",
    decisions: [
      { choice: "Two tower model with HNSW retrieval in Faiss", why: "Item embeddings are precomputed, so one user encoding drives a sublinear ANN lookup instead of 10M model evaluations per request." },
      { choice: "Three stage funnel of retrieval, ranking and re-ranking", why: "About 3,000 candidates shrink to 500 for GPU ranking, then diversity and eligibility rules pick the final 20." },
      { choice: "Kafka into Flink into a Redis online feature store", why: "Session features land within 30 seconds, and `event_id` dedup stops replays from double counting." },
      { choice: "Reserve 10% of slots for Thompson Sampling exploration", why: "New and underexposed items get impressions, which breaks the popularity feedback loop and feeds cold start." },
      { choice: "Revalidate stock, price, region and policy before responding", why: "Scores and cached candidates go stale, so checkout must revalidate rather than trust the recommendation." },
    ],
    numbers: [
      { label: "planning peak requests per second", value: "100K" },
      { label: "planning catalog size", value: "100M items" },
      { label: "candidate scores per second at peak", value: "50 million" },
      { label: "end to end API latency target", value: "< 100ms p95" },
    ],
    failures: [
      { what: "Feature store outage", fix: "Serve from a replicated or local cache, then degrade to popularity and catalog candidates, with eligibility checks still running." },
      { what: "Bad model or index deployment corrupts retrieval", fix: "Roll back to the previous validated index snapshot and model pair from S3, and serve popularity fallbacks meanwhile." },
      { what: "Feedback loop narrows the feed into a filter bubble", fix: "Raise exploration from 10% to 20%, enable diversity re-ranking and cap consecutive same-category items at 3." },
    ],
    followUps: [
      "How do you recommend to a brand new user or a newly listed item?",
      "A user clicks an item and refreshes five seconds later. How does the feed reflect it?",
      "How do you prove a new ranking model beats production before full rollout?",
    ],
  },
  category: "machine-learning",
  difficulty: "hard",
  companies: ["Amazon", "Google", "Netflix", "ByteDance"],
  apiErrorDomains: ["search"],
  relatedConcepts: ["20-stream-processing-basics", "12-caching-patterns-and-invalidation", "09-sharding-and-partitioning", "31-system-design-interview-patterns"],
  seniorDepth: {
    slug: "48-recommendation-system",
    targetLevel: "staff",
    sheetGuidance: {
      arch25:
        "In machine learning systems design interviews, clearly explain the retrieval and ranking funnel, two tower architecture, approximate nearest neighbor candidate generation, the role of the feature store, cold start strategies, and exploration vs exploitation trade offs using multi armed bandits. Demonstrate a complete understanding of the end to end serving pipeline rather than focusing solely on collaborative filtering.",
      arch50:
        "Add real time feature freshness, A/B testing infrastructure, model serving latency budgets, and re ranking for diversity.",
      arch75:
        "At the staff level, analyze training and serving skew, embedding drift over time, feedback loops such as filter bubbles, catalog and inventory eligibility, privacy deletion paths, and the infrastructure cost of running billion scale approximate nearest neighbor indexes.",
    },
    preamble: {
      prompt:
        "Design a recommendation system for an ecommerce platform that suggests products to users. Support personalized recommendations for logged in users, reasonable defaults for new users (cold start), and balance exploitation (show what we know works) with exploration (discover new preferences). Handle 100M users and 10M products.",
      clarifyingQuestions: [
        {
          question:
            "What surfaces need recommendations, such as the homepage, product pages, or promotional emails?",
          why: "The homepage requires broad category coverage and personalization, whereas a product page can emphasize similar products, accessories, and compatible items, which requires different candidate signals.",
        },
        {
          question:
            "Are recommendations personalized in real time or updated periodically in batch?",
          why: "Session based recommendations respond to real time product views and clicks within seconds, whereas daily batch workflows compute collaborative filtering or retrieval embeddings offline with fundamentally different latency budgets.",
        },
        {
          question:
            "What interaction signals are available, such as clicks, purchases, ratings, or dwell time?",
          why: "Purchase signals are sparse but high intent, while click events are dense but noisy, which directly determines the training loss formulation and positive label definitions.",
        },
        {
          question:
            "How do we measure success, such as click through rate, conversion rate, revenue, or catalog diversity?",
          why: "Optimizing click through rate in isolation creates narrow filter bubbles, requiring multi objective ranking to balance engagement, revenue, and content diversity.",
        },
      ],
      inScope: [
        "Two tower model for retrieval",
        "ANN (Approximate Nearest Neighbor) candidate generation",
        "Ranking model (LTR) with feature store",
        "Catalog and inventory eligibility signals",
        "Cold start for new users and new items",
        "Explore/exploit balance (multi armed bandit)",
        "Real time and batch feature pipeline",
      ],
      outOfScope: [
        "Short video For You Page feeds and media upload or CDN distribution covered in TikTok (Short Video Platform)",
        "Full model training pipeline (GPU cluster, hyperparameter tuning)",
        "Content moderation of recommended items",
        "Ad auction / sponsored recommendations",
      ],
      assumptions: [
        "100M users, 10M products, 1B interactions/day",
        "Planning scale also targets 300M DAU, 100M catalog items, and 10B interactions/day",
        "100ms p99 core ranking budget for the recommendation API, with end to end NFRs of under 100ms p95 and under 200ms p99",
        "Return top-20 recommendations per request",
        "Logged-in users (80%) + anonymous (20%)",
      ],
    },
    probes: [
      {
        question: "Explain the two tower architecture and why it is used for retrieval.",
        answer:
          "The two tower architecture uses separate neural networks to map users and items into a shared low dimensional embedding space, typically using 128 dimensional float vectors. The user tower consumes user-level features including age, historical interactions, and request context. The item tower processes product attributes including category, price, and text description embeddings. During training, contrastive loss pulls positive pairs together when a user clicks or purchases an item, while pushing negative pairs apart using in-batch negatives. During inference, item embeddings are precomputed offline and indexed in an approximate nearest neighbor data structure. At query time, the online service encodes the user context once, performs an approximate nearest neighbor lookup, and retrieves the top-K candidate items in under 10 milliseconds. Scoring one user against all 10 million products with a single monolithic model would require 10 million candidate evaluations per request, which is incompatible with the online latency budget. The two tower formulation reduces candidate retrieval to one online user encoding followed by approximate vector search that is sublinear in practice. HNSW provides sublinear approximate search behavior in practice, but exact latency and recall depend on graph parameters, data distribution, and workload. A known trade off is the absence of explicit user item interaction cross features during retrieval, which is addressed downstream by the scoring ranker.",
        level: "senior",
      },
      {
        question: "How does ANN candidate generation work at scale?",
        answer:
          "Brute-force candidate generation computes cosine similarity against all 10 million item embeddings, requiring 10 million by 128 floating-point operations per request, which violates online latency budgets. Production systems deploy approximate nearest neighbor algorithms to trade bounded recall loss for sublinear lookup behavior. Hierarchical Navigable Small World (HNSW) constructs multi layer proximity graphs and can achieve over 95% recall@100 when tuned for the target workload. Inverted File Index (IVF) partitions item vectors into 1,000 centroid clusters to evaluate only the nearest Voronoi cells. Product quantization compresses high dimensional vectors into compact byte codes to accelerate distance computations. In the online serving path, the user embedding queries a Faiss or ScaNN vector index to retrieve the top 500 candidate items within 5 to 10 milliseconds. The vector index is rebuilt daily in batch mode, supplemented by real time incremental inserts for newly published catalog items. Vector shards use a balanced routing key to keep index working sets manageable. Apply category filtering at query time when the request includes a category constraint rather than hard partitioning the entire catalog by category, which can reduce recall. A target greater than 95% recall@500 relative to exhaustive brute-force search can be sufficient when the subsequent ranking stage rescores and reorders these candidates with rich cross features. The correct target should be validated against business lift and serving cost.",
        level: "senior",
      },
      {
        question: "What does the ranking stage do and what features does it use?",
        answer:
          "The ranking stage receives the 500 candidate items returned by approximate nearest neighbor retrieval, computes fine grained cross features for each candidate, and outputs the top 20 ranked items. Modern ranking architectures utilize gradient boosted decision trees like XGBoost or LightGBM, or deep cross networks (DCN) to learn nonlinear feature interactions. Features fetched from the feature store fall into three categories: user features including historical purchases, average item spend, and category affinities. Item features include price, customer review rating, rolling popularity, and available inventory. Explicit cross features include user category affinity multiplied by item category, price tier compatibility, and historical co purchase rates. A feature store such as Feast or Tecton unifies feature serving by combining daily batch computed aggregates with real time streaming features such as the user's last 5 product views in the active session. The ranking latency budget allocates approximately 50 milliseconds to batch fetch a compact set of roughly 50 directly served feature values per candidate across the 500 candidates and execute batch model inference, avoiding a separate network round trip per feature. After model scoring, a final re ranking phase enforces critical business constraints, including category diversity enforcement, deduplication, promotional boosting, and out of stock item filtering.",
        level: "senior",
      },
      {
        question: "How do you handle cold start for new users and new items?",
        answer:
          "Cold start mitigation targets two distinct lifecycle scenarios: new users without interaction logs and new items lacking engagement metrics. For a new user with no history, the system falls back to popularity based feeds showing trending products within the user's geographic region, demographic based heuristics using approved broad regional, language, and age segments to estimate category affinities, or content based heuristics seeded during signup onboarding surveys. For a new item without interaction history, the item tower still generates an embedding from static product attributes including category, price, and catalog description embeddings. New catalog inventory receives a dedicated exposure boost within an exploration budget managed by a multi armed bandit. As a new user accumulates signals, an automated warm-up transition blends popularity and personalized recommendations, transitioning from an 80/20 popularity bias down to a 20/80 ratio over the user's first two weeks and 10 recorded interactions. Maintaining an active popularity baseline ensures a nonempty response when baseline inventory is available.",
        level: "senior",
      },
      {
        question: "How do you balance explore vs exploit?",
        answer:
          "Exploitation presents items that the model predicts the user is most likely to click or purchase in order to maximize immediate expected reward, whereas exploration introduces novel or underexposed items to gather feedback and reduce uncertainty about user tastes. Production systems implement multi armed bandits through epsilon-greedy strategies that allocate a fixed percentage of slots to exploration, Thompson Sampling that draws samples from Bayesian posterior distributions, or contextual bandits like LinUCB that explore based on parameter uncertainty in specific feature contexts. In practice, after the ranking model produces the top 20 items, the serving layer swaps 2 slots (representing a 10% exploration budget) with exploration candidates drawn from novel categories, new catalog uploads, or underexposed inventory. Click-through rates on exploration slots are logged and monitored separately. If exploration CTR exceeds exploitation CTR for a user segment, it may indicate that the core ranking model is missing relevant inventory for that segment and should be investigated. To prevent filter bubbles, a downstream diversity re ranking algorithm targets at least 3 distinct product categories within the final top 20 recommendations when sufficient eligible inventory exists.",
        level: "staff",
      },
      {
        question: "Describe the feature store architecture.",
        answer:
          "A feature store serves as the centralized management and serving infrastructure for machine learning features across offline training and online inference. The offline store, backed by Amazon S3 or BigQuery, stores historical batch computed features such as 30-day user average purchase prices and item click through rates, calculated on a daily schedule using Apache Spark. The online store, implemented in Redis or DynamoDB, delivers sub 5 millisecond read latencies for real time model scoring. It is materialized from offline features and augmented with streaming signals rather than treating the offline store as a synchronous dependency. A streaming engine like Apache Flink processes Kafka event streams to compute in-session features, including the user's last 5 product views and active engagement duration. Point-in-time correctness ensures that offline training datasets reconstruct exact historical feature values at the timestamp of interaction, preventing data leakage from the future. A feature registry governs schemas, ownership, and freshness service-level agreements, providing consistent definitions such as daily refreshed user_purchase_count_30d alongside real time user_last_5_views with a 30-second time to live.",
        level: "staff",
      },
      {
        question: "How do you detect and prevent training and serving skew?",
        answer:
          "Training and serving skew occurs when features observed by a model during production inference diverge from the distributions or calculation logic used during offline training, degrading production model performance. Primary causes include disparate codebases for batch ETL and low latency online feature computation, point in time feature leakage during training dataset construction, and feature freshness lag where training relies on historical snapshots while serving operates on real time aggregates. Prevention requires unifying feature transformation logic into a single shared library invoked by both batch and streaming pipelines, enforcing identical feature retrieval through a centralized feature store, and deploying shadow scoring pipelines where serving requests are asynchronously logged and scored against offline pipelines to trigger alerts when feature divergence exceeds 1% for the monitored fields. Continuous evaluation compares offline validation metrics such as AUC and NDCG against online A/B test results. Automated data drift monitors track Population Stability Index (PSI), with 0.2 used as an illustrative retraining alert threshold that should be calibrated to the feature and workload.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Popularity and content based baseline",
        description:
          "Batch jobs in Apache Spark compute popular products per category daily. Content based matching links product categories, brands, and attributes with logged preferences. Redis caches the top-100 items per category to provide a low latency, rule based baseline without machine learning complexity.",
        components: [
          "Spark batch jobs",
          "Redis cache",
          "Category trending",
          "Content-based matching",
          "A/B test framework",
        ],
        trigger: "CTR plateaus on popularity baselines, necessitating personalization from user interaction logs",
      },
      {
        phase: "Phase 2: Two tower retrieval and learning to rank scoring",
        description:
          "A two tower contrastive model trained on view, click, add to cart, and purchase logs generates dense embeddings, utilizing a Faiss approximate nearest neighbor index for candidate retrieval. An XGBoost learning to rank model scores candidates using batch features from Feast, with an epsilon greedy multi armed bandit maintaining exploration. Models and vector indices undergo daily offline retraining and rebuilds.",
        components: [
          "Two tower model",
          "Faiss ANN index",
          "XGBoost ranker",
          "Feast feature store",
          "ε-greedy explore",
        ],
        trigger: "Batch only personalization can no longer meet the serving latency or freshness targets, requiring streaming features and incremental index updates",
      },
      {
        phase: "Phase 3: Real time personalization and multi objective ranking",
        description:
          "A streaming feature pipeline powered by Apache Flink maintains session level product features in real time, accompanied by incremental approximate nearest neighbor index updates for newly added catalog items. A multi objective ranker balances conversion, revenue, and diversity, while contextual bandits optimize exploration. Dedicated GPU inference clusters power real time ranking, and shadow scoring detects training serving skew.",
        components: [
          "Flink streaming features",
          "Incremental ANN",
          "Multi objective ranker",
          "Contextual bandit",
          "GPU serving",
          "Shadow scoring",
        ],
        trigger: "Model complexity exceeds the tested CPU serving capacity, requiring a dedicated GPU inference cluster",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Recommendation API latency",
          target: "< 100ms p95, < 200ms p99",
          rationale: "The homepage synchronously blocks on recommendation retrieval, making latency directly visible to end users.",
        },
        {
          metric: "Feature freshness (real time)",
          target: "< 30s",
          rationale: "In session user clicks must update candidate filtering within the active browsing session.",
        },
        {
          metric: "ANN index freshness",
          target: "< 24h",
          rationale: "Newly published catalog items must enter candidate retrieval pools within 24 hours. Incremental inserts can make fresh items available sooner.",
        },
        {
          metric: "Recommendation quality KPI",
          target: "Example launch threshold: > 5% relative conversion lift vs baseline with no guardrail regression",
          rationale: "Recommendation quality is a product KPI rather than a reliability SLO. Launch decisions should combine the primary business metric with retention, diversity, and coverage guardrails.",
        },
      ],
      incidents: [
        {
          scenario: "Feature store outage causes ranker to return default scores",
          detection:
            "Feature retrieval error rate exceeds 50%, recommendation quality drops, and automated conversion and click through monitoring triggers an alert.",
          mitigation:
            "Bypass expensive ranking cross features when safe, serve bounded retrieval candidates or cached popularity baselines, page the on-call engineer, and inspect Redis health before initiating a controlled failover.",
        },
        {
          scenario: "Vector index corruption following bad model deployment",
          detection:
            "Category coverage collapses, the same small set of items appears across unrelated user cohorts, and offline NDCG metrics collapse.",
          mitigation:
            "Roll back to the previous versioned index snapshot in Amazon S3, disable the updated model artifact, serve popularity fallbacks, and initiate a post mortem review of index validation deployment gates.",
        },
        {
          scenario: "Feedback loop induces narrow filter bubbles",
          detection:
            "Category entropy within the top 20 items falls below 2, and cohort analysis reveals narrowing user engagement breadths.",
          mitigation:
            "Increase the exploration budget from 10% to 20%, activate the diversity re ranking filter, inject serendipity candidates, and schedule offline model retraining with a diversity penalty loss term.",
        },
      ],
      costDrivers: [
        "Vector index memory: 100 million items with 128 dimensions at 4 bytes per float require 51.2 GB of raw vector storage before graph index, allocator, and replica overhead.",
        "Redis feature store memory: 100 million registered users with 50 features at 8 bytes each would require roughly 40 GB of raw payload storage. The hot active working set is normally smaller, and Redis object overhead and replication add further capacity requirements.",
        "GPU inference clusters: scoring 500 candidates across 100,000 requests per second can be a dominant compute cost.",
        "Training pipeline infrastructure: daily Spark feature generation and GPU deep neural network retraining cost approximately $5,000 to $10,000 per run at scale, as an illustrative cost assumption.",
      ],
      multiRegion:
        "Recommendation models operate regionally because catalog inventory, user behavior, and regional licensing differ by market. Each region deploys dedicated approximate nearest neighbor indexes and Redis feature stores. Global deep neural networks can train across permitted fleet-wide interaction data, supplemented by optional regional fine-tuning. Cross-region routing boundaries prevent serving catalog recommendations that violate local inventory, currency, pricing, licensing, privacy, or regulatory rules.",
    },
  },
  title: "Design an Ecommerce Recommendation System",
  order: 48,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Recommendation systems solve a multi stage retrieval and ranking problem rather than scoring every catalog item on demand. When scoping the architecture with an interviewer, confirm the candidate generation boundaries, ranking criteria, cold start expectations, and explore-vs-exploit diversity requirements.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              In an interview, introduce the multi stage funnel early, highlighting approximate nearest neighbor retrieval in roughly 10 milliseconds followed by a representative 40 millisecond ranking target over approximately 500 candidates. The separate 50 millisecond GPU benchmark covers a larger 5,000 item scoring batch, so the figures describe different capacity targets.
            </p>
          </div>
          <ul>
            <li>
              <strong>Personalized recommendations</strong>: Generate relevant item suggestions tailored to each user interaction history and preference profile.
            </li>
            <li>
              <strong>Multiple surfaces</strong>: Deliver contextual recommendations across distinct product surfaces, including the homepage feed, product similarity modules, trending modules, category pages, and promotional surfaces.
            </li>
            <li>
              <strong>Real time signals</strong>: Ingest and incorporate recent user actions such as views, likes, and skips into session level recommendation features within seconds, with slower aggregate features following their documented freshness tier.
            </li>
            <li>
              <strong>Cold start handling</strong>: Provide engaging recommendations for newly registered users without historical data as well as newly published catalog items.
            </li>
            <li>
              <strong>Catalog diversity</strong>: Prevent repetitive filter bubbles by ensuring recommended lists expose users to varied product categories, brands, and price bands.
            </li>
            <li>
              <strong>Recommendation explainability</strong>: Present clear attribution cues alongside recommendations, such as &quot;Similar to products you viewed&quot; or &quot;Popular in your area&quot;.
            </li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Nonfunctional Requirements",
      icon: "◈",
      content: (
        <>
          <p>
            The system must target under 100 milliseconds for p95 recommendation responses and under 200 milliseconds for p99 responses while filtering millions of catalog items down to dozens of high relevance items. The representative component budget is approximately 110 milliseconds before additional platform overhead, so the serving tier must rely on parallelism, caching, and efficient execution paths to meet the end to end SLO.
          </p>
          <ul>
            <li>
              <strong>Low latency</strong>: Deliver online recommendation responses in under 100 milliseconds for p95 requests and under 200 milliseconds for p99 requests.
            </li>
            <li>
              <strong>High throughput</strong>: Sustain peak loads exceeding 100,000 recommendation requests per second across global regions.
            </li>
            <li>
              <strong>Feature and catalog freshness</strong>: Ingest real time engagement signals within seconds, and surface newly published catalog items within 24 hours of ingestion.
            </li>
            <li>
              <strong>Scalability</strong>: Scale horizontally to support over 300 million daily active users and a catalog of more than 100 million items.
            </li>
            <li>
              <strong>Hybrid offline and online processing</strong>: Decouple heavy batch model retraining schedules from low latency online inference and real time streaming feature pipelines.
            </li>
            <li>
              <strong>Rigorous experimentation</strong>: Support concurrent A/B testing infrastructure to validate model updates and ranking variants against live engagement guardrails.
            </li>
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
          <p>
            User volume, catalog size, and peak query throughput dictate whether the approximate nearest neighbor index fits within memory and how many candidates the ranking stage can evaluate. Because evaluating 100 million items on every request is impossible, the design sizes a multi stage funnel that retrieves roughly 3,000 candidates, applies cheap eligibility filters to select roughly 500 candidates for ranking, then applies authoritative eligibility checks before returning the top 20. At the 100K requests per second planning peak, ranking 500 candidates produces roughly 50 million candidate scores per second. Precomputed candidates remain an acceleration and fallback layer for active users rather than the final source of truth.
          </p>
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
          <section>
            <h3>Architecture Overview</h3>
            <p>
              When presenting this architecture, outline the multi stage funnel before detailing individual components. Candidate generation retrieves roughly 3,000 candidates and selects roughly 500 eligible candidates in the retrieval stage. The vector index layer targets under 10 milliseconds, while the representative end to end candidate generation budget is ~30 milliseconds. The ranking stage uses a cross feature scoring model with a representative ~40 millisecond target and a separate ~50 millisecond GPU batch benchmark for up to 5,000 scored items. Supporting workloads such as model training, feature backfills, and A/B test telemetry operate asynchronously through Kafka.
            </p>
            <p>
              User and item embeddings are trained offline, while catalog vectors are indexed in a vector store using FAISS and HNSW. Recommendations are served through a retrieve then rank pipeline backed by Redis for active user features and candidate caching. The candidate pool can combine two tower ANN retrieval with popularity, content based, similar item, or policy driven candidate sources before deduplication and ranking. Authoritative catalog and inventory systems provide current item metadata, price, stock, and eligibility signals at serving time. The synchronous read path avoids scoring the full catalog, instead recalling hundreds of candidates and ranking dozens within the stated latency targets.
            </p>
            <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
              <p className="text-sm text-muted">
                If an interviewer asks about collaborative filtering, clarify that matrix factorization operates as an offline retrieval or feature generation step, while online serving relies on approximate nearest neighbor retrieval followed by a scoring ranker and business eligibility checks.
              </p>
            </div>
            <AsciiDiagram diagram={architectureAscii} />
          </section>
          <section>
            <h3>Three Stage Pipeline</h3>
            <p>
              The recommendation workflow cascades through candidate generation, deep neural network scoring, and business rule filtering to balance low latency with precision:
            </p>
            <CodeBlock language="text" code={threeStagePipelineText} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Two Tower Embedding Generation</h3>
            <p>
              Candidate generation maps user interaction histories and item metadata into a unified embedding space, enabling approximate nearest neighbor retrieval at catalog scale:
            </p>
            <CodeBlock language="yaml" code={twoTowerDesign} />
          </section>

          <section>
            <h3>Cold Start: New Users and New Items</h3>
            <p>
              Cold start handling addresses the data deficit when new accounts join or new catalog items are published, preventing empty recommendation responses through tiered fallback strategies:
            </p>
            <CodeBlock language="yaml" code={coldStartDesign} />
          </section>

          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              The event streaming backbone decouples real time user interaction ingestion from asynchronous model training and feature store updates:
            </p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
          </section>

          <section>
            <h3>Catalog and Inventory Eligibility</h3>
            <p>
              Recommendation scores are not authoritative for availability. The serving path validates current inventory, region, price, policy, and catalog status against authoritative services before returning the final top 20 items:
            </p>
            <CodeBlock language="yaml" code={catalogEligibilityYaml} />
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
            <h3>Domain Types and Service Interfaces</h3>
            <p>
              The recommendation service defines structured TypeScript contracts for personalized request identity, contextual client parameters, opaque pagination cursors, and asynchronous interaction events:
            </p>
            <CodeBlock language="typescript" code={domainTypesCode} />
          </section>

          <section>
            <h3>Recommendation and Event Ingestion Endpoints</h3>
            <p>
              Clients retrieve ranked recommendations synchronously with opaque cursor based pagination and publish idempotent user interaction telemetry asynchronously:
            </p>
            <CodeBlock language="http" code={apiEndpointsCode} />
          </section>

          <section>
            <h3>Common Error Responses</h3>
            <p>
              The API gateway returns standardized error codes when clients provide invalid pagination cursors, exceed rate limits, or encounter backend timeouts:
            </p>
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
            <h3>Feature Store (Redis)</h3>
            <p>
              Redis functions as the low latency online feature store, serving batch materialized features, selected hot item vectors, user attributes, and real time interaction counters in under 5 milliseconds:
            </p>
            <CodeBlock language="yaml" code={redisSchemaYaml} />
          </section>

          <section>
            <h3>Model Artifacts (Amazon S3)</h3>
            <p>
              Amazon S3 stores versioned retrieval and ranking model artifacts, frozen neural graph checkpoints, and precomputed collaborative filtering embeddings produced by offline training pipelines:
            </p>
            <CodeBlock language="text" code={modelArtifactsTree} />
          </section>

          <section>
            <h3>Vector Index (Faiss / Milvus)</h3>
            <p>
              The candidate generation layer maintains a versioned approximate nearest neighbor index over catalog embeddings to support sub 10 millisecond index level similarity search:
            </p>
            <CodeBlock language="yaml" code={vectorIndexYaml} />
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
            <h3>Failure Modes and Mitigations</h3>
            <p>
              Production recommendation architectures isolate offline and online dependencies so failures in background training, feature stores, or vector indexes degrade recommendation quality without causing user facing outages:
            </p>
            <ContentTable headers={["Concern", "Solution"]} rows={faultToleranceRows} />
          </section>

          <section>
            <h3>1. Feature Staleness</h3>
            <p>
              When a user interacts with catalog items during an active session, streaming feature pipelines must ingest signals rapidly to prevent serving stale recommendations:
            </p>
            <CodeBlock language="yaml" code={featureStalenessYaml} />
          </section>

          <section>
            <h3>2. Popularity Bias and Exploration</h3>
            <p>
              Without active exploration, recommendation models reinforce historical popularity, creating rich get richer dynamics that starve new catalog items of user interactions:
            </p>
            <CodeBlock language="yaml" code={popularityBiasYaml} />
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
            <h3>Batch vs Real Time Recommendations</h3>
            <p>
              Balancing computation cost and personalization freshness requires a hybrid split between batch candidate generation and real time rescoring:
            </p>
            <CodeBlock language="yaml" code={batchVsRealtimeYaml} />
          </section>

          <section>
            <h3>Model Serving Infrastructure: GPU Inference</h3>
            <p>
              Evaluating complex neural ranking models across hundreds of candidates benefits from hardware acceleration and vectorized batch evaluation:
            </p>
            <CodeBlock language="yaml" code={gpuInferenceYaml} />
          </section>

          <section>
            <h3>Real Time Feature Pipeline</h3>
            <p>
              User interactions stream through Apache Kafka and Apache Flink to update feature states incrementally, improving responsiveness in subsequent requests:
            </p>
            <CodeBlock language="yaml" code={realtimeFeaturePipelineYaml} />
          </section>

          <section>
            <h3>Offline Evaluation and Release Gates</h3>
            <p>
              Offline evaluation catches retrieval, ranking, calibration, coverage, and slice regressions before production traffic is exposed to a new model or vector index:
            </p>
            <CodeBlock language="yaml" code={evaluationReleaseYaml} />
          </section>

          <section>
            <h3>Privacy and Data Lifecycle</h3>
            <p>
              Recommendation systems must propagate deletion and privacy decisions across online features, vector indexes, interaction logs, and derived model artifacts rather than deleting only the user profile:
            </p>
            <CodeBlock language="yaml" code={privacyDataLifecycleYaml} />
          </section>

          <section>
            <h3>Serving Observability</h3>
            <p>
              Production observability must connect infrastructure health to recommendation quality so that a low error rate does not hide degraded retrieval, eligibility, or personalization:
            </p>
            <CodeBlock language="yaml" code={observabilityYaml} />
          </section>

          <section>
            <h3>Related Problems and Core Concepts</h3>
            <p>
              Recommendation pipelines connect closely with large scale streaming, search ranking, caching, and experimentation architectures:
            </p>
            <ul>
              <li>
                <Link prefetch={false} href="/system-design/problems/45-tiktok" className="content-internal-link">
                  TikTok (Short Video Platform)
                </Link>: Applies the same retrieval and ranking funnel to a high scale personalized feed with real time behavioral signals.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/65-video-recommendation-engine" className="content-internal-link">
                  Video Recommendation Engine
                </Link>: Deep dive into candidate generation, collaborative filtering at scale, and streaming interaction feature stores.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/101-search-ranking-learning-to-rank" className="content-internal-link">
                  Search Ranking (Learning to Rank)
                </Link>: Explores gradient boosted decision trees, point in time feature generation, and offline to online evaluation frameworks.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/18-music-streaming" className="content-internal-link">
                  Music Streaming Platform
                </Link>: Demonstrates collaborative filtering matrix factorization and personalized recommendations integrated with large scale item delivery.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">
                  Stream Processing Basics
                </Link>: Core primitives for stateful stream computing, windowing, and incremental state aggregation using Apache Flink.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">
                  Caching Patterns and Invalidation
                </Link>: Strategies for low latency Redis feature caching, TTL management, and active user recommendation buffering.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">
                  Sharding and Partitioning
                </Link>: Partitioning strategies for scaling vector indexes, Redis feature stores, and Kafka event topics across clusters.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">
                  System Design Interview Patterns
                </Link>: Foundational frameworks for scoping requirements, structuring funnels, and managing latency budgets during senior interviews.
              </li>
            </ul>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <p>
              Follow this structured pacing to guide the conversation smoothly across candidate retrieval, neural ranking, real time feature streaming, business eligibility, and edge cases:
            </p>
            <ul>
              <li>
                <strong>25 minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50 and arch75 depth unless the interview targets staff level.</p>
                <ul className="minute-cut-list">
                  <li>Frame the challenge as a machine learning system design where retrieval narrows millions of items to hundreds and ranking orders the survivors (5 minutes).</li>
                  <li>Illustrate the two tower funnel, walking through user and item embedding generation, approximate nearest neighbor vector recall, and cross feature ranking (6 minutes).</li>
                  <li>Explain the dual role of the feature store in uniting offline batch feature tables with real time streaming signals from Kafka (5 minutes).</li>
                  <li>Address cold start strategies, explaining popularity fallbacks for new accounts and catalog attribute embeddings for newly published products (5 minutes).</li>
                  <li>For staff level discussions, detail exploration vs exploitation bandits, A/B experimentation frameworks, and diversity constraints during re ranking (4 minutes).</li>
                </ul>
              </li>
              <li>Structure the architecture as a multi stage funnel that progresses from candidate retrieval narrowing millions of items down to hundreds, through neural ranking, and finally to business rule re ranking.</li>
              <li>Generate candidates with two tower embeddings and approximate nearest neighbor search using FAISS or HNSW, explaining that brute force scoring across the entire catalog violates the strict latency budget.</li>
              <li>Precompute the top 500 candidates in periodic batch jobs every 30 minutes, and rescore candidates on every request using real time features from Redis such as recently viewed items and session interaction history.</li>
              <li>Serve ranking inference on GPU clusters using request batching. At the planning peak of 100,000 requests per second and 500 ranked candidates per request, the system evaluates roughly 50 million candidate scores per second. The 5,000 score benchmark at roughly 50 milliseconds represents about 100,000 candidate scores per second per benchmark worker, implying roughly 500 workers before headroom, batching inefficiency, and failover capacity.</li>
              <li>Inject exploration and exploitation balance during re ranking by reserving 10% to 15% of presentation slots for new products to resolve cold start and gather vital engagement data.</li>
              <li>Stream user actions through Kafka to Apache Flink to update dynamic session features and rolling category counters within 1 minute of an observed interaction event. The 10 billion daily interaction planning volume averages roughly 115.7 thousand events per second before peak factor and retry overhead, which guides Kafka partition and Flink capacity planning.</li>
              <li>State the end to end latency budget explicitly: allocate 20ms for feature fetching, 30ms for vector search, 50ms for GPU ranking inference, and 10ms for business re ranking, totaling approximately 110 milliseconds.</li>
              <li>Avoid the common pitfall of proposing a single monolithic model that scores the full catalog on each request, because interviewers expect a clear separation between lightweight retrieval, deep ranking, and business eligibility.</li>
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
            <h3>Collaborative vs Content Based vs Hybrid Filtering</h3>
            <p>
              Candidate generation architectures navigate fundamental trade offs between serendipitous discovery, behavioral coverage, and item metadata quality:
            </p>
            <ContentTable
              headers={["Approach", "How", "Pros", "Cons"]}
              rows={[
                {
                  approach: "Collaborative",
                  how: '"Users like you also liked item X"',
                  pros: "Discovers unexpected interests across disparate categories",
                  cons: "Suffers from cold start for new users and exhibits strong popularity bias",
                },
                {
                  approach: "Content Based",
                  how: '"Similar attributes to items you previously engaged with"',
                  pros: "Handles new items when usable catalog attributes exist and provides transparent explainability",
                  cons: "Limited serendipity with a tendency toward overspecialization",
                },
                {
                  approach: "Hybrid",
                  how: "Multiple candidate generation towers feeding a unified ranker",
                  pros: "Combines diverse candidate pools with high personalization accuracy",
                  cons: "Higher operational complexity across multiple model training and feature pipelines",
                },
              ]}
            />
          </section>

          <section>
            <h3>A/B Testing: How to Validate Model Changes</h3>
            <p>
              Validating algorithmic updates in production requires strict statistical discipline to ensure model changes improve business outcomes and long term user value rather than short term click behavior:
            </p>
            <CodeBlock language="yaml" code={abTestingYaml} />
          </section>

          <section>
            <h3>Feedback Loops and Position Bias</h3>
            <p>
              Production recommendation systems continuously influence user behavior, creating systematic biases and feedback loops that can degrade model accuracy over time:
            </p>
            <CodeBlock language="yaml" code={feedbackLoopsYaml} />
          </section>
        </div>
      ),
    },
  ],
};
