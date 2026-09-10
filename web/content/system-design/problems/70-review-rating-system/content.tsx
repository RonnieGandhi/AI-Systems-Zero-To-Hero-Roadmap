import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { architectureAscii } from "./ascii";
import { AsciiDiagram } from "@/components/ascii-diagram";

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
  { concern: "Review written but aggregate not updated", solution: "Kafka at-least-once delivery to aggregation worker; idempotent UPDATE" },
  { concern: "Duplicate review", solution: "UNIQUE(product_id, user_id) constraint prevents duplicates" },
  { concern: "Rating cache stale", solution: "TTL 5 min; invalidated on write; worst case 5-min lag" },
  { concern: "Fake review flood", solution: "Rate limit per user (max 5 reviews/day); async ML detection" },
  { concern: "Vote spam", solution: "One vote per user per review (DB primary key constraint + Redis dedup)" },
  { concern: "Aggregate drift", solution: "Nightly batch: recompute all aggregates from reviews table; overwrite running values" },
];



const kafkaEventDesign = `Topic: review-created
  Partitions: 64
  Partition key: product_id (preserves per-product aggregate ordering)
  Retention: 7 days
  Replication factor: 3, min.insync.replicas: 2

Producer: Review Service after PostgreSQL INSERT (idempotent producer)
  Event: { review_id, product_id, user_id, stars, body, media_urls[], timestamp }

Consumer groups:
  1. aggregate-worker — INCR product_ratings star_N, recompute avg → SET rating:{product_id} Redis TTL 300s
  2. search-indexer — full-text index review body in Elasticsearch
  3. fraud-detector — ML + NLP spam/bot scoring → flag for review
  4. notification — alert seller of new review
  5. ai-summary — weekly batch LLM summary per product (staff tier)

Topic: review-vote-events → async INCR helpful_count (avoid hot row on viral reviews)

Sync path: POST review → INSERT PostgreSQL → publish → return 201
Async path: aggregate update < 5s; reads hit Redis cache (99% hit rate)
DLQ: review-created-dlq; nightly batch recomputes aggregates from reviews table`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "70-review-rating-system",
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
        { "question": "Read vs write ratio?", "why": "500K aggregate reads/sec vs 200K new reviews/day — cache aggregates aggressively." },
        { "question": "Exact aggregate or eventual?", "why": "5-min TTL cache lag acceptable on product page stars." },
        { "question": "Full-text search in reviews?", "why": "Elasticsearch for search within product reviews." },
        { "question": "One review per user per product?", "why": "UNIQUE constraint + update vs new row policy." }
      ],
      "inScope": ["Write/read reviews", "Star aggregates + distribution", "Helpful votes", "Verified purchase", "Seller responses", "Spam rate limits"],
      "outOfScope": ["Product catalog (#12)", "Checkout", "ML fraud pipeline detail"],
      "assumptions": ["5B reviews total, 200K new/day, 500K aggregate reads/sec, 5 TB text + 100 TB media"]
    },
    "probes": [
      { "question": "Aggregate update path?", "answer": "POST review → INSERT reviews → Kafka review-created → aggregator increments product_ratings star_N and recomputes avg → SET rating:{product_id} Redis TTL 300s. Read path hits Redis first. Nightly batch recomputes from reviews table to fix drift.", "level": "senior" },
      { "question": "500K aggregate reads/sec?", "answer": "Redis Hash rating:{product_id} {avg, total, s1..s5} — <1ms. PG product_ratings on miss only. 500M products but long tail — cache hottest 10M SKUs covers 99% reads.", "level": "senior" },
      { "question": "Helpful vote without spam?", "answer": "PRIMARY KEY (user_id, review_id) in review_votes + Redis voted:{user}:{review} dedup. INCR helpful_count async via Kafka to avoid hot row on viral review.", "level": "senior" },
      { "question": "Verified purchase?", "answer": "Review API checks order service: user has delivered order containing product_id. Sets verified_purchase=true. Gate optional filter on GET reviews.", "level": "staff" },
      { "question": "Fake review flood?", "answer": "Rate limit review_rate:{user}:{date} max 5/day in Redis. Async fraud_score on body; suppress if > threshold. UNIQUE prevents duplicate per product.", "level": "senior" },
      { "question": "Search reviews by keyword?", "answer": "Elasticsearch index per review body; query filtered by product_id. PG for transactional write; ES eventual sync via Kafka. Fallback PG LIKE only if ES down — degraded.", "level": "staff" }
    ],
    "evolution": [
      { "phase": "Phase 1 — PG aggregates sync", "description": "UPDATE product_ratings on each write.", "components": ["PostgreSQL"], "trigger": "Write contention on hot product" },
      { "phase": "Phase 2 — Kafka aggregator + Redis", "description": "Async increment, cache reads.", "components": ["Kafka", "Redis", "PG"], "trigger": "500K reads/sec" },
      { "phase": "Phase 3 — ES search + fraud", "description": "Review search, ML fraud, nightly reconcile.", "components": ["Elasticsearch", "Fraud scorer"], "trigger": "5B review corpus search" }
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
      "multiRegion": "Reviews follow product catalog region; aggregates cached per region; global seller may need cross-region read replica."
    }
  } as any,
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
          <p>Your interviewer will care most about read latency on product pages and eventual consistency for aggregates. Call out pre-computed ratings — you cannot COUNT(*) over billions of rows per page load.</p>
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
          <p>Run this math before you size Elasticsearch. Total review count and new reviews per day tell you index growth; product-page read QPS drives Redis aggregate cache sizing.</p>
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
            <p className="text-sm text-muted">In the room: star ratings are pre-computed aggregates, not live COUNT(*) — call the five-minute eventual consistency window out loud.</p>
          </div>

          <p>Walk your interviewer through the write vs read split. Writes land in PostgreSQL and flow through Kafka to update aggregates; reads hit Redis for star ratings and Elasticsearch when buyers search within reviews — I draw this as two lanes with a Kafka bridge between them.</p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Aggregate Rating — Pre-Computed",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>Next we walk through each box on the diagram. I start with pre-computed aggregates because every product page depends on sub-50 ms star ratings.</p>
          <p>The product page star rating is a cached aggregate, not a live COUNT(*) over billions of rows.</p>
          <section>
            <p>Review writes fan out asynchronously — call out the five-minute eventual consistency window your interviewer will ask about.</p>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Bayesian Average",
      icon: "⇌",
      content: (
        <>
          <p>A product with one five-star review beating a product with ten thousand four-star reviews is a classic trap — walk through Bayesian averaging before your interviewer asks.</p>
          <CodeBlock code={`Product A: 1 review, 5.0 avg. Product B: 10K reviews, 4.5 avg.
Simple average ranks A higher. That's statistically wrong.

Bayesian Average (what Amazon/IMDB actually use):
  bayesian_avg = (C * m + sum_of_ratings) / (C + total_reviews)
  
  C = 25 (minimum reviews to trust)
  m = 3.7 (global average rating)
  
  Product A: (25*3.7 + 5) / (25+1) = 3.75
  Product B: (25*3.7 + 45000) / (25+10000) = 4.498
  
  Product B correctly ranks higher. As review count grows,
  bayesian_avg converges to true average.`} />
        </>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Fake Review Detection",
      icon: "⇌",
      content: (
        <>
          <p>Fake reviews are a staff-level follow-up. Explain the signal features you would feed an ML model and how human review queues handle borderline cases.</p>
          <CodeBlock code={`Signals for ML fraud detection:

Behavioral:
  - Account age < 7 days + review posted -> suspicious
  - 50 reviews in 1 day -> bot
  - All 5-star or all 1-star -> biased
  - Copy-pasted text across products

Purchase verification:
  - No purchase record -> unverified (lower weight in aggregates)
  - Purchased and returned same day -> suspicious

Text analysis (NLP):
  - Generic text: "Great product! Highly recommended!" (no specifics)
  - Sentiment mismatch: positive text + 1 star
  - Language similarity between reviews from same IP

Network analysis:
  - Multiple reviews from same IP/device for same product
  - Review rings: group of accounts all reviewing same products
  
Timing:
  - Product gets 500 5-star reviews in 1 hour (normally 5/day) -> burst

ML Model (XGBoost):
  Features: all signals above. Output: P(fake) score.
  P(fake) > 0.8: auto-suppress + queue for human review
  P(fake) 0.5-0.8: flag, reduced weight in aggregate
  P(fake) < 0.5: show normally
  
  Suppressed reviews excluded from aggregate rating.
  Nightly recomputation corrects for retroactively suppressed reviews.`} />
        </>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <>
              <h4>Write Review</h4>
              <CodeBlock code={writeReviewApi} />
              <h4>Get Reviews for Product</h4>
              <CodeBlock code={getReviewsApi} />
              <h4>Vote Helpful</h4>
              <CodeBlock code={voteHelpfulApi} />
            </>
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
        <>
          <h4>PostgreSQL: Reviews</h4>
          <CodeBlock code={pgReviews} />
          <h4>Redis</h4>
          <CodeBlock code={redisReviews} />
          <h4>Elasticsearch: Review Search</h4>
          <CodeBlock code={esReviewMapping} />
        </>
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
                  <li>Write path to PostgreSQL; async aggregate recompute (6 min)</li>
                  <li>Product average rating updated on review events (5 min)</li>
                  <li>Helpful-vote ranking with Wilson score interval (5 min)</li>
                  <li>Moderation: ML toxicity score → auto-reject or review queue (4 min)</li>
                </ul>
              </li>
              <li>Start with trust: verified-purchase badges and one-review-per-order prevent fake reviews from dominating the signal.</li>
              <li>Explain write path to PostgreSQL (source of truth) and async indexing to Elasticsearch for full-text search and faceted filters.</li>
              <li>Cover aggregate rating updates: recompute product average on each new review, cache in Redis with invalidation on write.</li>
              <li>Walk through helpful-vote ranking with Wilson score — balances ratio and sample size so 10/10 beats 100/200.</li>
              <li>Mention moderation pipeline: ML toxicity score → auto-reject, borderline → human queue, approved → publish event to ES.</li>
              <li>Discuss photo reviews stored in S3 with CDN delivery, metadata indexed in ES alongside text for "reviews with photos" filters.</li>
              <li>Common pitfall: sorting reviews by raw helpful_count — old reviews accumulate votes forever and bury fresh, relevant feedback.</li>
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
        <>
          <p>Review ranking trades statistical confidence against recency — Wilson score vs raw helpful-count sorting.</p>
          <h4>Review Ordering: Wilson Score Interval</h4>
          <CodeBlock code={`Problem: Sort by helpful_count is biased toward old reviews (more time to accumulate votes).

Wilson Score balances helpfulness RATIO with confidence interval:
  wilson = (p + z^2/(2n) - z*sqrt((p(1-p) + z^2/(4n))/n)) / (1 + z^2/n)
  
  p = helpful_votes / total_votes, n = total_votes, z = 1.96 (95% confidence)
  
  Review A: 10/10 helpful -> wilson = 0.72
  Review B: 100/200 helpful -> wilson = 0.46
  
  10/10 correctly ranks higher despite fewer total votes.
  This is what Reddit uses for comment ranking. Amazon uses a similar approach.`} />
          <h4>AI Review Summaries</h4>
          <CodeBlock code={`Instead of reading 50K reviews, show:
  "Customers frequently mention excellent battery life (45%), lightweight design (38%).
   Common complaints: slow charging (12%), screen glare (8%)."

Implementation:
  1. Weekly batch per product (products with > 50 reviews)
  2. Collect all review texts -> topic extraction (BERT NER / LDA)
  3. Identify top 5 positive and top 3 negative themes
  4. Generate summary using LLM (GPT-4 / Claude)
  5. Cache in product_review_summary table + Redis
  
  Cost: ~$0.01 per summary. Products with > 50 reviews: ~10M.
  Total: $100K one-time. Refresh weekly for active products (~$20K/week).`} />
        </>
      ),
    },
  ],
};
