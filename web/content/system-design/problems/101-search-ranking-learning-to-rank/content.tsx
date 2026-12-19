import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, FlowList, Formula, FormulaList } from "@/content/components";

export const content: ProblemContent = {
  slug: "101-search-ranking-learning-to-rank",
  quickCard: {
    kind: "hld",
    archetype: "A funnel that cuts 100B documents to 10 results in 200ms, where cheap recall stages feed ever costlier rankers and clicks are debiased before training.",
    decisions: [
      { choice: "Hybrid BM25 plus ANN retrieval into a 10K candidate pool", why: "BM25 keeps exact matches on rare terms, ANN recovers paraphrases, and results are deduplicated by document ID." },
      { choice: "LambdaMART for coarse rank, cross encoder only on the top 500", why: "A cross encoder over 100B documents is infeasible, so every stage gets an explicit, bounded workload." },
      { choice: "Inverse Propensity Scoring on click logs", why: "Position 1 wins on visibility, so propensities come from randomized or interleaved traffic and extreme weights are clipped." },
      { choice: "Shadow, Team Draft interleaving, then a 1% canary", why: "Each gate catches a different regression before ramping, and rollback runs through dynamic config in under 60 seconds." },
      { choice: "Redis online features with S3 Parquet offline", why: "Point in time joins prevent leakage, and pinned feature schema versions prevent training and serving skew." },
    ],
    numbers: [
      { label: "queries per second", value: "100K" },
      { label: "indexed documents", value: "100B documents" },
      { label: "retrieval candidates", value: "10K per query" },
      { label: "full pipeline latency budget", value: "< 200ms" },
    ],
    failures: [
      { what: "A new ranker ships and CTR@1 drops 3% in canary", fix: "Auto rollback within 60s to the previous model, then check feature skew between online values and offline snapshots." },
      { what: "The feature store goes down", fix: "Serve precomputed default vectors or fall back to BM25, and skip the cross encoder rather than fail the query." },
      { what: "Index replica lag surfaces stale documents", fix: "Route to a caught-up replica, raise refresh frequency, and temporarily boost the freshness weight." },
    ],
    followUps: [
      "Offline NDCG improved but online CTR@1 fell. What do you check first?",
      "A new document has zero clicks. How does it ever reach the top results?",
      "How do you size the fine ranking stage when GPU saturation raises tail latency?",
    ],
  },
  category: "machine-learning",
  difficulty: "hard",
  companies: ["Google", "Microsoft", "Amazon", "Netflix"],
  apiErrorDomains: ["search"],
  relatedConcepts: [
    "10-indexing-and-query-optimization",
    "20-stream-processing-basics",
    "26-bloom-filter",
    "31-system-design-interview-patterns",
    "40-search-and-inverted-index-fundamentals",
  ],
  seniorDepth: {
    slug: "101-search-ranking-learning-to-rank",
    targetLevel: "staff",
    sheetGuidance: {
      arch25:
        "Four stage funnel: hybrid BM25 and ANN retrieval from 100B documents to 10K candidates, LambdaMART or coarse ranking from 10K to 500, cross encoder fine ranking from 500 to 50, and business reranking from 50 to 10. NDCG@10 is the primary quality metric.",
      arch75:
        "Machine learning systems design: expect a multistage ranking pipeline, offline vs online metrics, position debiasing, feature serving, and model deployment safety through shadow, interleaving, and canary validation.",
      arch50:
        "Understand hybrid retrieval, coarse ranking, fine ranking, and business reranking, and why an expensive cross encoder cannot score the full 100B document corpus.",
    },
    preamble: {
      prompt:
        "Design a search ranking system that takes a user query and returns the most relevant documents from billions of indexed pages. The system should improve over time using click feedback.",
      clarifyingQuestions: [
        {
          question: "What is the corpus size and query QPS?",
          why: "Handling 100K QPS over 100B documents requires hybrid lexical and ANN retrieval with staged ranking rather than brute-force scoring.",
        },
        {
          question: "Offline metric vs online metric: which do we optimize?",
          why: "Offline evaluation targets NDCG@10 while online evaluation measures CTR@1. They can diverge due to position bias in user click logs.",
        },
        {
          question: "Is personalization required or global ranking?",
          why: "Personalization introduces a user feature store latency budget of about 5ms and cold start complexity for newly registered users.",
        },
        {
          question: "What is the latency budget for the full pipeline?",
          why: "A total budget of 200ms requires explicit stage budgets and early exits because retrieval, ranking, reranking, and rendering cannot all consume their maximum isolated latency simultaneously.",
        },
      ],
      inScope: [
        "Multistage ranking pipeline from hybrid retrieval through coarse ranking, fine ranking, and business reranking",
        "Low latency online feature store for inference",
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
        "Daily model retraining with hourly search index updates. The raw impression volume can be much larger than the training set, so training pipelines use sampling, weighting, and aggregation rather than retaining every impression as an individual training example.",
        "Retrieval and ranking quality are tracked separately: Recall@K protects candidate generation quality, while NDCG@10 evaluates final judged ranking quality.",
      ],
    },
    probes: [
      {
        question: "Why multiple ranking stages instead of one big model?",
        answer:
          "Hybrid candidate retrieval combines BM25 and Approximate Nearest Neighbor (ANN) search to reduce 100B documents to a deduplicated 10K candidate pool in ~50ms, which is the first stage output. A coarse ranker such as LambdaMART scores those 10K down to 500 in ~30ms using precomputed features, and the 500 are the re-ranking input. A fine ranker using a cross encoder Transformer scores the top 500 in ~100ms as an isolated compute target, capturing complex token level interactions. Finally, a business rule reranker applies diversity, freshness, and final safety checks on the top 50 before returning 10 results. Running a cross encoder directly across 100B documents is computationally infeasible at scale, so the serving system uses bounded candidate sets, batching, and early exits to protect the 200ms p99 budget.",
        level: "staff",
      },
      {
        question: "How do you handle position bias in click data?",
        answer:
          "Clicks on position 1 are not inherently 10x more relevant. They are often much more visible, so the observed click rate reflects both relevance and examination bias. We debias clicks using Inverse Propensity Scoring (IPS), weighting observations by the inverse of the estimated examination or observation propensity rather than treating raw click probability as the propensity. Propensity estimates should come from controlled exposure variation such as randomized or interleaving traffic, and extreme inverse weights should be clipped for stability. To compare candidate rankers without position distortion, we run Team Draft interleaving experiments that combine both rankings in the same SERP. Models train on debiased feedback and validate through interleaving before canary testing.",
        level: "staff",
      },
      {
        question: "LambdaMART vs neural ranker: what are the tradeoffs?",
        answer:
          "LambdaMART (gradient boosted decision trees) is computationally lightweight, interpretable, and uses lambda gradients weighted by ranking metric changes such as NDCG. Neural cross encoders offer stronger semantic understanding on long tail, ambiguous queries but typically require substantially more inference compute and may need dedicated GPU clusters. The 10x compute difference is an illustrative sizing assumption rather than a universal constant. At 100K QPS, scoring 500 candidates per query represents 50M candidate scoring operations per second before batching effects, so production systems often use aggressive batching, early exits, and smaller fine rank candidate sets where quality allows. A production hybrid therefore uses LambdaMART for coarse ranking across thousands of candidates and reserves neural cross encoders for a much smaller final set, such as 50-100 candidates.",
        level: "staff",
      },
      {
        question: "A model deployment causes an NDCG regression. What happened?",
        answer:
          "First, verify feature skew where online feature store values diverge from offline training snapshots. Second, check data drift where real world query intent distributions shifted. Third, evaluate feedback loops where previous model outputs biased click distributions. Also verify that the propensity estimator and experiment assignment are healthy because broken exposure logging can make a correct ranker appear worse. Use shadow testing and human labeled golden sets as quality gates. Treat > 0.5% NDCG regression as an offline release gate and > 1% as the production canary rollback threshold, while p99 latency above 200ms also triggers rollback.",
        level: "senior",
      },
      {
        question: "How do you handle cold start for new documents with no click history?",
        answer:
          "New documents rely on content based signals such as BM25 relevance, embedding cosine similarity, and publisher domain authority. The system reserves approximately 5% of served result slots for controlled exploration of new documents with high content quality scores, then graduates candidates to full ranker scoring once they accumulate 100+ impressions. Exploration is restricted to tail queries to reduce risk on high traffic head queries.",
        level: "senior",
      },
      {
        question: "Feature store unavailable: what do you serve?",
        answer:
          "The system falls back gracefully to BM25 keyword relevance without personalized or real time features. Missing entity values populate from precomputed default vectors. If latency budgets are threatened, the pipeline bypasses the fine cross encoder and serves coarse ranking results directly rather than failing the search request.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: BM25 and manual rules",
        description: "Inverted index with BM25 scoring, augmented by manual boost rules for freshness and domain authority without machine learning.",
        components: ["Elasticsearch", "BM25", "Manual boost rules"],
        trigger: "Relevance plateaus and product teams require learned ranking",
      },
      {
        phase: "Phase 2: Learning to Rank (LambdaMART)",
        description: "Automated feature extraction pipeline trained offline on human judgments and click logs using a two stage BM25 retrieval to LambdaMART ranker.",
        components: ["Feature pipeline", "LambdaMART", "Offline eval (NDCG@10)", "A/B testing framework"],
        trigger: "Relevance gains from the learned ranker plateau or coarse ranking becomes too expensive at the 1,000 candidates a lexical first stage hands to LambdaMART, so ANN retrieval is introduced to reduce the candidate set",
      },
      {
        phase: "Phase 3: Neural and real time features",
        description: "Two-tower bi-encoder for dense retrieval, cross encoder for fine ranking, online Redis feature store, and automated canary deployment pipelines.",
        components: ["Two tower ANN", "Cross encoder", "Feature store", "Interleaving experiments", "Auto rollback"],
        trigger: "Query traffic exceeds 100K QPS, while under 200ms latency is needed with deep personalization",
      },
    ],
    operational: {
      slos: [
        { metric: "Search p99 latency (full pipeline)", target: "< 200ms", rationale: "User abandonment spikes above 300ms" },
        { metric: "NDCG@10 (offline, weekly)", target: ">= 0.5% relative uplift over baseline on release candidates", rationale: "Primary quality metric" },
        { metric: "Zero result rate", target: "< 2%", rationale: "Spell correction and query expansion fallback" },
        { metric: "Feature store p99", target: "< 5ms", rationale: "Budget allocation within 200ms total" },
        { metric: "Retrieval Recall@10K", target: "No material regression against the judged benchmark", rationale: "Candidate generation errors cannot be reliably repaired by downstream ranking" },
      ],
      incidents: [
        { scenario: "Ranking model serves irrelevant results after deploy", detection: "Judged NDCG falls in shadow evaluation and CTR@1 drops 3% in canary", mitigation: "Automatic rollback within 60s, revert to the previous model version, and investigate feature skew" },
        { scenario: "Index replica lag causes stale results", detection: "Freshness monitoring shows documents more than 1 hour old in the top 10", mitigation: "Route to a caught-up replica, increase refresh frequency, and temporarily boost the freshness weight" },
        { scenario: "Adversarial SEO spam in top results", detection: "Spam score rises sharply and user report rate increases", mitigation: "Apply an emergency demotion rule, retrain with spam labels, and send flagged domains to manual review" },
      ],
      costDrivers: [
        "GPU inference for cross encoder on top 500 candidates per query",
        "Feature store memory for user and document embeddings at scale",
        "Index storage for 100B documents across inverted indexes and dense vectors",
        "Click and impression log storage for daily training and evaluation pipelines",
      ],
      multiRegion: "The document index is replicated across regions for localized read latency. User features follow the user globally, whereas document features remain local to index shards. Model serving runs identical versioned weights globally with synchronized rollouts to avoid ranking divergence. A region should retain the previous model and a deterministic BM25 fallback so a control plane or model serving failure does not turn into a search outage.",
    },
  },
  title: "Design a Search Ranking System (Learning to Rank)",
  order: 101,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer for corpus size, query QPS, and the full pipeline latency budget. A corpus of 100B documents at 100K QPS forces a multistage funnel rather than a single monolithic model. Clarify personalization requirements and align on whether offline NDCG or online CTR is the primary evaluation target before detailing LambdaMART or neural rankers.</p>
          <ul>
            <li><strong>Multistage ranking pipeline</strong>: Hybrid lexical and ANN retrieval narrows the corpus before coarse ranking, fine ranking, and business reranking.</li>
            <li><strong>Feature extraction</strong>: Dynamic extraction of query tokens, document quality indicators, user context, and deep query document interaction signals.</li>
            <li><strong>Multi objective optimization</strong>: Balance topical relevance, content freshness, category diversity, safety, and individual personalization.</li>
            <li><strong>Online experimentation</strong>: Support shadow evaluation, Team Draft interleaving, and canary A/B experiments.</li>
            <li><strong>Click feedback loop</strong>: Safely ingest impressions, clicks, dwell signals, and experiment metadata with position debiasing to refine models.</li>
            <li><strong>Vertical search customization</strong>: Adaptable ranking pipelines across web, images, news, and electronic commerce shopping.</li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Address the strict 200ms latency budget, with ~50ms ANN retrieval, ~100ms isolated ranking compute, and ~50ms reranking as component targets rather than additive end to end allowances. The serving path must optimize the actual critical path and use early exit when any component threatens the budget. Explain how offline NDCG and online CTR can diverge because of presentation bias. Detail how position debiasing and automated rollback guardrails protect quality during active model deployments.</p>
          <ul>
            <li><strong>Low Latency</strong>: The entire multistage pipeline must complete within 200ms p99.</li>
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
          <p>Scoring 100B documents per query is computationally infeasible. Hybrid BM25 and ANN retrieval produces a bounded candidate pool, after which pruning from 10K candidates to 500 cross encoder inputs makes 100K QPS practical. Feature store access at 2M lookups per second can become a bottleneck before GPU inference, so feature batching and cache locality are part of capacity planning.</p>
          <ContentTable
            headers={["Metric", "Calculation", "Value"]}
            rows={[
              { metric: "Queries / sec", calculation: "Given", value: "100K" },
              { metric: "Index size", calculation: "Given", value: "100B documents" },
              { metric: "Retrieval candidates", calculation: "ANN top-K", value: "10K per query" },
              { metric: "Coarse rank input", calculation: "Bi-encoder scores 10K", value: "~30ms GPU batch" },
              { metric: "Fine rank input", calculation: "Cross encoder on top 500", value: "~100ms" },
              { metric: "Coarse scoring volume", calculation: "100K QPS x 10K candidates", value: "~1B candidate scores/sec before batching" },
              { metric: "Fine ranking volume", calculation: "100K QPS x 500 candidates", value: "50M candidate evaluations/sec before batching" },
              { metric: "Feature store access", calculation: "100K QPS x 20 features", value: "2M feature values/sec" },
              { metric: "Daily training data", calculation: "100K x 86400 x 10 results at sustained 100K QPS", value: "~86B impression logs/day" },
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
          <p>The ranking funnel operates progressively from left to right. Hybrid BM25 and ANN retrieval over 100B documents produces a deduplicated candidate pool of about 10K items in ~50ms. A coarse ranker such as LambdaMART narrows those candidates to 500 in ~30ms, and a cross encoder scores the top 500 in ~100ms as an isolated compute target. So 10K is the first stage output and 500 is the input to the expensive re-ranking stage. The <Link prefetch={false} href="/system-design/problems/12-search-engine" className="content-internal-link">Search Engine</Link> problem draws the same funnel with a lexical only first stage, where BM25 cuts the same 10K pool to 1,000 for LambdaMART and an optional cross encoder sees only 100 to 200, so 1,000 there and 500 here are different cutoffs of one pipeline.</p>
          <p>Business rule reranking operates on the final 50 candidates and enforces category diversity, freshness, and final policy checks. Unsafe or disallowed content should also be filtered earlier when reliable metadata is available, so expensive ranking compute is not wasted on known violations. The serving layer enforces the 200ms p99 SLO with explicit admission budgets, batching, cache hits, and an early exit that bypasses the fine model when latency is at risk.</p>
          <p>Offline training pipelines optimize NDCG@10 using human relevance judgments paired with debiased click logs. Production deployments progress through shadow evaluation, Team Draft interleaving, and canary rollouts with automated rollback on quality regression.</p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Clarify whether personalization is required, because it introduces a user feature store lookup on the critical serving path and creates cold start challenges for unregistered visitors.</p>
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
          <section>
            <h3>Overview</h3>
            <p>Staff level depth centers on position debiasing, multistage candidate distillation, feature consistency, and safe model deployment using shadow evaluation and interleaving.</p>
          </section>
          <section>
            <h3>Learning to Rank Approaches</h3>
            <p>Learning to rank approaches differ in their loss formulations. Pointwise methods treat relevance independently, pairwise methods optimize relative preferences, and listwise methods optimize a ranking objective over a result list. LambdaMART is best described as a pairwise lambda based approach that weights pair updates using changes in the target ranking metric such as NDCG.</p>
            <ContentTable
              headers={["Approach", "Input and Output", "Objective and Trade-off"]}
              rows={[
                {
                  approach: "Pointwise: treat ranking as regression or classification",
                  inputAndOutput: "Input: (query, document). Output: relevance score (0-4).",
                  objectiveAndTradeOff: "Mean Squared Error (MSE) or cross entropy. Does not optimize relative ranking order directly.",
                },
                {
                  approach: "Pairwise: predict which of two documents is more relevant",
                  inputAndOutput: "Input: (query, doc_A, doc_B). Output: P(A better than B).",
                  objectiveAndTradeOff: "Learns relative pairwise ordering, which is better than pointwise for ordering. LambdaMART uses pairwise lambda gradients weighted by changes in a target ranking metric such as NDCG.",
                },
                {
                  approach: "Listwise: optimize a ranking objective across a whole result list",
                  inputAndOutput: "Input: (query, [doc_1, ..., doc_n]). Output: ranked list.",
                  objectiveAndTradeOff: "Listwise objectives such as ListNet or ListMLE model the full result list rather than isolated pairs.",
                },
              ]}
            />
          </section>

          <section>
            <h3>Relevance Labels and Training Data</h3>
            <p>High quality training combines human relevance judgments with continuous implicit feedback. Human labels provide the gold standard, while click data provides scale once it is debiased for position and selection effects. In practice, monitor propensity estimates for instability and clip extreme inverse propensity weights when necessary so a small number of rare observations does not dominate training.</p>
            <p>Expert evaluators judge (query, document) pairs on a calibrated 0-4 scale, providing the highest quality supervised signal. Click logs add scale once they are debiased for position and selection effects. Each impression records the model version, rank position, experiment assignment, retrieval source, timestamp, and query context so feedback can be replayed and analyzed without ambiguity. Dwell time, scroll depth, and shares can reinforce relevance signals when interpreted with care.</p>
          </section>

          <section>
            <h3>Key Features for Search Ranking</h3>
            <p>Feature categories span static document qualities, dynamic query attributes, and dense semantic interaction embeddings that the ranker combines into unified scores.</p>
            <ContentTable
              headers={["Feature Category", "Signals"]}
              rows={[
                {
                  featureCategory: "Query Features",
                  signals: "Query token length, intent classification (navigational, informational, or transactional), named entity tags, historical query frequency, and spell corrected canonical tokens",
                },
                {
                  featureCategory: "Document Features",
                  signals: "PageRank, domain authority scores, content freshness timestamps, document body length, historical click through rate, and spam probability score",
                },
                {
                  featureCategory: "Query Document Interaction Features",
                  signals: "BM25 score (title, body, and anchor text), TF-IDF cosine similarity, optional cross encoder score for final candidates using query and document text, and dense embedding cosine similarity computed via bi encoder models",
                },
                {
                  featureCategory: "User Features (Personalization)",
                  signals: "User search and click history, geolocation, language preference, and device type",
                },
              ]}
            />
          </section>

          <section>
            <h3>Feature Store Architecture</h3>
            <p>The feature store powers both low latency online inference and reproducible offline model training. Point in time joins eliminate future feature leakage, while explicit feature schema versions prevent training and serving drift.</p>
            <FlowList ordered={false} items={[
              { title: "Feature Pipeline", children: "Processes raw event logs via Apache Beam or Flink, computes rolling aggregations defined in the feature registry, and writes to online and offline stores." },
              { title: "Online Feature Store (Redis)", children: <>Provides low latency storage for real time inference, keyed by <code>entity_id</code> and returning dense feature vectors in under 5ms.</> },
              { title: "Offline Feature Store (S3 / Parquet)", children: "Maintains a historical feature repository with point in time correct values joined with historical impression labels." },
              { title: "Feature Versioning", children: "Model contracts pin to explicit feature set versions, preserving legacy version schemas until all production rankers migrate." },
            ]} />
          </section>

          <section>
            <h3>Serving Optimization and Candidate Budgeting</h3>
            <p>At 100K QPS, the system cannot rely on raw per query model execution. Retrieval and ranking services batch work aggressively, reuse head query and feature results when safe, and apply early exits when the latency budget is threatened. Candidate budgets are explicit so every later stage receives a bounded workload.</p>
            <ul>
              <li><strong>Head Query Caching</strong>: Cache highly repeated query results and stable query features with short TTLs while bypassing the cache for personalized or freshness sensitive searches.</li>
              <li><strong>Micro batching</strong>: Group requests over very short windows to improve accelerator utilization without violating the 200ms p99 budget.</li>
              <li><strong>Candidate Budgeting</strong>: Treat 10K retrieved candidates and 500 fine ranking candidates as capacity targets. Reduce the fine ranking set when GPU saturation or tail latency rises.</li>
              <li><strong>Early Exit</strong>: Skip expensive cross encoder evaluation when an offline validated score margin indicates that the remaining candidates are unlikely to change the top results, or when the remaining latency budget is too small.</li>
            </ul>
          </section>

          <section>
            <h3>Retrieval Quality and Candidate Fusion</h3>
            <p>Hybrid retrieval should optimize recall before ranking optimizes precision. BM25 and ANN retrieval can run in parallel, then merge and deduplicate their candidates into the bounded 10K pool. Monitor recall at several cutoffs against a sampled exhaustive relevance set so ANN recall regressions are detected before they contaminate downstream ranking metrics.</p>
            <ul>
              <li><strong>Lexical Recall</strong>: Preserve strong exact match behavior for names, rare terms, identifiers, and highly specific queries.</li>
              <li><strong>Semantic Recall</strong>: Use ANN retrieval to recover paraphrases and conceptually related documents that lexical matching may miss.</li>
              <li><strong>Candidate Fusion</strong>: Merge candidates from both sources, deduplicate by document ID, and retain retrieval provenance for downstream features and debugging.</li>
              <li><strong>Recall Guardrail</strong>: Alert when Recall@K drops against a stable judged benchmark, even if downstream CTR has not moved yet. This catches retrieval regressions before the ranker can compensate.</li>
              <li><strong>Retrieval Provenance</strong>: Record the retrieval source and index snapshot version with each impression so a ranking decision can be reproduced after index refreshes or retrieval model changes.</li>
            </ul>
          </section>

          <section>
            <h3>Model Deployment Pipeline</h3>
            <p>Safe deployment guardrails reduce the chance that a new ranker degrades user experience. Shadow traffic exposes feature and latency issues without changing responses, while interleaving provides a paired comparison of rankers before canary traffic is increased. Offline NDCG remains the primary judged quality measure, while live monitoring relies on click and satisfaction proxies until enough judged data is available.</p>
            <FlowList items={[
              { title: "Stage 1: Offline evaluation", children: <>Train the challenger model and evaluate it on the holdout test set. Check if NDCG@10 improved &gt;= 0.5% and latency p99 &lt;= 150ms.</> },
              { title: "Stage 2: Shadow mode (1-3 days)", children: "Both models score every live query asynchronously, but only the champion's results are returned to users. Evaluate NDCG on labeled shadow samples or judged replay, execution latency, and error distribution." },
              { title: "Stage 3: Interleaving experiment (3-7 days)", children: "Interleave ranked results from both models in the same SERP using the Team Draft algorithm and measure which model's candidate results capture higher genuine clicks. Treat 10x fewer queries as an illustrative sample efficiency target rather than a universal statistical guarantee. Actual sample efficiency depends on query volume, preference strength, and experiment design." },
              { title: "Stage 4: Canary (1% traffic, 2-3 days)", children: <>Serve challenger output to 1% of live search users. Monitor judged or shadow based NDCG, CTR@1, abandonment rate, and latency p99. Auto rollback triggers if the evaluated quality signal drops &gt; 1%, p99 latency &gt; 200ms, or error rate &gt; 0.1%.</> },
              { title: "Stage 5: Gradual ramp (1-2 weeks)", children: "Ramp from 1% to 5%, 25%, 50%, and 100% with a 2-day bake period per tier. Rollback at any stage executes via dynamic configuration in under 60 seconds." },
            ]} />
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
            <h3>API Overview</h3>
            <p>The primary search API uses POST so the request can carry structured query context and the response can identify the active model version. User identity should come from the authenticated request context rather than a client supplied identity field. Click and dwell feedback streams asynchronously through a decoupled endpoint so feedback collection never blocks search latency. The feedback collector should validate each event against the original impression record instead of trusting model or experiment metadata supplied by the client.</p>
          </section>
          <section>
            <h3>Domain Types</h3>
            <CodeBlock language="typescript" code={`export interface SearchRequest {
  query: string;
  vertical: "web" | "images" | "news" | "shopping";
  limit: number; // API validates a bounded page size, such as 1 through 50
}

export interface AuthenticatedSearchContext {
  userId?: string;
  locale?: string;
  deviceType?: "web" | "mobile" | "tablet";
}

export interface SearchResult {
  docId: string;
  title: string;
  score: number;
  snippet: string;
}

export interface SearchResponse {
  queryId: string;
  results: SearchResult[];
  latencyMs: number;
  modelVersion: string;
}

export interface ClickFeedbackRequest {
  queryId: string;
  docId: string;
  position: number;
  dwellMs: number;
}

export interface RecordedClickFeedback extends ClickFeedbackRequest {
  modelVersion: string;
  experimentId?: string;
  featureSchemaVersion: string;
  retrievalSnapshotVersion: string;
}`} />
          </section>
          <section>
            <h3>Search API</h3>
            <CodeBlock
              language="http"
              code={`POST /api/v1/search
Content-Type: application/json

{
  "query": "best noise cancelling headphones",
  "vertical": "web",
  "limit": 10
}

Response: 200 OK
{
  "query_id": "q-789",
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
            <p>The client submits only event fields that it can observe. The collector resolves model version, feature schema version, retrieval snapshot, and experiment assignment from the stored impression record so clients cannot forge training lineage.</p>
            <CodeBlock
              language="http"
              code={`POST /api/v1/feedback/click
Content-Type: application/json

{ "query_id": "q-789", "doc_id": "d-456", "position": 1, "dwell_ms": 4200 }`}
            />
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
              language="yaml"
              code={`user_features:{user_id}:
  type: Hash
  fields: [embedding, history, locale]
doc_features:{doc_id}:
  type: Hash
  fields: [pagerank, freshness, spam_score]
query_runtime:{query_hash}:{doc_id}:
  type: short-TTL cache for reusable query-doc features`}
            />
            <p>Cross encoder scores are computed online for final candidates rather than stored as canonical document features.</p>
          </section>
          <section>
            <h3>Offline Training Store (S3 / Parquet)</h3>
            <CodeBlock
              language="yaml"
              code={`columns:
  - query
  - doc_id
  - label (0-4)
  - features[]
  - timestamp
  - model_version
  - feature_schema_version
partitioned_by: date/hour
point_in_time_joins: feature snapshot captured at impression time to avoid data leakage`}
            />
          </section>
          <section>
            <h3>Impression Log Schema</h3>
            <p>Every served result should carry enough context to reconstruct the ranking decision and separate experiments during training. This prevents feedback from being attributed to the wrong model version or feature snapshot.</p>
            <CodeBlock
              language="json"
              code={`{
  "query_id": "q-789",
  "doc_id": "d-456",
  "position": 1,
  "model_version": "ranker-v47",
  "feature_schema_version": "features-v12",
  "retrieval_source": "bm25+ann",
  "retrieval_set_version": "retrieval-v8",
  "experiment_id": "exp-12",
  "timestamp": 1710000000
}`}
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
            <h3>System Comparisons and Related Links</h3>
            <ul>
              <li>
                <strong><Link prefetch={false} href="/system-design/problems/12-search-engine" className="content-internal-link">Search Engine</Link></strong>: Provides crawling, tokenization, inverted index construction, and lexical retrieval that supplies candidates into this Learning to Rank pipeline.
              </li>
              <li>
                <strong><Link prefetch={false} href="/system-design/problems/113-vector-database-semantic-search" className="content-internal-link">Vector Database</Link></strong>: Manages high dimensional dense document and query vectors for the under 50ms Approximate Nearest Neighbor (ANN) retrieval portion of candidate generation.
              </li>
              <li>
                <strong><Link prefetch={false} href="/system-design/problems/38-user-analytics-pipeline" className="content-internal-link">User Analytics Pipeline</Link></strong>: Aggregates impression logs, clicks, and dwell events to construct debiased training datasets and compute rolling click through rate features.
              </li>
            </ul>
          </section>

          <section>
            <h3>Evaluation Metrics Overview</h3>
            <p><strong>Offline Quality Metrics</strong>: Normalized Discounted Cumulative Gain (NDCG@K) serves as the primary metric, supplemented by Mean Average Precision (MAP) and Mean Reciprocal Rank (MRR).</p>
            <p><strong>Online Behavioral Metrics</strong>: First position click through rate (CTR@1), search abandonment rate, time to first click, and pogo sticking bounce rates reflect live user satisfaction.</p>
          </section>

          <section>
            <h3>Privacy, Abuse, and Data Governance</h3>
            <p>Ranking systems learn from behavioral signals, so logging and feature storage need explicit retention and access controls.</p>
            <ul>
              <li><strong>Query privacy</strong>: Minimize personally identifying information in search logs, apply access controls, and define retention windows for raw queries and click events.</li>
              <li><strong>Feature access</strong>: Restrict user history, geolocation, and personalization features to authorized ranking services and avoid exposing them to downstream analytics consumers unnecessarily.</li>
              <li><strong>Abuse resistance</strong>: Rate limit synthetic clicks, detect repeated automated interactions, and keep experiment traffic separate from training data until quality checks pass.</li>
              <li><strong>Training lineage</strong>: Keep model version, feature schema version, and experiment assignment with each impression so training examples remain auditable and reproducible.</li>
            </ul>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25 minute interview progression</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Balance the machine learning pipeline with systems latency constraints.</p>
                <ul className="minute-cut-list">
                  <li>Distinguish retrieval recall (BM25 and ANN) from learning to rank scoring stages (5 min)</li>
                  <li>Explain click log training data with position debiasing and propensity scoring (6 min)</li>
                  <li>Cover feature engineering categories spanning query, document, and interaction signals (5 min)</li>
                  <li>Detail offline NDCG evaluation and shadow/interleaving deployment safety (5 min)</li>
                  <li>Discuss hybrid semantic embedding and keyword score fusion tradeoffs (4 min)</li>
                </ul>
              </li>
              <li>Emphasize the multistage funnel: high recall hybrid candidate generation followed by coarse ranking, fine ranking, and final policy and diversity checks.</li>
              <li>Detail position debiasing using Inverse Propensity Scoring so top ranked documents do not unfairly dominate training labels.</li>
              <li>Structure features into query only, document only, and deep interaction features with point in time consistency.</li>
              <li>Explain offline NDCG evaluation and why live interleaving can detect subtle relative quality differences efficiently when the two rankers return comparable candidate sets.</li>
              <li>Highlight the common pitfall of optimizing solely for click through rate, which incentivizes sensational clickbait over genuine satisfaction.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Serving Reliability and Failure Boundaries",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Retrieval Failure and Partial Degradation</h3>
            <p>Search should degrade progressively rather than fail the entire request when one retrieval path is unavailable. The serving layer can fall back from hybrid retrieval to BM25, from fine ranking to coarse ranking, and from personalized features to global defaults while continuing to enforce safety and policy filters.</p>
          </section>
          <section>
            <h3>Training Data Sampling and Lineage</h3>
            <p>The 86B raw impression calculation is an upper bound on daily event volume at sustained 100K QPS. Training systems normally sample or weight impressions, retain impression lineage, and preserve feature schema and model versions so the reduced training set remains statistically representative and reproducible. Click events should join to that impression lineage by query ID and document ID, with server recorded attribution, rather than accepting model or experiment labels from the browser.</p>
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
          <li><strong>Model failure</strong>: Fall back immediately to deterministic BM25 keyword scoring if ML inference fails, while retaining safety and policy filters.</li>
          <li><strong>Feature store unavailable</strong>: Serve requests with cached default feature vectors or nonpersonalized defaults rather than dropping queries.</li>
          <li><strong>Latency spike</strong>: Dynamically bypass the cross encoder fine ranking stage and serve coarse ranking results under traffic surges.</li>
          <li><strong>Index failure</strong>: Route traffic to warm replica index shards while rebuilding failed partitions asynchronously.</li>
          <li><strong>Training and serving skew</strong>: Freeze the affected model rollout when feature schema versions diverge, then compare online feature distributions with point in time training snapshots before resuming traffic.</li>
          <li><strong>Feedback pipeline delay</strong>: Continue serving the current model while monitoring stale training data and prevent delayed feedback from being mixed into the wrong model or experiment cohort.</li>
        </ul>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Tradeoffs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>NDCG Calculation and LambdaMART Gradients</h3>
            <p>
              For the query <q>best noise cancelling headphones</q>, five results receive these human relevance judgments on a 0-4 scale:
            </p>
            <ContentTable
              headers={["Position", "Result", "Relevance"]}
              rows={[
                { position: "1", result: "Result A", relevance: "3" },
                { position: "2", result: "Result B", relevance: "2" },
                { position: "3", result: "Result C", relevance: "0" },
                { position: "4", result: "Result D", relevance: "1" },
                { position: "5", result: "Result E", relevance: "0" },
              ]}
            />
            <Formula>{String.raw`\mathrm{DCG} = \sum_i \frac{2^{rel_i} - 1}{\log_2(i + 1)}`}</Formula>
            <FormulaList items={[
              { label: "Position 1", formula: String.raw`\frac{2^3 - 1}{\log_2(2)} = 7.000` },
              { label: "Position 2", formula: String.raw`\frac{2^2 - 1}{\log_2(3)} = 1.893` },
              { label: "Position 3", formula: String.raw`\frac{2^0 - 1}{\log_2(4)} = 0.000` },
              { label: "Position 4", formula: String.raw`\frac{2^1 - 1}{\log_2(5)} = 0.431` },
              { label: "Position 5", formula: String.raw`\frac{2^0 - 1}{\log_2(6)} = 0.000` },
              { label: "DCG@5", formula: String.raw`\mathrm{DCG@5} = 9.324` },
              { label: "IDCG with ideal order [3, 2, 1, 0, 0]", formula: String.raw`\mathrm{IDCG@5} = 9.393` },
              { label: "NDCG", formula: String.raw`\mathrm{NDCG@5} = \frac{9.324}{9.393} = 0.993` },
            ]} />
            <p>
              As a LambdaMART illustration, swapping C and D changes NDCG by approximately 0.007. The lambda update is proportional to the metric change and also depends on the model&apos;s current pairwise score difference.
            </p>
          </section>

          <section>
            <h3>Semantic Search vs Keyword Search</h3>
            <p>Production search platforms often use a hybrid scoring baseline that combines BM25 keyword matching with dense embedding cosine similarity. A learning to rank model can then learn the contribution of both signals instead of treating lexical and semantic retrieval as mutually exclusive engines.</p>
            <p><strong>score = α x BM25_score + β x embedding_similarity.</strong> The coefficients can be learned by the LTR model, with both values supplied as ranker features rather than fixed application constants.</p>
          </section>
        </div>
      ),
    },
  ],
};
