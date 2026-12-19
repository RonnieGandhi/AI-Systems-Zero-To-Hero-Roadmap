import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, Formula, FormulaList, FlowList } from "@/content/components";
import { architectureAscii } from "./ascii";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Total products", calculation: "Given", value: "500M" },
  { metric: "Total reviews", calculation: "Given", value: "5B" },
  { metric: "New reviews / day", calculation: "Given (assumption documented in value)", value: "200K" },
  { metric: "Review reads / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "100K" },
  { metric: "Aggregate rating reads / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "500K" },
  { metric: "Total review storage", calculation: "Given", value: "5 TB text + 100 TB media" },
];

const writeReviewApi = `POST /api/v1/products/{product_id}/reviews
{
  "rating": 4,
  "title": "Great quality, slow shipping",
  "body": "The product quality is excellent but shipping took 2 weeks...",
  "photos": ["https://cdn.../photo1.jpg"]
}
Response: 201 Created
{ "review_id": "rev-uuid", "status": "published" }`;

const getReviewsApi = `GET /api/v1/products/{product_id}/reviews?sort=helpful&rating=4&verified=true&page=1&limit=10
Response: 200 OK
{
  "aggregate": {
    "avg_rating": 4.3, "total": 50000,
    "distribution": {"5": 30000, "4": 10000, "3": 5000, "2": 3000, "1": 2000}
  },
  "reviews": [
    { "review_id": "rev-uuid", "user": {"name": "John D.", "verified": true},
      "rating": 4, "title": "Great quality", "body": "...",
      "helpful_count": 234, "photos": [...], "created_at": "2026-03-10",
      "seller_response": {"body": "Thank you for your feedback!", "responded_at": "2026-03-11"} }
  ]
}`;

const voteHelpfulApi = `POST /api/v1/reviews/{review_id}/helpful
{ "helpful": true }
Response: 200 OK
{ "helpful_count": 235 }`;

const pgReviews = `CREATE TABLE reviews (
    review_id       UUID PRIMARY KEY,
    product_id      VARCHAR(50) NOT NULL,
    user_id         UUID NOT NULL,
    order_id        UUID,
    rating          SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    title           VARCHAR(200),
    body            TEXT,
    photos          JSONB,
    verified_purchase BOOLEAN DEFAULT FALSE,
    helpful_count   INT DEFAULT 0,
    unhelpful_count INT DEFAULT 0,
    status          ENUM('published','suppressed','pending_review','deleted') DEFAULT 'published',
    fraud_score     DECIMAL(4,3),
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    updated_at      TIMESTAMPTZ,
    UNIQUE (product_id, user_id),  -- one review per user per product
    INDEX idx_product (product_id, status, created_at DESC),
    INDEX idx_product_helpful (product_id, status, helpful_count DESC),
    INDEX idx_user (user_id, created_at DESC)
);

CREATE TABLE product_ratings (
    product_id      VARCHAR(50) PRIMARY KEY,
    avg_rating      DECIMAL(3,2),
    total_reviews   INT DEFAULT 0,
    star_1 INT DEFAULT 0, star_2 INT DEFAULT 0, star_3 INT DEFAULT 0,
    star_4 INT DEFAULT 0, star_5 INT DEFAULT 0,
    updated_at      TIMESTAMPTZ
);

CREATE TABLE review_votes (
    user_id         UUID NOT NULL,
    review_id       UUID NOT NULL,
    helpful         BOOLEAN NOT NULL,
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (user_id, review_id)
);

CREATE TABLE seller_responses (
    response_id     UUID PRIMARY KEY,
    review_id       UUID NOT NULL UNIQUE,
    seller_id       UUID NOT NULL,
    body            TEXT NOT NULL,
    created_at      TIMESTAMPTZ DEFAULT NOW()
);`;

const redisReviews = `# Aggregate ratings cache
rating:{product_id}            --> Hash { avg, total, s1, s2, s3, s4, s5 }
TTL: 300

# Helpful vote dedup
voted:{user_id}:{review_id}    --> "1"
TTL: 86400

# Review count per user per day (rate limit)
review_rate:{user_id}:{date}   --> INT
TTL: 86400`;

const esReviewMapping = `{
  "review_id": "rev-uuid", "product_id": "prod-123",
  "rating": 4, "title": "Great quality",
  "body": "The product quality is excellent but shipping was slow...",
  "verified": true, "helpful_count": 234, "created_at": "2026-03-10"
}
// Queries: "battery life" within reviews of product X
// Filter by: rating >= 4, verified only, sort by helpful`;

const ftRows = [
  { concern: "Review written but aggregate not updated", solution: "Kafka at-least-once delivery to the aggregation worker, with an idempotent UPDATE" },
  { concern: "Duplicate review", solution: "UNIQUE(product_id, user_id) constraint prevents duplicates" },
  { concern: "Rating cache stale", solution: "TTL of 5 min, invalidated on write, so the worst case is a 5-min lag" },
  { concern: "Fake review flood", solution: "Rate limit per user (max 5 reviews/day) plus async ML detection" },
  { concern: "Vote spam", solution: "One vote per user per review (DB primary key constraint + Redis dedup)" },
  { concern: "Aggregate drift", solution: "Nightly batch: recompute all aggregates from the reviews table and overwrite the running values" },
];

const kafkaEventDesign = `Topic: review-created
  Partitions: 64
  Partition key: product_id (preserves per-product aggregate ordering)
  Retention: 7 days
  Replication factor: 3, min.insync.replicas: 2

Producer: Review Service after PostgreSQL INSERT (idempotent producer)
  Event: { review_id, product_id, user_id, stars, body, media_urls[], timestamp }

Consumer groups:
  1. aggregate-worker: INCR product_ratings star_N, recompute avg, and update Redis rating:{product_id} with TTL 300s
  2. search-indexer: full-text index review body in Elasticsearch
  3. fraud-detector: ML and NLP spam and bot scoring, then flag for moderation
  4. notification: alert seller of new reviews
  5. ai-summary: weekly batch LLM summary per product (staff tier)

Topic: review-vote-events: async INCR helpful_count (avoids hot row contention on viral reviews)

Sync path: POST review -> INSERT PostgreSQL -> publish event -> return 201 Created
Async path: aggregate update in under 5s; reads hit Redis cache (99% hit rate)
DLQ: review-created-dlq; nightly batch recomputes aggregates from reviews table`;

export const content: ProblemContent = {
  slug: "70-review-rating-system",
  quickCard: {
    kind: "hld",
    archetype: "A read-heavy product page served from pre-computed star aggregates, fed asynchronously from review writes and corrected by a nightly recompute.",
    decisions: [
      { choice: "Pre-computed aggregates in Redis hash `rating:{product_id}`", why: "A live COUNT across billions of rows is infeasible. The 300-second TTL fits the accepted 5-minute staleness." },
      { choice: "Kafka `review-created` keyed by `product_id`", why: "Per-product ordering lets one aggregate worker bump star counts. Search indexing and fraud scoring consume the same topic." },
      { choice: "UNIQUE (product_id, user_id) on `reviews`", why: "The database rejects a second review from the same user, so no application check can race." },
      { choice: "Helpful votes deduped by composite key and counted via Kafka", why: "The `review_votes` primary key plus Redis `voted:` keys stop spam. Async increments avoid a hot row on viral reviews." },
      { choice: "Wilson score for review order, Bayesian average for products", why: "Raw `helpful_count` favors old reviews. Wilson puts 10 of 10 helpful above 100 of 200, and a prior stops one 5-star review winning." },
    ],
    numbers: [
      { label: "aggregate rating reads per second", value: "500K" },
      { label: "new reviews per day", value: "200K" },
      { label: "total reviews stored", value: "5B" },
      { label: "aggregate freshness SLO", value: "< 5 min" },
    ],
    failures: [
      { what: "Aggregate update is lost, replayed or drifts", fix: "At-least-once Kafka with an idempotent UPDATE, plus a nightly batch that recomputes from `reviews` and overwrites running values." },
      { what: "Fake review flood or review bombing", fix: "Redis `review_rate` caps users at 5 reviews per day, and async fraud scoring suppresses reviews above the threshold." },
      { what: "Elasticsearch sync lags behind new reviews", fix: "Fall back to a PostgreSQL LIKE query in degraded mode and scale the search-indexer consumers." },
    ],
    followUps: [
      "A product has one 5-star review and another has 10K reviews at 4.5. How do you rank them fairly?",
      "How do you mark a review as a verified purchase and let users filter on it?",
      "Only the hottest SKUs get read. How do you size the Redis aggregate cache for 500M products?",
    ],
  },
  category: "commerce-marketplace",
  difficulty: "medium",
  companies: ["Yelp", "Amazon", "Google", "TripAdvisor"],
  relatedConcepts: ["06-sql-vs-nosql", "09-sharding-and-partitioning", "12-caching-patterns-and-invalidation", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "70-review-rating-system",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Write review to PG, async aggregate update, Redis rating cache, UNIQUE (product,user).",
      "arch50": "Elasticsearch text search in reviews, helpful vote dedup, verified purchase gate.",
      "arch75": "Staff: 500K aggregate reads/sec, 100K review reads/sec, nightly aggregate reconciliation, fraud rate limits."
    },
    "preamble": {
      "prompt": "Design a product review and rating system: users write reviews, see aggregates and helpful-sorted lists, sellers respond, with verified purchase badges and spam controls.",
      "clarifyingQuestions": [
        { "question": "Read vs write ratio?", "why": "500K aggregate reads/sec vs 200K new reviews/day, requiring aggressive caching of aggregates." },
        { "question": "Exact aggregate or eventual?", "why": "A 5-minute TTL cache lag is acceptable on product page stars." },
        { "question": "Full-text search in reviews?", "why": "Elasticsearch powers search within product reviews." },
        { "question": "One review per user per product?", "why": "UNIQUE constraint ensures single review with update policy rather than duplicate rows." }
      ],
      "inScope": ["Write/read reviews", "Star aggregates + distribution", "Helpful votes", "Verified purchase", "Seller responses", "Spam rate limits"],
      "outOfScope": ["Product catalog and inventory service", "Checkout and payment processing", "ML fraud pipeline detail"],
      "assumptions": ["5B reviews total, 200K new/day, 500K aggregate reads/sec, 5 TB text + 100 TB media"]
    },
    "probes": [
      { "question": "Aggregate update path?", "answer": "The client posts a review, which inserts into PostgreSQL reviews table and publishes a review-created event to Kafka. The aggregator consumer increments product_ratings star counts, recomputes the average, and updates Redis with a 300-second TTL. The read path queries Redis first, while a nightly batch recomputes from the reviews table to eliminate any drift.", "level": "senior" },
      { "question": "500K aggregate reads/sec?", "answer": "Redis Hash rating:{product_id} with avg, total, and star breakdown provides sub-millisecond lookups, falling back to PostgreSQL product_ratings on cache misses only. Although the catalog spans 500M products, long-tail access patterns mean caching the hottest 10M SKUs covers 99% of read volume.", "level": "senior" },
      { "question": "Helpful vote without spam?", "answer": "The review_votes table enforces a composite primary key on user_id and review_id alongside Redis voted:{user}:{review} deduplication. Helpful count increments flow asynchronously through Kafka to avoid hot-row lock contention on viral reviews.", "level": "senior" },
      { "question": "Verified purchase?", "answer": "The Review API checks the order service to verify whether the user has a delivered order containing the product ID, setting verified_purchase to true. This attribute serves as an optional filter on review listing queries.", "level": "staff" },
      { "question": "Fake review flood?", "answer": "Rate limiting restricts users to 5 reviews per day in Redis via review_rate keys. Asynchronous fraud scoring inspects the review body, suppressing reviews exceeding the threshold, while the database UNIQUE constraint prevents duplicate reviews per product.", "level": "senior" },
      { "question": "Search reviews by keyword?", "answer": "Elasticsearch indexes review bodies with queries filtered by product_id. PostgreSQL handles transactional writes while Kafka synchronizes Elasticsearch asynchronously. A PostgreSQL LIKE fallback operates only in degraded mode during an Elasticsearch outage.", "level": "staff" }
    ],
    "evolution": [
      { "phase": "Phase 1: Synchronous PostgreSQL Aggregates", "description": "UPDATE product_ratings on each write.", "components": ["PostgreSQL"], "trigger": "Write contention on hot product" },
      { "phase": "Phase 2: Kafka Aggregator and Redis Caching", "description": "Asynchronous increments with cached reads.", "components": ["Kafka", "Redis", "PG"], "trigger": "500K reads/sec" },
      { "phase": "Phase 3: Elasticsearch Search and Fraud Detection", "description": "Review text search, ML fraud scoring, and nightly reconciliation.", "components": ["Elasticsearch", "Fraud scorer"], "trigger": "5B review corpus search" }
    ],
    "operational": {
      "slos": [
        { "metric": "Aggregate read p99", "target": "< 10 ms", "rationale": "Product page header" },
        { "metric": "Review list p99", "target": "< 100 ms", "rationale": "Paginated PG or ES" },
        { "metric": "Aggregate freshness", "target": "< 5 min", "rationale": "Cache TTL + async lag" },
        { "metric": "Duplicate reviews", "target": "0", "rationale": "UNIQUE constraint" }
      ],
      "incidents": [
        { "scenario": "Aggregate drift", "detection": "Nightly reconcile delta >1%", "mitigation": "Overwrite product_ratings; purge Redis" },
        { "scenario": "ES sync lag", "detection": "New review not searchable", "mitigation": "PG fallback; scale consumers" },
        { "scenario": "Review bombing", "detection": "100 1-star in 10 min", "mitigation": "Rate limit; suppress pending review" }
      ],
      "costDrivers": ["ES cluster 5B docs", "Redis hot SKU cache", "S3 100 TB review media", "Kafka aggregator"],
      "multiRegion": "Reviews follow the product catalog region and aggregates are cached per region. A global seller may need a cross-region read replica."
    }
  },
  title: "Design a Review and Rating System",
  order: 70,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by confirming whether verified-purchase badges, media attachments, or fake-review detection are in scope. Ask how fresh aggregate ratings must appear on the product page.</p>
          <ul>
            <li><strong>Write reviews</strong>: Text reviews with 1-5 star rating for products/services</li>
            <li><strong>Photo/video reviews</strong>: Attach media to reviews</li>
            <li><strong>Helpful votes</strong>: Other users vote reviews as &quot;helpful&quot; or &quot;not helpful&quot;</li>
            <li><strong>Verified purchase badge</strong>: Mark reviews from actual buyers</li>
            <li><strong>Aggregate ratings</strong>: Average rating, rating distribution histogram, total count per product</li>
            <li><strong>Sort/filter reviews</strong>: By recency, helpfulness, rating, verified purchase</li>
            <li><strong>Seller responses</strong>: Sellers can respond publicly to reviews</li>
            <li><strong>Edit/delete own reviews</strong>: Users manage their own reviews</li>
            <li><strong>Anti-abuse</strong>: Detect and filter fake/spam reviews via ML + rules</li>
            <li><strong>Review summary</strong>: AI-generated summary of common themes across reviews</li>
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
          <p>Interviewers focus primarily on read latency on product pages and eventual consistency for star aggregates. Emphasize pre-computed ratings, as performing live COUNT operations across billions of rows per page load is completely infeasible.</p>
          <ul>
            <li><strong>Low Latency</strong>: Aggregate ratings in &lt; 50 ms (shown on every product page)</li>
            <li><strong>Eventual Consistency</strong>: New review reflected in aggregates within 5 minutes</li>
            <li><strong>Scale</strong>: 500M+ products, 5B+ reviews, 200K new reviews/day</li>
            <li><strong>Availability</strong>: 99.99% read; 99.9% write</li>
            <li><strong>Fraud Resistant</strong>: Detect and suppress fake reviews within hours</li>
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
          <p>Run this math before you size Elasticsearch. Total review count and new reviews per day tell you index growth, and product-page read QPS drives Redis aggregate cache sizing.</p>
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
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the interview: emphasize that star ratings are pre-computed aggregates rather than live queries, and call out the five-minute eventual consistency window proactively.</p>
          </div>

          <p>The architecture cleanly decouples the write and read paths through an asynchronous event bridge. Review submissions persist durably in PostgreSQL before publishing change events to Kafka, which updates running aggregate counters in Redis and synchronizes Elasticsearch for faceted full-text search. Reads query Redis directly for sub-millisecond star ratings on high-traffic product pages. For order validation and fraud screening integrations, see the <Link prefetch={false} href="/system-design/problems/69-order-management-system" className="content-internal-link">Order Management System</Link> and the <Link prefetch={false} href="/system-design/problems/75-fraud-detection-system" className="content-internal-link">Fraud Detection System</Link>.</p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Aggregate Rating: Pre-Computed Architecture",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Pre-Computed Aggregates and Event Pipeline</h3>
            <p>
              Every product page view depends on sub-50 ms star ratings, which makes live SQL COUNT queries across billions of rows impractical. Review writes persist to PostgreSQL and fan out asynchronously through Kafka, maintaining a five-minute eventual consistency window for public star displays. For caching strategies, review <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns & Invalidation</Link>.
            </p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Bayesian Average",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Bayesian Average Rating Calculation</h3>
            <p>
              A single five-star review should not outrank a product with ten thousand positive reviews averaging 4.5 stars. Bayesian averaging pulls sparse rating distributions toward a global prior mean to prevent sample-size distortion.
            </p>
            <p><strong>Product A</strong> has 1 review and a 5.0 average. <strong>Product B</strong> has 10K reviews and a 4.5 average. A simple average ranks A higher. That&apos;s statistically wrong.</p>
            <p>The Bayesian average used by platforms such as Amazon and IMDb adds a global prior to each product&apos;s observed ratings:</p>
            <Formula>{String.raw`\mathrm{bayesian\_avg} = \frac{C \times m + \mathrm{sum\_of\_ratings}}{C + \mathrm{total\_reviews}}`}</Formula>
            <ul>
              <li><strong>C = 25</strong>: minimum reviews required for confidence.</li>
              <li><strong>m = 3.7</strong>: global platform average rating.</li>
            </ul>
            <FormulaList items={[
              { label: "Product A", formula: String.raw`\frac{25 \times 3.7 + 5}{25 + 1} = 3.75` },
              { label: "Product B", formula: String.raw`\frac{25 \times 3.7 + 45000}{25 + 10000} = 4.498` },
            ]} />
            <p>Product B correctly ranks higher. As review volume increases, the Bayesian average smoothly converges to the true sample average.</p>
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Fake Review Detection",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Multi-Signal ML Fraud Detection</h3>
            <p>
              Abuse mitigation combines behavioral telemetry, order verification, text semantics, and graph network analysis to assign review confidence scores before public indexing.
            </p>
            <h4>Signals for ML fraud detection</h4>
            <ContentTable
              headers={["Signal group", "Signals"]}
              rows={[
                { "Signal group": "Behavioral", "Signals": "Account age < 7 days and review posted: suspicious. 50 reviews in 1 day: automated bot behavior. All 5-star or all 1-star patterns: biased review history. Copy-pasted text across unrelated products" },
                { "Signal group": "Purchase verification", "Signals": "No purchase record: unverified review receiving lower aggregate weight. Purchased and returned same day: suspicious behavior" },
                { "Signal group": "Text analysis (NLP)", "Signals": 'Generic text: "Great product! Highly recommended!" without specific product attributes. Sentiment mismatch: enthusiastic text paired with a 1-star rating. Language similarity across reviews submitted from the same IP address' },
                { "Signal group": "Network analysis", "Signals": "Multiple reviews from the same IP or device identifier for the same product. Review rings: coordinated clusters of accounts mutually reviewing identical products" },
                { "Signal group": "Timing", "Signals": "Product suddenly receives 500 5-star reviews in 1 hour compared to baseline 5 per day" },
              ]}
            />
            <h4>ML Model (XGBoost)</h4>
            <p>The model uses all behavioral, textual, network, and timing signals as features. Its output is the <code>P(fake)</code> probability score.</p>
            <ul>
              <li><code>P(fake) &gt; 0.8</code>: auto-suppress review and enqueue for human moderation.</li>
              <li><code>P(fake)</code> between <code>0.5</code> and <code>0.8</code>: flag review with reduced weighting in aggregates.</li>
              <li><code>P(fake) &lt; 0.5</code>: show normally.</li>
            </ul>
            <p>Suppressed reviews are excluded from aggregate star distributions. Nightly batch reconciliation corrects totals for retroactively suppressed reviews.</p>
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
            <h3>Review and Rating REST APIs</h3>
            <p>
              The platform exposes RESTful endpoints for submitting reviews with attached media, paginating filtered reviews with pre-aggregated metadata, and voting on helpfulness.
            </p>
          </section>
          <section>
            <h3>Write Review</h3>
            <CodeBlock language="http" code={writeReviewApi} />
          </section>
          <section>
            <h3>Get Reviews for Product</h3>
            <CodeBlock language="http" code={getReviewsApi} />
          </section>
          <section>
            <h3>Vote Helpful</h3>
            <CodeBlock language="http" code={voteHelpfulApi} />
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
            <h3>PostgreSQL Schema: Reviews and Aggregates</h3>
            <p>
              PostgreSQL serves as the transactional system of record, enforcing uniqueness constraints per user and product alongside pre-aggregated rating counters and seller responses.
            </p>
            <CodeBlock language="sql" code={pgReviews} />
          </section>
          <section>
            <h3>Redis: Caching and Deduplication</h3>
            <p>
              Redis caches hot aggregate rating hashes for sub-millisecond page rendering and tracks 24-hour helpful vote deduplication keys.
            </p>
            <CodeBlock language="redis" code={redisReviews} />
          </section>
          <section>
            <h3>Elasticsearch: Full-Text and Faceted Search</h3>
            <p>
              Elasticsearch indexes review bodies to power full-text keyword search and filtering by star ratings, verified purchases, and media attachments.
            </p>
            <CodeBlock language="json" code={esReviewMapping} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />,
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Trust signals: verified-purchase badges and fraud filters (5 min)</li>
                  <li>Write path to PostgreSQL with asynchronous aggregate recomputation (6 min)</li>
                  <li>Product average rating updated on review events (5 min)</li>
                  <li>Helpful-vote ranking using Wilson score interval (5 min)</li>
                  <li>Moderation: ML toxicity scoring to route auto-rejects or review queues (4 min)</li>
                </ul>
              </li>
              <li>Start with trust: verified-purchase badges and one-review-per-order constraints prevent fake reviews from polluting rating signals.</li>
              <li>Explain the write path to PostgreSQL as the transactional source of truth, followed by asynchronous indexing into Elasticsearch for full-text search and faceted filtering.</li>
              <li>Cover aggregate rating updates: recompute product averages upon new review events and cache aggregates in Redis with write invalidation.</li>
              <li>Walk through helpful-vote ranking with Wilson score intervals, balancing positive ratios against total sample size so a 10 out of 10 score outranks 100 out of 200.</li>
              <li>Detail the moderation pipeline: ML toxicity scoring routes clear violations to auto-rejection, sends borderline cases to human moderation, and publishes approved reviews to Elasticsearch.</li>
              <li>Discuss photo reviews stored in S3 with CDN edge delivery, indexing media metadata alongside text in Elasticsearch for media-only review filters.</li>
              <li>Highlight the common pitfall of sorting reviews by raw helpful_count, which disproportionately favors older reviews and buries fresh, relevant product feedback.</li>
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
            <h3>Review Ordering: Wilson Score Interval</h3>
            <p>
              Review ranking balances statistical confidence against recency, resolving the trade-off between raw helpful count sorting and verified satisfaction ratios.
            </p>
            <p><strong>Problem:</strong> Sorting by <code>helpful_count</code> biases the display toward older reviews that had months to accumulate votes.</p>
            <p>The Wilson score balances the helpfulness ratio with a statistical confidence interval:</p>
            <Formula>{String.raw`\mathrm{wilson} = \frac{p + \frac{z^2}{2n} - z\sqrt{\frac{p(1-p) + \frac{z^2}{4n}}{n}}}{1 + \frac{z^2}{n}}`}</Formula>
            <FormulaList items={[
              { label: "Helpfulness ratio", formula: String.raw`p = \frac{\mathrm{helpful\_votes}}{\mathrm{total\_votes}}` },
              { label: "Total votes", formula: String.raw`n = \mathrm{total\_votes}` },
              { label: "95% confidence", formula: String.raw`z = 1.96` },
            ]} />
            <ContentTable
              headers={["Review", "Helpful votes", "Wilson score"]}
              rows={[
                { "Review": "Review A", "Helpful votes": "10 out of 10", "Wilson score": "0.72" },
                { "Review": "Review B", "Helpful votes": "100 out of 200", "Wilson score": "0.46" },
              ]}
            />
            <p>Review A correctly ranks higher despite having fewer absolute votes. Production platforms like Reddit and Amazon rely on Wilson score ranking for community feedback.</p>
          </section>
          <section>
            <h3>AI Review Summaries</h3>
            <p>
              Synthesizing key sentiment themes from tens of thousands of reviews allows shoppers to grasp common feedback immediately without reading long paginated lists.
            </p>
            <p>Instead of reading 50K reviews, the product page displays:</p>
            <blockquote>
              <p>Customers frequently mention excellent battery life (45%) and lightweight design (38%). Common complaints note slow charging (12%) and screen glare (8%).</p>
            </blockquote>
            <h4>Implementation</h4>
            <FlowList items={[
              { title: "Weekly batch processing", children: "Process each product for SKUs with more than 50 reviews." },
              { title: "Extract recurring topics", children: "Analyze review text via BERT NER or LDA topic modeling." },
              { title: "Identify sentiment themes", children: "Select the top 5 positive and top 3 negative sentiment themes." },
              { title: "Generate the customer summary", children: "Use an LLM to produce a concise summary." },
              { title: "Cache results", children: "Store the summary in the product_review_summary table and Redis." },
            ]} />
            <p><strong>Cost considerations:</strong> Approximately $0.01 per summary across 10M eligible products with over 50 reviews. One-time generation costs ~$100K, followed by weekly refreshes for active products at ~$20K per week.</p>
          </section>
        </div>
      ),
    },
  ],
};
