import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { architectureAscii } from "./ascii";
import { AsciiDiagram } from "@/components/ascii-diagram";

const capacityRows = [
  { metric: "DAU", calculation: "Given", value: "100M" },
  { metric: "Questions asked / day", calculation: "Given", value: "500K" },
  { metric: "Answers posted / day", calculation: "Given", value: "2M" },
  { metric: "Votes / day", calculation: "Given", value: "50M" },
  { metric: "Feed views / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "~30K" },
  { metric: "Search queries / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "~10K" },
  { metric: "Avg answer size", calculation: "Given", value: "2 KB" },
  { metric: "Total content storage", calculation: "Given", value: "1 TB questions + 4 TB answers" },
];

const askQuestionApi = `POST /api/v1/questions
{ "title": "What is the best database for analytics?", 
  "details": "I'm comparing ClickHouse, BigQuery, and Redshift...",
  "topics": ["databases", "analytics", "data-engineering"] }
→ 201 Created { "question_id": "q-uuid", "url": "/q/what-is-the-best-database-for-analytics" }`;

const postAnswerApi = `POST /api/v1/questions/{question_id}/answers
{ "body": "I'd recommend ClickHouse for self-hosted and BigQuery for managed..." }
→ 201 Created { "answer_id": "a-uuid" }`;

const voteApi = `POST /api/v1/votes
{ "target_type": "answer", "target_id": "a-uuid", "vote": "up" }
→ 200 OK { "upvotes": 153, "downvotes": 4 }`;

const pgQuora = `CREATE TABLE questions (
    question_id     BIGINT PRIMARY KEY AUTO_INCREMENT,
    author_id       BIGINT NOT NULL,
    title           VARCHAR(500) NOT NULL,
    body            TEXT,
    slug            VARCHAR(500) UNIQUE,
    view_count      INT DEFAULT 0,
    answer_count    INT DEFAULT 0,
    follow_count    INT DEFAULT 0,
    status          ENUM('open','closed','merged') DEFAULT 'open',
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP,
    FULLTEXT INDEX idx_search (title, body),
    INDEX idx_author (author_id)
);

CREATE TABLE answers (
    answer_id       BIGINT PRIMARY KEY AUTO_INCREMENT,
    question_id     BIGINT NOT NULL,
    author_id       BIGINT NOT NULL,
    body            TEXT NOT NULL,
    upvotes         INT DEFAULT 0,
    downvotes       INT DEFAULT 0,
    wilson_score    FLOAT DEFAULT 0,
    is_accepted     BOOLEAN DEFAULT FALSE,
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_question_score (question_id, wilson_score DESC),
    INDEX idx_author (author_id)
);

CREATE TABLE votes (
    user_id         BIGINT,
    target_type     ENUM('question','answer'),
    target_id       BIGINT,
    vote_type       ENUM('up','down'),
    created_at      TIMESTAMP,
    PRIMARY KEY (user_id, target_type, target_id)
);`;

const redisQuora = `vote_count:{type}:{id}    → Hash {up: 153, down: 4}
answer_order:{question_id} → Sorted Set (score = wilson_score, member = answer_id)
feed:{user_id}            → List of content_ids (TTL: 5 min)`;

const ftRows = [
  { concern: "Vote manipulation", solution: "Rate limit + only count votes from accounts > 7 days old" },
  { concern: "Duplicate votes", solution: "PRIMARY KEY (user_id, target_type, target_id) prevents duplicates" },
  { concern: "Search index lag", solution: "Elasticsearch updated via CDC (Debezium); lag < 30 seconds" },
  { concern: "SEO staleness", solution: "CDN cache TTL = 5 min; instant purge on content update" },
  { concern: "Answer quality", solution: "ML spam classifier + community flagging + moderator review queue" },
];



const commonApiErrors = buildApiErrors(["search"], []);
export const content: ProblemContent = {
  slug: "47-quora",
  category: "search",
  difficulty: "medium",
  companies: ["Quora","Pinterest","Google","Meta"],
  apiErrorDomains: ["search"],
  relatedConcepts: ["10-indexing-and-query-optimization","12-caching-patterns-and-invalidation","09-sharding-and-partitioning","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "47-quora",
  "targetLevel": "senior",
  "preamble": {
    "prompt": "Design Design Quora (Q&A Platform).",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Question deduplication, Answer ranking, Topic graph?",
        "why": "Forces scope negotiation — senior candidates trim before drawing boxes."
      },
      {
        "question": "What scale should we design for — DAU, QPS, data volume?",
        "why": "Drives every capacity decision; shows structured thinking."
      },
      {
        "question": "What are the read vs write patterns on the critical path?",
        "why": "Determines caching, DB choice, and replication topology."
      },
      {
        "question": "What consistency and durability guarantees are required?",
        "why": "Separates strong-consistency paths from eventual ones — a senior differentiator."
      }
    ],
    "inScope": [
      "Question deduplication",
      "Answer ranking",
      "Topic graph",
      "Expertise scoring",
      "Knowledge base search",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Full ads auction and monetization stack",
      "Content moderation at scale (#81)",
      "Direct messaging (#07)"
    ],
    "assumptions": [
      "Index staleness of minutes is acceptable unless real-time is stated",
      "Clarify query QPS vs index update rate early",
      "Managed search/stream stack (Elasticsearch, Kafka) is fine to propose"
    ]
  },
  "probes": [
    {
      "question": "How would you design Question deduplication?",
      "answer": "Question deduplication: chunk files (4MB) with content hash — dedup identical blocks across users. Delta sync: rsync-style rolling hash for changed chunks only. Conflict: last-writer-wins vs version vectors for multi-device edit. Metadata in SQL; blobs in object store. Notify changes via long-poll or WebSocket.",
      "level": "senior"
    },
    {
      "question": "How would you design answer ranking?",
      "answer": "answer ranking: When designing answer ranking in quora, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare answer ranking to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design topic graph?",
      "answer": "topic graph: When designing topic graph in quora, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare topic graph to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design expertise scoring?",
      "answer": "expertise scoring: When designing expertise scoring in quora, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare expertise scoring to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "How would you design knowledge base search?",
      "answer": "knowledge base search: When designing knowledge base search in quora, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare knowledge base search to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core quora flows. Optimize for shipping speed and correctness over scale.",
      "components": [
        "Single region",
        "Primary DB + Redis cache",
        "Synchronous core path",
        "Basic monitoring"
      ],
      "trigger": "p99 latency exceeds SLO or DB CPU sustained above 70%"
    },
    {
      "phase": "Phase 2: Growth (100K to 10M users)",
      "description": "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      "components": [
        "Read replicas or CQRS",
        "Message queue for async work",
        "CDN / edge caching",
        "Service-level SLOs"
      ],
      "trigger": "Hot keys, fan-out bottlenecks, or ops toil from manual scaling"
    },
    {
      "phase": "Phase 3: Scale (10M+ users)",
      "description": "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      "components": [
        "Database sharding / partitioning",
        "Multi-region replication",
        "Auto-scaling + chaos testing",
        "Dedicated platform/SRE ownership"
      ],
      "trigger": "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Core user-facing availability",
        "target": "99.95%",
        "rationale": "Budget for planned maintenance + unplanned failures without user-visible outage."
      },
      {
        "metric": "p99 latency (critical path)",
        "target": "Problem-specific — state target early and tie to capacity math",
        "rationale": "Interview credibility comes from connecting SLO to architecture choices."
      },
      {
        "metric": "Error rate (5xx)",
        "target": "< 0.1%",
        "rationale": "Distinguishes transient blips from systemic failure requiring rollback."
      },
      {
        "metric": "Data durability",
        "target": "99.999999999% (11 nines) for committed writes",
        "rationale": "Define which operations require fsync/quorum vs async replication."
      }
    ],
    "incidents": [
      {
        "scenario": "Primary database unavailable",
        "detection": "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        "mitigation": "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists"
      },
      {
        "scenario": "Traffic spike (10× normal)",
        "detection": "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        "mitigation": "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations"
      },
      {
        "scenario": "Bad deploy causing elevated errors",
        "detection": "Canary metric regression, error budget burn, deployment correlation",
        "mitigation": "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility"
      }
    ],
    "costDrivers": [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off"
    ],
    "multiRegion": "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly."
  }
} as any,
  title: "Design Quora (Q&A Platform)",
  order: 47,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Ask questions</strong>: Users post questions (with topics/tags)</li>
          <li><strong>Answer questions</strong>: Users write answers; multiple answers per question</li>
          <li><strong>Upvote/Downvote</strong>: Vote on answers (and questions) to surface quality</li>
          <li><strong>Follow topics/questions</strong>: Get notified when new answers are posted</li>
          <li><strong>Feed</strong>: Personalized home feed of questions and answers from followed topics/users</li>
          <li><strong>Search</strong>: Full-text search across questions and answers</li>
          <li><strong>Spaces</strong> (communities): Topic-based groups with moderation</li>
          <li><strong>Request answers</strong>: Request a specific user to answer a question</li>
          <li><strong>Editing</strong>: Collaborative editing with revision history</li>
          <li><strong>Content moderation</strong>: Detect spam, hate speech, low-quality content</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Feed and search in &lt; 500 ms</li>
          <li><strong>SEO Friendly</strong>: Questions/answers are the core value: must be crawlable and indexable</li>
          <li><strong>Scalability</strong>: 300M+ MAU, 500M+ questions</li>
          <li><strong>Quality Ranking</strong>: Best answers surfaced at top (not just newest)</li>
          <li><strong>Availability</strong>: 99.99%</li>
          <li><strong>Write Volume</strong>: Moderate (10K answers/min) but read-heavy (1M reads/min)</li>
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
      title: "Answer Ranking — Wilson Score",
      icon: "⇌",
      content: (
        <CodeBlock code={`Simple upvote - downvote:
  Answer A: 100 up, 2 down → score = 98
  Answer B: 5 up, 0 down → score = 5
  A ranks higher. Seems correct.

But what about:
  Answer C: 1 up, 0 down → score = 1
  Answer D: 500 up, 400 down → score = 100
  D ranks higher, but it's controversial (44% downvote rate!)
  C has 100% approval but only 1 vote → low confidence

Wilson Score Interval ⭐ (Reddit's approach):
  Considers BOTH the ratio of upvotes AND the sample size.
  Low confidence (few votes) → lower bound of score is low → ranks lower
  High confidence (many votes, high upvote ratio) → ranks higher
  
  Formula (lower bound of 95% confidence interval):
  score = (p + z²/2n - z√(p(1-p)/n + z²/4n²)) / (1 + z²/n)
  where p = upvotes/total, n = total votes, z = 1.96 (95% CI)`} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Feed Generation — Hybrid Push/Pull",
      icon: "⇌",
      content: (
        <CodeBlock code={`Sources for a user's feed:
  1. New answers to questions they follow
  2. New questions in topics they follow
  3. Activity from users they follow
  4. Trending/recommended content
  
For normal users (pull):
  On feed load → query for recent activity from followed entities
  Merge, rank, return top 50
  Cache in Redis: feed:{user_id} (TTL: 5 min)

For prolific authors (fan-out):
  When a popular author writes an answer:
  → Don't fan out to 10M followers (too expensive)
  → Instead: add to trending/recommended pool
  → Followers discover it via periodic feed refresh`} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Question Deduplication",
      icon: "⇌",
      content: (
        <CodeBlock code={`User types: "What is the best programming language for beginners?"
Similar existing questions:
  "What programming language should beginners learn?"
  "Best first programming language to learn?"
  
Detection pipeline:
  1. On question submit: compute sentence embedding (BERT/sentence-transformers)
  2. ANN search against index of existing question embeddings (Faiss/Milvus)
  3. If top match has similarity > 0.85 → suggest: "Similar question already exists"
  4. User can: merge into existing question OR confirm theirs is distinct
  
If merged: new question redirects to existing → concentrates answers
  → Better than 50 identical questions with 1 answer each

Storage: question_embeddings table in Milvus (768-dim vectors, 500M entries)
  Search time: ~10ms for top-5 similar questions`} />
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
          <h4>Ask Question</h4>
          <CodeBlock code={askQuestionApi} />
          <h4>Post Answer</h4>
          <CodeBlock code={postAnswerApi} />
          <h4>Vote</h4>
          <CodeBlock code={voteApi} />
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
          <h4>MySQL (Vitess): Core Data</h4>
          <CodeBlock code={pgQuora} />
          <h4>Redis</h4>
          <CodeBlock code={redisQuora} />
        </>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <>
          <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />
          <h4>Vote Count vs Wilson Score Drift</h4>
          <CodeBlock code={`Multiple users vote simultaneously:
  T=0: upvotes=100, downvotes=4
  Thread A: reads (100,4) → votes up → writes upvotes=101
  Thread B: reads (100,4) → votes up → writes upvotes=101 (LOST UPDATE!)

Solution: Atomic increment
  UPDATE answers SET upvotes = upvotes + 1 WHERE answer_id = ?;
  Then: async job recomputes wilson_score from (upvotes, downvotes)
  Wilson score recomputation batched every 30 seconds (not per vote)`} />
        </>
      ),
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
              <li>Anchor on Q&A core entities: questions, answers, topics, votes — clarify read-heavy (browse/search) vs write-light (post/vote) ratio.</li>
              <li>Rank answers with Wilson score, not raw upvote count — a 1-upvote/0-downvote answer must not beat a 500-upvote/50-downvote expert answer.</li>
              <li>Mandate server-side rendering (Next.js) for SEO — Google crawlers need full HTML; CSR SPAs lose 50%+ organic traffic.</li>
              <li>Shard MySQL with Vitess by question_id; cache hot question pages at CDN edge with 5-minute TTL.</li>
              <li>Build feeds with hybrid push/pull: pull recent activity from followed topics on load; fan-out for prolific authors with &lt;10K followers.</li>
              <li>Use Elasticsearch for full-text search across questions and answers with topic/tag filters.</li>
              <li>Handle votes with atomic <code>UPDATE upvotes = upvotes + 1</code> and async Wilson score recomputation every 30 seconds.</li>
              <li>Common pitfall: ranking by simple upvote minus downvote — controversial high-traffic answers dominate over high-confidence expert responses.</li>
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
          <h4>SEO: Server-Side Rendering vs Client-Side</h4>
          <CodeBlock code={`CSR (Single Page App):
  Google crawler loads page → sees empty div → JavaScript runs → content appears
  ✗ Google may not execute JS properly → pages not indexed → zero SEO traffic
  
SSR ⭐ (Quora's approach):
  Server renders full HTML with question/answer content
  Crawler sees complete content → indexes properly → SEO traffic
  
  Implementation: Next.js / Nuxt.js → render on server → send HTML
  Cache: Full HTML cached at CDN edge (CloudFront) → TTL 5 min
  Dynamic content (vote counts): client-side hydration after page load
  
  Result: Quora gets 50%+ of traffic from Google → SSR is non-negotiable`} />
          <h4>MySQL vs MongoDB for Q&A Data</h4>
          <CodeBlock code={`MySQL ⭐ (Quora's actual choice):
  ✓ Relational: question → answers → votes (natural joins)
  ✓ Strong consistency for vote counts
  ✓ FULLTEXT index for basic search
  ✓ Vitess for horizontal sharding
  ✗ Schema changes require migrations

MongoDB:
  ✓ Flexible schema (answers can have varying metadata)
  ✓ Embed answers inside question document (one read)
  ✗ Embedded answers grow unbounded (16 MB document limit!)
  ✗ No joins → vote aggregation is application-level`} />
          <h4>Search Ranking</h4>
          <CodeBlock code={`User searches: "best database for analytics"

Pipeline:
  1. Elasticsearch query: match title + body with BM25 relevance
  2. Re-rank results using engagement signals:
     search_score = w1 × text_relevance (BM25)
                  + w2 × answer_quality (avg Wilson score of answers)
                  + w3 × view_count (popularity)
                  + w4 × recency (newer questions slightly boosted)
                  + w5 × follow_count (more followed = more relevant)
  3. Filter: exclude closed/merged/spam questions
  4. Return top 20 results with best-answer snippet`} />
        </>
      ),
    },
  ],
};
