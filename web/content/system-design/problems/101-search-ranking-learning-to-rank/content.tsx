import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const ltrDeepDive = `Pointwise: Treat ranking as regression/classification
  Input: (query, document) → Output: relevance score (0-4)
  Loss: MSE or cross-entropy
  Problem: Doesn't optimize for ranking order directly

Pairwise: Predict which of two documents is more relevant
  Input: (query, doc_A, doc_B) → Output: P(A better than B)
  Better than pointwise: learns relative ordering

Listwise: Optimize ranking metric directly
  Input: (query, [doc_1, ..., doc_n]) → Output: ranked list
  Loss: approximate NDCG/MAP gradient
  Example: LambdaMART — industry standard
  Best for search: directly optimizes what you measure`;

const ndcgExample = `Query: "best noise cancelling headphones"
5 results, human relevance judgments (0-4 scale):

  Position 1: Result A → relevance = 3
  Position 2: Result B → relevance = 2
  Position 3: Result C → relevance = 0
  Position 4: Result D → relevance = 1
  Position 5: Result E → relevance = 0

Step 1: DCG = S (2^rel_i - 1) / log2(i + 1)
  Pos 1: (2³-1)/log2(2) = 7.000
  Pos 2: (2²-1)/log2(3) = 1.893
  Pos 3: (2°-1)/log2(4) = 0.000
  Pos 4: (2¹-1)/log2(5) = 0.431
  Pos 5: (2°-1)/log2(6) = 0.000
  DCG@5 = 9.324

Step 2: IDCG (ideal order: [3, 2, 1, 0, 0]) = 9.393
Step 3: NDCG = 9.324 / 9.393 = 0.993

LambdaMART: lambda for swapping C and D = ?NDCG = 0.007
For a bigger relevance gap, lambda would be much larger`;

const modelDeployment = `Stage 1: OFFLINE EVALUATION
  Train challenger, evaluate: NDCG@10 improved = 0.5%? Latency p99 = 150ms?

Stage 2: SHADOW MODE (1-3 days)
  Both models score EVERY query. Only champion's results shown.
  Compare: predicted NDCG, latency, error rates.

Stage 3: INTERLEAVING EXPERIMENT (3-7 days)
  Mix results from both models in same SERP (odd=champion, even=challenger).
  Measure: which model's results get more clicks.
  Needs 10× fewer queries than A/B test for significance.

Stage 4: CANARY (1% traffic, 2-3 days)
  Monitor: NDCG, CTR@1, abandonment rate, latency p99.
  Auto-rollback on: NDCG drop > 1%, latency p99 > 200ms, error rate > 0.1%.

Stage 5: GRADUAL RAMP (1-2 weeks)
  1% ? 5% ? 25% ? 50% ? 100%. Each step: 2-day bake time.

Rollback at any stage: config change, takes effect in < 60 seconds.`;

const featureStoreSection = `Feature Store Architecture:

- Feature Pipeline — Processes raw event logs via Apache Beam/Flink.
  Computes aggregations defined in features.yaml ? writes to online + offline stores.

- Online Feature Store (Redis) — Low-latency for real-time inference.
  Keyed by entity_id, returns feature vectors in < 5ms.

- Offline Feature Store (S3/Parquet) — Historical feature snapshots.
  Point-in-time correct values alongside training labels.

- Feature Versioning — version: 3 means pipeline updated 3 times.
  Models pin to specific version; old versions maintained until all models migrate.`;

const rankingFeatures = `Query Features:
  - Query length, intent (navigational/informational/transactional)
  - Named entity type, query frequency, spell-corrected query

Document Features:
  - PageRank / domain authority, content freshness
  - Document length, historical CTR, spam score

Query-Document Interaction Features:
  - BM25 score (title, body, anchor text), TF-IDF cosine similarity
  - BERT cross-encoder score (query × title)
  - Embedding cosine similarity (bi-encoder)

User Features (personalization):
  - Search history, click history, location, language, device type`;



const commonApiErrors = buildApiErrors(["search"], []);
export const content: ProblemContent = {
  slug: "101-search-ranking-learning-to-rank",
  category: "machine-learning",
  difficulty: "hard",
  companies: ["Google","Microsoft","Amazon","Netflix"],
  apiErrorDomains: ["search"],
  relatedConcepts: ["10-indexing-and-query-optimization","20-stream-processing-basics","26-bloom-filter","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "101-search-ranking-learning-to-rank",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch25": "Three-stage funnel: BM25/ANN recall (10M→500) → LambdaMART rank (500→50) → cross-encoder re-rank (50→10). NDCG@10 is the north-star.",
    "arch75": "ML systems design — expect multi-stage ranking pipeline, offline vs online metrics, and model deployment safety (shadow → interleaving → canary).",
    "arch50": "Understand retrieval → ranking → re-ranking stages and why you can't run a cross-encoder on 10M docs."
  },
  "preamble": {
    "prompt": "Design a search ranking system that takes a user query and returns the most relevant documents from billions of indexed pages. The system should improve over time using click feedback.",
    "clarifyingQuestions": [
      {
        "question": "What's the corpus size and query QPS?",
        "why": "100K QPS with 100B docs drives ANN retrieval + two-stage ranking, not brute-force scoring."
      },
      {
        "question": "Offline metric vs online metric — which do we optimize?",
        "why": "NDCG@10 offline; CTR@1 online. They can diverge — position bias in click data."
      },
      {
        "question": "Personalization required or global ranking?",
        "why": "Personalization adds user feature store latency budget (~5ms) and cold-start complexity."
      },
      {
        "question": "Latency budget for full pipeline?",
        "why": "200ms total: ~50ms retrieval, ~100ms ranking, ~50ms re-ranking + rendering."
      }
    ],
    "inScope": [
      "Multi-stage ranking (retrieval → coarse → fine → re-rank)",
      "Feature store for online inference",
      "Offline training with NDCG optimization",
      "Safe model deployment pipeline"
    ],
    "outOfScope": [
      "Full index construction (covered in Search Engine #12)",
      "Crawling and document ingestion",
      "Ad auction / monetization ranking"
    ],
    "assumptions": [
      "100K queries/sec, 100B indexed documents",
      "200ms p99 latency budget for full pipeline",
      "Daily model retraining; index updated hourly"
    ]
  },
  "probes": [
    {
      "question": "Why three ranking stages instead of one big model?",
      "answer": "Candidate generation (retrieval): ANN on document embeddings → 10K candidates in 50ms. Coarse ranker (bi-encoder): score 10K in 30ms using pre-computed embeddings. Fine ranker (cross-encoder): score top 500 in 100ms — captures query-doc interactions but O(n) per query. Re-ranker: diversity, freshness, business rules on top 50. Single model on 100B docs is computationally impossible.",
      "level": "staff"
    },
    {
      "question": "How do you handle position bias in click data?",
      "answer": "Clicks on position 1 aren't 10× more relevant — they're 10× more visible. De-bias with inverse propensity scoring (IPS): weight click by 1/P(click|position). Better: interleaving experiments (Team Draft) to compare rankers without position bias. Train on de-biased labels; validate with interleaving before A/B.",
      "level": "staff"
    },
    {
      "question": "LambdaMART vs neural ranker — trade-offs?",
      "answer": "LambdaMART (GBDT): industry workhorse, directly optimizes NDCG via lambda gradients, interpretable feature importance, fast inference. Neural (Transformer cross-encoder): better relevance on complex queries, but 10× slower inference and needs GPU. Hybrid: LambdaMART for coarse, neural for fine re-rank on top 100. Staff answer: mention cost per query at scale.",
      "level": "staff"
    },
    {
      "question": "Model deploy causes NDCG regression — what happened?",
      "answer": "Check: (1) feature skew — online features don't match training (feature store version mismatch); (2) data drift — query distribution shifted; (3) feedback loop — model amplifies existing bias. Mitigation: shadow mode before canary; holdout set with human judgments; automatic rollback on NDCG drop > 0.5% or latency p99 > 200ms.",
      "level": "senior"
    },
    {
      "question": "Cold start for new documents with no click history?",
      "answer": "Content-based features only (BM25, embedding similarity, domain authority). Exploration slot: reserve 5% of top-10 for new docs with high content-quality score. Graduated to full ranking once 100+ impressions collected. Don't let exploration hurt head queries — apply only to tail queries.",
      "level": "senior"
    },
    {
      "question": "Feature store unavailable — what do you serve?",
      "answer": "Fallback to BM25-only ranking (no personalization, no learned features). Pre-computed default feature vector for missing user features. Degrade fine ranker first (serve coarse only) before failing entirely. Alert: feature store p99 > 5ms burns error budget.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — BM25 + manual rules",
      "description": "Inverted index with BM25 scoring. Manual boosts for freshness and domain authority. No ML.",
      "components": [
        "Elasticsearch",
        "BM25",
        "Manual boost rules"
      ],
      "trigger": "Relevance plateaus; product wants personalization"
    },
    {
      "phase": "Phase 2 — Learning to Rank (LambdaMART)",
      "description": "Feature extraction pipeline. Offline training on human judgments + click data. Two-stage: BM25 retrieval → LambdaMART on top 1000.",
      "components": [
        "Feature pipeline",
        "LambdaMART",
        "Offline eval (NDCG@10)",
        "A/B testing framework"
      ],
      "trigger": "Latency budget exceeded at 1000 candidates; need ANN retrieval"
    },
    {
      "phase": "Phase 3 — Neural + real-time features",
      "description": "Two-tower bi-encoder for retrieval. Cross-encoder fine ranker. Online feature store (Redis). Shadow → interleaving → canary deploy pipeline.",
      "components": [
        "Two-tower ANN",
        "Cross-encoder",
        "Feature store",
        "Interleaving experiments",
        "Auto-rollback"
      ],
      "trigger": "Query QPS exceeds 100K; need sub-200ms with personalization"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Search p99 latency (full pipeline)",
        "target": "< 200ms",
        "rationale": "User abandonment spikes above 300ms"
      },
      {
        "metric": "NDCG@10 (offline, weekly)",
        "target": "> baseline + 0.5% per quarter",
        "rationale": "Primary quality metric"
      },
      {
        "metric": "Zero-result rate",
        "target": "< 2%",
        "rationale": "Spell correction + query expansion fallback"
      },
      {
        "metric": "Feature store p99",
        "target": "< 5ms",
        "rationale": "Budget allocation within 200ms total"
      }
    ],
    "incidents": [
      {
        "scenario": "Ranking model serves irrelevant results after deploy",
        "detection": "NDCG drop in shadow mode; CTR@1 drops 3% in canary",
        "mitigation": "Automatic rollback within 60s; revert to previous model version; post-mortem on feature skew"
      },
      {
        "scenario": "Index replica lag causes stale results",
        "detection": "Freshness feature shows docs > 1 hour old in top 10",
        "mitigation": "Route to caught-up replica; increase refresh frequency; boost freshness weight temporarily"
      },
      {
        "scenario": "Adversarial SEO spam in top results",
        "detection": "Spam score feature spike; user report rate increases",
        "mitigation": "Emergency demotion rule; retrain with spam labels; manual review queue for flagged domains"
      }
    ],
    "costDrivers": [
      "GPU inference for cross-encoder on top 500 candidates per query",
      "Feature store memory (user + doc embeddings at scale)",
      "Index storage: 100B docs × inverted index + embeddings"
    ],
    "multiRegion": "Index replicated per region for latency. Feature store: user features follow user (global); doc features local to index shard. Model serving: same model version globally; deploy synchronized to prevent ranking inconsistency."
  }
} as any,
  title: "Design a Search Ranking System (Learning to Rank)",
  order: 101,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer for corpus size, query QPS, and the full-pipeline latency budget — 100B docs at 100K QPS forces a multi-stage funnel, not one big model. Clarify personalization scope and whether offline NDCG or online CTR is the north-star metric before diving into LambdaMART.</p>
          <ul>
          <li><strong>Multi-stage ranking pipeline</strong>: retrieval → coarse ranking → fine ranking → re-ranking</li>
          <li><strong>Feature extraction</strong>: query, document, and query-document interaction features</li>
          <li><strong>Support multiple ranking objectives</strong>: relevance, freshness, diversity, personalization</li>
          <li><strong>Online A/B testing</strong> of ranking models</li>
          <li><strong>Click-through feedback loop</strong>: use user clicks to improve ranking</li>
          <li><strong>Support for different verticals</strong>: web, images, videos, news, shopping</li>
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
          <p>Your interviewer will stress-test the 200ms latency budget — ~50ms ANN retrieval, ~100ms ranking, ~50ms re-rank — and whether offline NDCG and online CTR can diverge. They will also probe position bias in click data and safe model deployment before full traffic rollout.</p>
          <ul>
          <li><strong>Low Latency</strong>: Full ranking pipeline &lt; 200ms p99</li>
          <li><strong>High Throughput</strong>: 100K+ queries/sec</li>
          <li><strong>Freshness</strong>: Model updated daily; index updated hourly</li>
          <li><strong>Quality</strong>: NDCG@10 primary offline metric; CTR@1 online</li>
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
          <p>You cannot score 100B documents per query — the funnel from 10K ANN candidates to 500 cross-encoder inputs is what makes 100K QPS feasible. Feature store reads (2M/sec) often bottleneck before GPU inference does.</p>
          <ContentTable
          headers={["Metric", "Calculation", "Value"]}
          rows={[
            { metric: "Queries / sec", calculation: "Given", value: "100K" },
            { metric: "Index size", calculation: "Given", value: "100B documents" },
            { metric: "Retrieval candidates", calculation: "ANN top-K", value: "10K per query" },
            { metric: "Coarse rank input", calculation: "Bi-encoder scores 10K", value: "~30ms GPU batch" },
            { metric: "Fine rank input", calculation: "Cross-encoder on top 500", value: "~100ms" },
            { metric: "Feature store reads", calculation: "100K QPS × 20 features", value: "2M feature lookups/sec" },
            { metric: "Daily training data", calculation: "100K × 86400 × 10 results", value: "~86B impression logs/day" },
          ]}
        />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>Walk the funnel left to right: ANN retrieval over 100B documents narrows to 10K candidates in ~50ms, a coarse ranker (bi-encoder or LambdaMART) scores those down to 500, and a cross-encoder fine ranker handles the top 500 in ~100ms.</p>
          <p>Business-rule re-ranking on the final 50 adds diversity, freshness, and policy constraints without touching the ML models. The entire pipeline must stay under 200ms p99 at 100K queries/sec — that budget is why you cannot run a cross-encoder on 10M docs.</p>
          <p>Offline training optimizes NDCG@10 on human judgments and de-biased click data. Online deployment follows shadow → interleaving → canary with automatic rollback on NDCG drop or latency regression.</p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Ask whether personalization is required — it adds a feature-store lookup on the hot path and cold-start complexity for new users.</p>
          </div>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Learning to Rank Deep Dive",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>Staff depth is position bias and safe deploy — shadow mode before canary, interleaving to compare rankers without position distortion. Lead with why three stages beat one big model on 100B docs.</p>
          <section>
            <p>Learning-to-rank approaches differ in what they optimize — I compare pointwise, pairwise, and listwise before recommending LambdaMART for direct NDCG optimization.</p>
            <h3>Learning to Rank Approaches</h3>
            <CodeBlock language="text" code={ltrDeepDive} />
          </section>

          <section>
            <p>Training labels come from human judgments and click data — the interviewer will ask how you handle position bias, since top slots get clicks regardless of relevance.</p>
            <h3>Relevance Labels & Training Data</h3>
            <p><strong>Human judgments</strong> (gold standard, expensive): Raters judge (query, document) pairs on 0-4 scale. <strong>Click data</strong> (cheap, biased): Click = positive signal, but position-biased. De-biasing via inverse propensity scoring (IPS). <strong>Engagement metrics</strong>: Time on page, scroll depth, share, bookmark.</p>
          </section>

          <section>
            <p>Feature categories span query, document, and query-document interaction signals — BM25 and embedding similarity are features for the ranker, not replacements for it.</p>
            <h3>Key Features for Search Ranking</h3>
            <CodeBlock language="text" code={rankingFeatures} />
          </section>

          <section>
            <p>The feature store feeds both online inference and offline training — point-in-time snapshots in S3 prevent leakage when joining labels to features.</p>
            <h3>Feature Store Architecture</h3>
            <CodeBlock language="text" code={featureStoreSection} />
          </section>

          <section>
            <p>Safe deploy is staff-level depth — shadow mode, interleaving, and canary with auto-rollback prevent a ranker regression from reaching 100% of traffic.</p>
            <h3>Model Deployment Pipeline</h3>
            <CodeBlock language="text" code={modelDeployment} />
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
          <p>Present search as a single POST returning ranked results with model_version for debugging — click feedback is a separate async endpoint that must never block the search response path.</p>
          <section>
            <h3>Search API</h3>
            <CodeBlock language="http" code={`POST /api/v1/search
Content-Type: application/json

{
  "query": "best noise cancelling headphones",
  "user_id": "u-123",
  "vertical": "web",
  "limit": 10
}

Response: 200 OK
{
  "results": [
    { "doc_id": "d-456", "title": "...", "score": 0.92, "snippet": "..." }
  ],
  "latency_ms": 142,
  "model_version": "ranker-v47"
}`} />
          </section>
          <section>
            <h3>Click Feedback (async)</h3>
            <CodeBlock language="http" code={`POST /api/v1/feedback/click
{ "query_id": "q-789", "doc_id": "d-456", "position": 1, "dwell_ms": 4200 }`} />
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
            <h3>Feature Store (Redis: online)</h3>
            <CodeBlock language="text" code={`user_features:{user_id}     → Hash (embedding, history, locale)
doc_features:{doc_id}       → Hash (pagerank, freshness, spam_score)
query_doc:{query_hash}:{doc} → Float (bm25, cross_encoder_score)`} />
          </section>
          <section>
            <h3>Training Data (S3 / Parquet: offline)</h3>
            <CodeBlock language="text" code={`Columns: query, doc_id, label (0-4), features[], timestamp, model_version
Partitioned by: date/hour
Point-in-time joins: feature snapshot at impression time (avoid leakage)`} />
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
          <p><strong>Offline Metrics:</strong> NDCG@K (THE primary metric for search), MAP (Mean Average Precision), MRR (Mean Reciprocal Rank).</p>
          <p><strong>Online Metrics:</strong> CTR@1, abandonment rate, time-to-first-click, pogo-sticking rate, sessions per search.</p>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Separate retrieval (BM25/ANN gets top 1000) from… (5 min)</li>
                <li>training data from click logs with position debiasing (6 min)</li>
                <li>feature categories: query-document match, page… (5 min)</li>
                <li>offline NDCG evaluation before online A/B testing any… (5 min)</li>
                <li>semantic search (embeddings) vs keyword search hybrid… (4 min)</li>
              </ul>
            </li>
              <li>Separate retrieval (BM25/ANN gets top 1000) from learning-to-rank (ML scores top 50) — two-stage funnel.</li>
              <li>Explain training data from click logs with position debiasing — top results get clicks unfairly.</li>
              <li>Cover feature categories: query-document match, page quality, freshness, personalization signals.</li>
              <li>Discuss offline NDCG evaluation before online A/B testing any ranker change.</li>
              <li>Mention semantic search (embeddings) vs keyword search hybrid with score fusion.</li>
              <li>Common pitfall: optimizing click-through rate alone — users click sensational results that hurt long-term satisfaction.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <ul>
          <li><strong>Model failure</strong>: fall back to BM25 ranking</li>
          <li><strong>Feature store unavailable</strong>: serve with default/missing features</li>
          <li><strong>Latency spike</strong>: skip fine ranking stage, serve coarse ranking results</li>
          <li><strong>Index failure</strong>: serve from replica index; rebuild from source data</li>
        </ul>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <CodeBlock language="text" code={ndcgExample} />

          <section>
            <h3>Semantic Search vs Keyword Search</h3>
            <p>Hybrid (Best practice): score = a × BM25_score + ß × embedding_similarity. Tune a, ß with LTR model: both are features for the ranker.</p>
          </section>
        </div>
      ),
    },
  ],
};
