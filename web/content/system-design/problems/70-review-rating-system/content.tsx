import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";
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



const kafkaEventDesign = `Topic: review_rating_system-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "review_rating_system-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: review_rating_system-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Review and Rating System: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrorsForProblem("70-review-rating-system");
export const content: ProblemContent = {
  slug: "70-review-rating-system",
  title: "Design a Review and Rating System",
  order: 70,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Aggregate ratings in &lt; 50 ms (shown on every product page)</li>
          <li><strong>Eventual Consistency</strong>: New review reflected in aggregates within 5 minutes</li>
          <li><strong>Scale</strong>: 500M+ products, 5B+ reviews, 200K new reviews/day</li>
          <li><strong>Availability</strong>: 99.99% read; 99.9% write</li>
          <li><strong>Fraud Resistant</strong>: Detect and suppress fake reviews within hours</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: <CapacityTable rows={capacityRows} />,
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: <AsciiDiagram diagram={architectureAscii} />,
    },
    {
      type: "component-deep-dive",
      title: "Aggregate Rating — Pre-Computed",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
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
      ),
    },
    {
      type: "component-deep-dive",
      title: "Fake Review Detection",
      icon: "⇌",
      content: (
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
