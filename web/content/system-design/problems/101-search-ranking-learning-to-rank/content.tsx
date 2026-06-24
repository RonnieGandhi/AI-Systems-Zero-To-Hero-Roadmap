import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";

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



const commonApiErrors = buildApiErrorsForProblem("101-search-ranking-learning-to-rank");
export const content: ProblemContent = {
  slug: "101-search-ranking-learning-to-rank",
  title: "Design a Search Ranking System (Learning to Rank)",
  order: 101,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Multi-stage ranking pipeline</strong>: retrieval → coarse ranking → fine ranking → re-ranking</li>
          <li><strong>Feature extraction</strong>: query, document, and query-document interaction features</li>
          <li><strong>Support multiple ranking objectives</strong>: relevance, freshness, diversity, personalization</li>
          <li><strong>Online A/B testing</strong> of ranking models</li>
          <li><strong>Click-through feedback loop</strong>: use user clicks to improve ranking</li>
          <li><strong>Support for different verticals</strong>: web, images, videos, news, shopping</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Full ranking pipeline &lt; 200ms p99</li>
          <li><strong>High Throughput</strong>: 100K+ queries/sec</li>
          <li><strong>Freshness</strong>: Model updated daily; index updated hourly</li>
          <li><strong>Quality</strong>: NDCG@10 primary offline metric; CTR@1 online</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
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
      title: "Learning to Rank Deep Dive",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Learning to Rank Approaches</h3>
            <CodeBlock language="text" code={ltrDeepDive} />
          </section>

          <section>
            <h3>Relevance Labels & Training Data</h3>
            <p><strong>Human judgments</strong> (gold standard, expensive): Raters judge (query, document) pairs on 0-4 scale. <strong>Click data</strong> (cheap, biased): Click = positive signal, but position-biased. De-biasing via inverse propensity scoring (IPS). <strong>Engagement metrics</strong>: Time on page, scroll depth, share, bookmark.</p>
          </section>

          <section>
            <h3>Key Features for Search Ranking</h3>
            <CodeBlock language="text" code={rankingFeatures} />
          </section>

          <section>
            <h3>Feature Store Architecture</h3>
            <CodeBlock language="text" code={featureStoreSection} />
          </section>

          <section>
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
