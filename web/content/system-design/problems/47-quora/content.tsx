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
    "prompt": "Design Quora — a Q&A platform where users ask questions, write answers, upvote, and follow topics. 100M DAU, read-heavy (30K feed views/sec, 10K search/sec), with quality answer ranking as the core differentiator.",
    "clarifyingQuestions": [
      {
        "question": "Should we deduplicate similar questions at post time?",
        "why": "500K questions/day with semantic overlap fragments knowledge. Dedup uses embedding similarity but adds latency to ask flow."
      },
      {
        "question": "How do we rank answers — raw upvotes, Wilson score, or author expertise?",
        "why": "Raw upvotes favors controversial answers. Wilson score handles low sample size. Expertise weighting surfaces domain authorities."
      },
      {
        "question": "Is SEO/crawlability a first-class requirement?",
        "why": "Quora's value is indexed Q&A pages. CDN cache TTL and SSR affect Google ranking directly."
      },
      {
        "question": "Feed: pull on load or push fan-out for followed topics?",
        "why": "Read-heavy (1M reads/min vs 10K writes/min). Hybrid push/pull for prolific authors vs topic follows."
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
      "100M DAU, 500K questions/day, 2M answers/day, 50M votes/day",
      "Feed and search p99 < 500ms; Elasticsearch index lag < 30s",
      "Read-heavy: 30K feed views/sec vs ~350 answer writes/sec"
    ]
  },
  "probes": [
    {
      "question": "How do you catch duplicate questions before fragmenting the knowledge base?",
      "answer": "On ask: embed question title + body (sentence transformer). ANN search against existing question embeddings (Faiss/Milvus). If similarity > 0.85, suggest existing questions before creating new. Async dedup merge for already-created duplicates. Trade-off: 200ms embedding latency on ask vs fragmented knowledge base. 500K questions/day × 2KB = ~1 GB/day new content.",
      "level": "senior"
    },
    {
      "question": "Why Wilson score instead of raw upvotes for answer ranking?",
      "answer": "Wilson score interval handles low vote counts better than raw upvotes. Redis sorted set answer_order:{question_id} scored by wilson_score. On vote: update Redis immediately, async flush to PostgreSQL. Re-rank factors: wilson_score × author_expertise(topic) × recency_decay. Controversial answers (high up AND down) get penalized. Target: best answer visible without scrolling on page load.",
      "level": "senior"
    },
    {
      "question": "How does the topic graph power feeds and expertise?",
      "answer": "Bipartite graph: users ↔ topics ↔ questions. Store in PostgreSQL (topic_follows, question_topics) with graph queries for 'related topics'. Feed generation: union of followed topics' recent questions + followed users' answers. Topic expertise: count quality answers per topic per user. Neo4j optional for 'people also follow' but PostgreSQL recursive CTEs suffice at 100M DAU.",
      "level": "senior"
    },
    {
      "question": "How do you score author expertise without gaming?",
      "answer": "Per-user, per-topic score based on: answer upvotes in topic, accepted answers, credentials (self-reported + verified). expertise:{user_id}:{topic} in Redis. Boost answer ranking by expertise multiplier (1.0–3.0). Decay inactive experts. Prevents drive-by answers from outranking domain authorities. Computed offline via Spark daily, cached in Redis for online ranking.",
      "level": "staff"
    },
    {
      "question": "MySQL FULLTEXT vs Elasticsearch for Quora-scale search?",
      "answer": "PostgreSQL/MySQL FULLTEXT works for &lt;10M documents with simple BM25-like ranking but struggles at 100M+ questions with hybrid signals (answer quality, views). Elasticsearch (or OpenSearch) gives BM25 + custom scoring, analyzers for 50+ languages, and 10K QPS on read replicas. CDC from PostgreSQL keeps index lag &lt; 30s. Use DB FULLTEXT only in MVP; migrate when search p99 exceeds 200ms or ranking needs multi-signal fusion.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "Elasticsearch at 100K search queries/sec. Index size grows with 5 TB answers; query latency inflects. Fix: shard ES by topic, add dedicated search replicas, cache top-1000 queries in Redis. Second bottleneck: feed generation for users following 500+ topics — pre-compute feed:{user_id} via nightly Spark job + incremental Kafka updates.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — MVP (PostgreSQL + basic search)",
      "description": "Questions/answers in PostgreSQL with FULLTEXT index. Feed = query followed topics on load. Answer ranking by upvote count. Works at < 1M DAU.",
      "components": [
        "PostgreSQL (questions, answers, votes)",
        "MySQL FULLTEXT search",
        "Pull-based feed"
      ],
      "trigger": "Feed load exceeds 500ms; controversial answers dominate ranking"
    },
    {
      "phase": "Phase 2 — Search + ranking (ES + Wilson score)",
      "description": "Elasticsearch for search. Wilson score ranking in Redis sorted sets. CDC pipeline for index freshness. Hybrid feed: pre-computed for prolific follows, pull for rest.",
      "components": [
        "Elasticsearch (BM25 + hybrid scoring)",
        "Redis (answer_order, feed cache)",
        "Debezium CDC",
        "Wilson score ranking"
      ],
      "trigger": "10K search/sec; SEO requires sub-second page loads"
    },
    {
      "phase": "Phase 3 — Knowledge graph scale (100M DAU)",
      "description": "Question dedup via embeddings, expertise scoring, topic graph recommendations. CDN for SEO pages. Sharded PostgreSQL by question_id.",
      "components": [
        "Embedding-based question dedup",
        "Expertise scoring (Spark offline)",
        "CDN for crawlable Q&A pages",
        "Sharded PostgreSQL"
      ],
      "trigger": "Duplicate questions fragment search results; expertise needed for quality ranking"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Feed load p99 latency",
        "target": "< 500ms",
        "rationale": "Pre-computed feed:{user_id} in Redis; fallback pull from followed topics"
      },
      {
        "metric": "Search query p99 latency",
        "target": "< 300ms",
        "rationale": "Elasticsearch with 3 replicas at 10K queries/sec"
      },
      {
        "metric": "Search index freshness",
        "target": "< 30 seconds",
        "rationale": "Debezium CDC from PostgreSQL to Elasticsearch"
      },
      {
        "metric": "Answer post p99 latency",
        "target": "< 1 second",
        "rationale": "Write to PostgreSQL + async ES index + Redis score init"
      }
    ],
    "incidents": [
      {
        "scenario": "Elasticsearch cluster yellow/red",
        "detection": "Search p99 exceeds 500ms; cluster health API returns yellow",
        "mitigation": "Serve cached top queries from Redis; degrade to PostgreSQL FULLTEXT for critical pages; rebuild replica"
      },
      {
        "scenario": "Vote manipulation on new answer",
        "detection": "Answer gets 1000 upvotes in 10 min from accounts < 7 days old",
        "mitigation": "Rate limit votes; only count votes from established accounts; quarantine suspicious answer from ranking"
      },
      {
        "scenario": "CDN serving stale SEO content",
        "detection": "Google crawl shows outdated answer; CDN cache age > 5 min after edit",
        "mitigation": "Instant CDN purge on content update via API; reduce TTL for high-traffic pages"
      }
    ],
    "costDrivers": [
      "Elasticsearch: 5 TB index storage + 10K queries/sec compute",
      "CDN: SEO traffic is mostly read — cache hit ratio drives cost",
      "Embedding compute for question dedup: 500K questions/day",
      "Spark jobs for expertise scoring and feed pre-computation"
    ],
    "multiRegion": "SEO content served from CDN globally. Write primary in US; ES replicas in EU for search latency. Read-heavy architecture makes multi-region reads straightforward."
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
        <>
          <p>Focus Q&A core with your interviewer: ask question, post answer, vote, and feed of interesting content. Confirm search, moderation, and notifications scope — but anchor on Wilson-score ranking and SEO crawlability as the differentiators from a generic forum.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: mention Wilson score for answer ranking — it separates this from a naive upvote sort.</p>
          </div>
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
      </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Feed and search under a few hundred ms. Write volume is moderate; read and ranking dominate. Your interviewer will probe SEO (SSR/crawlability) and answer quality ranking — Wilson score beats naive upvote sort when sample sizes differ.</p>
          <ul>
          <li><strong>Low Latency</strong>: Feed and search in &lt; 500 ms</li>
          <li><strong>SEO Friendly</strong>: Questions/answers are the core value: must be crawlable and indexable</li>
          <li><strong>Scalability</strong>: 300M+ MAU, 500M+ questions</li>
          <li><strong>Quality Ranking</strong>: Best answers surfaced at top (not just newest)</li>
          <li><strong>Availability</strong>: 99.99%</li>
          <li><strong>Write Volume</strong>: Moderate (10K answers/min) but read-heavy (1M reads/min)</li>
        </ul>
      </>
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
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            Quora is a read-heavy Q&A product with three hot paths: write content (questions/answers), rank quality (Wilson score, not raw upvotes), and serve personalized feeds plus SEO-crawlable pages. Walk your interviewer through question → answer → vote → ranked feed, with Elasticsearch for search and Redis for hot feeds.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: SEO means server-rendered Q&A pages — don&apos;t put canonical content behind client-only React rendering.</p>
          </div>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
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
          <p>Show post-question, post-answer, and feed endpoints.</p>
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
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Anchor on Q&A core entities: questions, answers,… (5 min)</li>
                <li>Rank answers with Wilson score, not raw upvote count (6 min)</li>
                <li>Mandate server-side rendering (Next.js) for SEO (5 min)</li>
                <li>Shard MySQL with Vitess by question_id; cache hot… (5 min)</li>
                <li>Build feeds with hybrid push/pull: pull recent… (4 min)</li>
              </ul>
            </li>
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
