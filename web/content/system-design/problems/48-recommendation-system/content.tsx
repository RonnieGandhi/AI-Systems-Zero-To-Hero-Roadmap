import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "DAU", calculation: "Given", value: "300M" },
  { metric: "Rec requests / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "100K" },
  { metric: "Items in catalog", calculation: "Given", value: "100M" },
  { metric: "User-item interactions / day", calculation: "Given", value: "10B" },
  { metric: "Model size", calculation: "Given", value: "10-50 GB" },
  { metric: "Feature store entries", calculation: "Given", value: "300M users + 100M items" },
  { metric: "Candidate generation latency", calculation: "Given", value: "< 50 ms" },
  { metric: "Ranking latency budget", calculation: "Given", value: "< 100 ms" },
];

const faultToleranceRows = [
  { concern: "Model serving failure", solution: "Fallback to previous model version (blue-green deploy)" },
  { concern: "Feature store down", solution: "Serve from cached feed; degrade to popularity-based recs" },
  { concern: "ANN index stale", solution: "Rebuild nightly; new items get guaranteed exposure via exploration" },
  { concern: "Training data poisoning", solution: "Filter bot/spam interactions before training" },
  { concern: "Cold start", solution: "Demographics + onboarding survey + exploration" },
  { concern: "Filter bubble", solution: "10% of recommendations are random exploration items" },
];



const kafkaEventDesign = `Topic: user-events
  Partitions: 256
  Partition key: user_id (keeps per-user interaction history ordered)
  Retention: 14 days (training data + real-time feature updates)
  Replication factor: 3, min.insync.replicas: 2

Producer: API services on user actions (watch, like, skip, subscribe)
  Event: { event_id, user_id, item_id, action, watch_duration_ms, context, timestamp }

Consumer groups:
  1. feature-updater — Flink updates Redis user:{uid}:profile in real time
  2. training-etl — Spark batch → S3 Parquet for offline DNN retrain
  3. embedding-trainer — daily collaborative filtering embedding refresh

Online path: GET /recommendations reads Redis feature store (no Kafka on read path)
Offline path: user-events → model training → TF Serving canary deploy
DLQ: user-events-dlq; alert when feature-updater lag > 120s`;

const commonApiErrors = buildApiErrors(["search"], []);
export const content: ProblemContent = {
  slug: "48-recommendation-system",
  category: "machine-learning",
  difficulty: "hard",
  companies: ["Netflix","ByteDance","Google","Amazon"],
  apiErrorDomains: ["search"],
  relatedConcepts: ["20-stream-processing-basics","12-caching-patterns-and-invalidation","09-sharding-and-partitioning","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "48-recommendation-system",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch25": "ML systems design — nail the retrieval→ranking funnel, two-tower architecture, ANN candidate generation, feature store role, cold start, and explore/exploit (multi-armed bandit). Show you know the pipeline, not just collaborative filtering.",
    "arch50": "Add real-time feature freshness, A/B testing infrastructure, model serving latency budgets, and re-ranking for diversity.",
    "arch75": "Staff: discuss training/serving skew, embedding drift, feedback loops (filter bubble), and cost of billion-scale ANN."
  },
  "preamble": {
    "prompt": "Design a recommendation system for an e-commerce platform that suggests products to users. Support personalized recommendations for logged-in users, reasonable defaults for new users (cold start), and balance exploitation (show what we know works) with exploration (discover new preferences). Handle 100M users and 10M products.",
    "clarifyingQuestions": [
      {
        "question": "What surfaces need recommendations — homepage, product page, email?",
        "why": "Homepage needs diverse categories; product page needs similar items — different models/pipelines."
      },
      {
        "question": "Real-time personalization or batch-updated?",
        "why": "Session-based (real-time clicks) vs daily batch (collaborative filtering matrix) — different latency budgets."
      },
      {
        "question": "What signals do we have — clicks, purchases, ratings, dwell time?",
        "why": "Purchase signal is sparse but high-quality; click is dense but noisy. Drives training data design."
      },
      {
        "question": "How do we measure success — CTR, conversion, revenue, diversity?",
        "why": "Optimizing CTR alone creates filter bubble; need multi-objective ranking."
      }
    ],
    "inScope": [
      "Two-tower model for retrieval",
      "ANN (Approximate Nearest Neighbor) candidate generation",
      "Ranking model (LTR) with feature store",
      "Cold start for new users and new items",
      "Explore/exploit balance (multi-armed bandit)",
      "Real-time and batch feature pipeline"
    ],
    "outOfScope": [
      "Short-video FYP and upload/CDN loop (see #45 TikTok)",
      "Full model training pipeline (GPU cluster, hyperparameter tuning)",
      "Content moderation of recommended items",
      "Ad auction / sponsored recommendations"
    ],
    "assumptions": [
      "100M users, 10M products, 1B interactions/day",
      "100ms p99 latency budget for recommendation API",
      "Return top-20 recommendations per request",
      "Logged-in users (80%) + anonymous (20%)"
    ]
  },
  "probes": [
    {
      "question": "Explain the two-tower architecture and why it's used for retrieval.",
      "answer": "Two-tower: separate neural networks encode user and item into same embedding space (e.g., 128-dim vectors). User tower input: user features (age, history, context). Item tower input: product features (category, price, description embedding). Training: positive pairs (user clicked/bought item) pulled together; negative pairs pushed apart (in-batch negatives). Inference: pre-compute all item embeddings offline → store in ANN index. Online: encode user → ANN lookup → top-K candidates in <10ms. Why not one model scoring all user×item pairs? 100M × 10M = impossible. Two-tower reduces to O(1) user encoding + O(log N) ANN search. Limitation: no cross-features at retrieval stage (user×item interaction) — that's the ranker's job.",
      "level": "senior"
    },
    {
      "question": "How does ANN candidate generation work at scale?",
      "answer": "Brute-force: compute cosine similarity against all 10M item embeddings — 10M × 128 float ops = too slow. ANN algorithms: (1) HNSW (Hierarchical Navigable Small World): graph-based, O(log N) search, 95%+ recall@100. Used by Spotify, Pinterest. (2) IVF (Inverted File Index): cluster items into 1000 buckets, search nearest buckets. (3) Product quantization: compress embeddings for faster distance computation. Stack: user embedding → Faiss/ScaNN index → top-500 candidates in 5-10ms. Index rebuilt daily (batch) + incremental updates for new items. Sharded by item category for smaller indices. Recall@500 > 95% vs brute-force — acceptable because ranker re-scores anyway.",
      "level": "senior"
    },
    {
      "question": "What does the ranking stage do and what features does it use?",
      "answer": "Ranker: takes 500 ANN candidates, scores each with rich cross-features, returns top-20. Model: GBDT (XGBoost/LightGBM) or deep cross-network (DCN). Features from feature store: user (purchase history, avg price, category affinity), item (price, rating, popularity, inventory), cross (user-category affinity × item category, price match, co-purchase rate). Feature store (Feast/Tecton): serves pre-computed batch features (updated daily) + real-time features (last 5 clicks in session). Latency budget: 500 candidates × 50 features × model inference = 50ms. Re-ranking: after scoring, apply business rules (diversity, dedup same category, boost promoted items, filter out-of-stock).",
      "level": "senior"
    },
    {
      "question": "How do you handle cold start for new users and new items?",
      "answer": "New user (no history): fallback to popularity-based (trending in user's geo/category), demographic-based (age/gender → category affinity from population stats), or content-based (if signup preferences collected). New item (no interactions): content-based retrieval — item tower still works from product attributes (category, description embedding, price). Boost new items in explore bucket (multi-armed bandit). Warm-up: after 10 interactions, blend personalized + popular (80/20 → 20/80 over 2 weeks). Cold start is why you always keep a popularity baseline — never return empty.",
      "level": "senior"
    },
    {
      "question": "How do you balance explore vs exploit?",
      "answer": "Exploit: show items model predicts user will click/buy (maximize expected reward). Explore: show random/novel items to gather data (reduce uncertainty). Multi-armed bandit: ε-greedy (show explore item 10% of slots), Thompson Sampling (sample from posterior distribution), or contextual bandit (LinUCB — explore based on feature uncertainty). Implementation: ranker produces top-20 → swap 2 slots (10%) with explore candidates (random category, new items, underexposed inventory). Track explore slot CTR separately — if explore CTR > exploit for a segment, model is underfitting. Avoid filter bubble: diversity re-ranker ensures ≥3 categories in top-20.",
      "level": "staff"
    },
    {
      "question": "Describe the feature store architecture.",
      "answer": "Feature store: centralized serving layer for ML features. Offline store (S3/BigQuery): batch-computed features (user avg purchase price, item 30-day CTR) — computed daily by Spark. Online store (Redis/DynamoDB): low-latency serving (<5ms) — synced from offline store + real-time features. Real-time features: stream processing (Flink) computes session features (last 5 clicks, time on page) from Kafka event stream. Point-in-time correctness: training uses historical feature values (no future leakage). Feature registry: schema, owner, freshness SLA. Example: user_purchase_count_30d (batch, daily refresh), user_last_5_clicks (real-time, 30s TTL).",
      "level": "staff"
    },
    {
      "question": "Training/serving skew — how do you detect and prevent it?",
      "answer": "Skew: training features computed differently than serving features → model performs worse in production. Causes: (1) different code paths for batch vs online feature computation; (2) point-in-time violations in training data; (3) feature freshness lag (training uses yesterday's features, serving uses real-time). Prevention: (1) shared feature transformation library used in both training and serving; (2) feature store guarantees same values; (3) shadow scoring — run training pipeline features alongside serving and compare (alert on >1% divergence); (4) continuous evaluation: offline metrics (AUC, NDCG) vs online A/B metrics. Monitor: feature distribution drift (PSI > 0.2 → retrain alert).",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — Popularity + content-based baseline",
      "description": "Batch job computes trending products per category (Spark). Content-based: product category/tag matching for logged-in users with preferences. Redis cache for top-100 per category. No ML model — rule-based.",
      "components": [
        "Spark batch jobs",
        "Redis cache",
        "Category trending",
        "Content-based matching",
        "A/B test framework"
      ],
      "trigger": "CTR plateau on popularity; need personalization from interaction data"
    },
    {
      "phase": "Phase 2 — Two-tower retrieval + LTR ranking",
      "description": "Two-tower model trained on click/purchase data. Faiss ANN index for candidate generation. XGBoost ranker with feature store (Feast). Explore/exploit via ε-greedy. Daily model retrain + index rebuild.",
      "components": [
        "Two-tower model",
        "Faiss ANN index",
        "XGBoost ranker",
        "Feast feature store",
        "ε-greedy explore"
      ],
      "trigger": "100ms latency budget exceeded; need real-time features and incremental index updates"
    },
    {
      "phase": "Phase 3 — Real-time personalization at scale",
      "description": "Streaming feature pipeline (Flink) for session features. Incremental ANN index updates for new items. Multi-objective ranker (CTR + revenue + diversity). Contextual bandit for explore/exploit. Shadow scoring for skew detection. GPU inference for ranker.",
      "components": [
        "Flink streaming features",
        "Incremental ANN",
        "Multi-objective ranker",
        "Contextual bandit",
        "GPU serving",
        "Shadow scoring"
      ],
      "trigger": "Model complexity exceeds CPU serving capacity; need GPU inference cluster"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Recommendation API latency",
        "target": "< 100ms p99",
        "rationale": "Homepage blocks on recommendations — user-visible"
      },
      {
        "metric": "Feature freshness (real-time)",
        "target": "< 30s",
        "rationale": "Session clicks must influence same-session recommendations"
      },
      {
        "metric": "ANN index freshness",
        "target": "< 24h",
        "rationale": "New items appear in recommendations within 1 day"
      },
      {
        "metric": "Recommendation CTR (online)",
        "target": "> baseline +5%",
        "rationale": "Must beat popularity baseline to justify ML complexity"
      }
    ],
    "incidents": [
      {
        "scenario": "Feature store outage — ranker returns default scores",
        "detection": "Feature fetch error rate > 50%; recommendation quality drops; CTR alert",
        "mitigation": "Fallback to two-tower retrieval-only (no ranker features); serve popularity baseline; page on-call; feature store has Redis replica failover"
      },
      {
        "scenario": "ANN index corruption after bad model deploy",
        "detection": "Recommendation diversity drops to zero; same items for all users; NDCG offline metric crashed",
        "mitigation": "Rollback to previous index snapshot (S3 versioned); disable new model; serve popularity fallback; post-mortem on index validation gate"
      },
      {
        "scenario": "Feedback loop — filter bubble detected",
        "detection": "Category diversity in top-20 drops below 2; user cohort analysis shows narrowing preferences",
        "mitigation": "Increase explore rate (10% → 20%); enable diversity re-ranker; inject serendipity candidates; schedule model retrain with diversity loss term"
      }
    ],
    "costDrivers": [
      "ANN index storage: 10M items × 128-dim × 4 bytes ≈ 5 GB (modest)",
      "Feature store (Redis): 100M users × 50 features × 8 bytes ≈ 40 GB",
      "GPU inference for ranker: 500 candidates × 100 RPS = dominant compute cost",
      "Training pipeline (Spark/GPU): daily retrain ≈ $5-10K/run at this scale"
    ],
    "multiRegion": "Recommendations are regional — user history and inventory differ by market. Per-region ANN index and feature store. Global model training on all data; regional fine-tuning optional. Cross-region: don't serve US recommendations to EU users (inventory/regulatory differences)."
  }
} as any,
  title: "Design a Recommendation System (Netflix / TikTok Style)",
  order: 48,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>This is a retrieval-and-ranking problem, not a &quot;score every item&quot; problem. Ask candidate generation vs ranking scope with your interviewer. You&apos;ll want user-item interactions, offline model training, and real-time serving of ranked lists — confirm cold-start handling and whether explore/exploit (diversity) is in scope.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: name the two-stage funnel early — ANN recall in ~10ms, reranker on ~500 candidates in ~40ms; never brute-force the catalog.</p>
          </div>
          <ul>
          <li><strong>Personalized recommendations</strong>: Show content tailored to each user's taste</li>
          <li><strong>Multiple surfaces</strong>: Home feed, "Because you watched X", "Trending", category pages</li>
          <li><strong>Real-time signals</strong>: Incorporate recent user actions (watch, like, skip) within minutes</li>
          <li><strong>Cold start handling</strong>: Recommendations for brand-new users with no history</li>
          <li><strong>Diversity</strong>: Avoid filter bubbles; expose users to varied content</li>
          <li><strong>Explainability</strong>: "Because you watched Stranger Things" or "Trending in your area"</li>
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
          <p>Serving latency under 100ms with millions of candidates filtered down to dozens. Model freshness vs serving cost is the tension.</p>
          <ul>
          <li><strong>Low Latency</strong>: Recommendations served in &lt; 200 ms</li>
          <li><strong>High Throughput</strong>: Serve 100K+ recommendation requests/sec</li>
          <li><strong>Freshness</strong>: New content surfaced within hours of upload</li>
          <li><strong>Scalability</strong>: 500M+ users, 100M+ items (videos/movies/songs)</li>
          <li><strong>Offline + Online</strong>: Batch training (daily) + real-time feature updates</li>
          <li><strong>A/B Testable</strong>: Every model change tested via controlled experiments</li>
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
          <p>User count, item catalog size, and serving QPS tell you whether ANN fits in RAM and how wide the ranker pool must be. You cannot score 100M items per request — size the candidate funnel (recall ~500, rank ~50) and cache pre-computed feeds for active users.</p>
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
          <p>
            In the interview, name the two-stage funnel before drawing: candidate generation (ANN, ~500 items, &lt;10ms) then ranking (cross-network model, &lt;40ms). Everything else — training, feature backfill, A/B tests — stays async via Kafka.
          </p>
          <p>
            We train user and item embeddings offline, index the catalog in a vector store (FAISS/HNSW), and serve feeds through retrieve-then-rank with Redis caching for active users. The synchronous path never scores the full catalog — it recalls hundreds, ranks dozens, and returns in under 200ms.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: if they push on collaborative filtering alone, say matrix factorization is the offline training step — serving is always ANN + reranker.</p>
          </div>
          <AsciiDiagram diagram={architectureAscii} />
          <section>
            <h3>Three-Stage Pipeline</h3>
            <CodeBlock language="text" code={`1. Candidate Generation (ANN search) — 3K candidates in ~30ms
   Two-Tower Model: user_embedding · item_embeddings → ANN (HNSW in Faiss)

2. Ranking (DNN) — 5K items scored in ~50ms via GPU batch inference
   Deep neural network with ~200 features per (user, item) pair

3. Re-ranking (Business Rules) — Apply diversity, freshness, filters in ~10ms`} />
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
          <p>Walk the request path: recall → rank → filter → respond. Two-tower models are the standard interview pattern.</p>
          <section>
            <h3>Cold Start: New Users and New Items</h3>
            <CodeBlock language="text" code={`New user (no watch history):
  1. Demographics-based: recommend popular items for age group + region
  2. Onboarding survey: "What genres do you like?" → seed preferences
  3. Exploration-heavy: show diverse content, learn from first 10 interactions
  4. Bandits (explore/exploit): Multi-Armed Bandit selects between diverse candidates

New item (no engagement data):
  1. Content-based features: genre, tags, description, cast → predict similar items
  2. Creator signal: if creator's past items performed well → boost new item
  3. Guaranteed exposure: every new item gets shown to N users (e.g., 1000)
  4. Freshness boost in re-ranking: new items get score multiplier for first 48 hours`} />
          </section>

          <section>
            <h3>Embedding Generation: Two-Tower Model</h3>
            <CodeBlock language="text" code={`Tower 1 (User encoder):
  Input: user watch history, demographics, preferences
  Output: user_embedding (128-dim float vector)
  Architecture: Transformer encoder over watch sequence

Tower 2 (Item encoder):
  Input: item metadata (genre, tags, description), engagement stats
  Output: item_embedding (128-dim float vector)
  Architecture: MLP over concatenated features

Training: Contrastive learning (positive = watched to completion, negative = random)
Inference: dot_product(user_emb, item_embs) → HNSW ANN search → top 3K in ~10ms`} />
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
          <p>Show get-recommendations with user context parameters.</p>
          <section>
            <CodeBlock language="http" code={`GET /api/v1/recommendations?surface=home&count=20&cursor=0
→ 200 OK
{
  "items": [
    { "item_id": "movie-123", "title": "...", "score": 0.95,
      "reason": "Because you watched Stranger Things" },
    ...
  ],
  "cursor": "20"
}

POST /api/v1/events
{ "user_id": "u1", "item_id": "movie-123", "event": "watch_complete",
  "duration_sec": 3600, "timestamp": "..." }
→ 202 Accepted`} />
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
            <h3>Feature Store (Redis)</h3>
            <CodeBlock language="text" code={`user:{uid}:embedding     → Binary (128 floats × 4B = 512 bytes)
user:{uid}:history       → List (last 100 item_ids)
user:{uid}:profile       → Hash {country, age_group, language, signup_date}
item:{iid}:embedding     → Binary (512 bytes)
item:{iid}:stats         → Hash {completion_rate, like_rate, view_count}
watched:{uid}            → Set (item_ids watched, TTL: 30 days)
feed:{uid}               → List (pre-computed recommendations, TTL: 30 min)`} />
          </section>

          <section>
            <h3>Model Artifacts (S3)</h3>
            <CodeBlock language="text" code={`s3://models/collaborative-filtering/v42/
  ├── user_embeddings.npy     (300M × 128 × 4 = ~150 GB)
  ├── item_embeddings.npy     (100M × 128 × 4 = ~50 GB)
  └── model_metadata.json

s3://models/ranking-dnn/v15/
  ├── saved_model.pb
  └── model_config.json`} />
          </section>

          <section>
            <h3>Vector Index (Faiss/Milvus)</h3>
            <CodeBlock language="text" code={`HNSW index over 100M item embeddings (128-dim)
  Build time: ~2 hours on GPU
  Search time: ~5ms for top-3K nearest neighbors
  Memory: ~55 GB (embeddings + graph structure)
  Update: nightly rebuild or real-time incremental insert`} />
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
          <ContentTable headers={["Concern", "Solution"]} rows={faultToleranceRows} />

          <section>
            <h3>1. Feature Staleness</h3>
            <CodeBlock language="text" code={`User watches "The Conjuring" at T=0. Refreshes feed at T=5s → features still show old interests.

Mitigations:
  1. Client-side context: Pass last_watched_item_id in request headers
     Ranking model uses this as real-time context feature (no pipeline delay)
  2. Session-level re-ranking: Boost items similar to recently watched
  3. Accept 30-second delay: for most users, this is invisible`} />
          </section>

          <section>
            <h3>2. Popularity Bias: Rich Get Richer</h3>
            <CodeBlock language="text" code={`Solution: Exploration budget
  90% of feed: model-scored recommendations (exploitation)
  10% of feed: random items from underexposed pool (exploration)
  
  Thompson Sampling: Select exploration items using Bayesian bandits
    Each item has a Beta distribution of (successes, failures)
    Sample from each distribution → highest sample gets shown
    Balances exploration of uncertain items vs exploitation of known good ones`} />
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
            <h3>Batch vs Real-Time Recommendations</h3>
            <CodeBlock language="text" code={`Hybrid (Netflix/TikTok approach):
  Batch pre-computes candidate set (top 500) — updated every 30 min
  Real-time ranking re-scores candidates using latest features — per request
  Re-ranking applies business rules — per request
  
  Total latency: ~150 ms
  Freshness: ranking uses real-time features (last watched, time of day)`} />
          </section>

          <section>
            <h3>Model Serving Infrastructure: GPU Inference</h3>
            <CodeBlock language="text" code={`Batching: Score 5K items in ONE forward pass through the DNN.
  GPU parallelism: 5K scores in ~50ms (vs 5K × 1ms = 5s sequential)

Latency budget:
  Feature fetch: 20ms (Redis)
  Candidate generation: 30ms (ANN search)
  Ranking inference: 50ms (GPU batch)
  Re-ranking: 10ms
  Total: ~110ms`} />
          </section>

          <section>
            <h3>Real-Time Feature Pipeline</h3>
            <CodeBlock language="text" code={`User action → Kafka → Flink →
  1. Update user embedding (lightweight, < 5ms) → write to Redis
  2. Update engagement counters: INCR user:{uid}:genre_watch_count:horror
  3. Update session-level features: LPUSH user:{uid}:session_history {item_id}

Next request (at +1min): reads updated embedding → ANN returns horror-adjacent candidates
  → Ranking model uses updated genre counts → horror movies score higher

Feature freshness tiers:
  Real-time (< 1 min): last watched, session history, time of day
  Near-real-time (< 30 min): updated embeddings, genre preferences
  Batch (daily): user demographics, long-term preferences`} />
          </section>

          <section>
            <h3>Related problems</h3>
            <p>
              <strong>#45 TikTok</strong> applies this retrieval→rank funnel to short video with watch-time
              objectives and a full upload/CDN path. This article stays domain-agnostic (e-commerce CTR) — cross-link
              when comparing ranking objectives across surfaces.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Frame as ML systems design: retrieval narrows millions of items to hundreds, ranking orders them (5 min)</li>
                <li>Draw the two-tower funnel — user tower + item tower → ANN recall → cross-network ranker (6 min)</li>
                <li>Explain feature store role: offline batch features + real-time signals from Kafka (5 min)</li>
                <li>Cover cold start: popularity fallback for new users, content-based signals for new items (5 min)</li>
                <li>Staff only: explore/exploit bandits, A/B framework, and diversity constraints in reranking (4 min)</li>
              </ul>
            </li>
              <li>Structure the answer as a multi-stage funnel: candidate retrieval (millions → hundreds) → ranking → business-rule re-ranking.</li>
              <li>Generate candidates with two-tower embeddings and ANN search (FAISS/HNSW) — brute-force scoring every catalog item violates the latency budget.</li>
              <li>Pre-compute top-500 candidates in batch (every 30 min); re-score per request with real-time features from Redis (last watched, session history).</li>
              <li>Serve ranking inference on GPU with request batching — score 5K items in one forward pass (~50ms) instead of 5K sequential calls.</li>
              <li>Inject explore/exploit in re-ranking: reserve 10–15% of slots for new items to solve cold-start and gather engagement data.</li>
              <li>Stream user actions to Kafka → Flink to update embeddings and genre counters within 1 minute of a watch event.</li>
              <li>State latency budget explicitly: feature fetch (20ms) + ANN (30ms) + GPU rank (50ms) + re-rank (10ms) ≈ 110ms total.</li>
              <li>Common pitfall: proposing a single monolithic model that scores the full catalog per request — interviewers expect retrieval + rank separation.</li>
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
          <p>Collaborative vs content-based, batch vs real-time features, and explore/exploit.</p>
          <section>
            <h3>Collaborative vs Content-Based vs Hybrid</h3>
            <ContentTable
              headers={["Approach", "How", "Pros", "Cons"]}
              rows={[
                { approach: "Collaborative", how: '"Users like you liked X"', pros: "Discovers unexpected interests", cons: "Cold start; popularity bias" },
                { approach: "Content-Based", how: '"Similar to what you liked"', pros: "No cold start for items; transparent", cons: "Limited serendipity" },
                { approach: "Hybrid", how: "Multiple candidate sources, unified ranker", pros: "Best of all worlds", cons: "System complexity" },
              ]}
            />
          </section>

          <section>
            <h3>A/B Testing: How to Validate Model Changes</h3>
            <CodeBlock language="text" code={`Control group (50%): current production model (v14)
Treatment group (50%): new candidate model (v15)
Users deterministically assigned: hash(user_id) % 100 < 50

Key metrics:
  1. Primary: Watch time / session
  2. Secondary: CTR on recommendations
  3. Guardrail: Retention (did users come back next day?)
  4. Counter-metric: Diversity

Duration: Minimum 7 days
Statistical significance: p < 0.05, minimum detectable effect = 0.5%

Common pitfall: "Engagement trap" — model optimizes for clicks → clickbait
  Solution: Optimize for COMPLETION rate, not just clicks`} />
          </section>

          <section>
            <h3>Feedback Loops and Position Bias</h3>
            <CodeBlock language="text" code={`Problem 1: Position bias
  Items at position 1 get 10× more clicks than position 5.
  Solution: Remove position feature during training.

Problem 2: Popularity feedback loop
  Popular items → recommended more → more engagement → even more popular
  Solution: Exploration budget + Inverse propensity weighting

Problem 3: "Rabbit hole" effect
  User watches one conspiracy theory → algorithm feeds more → radicalization
  Solution: Max 3 videos from same category in a row, no category > 40% of feed`} />
          </section>
        </div>
      ),
    },
  ],
};
