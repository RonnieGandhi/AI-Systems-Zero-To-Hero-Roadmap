export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                              CLIENTS                                               │
│                                                                                                    │
│  ┌────────────────────────────┐   ┌────────────────────────────┐   ┌────────────────────────────┐  │
│  │ Web / Browser              │   │ Mobile / App               │   │ Search Crawler             │  │
│  │                            │   │                            │   │                            │  │
│  │ SSR HTML for public        │   │ JSON API reads plus        │   │ Needs full semantic        │  │
│  │ pages, then hydrates       │   │ client-side render         │   │ HTML for indexing          │  │
│  │ live counters              │   │                            │   │                            │  │
│  └────────┬───────────────────┘   └────────┬───────────────────┘   └────────┬───────────────────┘  │
└───────────┼────────────────────────────────┼────────────────────────────────┼──────────────────────┘
            │                                │                                │
            ▼                                ▼                                ▼
┌────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                       EDGE CDN + API GATEWAY                                       │
│                                                                                                    │
│  • Public HTML cache, 5 min TTL, event-driven invalidation after commit                            │
│  • SSR entry point for public question pages                                                       │
│  • Auth, rate limiting, routing, idempotency key pass-through                                      │
└─────────────────────────────────────────────────┬──────────────────────────────────────────────────┘
                                                  │
           ┌─────────────────────────┬────────────┴────────────┬─────────────────────────┐
           │                         │                         │                         │
           ▼                         ▼                         ▼                         ▼
┌──────────────────────┐  ┌──────────────────────┐  ┌──────────────────────┐  ┌──────────────────────┐
│ Public Page Renderer │  │ Q&A Content Service  │  │ Feed Service         │  │ Search Service       │
│ Next.js / Node SSR   │  │                      │  │                      │  │                      │
│                      │  │ • Questions/answers  │  │ • Follow indexes     │  │ • Elasticsearch BM25 │
│ • Full semantic HTML │  │ • Topics + follows   │  │ • Candidate merge    │  │ • Multi-signal rank  │
│ • Canonical URLs     │  │ • Votes + revisions  │  │ • Hybrid push/pull   │  │ • Eligibility filter │
│ • Hydrate counters   │  │ • Moderation state   │  │ • Visibility + dedup │  │ • Top 20 + snippet   │
└──────────────────────┘  │ • Idempotent writes  │  │ • Top 50 items       │  └──────────────────────┘
                          └──────────┬───────────┘  └──────────────────────┘
                                     │
                                     │      ┌────────────────────────────────┐
                                     │      │ Submission Dedup               │
                                     ├─────►│ Embedding + ANN                │
                                     │      │                                │
                                     │      │ • Sentence-transformer embed   │
                                     │      │ • ANN search, cosine ≥ 0.85    │
                                     │      │ • Suggest merge to canonical   │
                                     │      └────────────────┬───────────────┘
                                     │                       ▼
                                     │      ┌────────────────────────────────┐
                                     │      │ Milvus / Faiss                 │
                                     │      │ Question embeddings            │
                                     │      │                                │
                                     │      │ • 500M x 768 dims x 4 B        │
                                     │      │   ≈ 1.536 TB raw vectors       │
                                     │      │ • ~10 ms top-5 lookup          │
                                     │      └────────────────────────────────┘
                                     ▼
┌────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                    AUTHORITATIVE + DERIVED DATA                                    │
│                                                                                                    │
│  Services read Redis first and fall back to MySQL. Every Redis key is rebuildable                  │
│  from authoritative state.                                                                         │
│                                                                                                    │
│  ┌────────────────────────────────────────────┐    ┌────────────────────────────────────────────┐  │
│  │ MySQL via Vitess                           │    │ Redis                                      │  │
│  │ AUTHORITATIVE STATE                        │    │ DERIVED / HOT STATE (rebuildable)          │  │
│  │                                            │    │                                            │  │
│  │ • questions, answers, votes + counters     │    │ • vote_count:{type}:{id}                   │  │
│  │ • topics, question_topics                  │    │ • answer_order:{question_id} (Wilson)      │  │
│  │ • topic / question / user follows          │    │ • feed:{user_id} ZSET, TTL 5 min           │  │
│  │ • content_revisions, moderation state      │    │ • topic_recent_questions:{topic}           │  │
│  │ • idempotency_records                      │    │ • author_activity:{author}, followers:{id} │  │
│  │                                            │    │ • expertise:{user}:{topic}                 │  │
│  │ Q&A tables shard by question_id,           │    │ • idem:{user}:{key} fast path              │  │
│  │ while follow tables shard by user_id       │    │                                            │  │
│  └─────────────────────┬──────────────────────┘    └────────────────────────────────────────────┘  │
└────────────────────────┼───────────────────────────────────────────────────────────────────────────┘
                         │ Debezium CDC
                         ▼
┌────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                   ASYNC INDEX + RANKING PIPELINE                                   │
│                                                                                                    │
│  Kafka change stream (durable async path)                                                          │
│      │                                                                                             │
│      ├──► Search Indexer ──► Elasticsearch                                                         │
│      │          • Q&A text, topics, visibility metadata                                            │
│      │          • BM25 retrieval + multi-signal reranking, freshness lag < 30 s                    │
│      │                                                                                             │
│      ├──► Feed Fan-Out Service                                                                     │
│      │          • bounded Kafka batches, pushed while the follower write budget holds              │
│      │          • high-follower authors and topics are merged at read time instead                 │
│      │          • hot follower sets split into bounded buckets                                     │
│      │                                                                                             │
│      └──► Answer Ranking Service                                                                   │
│                 • Wilson score lower bound + expertise + recency decay                             │
│                 • recompute rankings for hot questions every 30 s                                  │
│                 • refresh Redis answer_order:{question_id} and vote_count                          │
│                                                                                                    │
│  Outputs land in Redis and Elasticsearch, which the Feed and Search services read.                 │
└─────────────────────────────────────────────────┬──────────────────────────────────────────────────┘
                                                  │
                                                  ▼
┌────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                   FEED READ PATH (Feed Service)                                    │
│                                                                                                    │
│  1. Read feed:{user_id} from Redis, and on a miss, pull candidates from                            │
│     topic_recent_questions and author_activity instead of scattering across shards                 │
│  2. Merge followed topics, followed questions, and followed authors                                │
│  3. Add high-follower author and topic activity at read time                                       │
│  4. Apply visibility and moderation filters, ranking, and deduplication                            │
│  5. Return the top 50 items, hydrating counters from vote_count and answer_order                   │
└────────────────────────────────────────────────────────────────────────────────────────────────────┘
`;