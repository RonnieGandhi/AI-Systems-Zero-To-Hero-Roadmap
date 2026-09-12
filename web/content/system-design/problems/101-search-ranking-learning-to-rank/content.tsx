import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const ltrDeepDive = `Pointwise: Treat ranking as regression or classification
  Input: (query, document) -> Output: relevance score (0-4)
  Loss: Mean Squared Error (MSE) or cross-entropy
  Problem: Does not optimize for relative ranking order directly

Pairwise: Predict which of two documents is more relevant
  Input: (query, doc_A, doc_B) -> Output: P(A better than B)
  Better than pointwise: learns relative pairwise ordering

Listwise: Optimize ranking metrics directly across full permutation
  Input: (query, [doc_1, ..., doc_n]) -> Output: ranked list
  Loss: approximate NDCG / MAP gradient
  Example: LambdaMART (industry standard GBDT ranker)
  Advantage: directly optimizes the end evaluation metric`;

const ndcgExample = `Query: "best noise cancelling headphones"
5 results, human relevance judgments (0-4 scale):

  Position 1: Result A -> relevance = 3
  Position 2: Result B -> relevance = 2
  Position 3: Result C -> relevance = 0
  Position 4: Result D -> relevance = 1
  Position 5: Result E -> relevance = 0

Step 1: DCG = Sum (2^rel_i - 1) / log2(i + 1)
  Pos 1: (2³-1)/log2(2) = 7.000
  Pos 2: (2²-1)/log2(3) = 1.893
  Pos 3: (2°-1)/log2(4) = 0.000
  Pos 4: (2¹-1)/log2(5) = 0.431
  Pos 5: (2°-1)/log2(6) = 0.000
  DCG@5 = 9.324

Step 2: IDCG (ideal order: [3, 2, 1, 0, 0]) = 9.393
Step 3: NDCG = 9.324 / 9.393 = 0.993

LambdaMART: lambda gradient for swapping C and D = delta NDCG = 0.007
For a wider relevance inversion, the lambda penalty scales up accordingly`;

const modelDeployment = `Stage 1: OFFLINE EVALUATION
  Train challenger model, evaluate on holdout test set:
  Check if NDCG@10 improved >= 0.5% and latency p99 <= 150ms.

Stage 2: SHADOW MODE (1-3 days)
  Both models score every live query asynchronously.
  Only the champion's results are returned to users.
  Evaluate: predicted NDCG, execution latency, and error distribution.

Stage 3: INTERLEAVING EXPERIMENT (3-7 days)
  Interleave ranked results from both models in the same SERP (Team Draft algorithm).
  Measure which model's candidate results capture higher genuine clicks.
  Requires 10× fewer queries than traditional A/B tests for statistical significance.

Stage 4: CANARY (1% traffic, 2-3 days)
  Serve challenger output to 1% of live search users.
  Monitor: NDCG, CTR@1, abandonment rate, and latency p99.
  Auto-rollback triggers if NDCG drops > 1%, p99 latency > 200ms, or error rate > 0.1%.

Stage 5: GRADUAL RAMP (1-2 weeks)
  1% -> 5% -> 25% -> 50% -> 100% with a 2-day bake period per tier.
  Rollback at any stage executes via dynamic configuration in under 60 seconds.`;

const featureStoreSection = `Feature Store Architecture:

- Feature Pipeline: Processes raw event logs via Apache Beam or Flink.
  Computes rolling aggregations defined in feature registry and writes to online and offline stores.

- Online Feature Store (Redis): Low-latency storage for real-time inference.
  Keyed by entity_id, returning dense feature vectors in under 5ms.

- Offline Feature Store (S3 / Parquet): Historical feature repository.
  Maintains point-in-time correct values joined with historical impression labels.

- Feature Versioning: Model contracts pin to explicit feature set versions,
  preserving legacy version schemas until all production rankers migrate.`;

const rankingFeatures = `Query Features:
  - Query token length, intent classification (navigational, informational, or transactional)
  - Named entity tags, historical query frequency, and spell-corrected canonical tokens

Document Features:
  - PageRank, domain authority scores, and content freshness timestamps
  - Document body length, historical click-through rate, and spam probability score

Query-Document Interaction Features:
  - BM25 score (title, body, and anchor text) and TF-IDF cosine similarity
  - BERT cross-encoder score evaluated over query and title tokens
  - Dense embedding cosine similarity computed via bi-encoder models

User Features (Personalization):
  - User search and click history, geo-location, language preference, and device type`;

const commonApiErrors = buildApiErrors(["search"], []);

export const content: ProblemContent = {
  slug: "101-search-ranking-learning-to-rank",
  category: "machine-learning",
  difficulty: "hard",
  companies: ["Google", "Microsoft", "Amazon", "Netflix"],
  apiErrorDomains: ["search"],
  relatedConcepts: [
    "10-indexing-and-query-optimization",
    "20-stream-processing-basics",
    "26-bloom-filter",
    "31-system-design-interview-patterns",
  ],
  seniorDepth: {
    slug: "101-search-ranking-learning-to-rank",
    targetLevel: "staff",
    sheetGuidance: {
      arch25:
        "Three-stage funnel: BM25/ANN recall (10M->500) -> LambdaMART rank (500->50) -> cross-encoder re-rank (50->10). NDCG@10 is the north-star metric.",
      arch75:
        "ML systems design: expect multi-stage ranking pipeline, offline vs online metrics, and model deployment safety (shadow -> interleaving -> canary).",
      arch50:
        "Understand retrieval, ranking, and re-ranking stages and why you cannot run an expensive cross-encoder over 10M documents.",
    },
    preamble: {
      prompt:
        "Design a search ranking system that takes a user query and returns the most relevant documents from billions of indexed pages. The system should improve over time using click feedback.",
      clarifyingQuestions: [
        {
          question: "What is the corpus size and query QPS?",
          why: "Handling 100K QPS over 100B documents requires ANN candidate retrieval combined with multi-stage ranking rather than brute-force scoring.",
        },
        {
          question: "Offline metric vs online metric: which do we optimize?",
          why: "Offline evaluation targets NDCG@10 while online evaluation measures CTR@1. They can diverge due to position bias in user click logs.",
        },
        {
          question: "Is personalization required or global ranking?",
          why: "Personalization introduces user feature store latency budgets (~5ms) and cold-start complexity for newly registered users.",
        },
        {
          question: "What is the latency budget for the full pipeline?",
          why: "A total budget of 200ms allocates ~50ms for retrieval, ~100ms for ranking, and ~50ms for re-ranking and SERP rendering.",
        },
      ],
      inScope: [
        "Multi-stage ranking pipeline (retrieval -> coarse ranking -> fine ranking -> re-ranking)",
        "Low-latency online feature store for inference",
        "Offline training pipeline with NDCG loss optimization",
        "Safe model deployment with shadow and interleaving validation",
      ],
      outOfScope: [
        "Full index construction (covered in Search Engine)",
        "Web crawling and raw document ingestion",
        "Ad auction and sponsored listing monetization",
      ],
      assumptions: [
        "100K queries per second across 100B indexed documents",
        "Strict 200ms p99 latency budget across the entire serving pipeline",
        "Daily model retraining with hourly search index updates",
      ],
    },
    probes: [
      {
        question: "Why three ranking stages instead of one big model?",
        answer:
          "Candidate retrieval uses Approximate Nearest Neighbor (ANN) search over document embeddings to reduce 100B documents to 10K candidates in ~50ms. A coarse ranker (such as a bi-encoder or LambdaMART) scores those 10K down to 500 in ~30ms using precomputed features. A fine ranker (cross-encoder Transformer) scores the top 500 candidates in ~100ms, capturing complex token-level interactions. Finally, a business rule re-ranker handles diversity, freshness, and safety constraints on the top 50. Running a cross-encoder directly across 100B documents is computationally impossible at scale.",
        level: "staff",
      },
      {
        question: "How do you handle position bias in click data?",
        answer:
          "Clicks on position 1 are not inherently 10× more relevant, but rather 10× more visible. We debias clicks using Inverse Propensity Scoring (IPS) by weighting observed clicks by 1/P(click|position). To compare candidate rankers without position distortion, we run interleaving experiments (Team Draft) that alternate results in the same SERP. Models train on debiased propensity labels and validate through interleaving before reaching A/B canary testing.",
        level: "staff",
      },
      {
        question: "LambdaMART vs neural ranker: what are the trade-offs?",
        answer:
          "LambdaMART (gradient boosted decision trees) is computationally lightweight, interpretable, and directly optimizes NDCG via lambda gradients. Neural cross-encoders offer superior semantic understanding on long-tail, ambiguous queries but require 10× greater inference compute and dedicated GPU clusters. A production hybrid employs LambdaMART for coarse ranking across thousands of candidates and reserves neural cross-encoders for the top 50-100 candidates.",
        level: "staff",
      },
      {
        question: "Model deploy causes NDCG regression: what happened?",
        answer:
          "First, verify feature skew where online feature store values diverge from offline training snapshots. Second, check data drift where real-world query intent distributions shifted. Third, evaluate feedback loops where previous model outputs biased click distributions. Safe mitigation relies on shadow testing, evaluating against human-labeled golden sets, and triggering automated rollback whenever NDCG drops by > 0.5% or p99 latency exceeds 200ms.",
        level: "senior",
      },
      {
        question: "How do you handle cold start for new documents with no click history?",
        answer:
          "New documents rely exclusively on content-based signals, such as BM25 relevance, embedding cosine similarity, and publisher domain authority. The system allocates an exploration slot (reserving approximately 5% of top-10 positions) for new documents with high content-quality scores, graduating them to full ranker scoring once they accumulate 100+ impressions. Exploration is restricted to tail queries to prevent hurting high-traffic head queries.",
        level: "senior",
      },
      {
        question: "Feature store unavailable: what do you serve?",
        answer:
          "The system falls back gracefully to BM25 keyword relevance without personalized or real-time features. Missing entity values populate from precomputed default vectors. If latency budgets are threatened, the pipeline bypasses the fine cross-encoder and serves coarse ranking results directly rather than failing the search request.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: BM25 and manual rules",
        description: "Inverted index with BM25 scoring, augmented by manual boost rules for freshness and domain authority without machine learning.",
        components: ["Elasticsearch", "BM25", "Manual boost rules"],
        trigger: "Relevance plateaus; product teams require personalization",
      },
      {
        phase: "Phase 2: Learning to Rank (LambdaMART)",
        description: "Automated feature extraction pipeline trained offline on human judgments and click logs using a two-stage BM25 retrieval to LambdaMART ranker.",
        components: ["Feature pipeline", "LambdaMART", "Offline eval (NDCG@10)", "A/B testing framework"],
        trigger: "Latency budget exceeded at 1,000 candidates; need ANN retrieval",
      },
      {
        phase: "Phase 3: Neural and real-time features",
        description: "Two-tower bi-encoder for dense retrieval, cross-encoder for fine ranking, online Redis feature store, and automated canary deployment pipelines.",
        components: ["Two-tower ANN", "Cross-encoder", "Feature store", "Interleaving experiments", "Auto-rollback"],
        trigger: "Query traffic exceeds 100K QPS; sub-200ms latency needed with deep personalization",
      },
    ],
    operational: {
      slos: [
        { metric: "Search p99 latency (full pipeline)", target: "< 200ms", rationale: "User abandonment spikes above 300ms" },
        { metric: "NDCG@10 (offline, weekly)", target: "> baseline + 0.5% per quarter", rationale: "Primary quality metric" },
        { metric: "Zero-result rate", target: "< 2%", rationale: "Spell correction + query expansion fallback" },
        { metric: "Feature store p99", target: "< 5ms", rationale: "Budget allocation within 200ms total" },
      ],
      incidents: [
        { scenario: "Ranking model serves irrelevant results after deploy", detection: "NDCG drop in shadow mode; CTR@1 drops 3% in canary", mitigation: "Automatic rollback within 60s; revert to previous model version; post-mortem on feature skew" },
        { scenario: "Index replica lag causes stale results", detection: "Freshness feature shows docs > 1 hour old in top 10", mitigation: "Route to caught-up replica; increase refresh frequency; boost freshness weight temporarily" },
        { scenario: "Adversarial SEO spam in top results", detection: "Spam score feature spike; user report rate increases", mitigation: "Emergency demotion rule; retrain with spam labels; manual review queue for flagged domains" },
      ],
      costDrivers: [
        "GPU inference for cross-encoder on top 500 candidates per query",
        "Feature store memory (user and document embeddings at scale)",
        "Index storage: 100B docs across inverted indexes and dense vectors",
      ],
      multiRegion: "The document index is replicated across regions for localized read latency. User features follow the user globally, whereas document features remain local to index shards. Model serving runs identical versioned weights globally with synchronized rollouts to avoid ranking divergence.",
    },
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
          <p>Start by asking your interviewer for corpus size, query QPS, and the full-pipeline latency budget: 100B documents at 100K QPS forces a multi-stage funnel rather than a single monolithic model. Clarify personalization requirements and align on whether offline NDCG or online CTR serves as the north-star metric before detailing LambdaMART or neural rankers.</p>
          <ul>
            <li><strong>Multi-stage ranking pipeline</strong>: Seamless transition from candidate retrieval to coarse ranking, fine ranking, and business re-ranking.</li>
            <li><strong>Feature extraction</strong>: Dynamic extraction of query tokens, document quality indicators, and deep query-document interaction signals.</li>
            <li><strong>Multi-objective optimization</strong>: Balance topical relevance, content freshness, category diversity, and individual personalization.</li>
            <li><strong>Online experimentation</strong>: Support shadow evaluation, Team Draft interleaving, and canary A/B experiments.</li>
            <li><strong>Click-through feedback loop</strong>: Safely ingest implicit user clicks with position debiasing to continually refine models.</li>
            <li><strong>Vertical search customization</strong>: Adaptable ranking pipelines across web, images, news, and e-commerce shopping.</li>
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
          <p>Address the strict 200ms latency budget (~50ms ANN retrieval, ~100ms ranking, and ~50ms re-rank), and highlight how offline NDCG and online CTR can diverge due to presentation bias. Detail how position debiasing and automated rollback guardrails maintain search quality during active model deployments.</p>
          <ul>
            <li><strong>Low Latency</strong>: The entire multi-stage pipeline must complete within 200ms p99.</li>
            <li><strong>High Throughput</strong>: Sustain 100K+ queries per second during peak search traffic.</li>
            <li><strong>Freshness</strong>: Models update daily with fresh click feedback, while index documents refresh hourly.</li>
            <li><strong>Ranking Quality</strong>: Offline NDCG@10 serves as the primary benchmark alongside online CTR@1 tracking.</li>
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
          <p>Scoring 100B documents per query is computationally infeasible. Pruning from 10K ANN candidates to 500 cross-encoder inputs is what makes 100K QPS practical, where feature store lookups (2M operations per second) often bottleneck throughput before GPU inference does.</p>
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
          <p>The ranking funnel operates progressively from left to right: ANN retrieval over 100B documents produces 10K candidates in ~50ms, a coarse ranker (bi-encoder or LambdaMART) prunes those down to 500 in ~30ms, and a cross-encoder fine ranker scores the top 500 in ~100ms.</p>
          <p>Business-rule re-ranking on the final 50 candidates enforces category diversity, freshness boosts, and policy filtering without retraining underlying ML models. The entire pipeline stays strictly under the 200ms p99 budget at 100K queries per second.</p>
          <p>Offline training pipelines optimize NDCG@10 using human relevance judgments paired with debiased click logs. Production deployments progress systematically through shadow mode, interleaving, and canary rollouts with automated rollback on quality regression.</p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Clarify whether personalization is required, because it introduces a user feature store lookup on the critical serving path and creates cold-start challenges for unregistered visitors.</p>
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
          <p>Staff-level depth centers on position debiasing, multi-stage candidate distillation, and safe model deployment workflows using shadow modes and interleaving.</p>
          <section>
            <h3>Learning to Rank Approaches</h3>
            <p>Learning-to-rank approaches differ fundamentally in their loss formulations: pointwise treats relevance as independent classification, pairwise optimizes relative pair preferences, and listwise directly optimizes ranking metrics like NDCG across the entire result set.</p>
            <CodeBlock language="text" code={ltrDeepDive} />
          </section>

          <section>
            <h3>Relevance Labels & Training Data</h3>
            <p>High-quality training requires combining human relevance judgments with continuous implicit feedback. While human labels represent the gold standard, click data provides massive scale once debiased via Inverse Propensity Scoring (IPS) to counteract position bias.</p>
            <p><strong>Human judgments</strong>: Expert evaluators judge (query, document) pairs on a calibrated 0-4 scale. <strong>Click data</strong>: Implicit signals debiased using position propensity models. <strong>Dwell metrics</strong>: Long dwell times, scroll depths, and shares reinforce true positive relevance.</p>
          </section>

          <section>
            <h3>Key Features for Search Ranking</h3>
            <p>Feature categories span static document qualities, dynamic query attributes, and dense semantic interaction embeddings that the ranker combines into unified scores.</p>
            <CodeBlock language="text" code={rankingFeatures} />
          </section>

          <section>
            <h3>Feature Store Architecture</h3>
            <p>The feature store powers both low-latency online inference and reproducible offline model training, leveraging point-in-time joins to eliminate future feature leakage.</p>
            <CodeBlock language="text" code={featureStoreSection} />
          </section>

          <section>
            <h3>Model Deployment Pipeline</h3>
            <p>Safe deployment guardrails ensure new ranker variants never degrade user experience: shadow traffic evaluation and interleaving experiments validate model quality before any production traffic is cut over.</p>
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
          <p>The primary search API operates via POST to allow rich query contexts and return ranked results tagged with the active model version. Click and dwell feedback streams asynchronously over a decoupled endpoint to avoid blocking user response latency.</p>
          <section>
            <h3>Search API</h3>
            <CodeBlock
              language="http"
              code={`POST /api/v1/search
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
}`}
            />
          </section>
          <section>
            <h3>Click Feedback (async)</h3>
            <CodeBlock
              language="http"
              code={`POST /api/v1/feedback/click
{ "query_id": "q-789", "doc_id": "d-456", "position": 1, "dwell_ms": 4200 }`}
            />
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
            <h3>Online Feature Store (Redis)</h3>
            <CodeBlock
              language="text"
              code={`user_features:{user_id}     -> Hash (embedding, history, locale)
doc_features:{doc_id}       -> Hash (pagerank, freshness, spam_score)
query_doc:{query_hash}:{doc} -> Float (bm25, cross_encoder_score)`}
            />
          </section>
          <section>
            <h3>Offline Training Store (S3 / Parquet)</h3>
            <CodeBlock
              language="text"
              code={`Columns: query, doc_id, label (0-4), features[], timestamp, model_version
Partitioned by: date/hour
Point-in-time joins: feature snapshot captured at impression time to avoid data leakage`}
            />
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
            <h3>System Comparisons & Cross-links</h3>
            <ul>
              <li>
                <strong><Link prefetch={false} href="/system-design/problems/12-search-engine" className="content-internal-link">Search Engine</Link></strong>: Provides the crawling infrastructure, tokenization pipelines, and inverted index inverted posting lists that supply candidates into this Learning to Rank pipeline.
              </li>
              <li>
                <strong><Link prefetch={false} href="/system-design/problems/113-vector-database-semantic-search" className="content-internal-link">Vector Database</Link></strong>: Manages high-dimensional dense document and query vectors for sub-50ms Approximate Nearest Neighbor (ANN) semantic retrieval during Stage 0.
              </li>
              <li>
                <strong><Link prefetch={false} href="/system-design/problems/38-user-analytics-pipeline" className="content-internal-link">User Analytics Pipeline</Link></strong>: Aggregates impression logs, clicks, and dwell events to construct debiased training datasets and compute rolling click-through rate features.
              </li>
            </ul>
          </section>

          <section>
            <h3>Evaluation Metrics Overview</h3>
            <p><strong>Offline Quality Metrics</strong>: Normalized Discounted Cumulative Gain (NDCG@K) serves as the primary metric, supplemented by Mean Average Precision (MAP) and Mean Reciprocal Rank (MRR).</p>
            <p><strong>Online Behavioral Metrics</strong>: First-position click-through rate (CTR@1), search abandonment rate, time-to-first-click, and pogo-sticking bounce rates reflect live user satisfaction.</p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute interview progression</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Balance the machine learning pipeline with systems latency constraints.</p>
                <ul className="minute-cut-list">
                  <li>Distinguish retrieval recall (BM25 and ANN) from learning-to-rank scoring stages (5 min)</li>
                  <li>Explain click log training data with position debiasing and propensity scoring (6 min)</li>
                  <li>Cover feature engineering categories spanning query, document, and interaction signals (5 min)</li>
                  <li>Detail offline NDCG evaluation and shadow/interleaving deployment safety (5 min)</li>
                  <li>Discuss hybrid semantic embedding and keyword score fusion trade-offs (4 min)</li>
                </ul>
              </li>
              <li>Emphasize the two-stage funnel: high-recall candidate generation followed by high-precision learning-to-rank scoring.</li>
              <li>Detail position debiasing using Inverse Propensity Scoring so top-ranked documents do not unfairly dominate training labels.</li>
              <li>Structure features into query-only, document-only, and deep interaction features with point-in-time consistency.</li>
              <li>Explain offline NDCG evaluation and why live interleaving experiments detect subtle quality differences faster than standard A/B tests.</li>
              <li>Highlight the common pitfall of optimizing solely for click-through rate, which incentivizes sensational clickbait over genuine satisfaction.</li>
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
          <li><strong>Model failure</strong>: Fall back immediately to deterministic BM25 keyword scoring if ML inference fails.</li>
          <li><strong>Feature store unavailable</strong>: Serve requests with cached default feature vectors rather than dropping queries.</li>
          <li><strong>Latency spike</strong>: Dynamically bypass the cross-encoder fine ranking stage and serve coarse ranking results under traffic surges.</li>
          <li><strong>Index failure</strong>: Route traffic to warm replica index shards while rebuilding failed partitions asynchronously.</li>
        </ul>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>NDCG Calculation & LambdaMART Gradients</h3>
            <CodeBlock language="text" code={ndcgExample} />
          </section>

          <section>
            <h3>Semantic Search vs Keyword Search</h3>
            <p>Production search platforms adopt a hybrid scoring formula combining BM25 keyword matching with dense embedding cosine similarity. The learning-to-rank model learns optimal weighting coefficients automatically, treating both scores as complementary features rather than mutually exclusive engines. <br></br><strong>score = a × BM25_score + ß × embedding_similarity. Tune a, ß with LTR model: both are features for the ranker.</strong></p>
          </section>
        </div>
      ),
    },
  ],
};
