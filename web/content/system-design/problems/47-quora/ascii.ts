export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────┐
│                          Clients                                     │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐                          │
│  │ Web (SSR)│  │ Mobile   │  │ Google   │  ← SEO: Server-side     │
│  │          │  │ App      │  │ Crawler  │    rendered HTML for     │
│  │          │  │          │  │          │    search indexing        │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘                          │
└───────┼──────────────┼──────────────┼───────────────────────────────┘
        │              │              │
        ▼              ▼              ▼
┌──────────────────────────────────────────────────────────────────────┐
│  API Gateway + CDN (Cloudflare/CloudFront)                           │
│  • Cache question/answer pages at edge (TTL: 5 min)                 │
│  • SSR for SEO (pre-render full HTML for crawlers)                  │
│  • Rate limiting                                                     │
└───────┬──────────────┬────────────────┬──────────────────────────────┘
        │              │                │
┌───────▼──────┐ ┌─────▼─────��┐ ┌──────▼──────┐
│ Question     │ │ Feed       │ │ Search      │
│ & Answer     │ │ Service    │ │ Service     │
│ Service      │ │            │ │             │
└───────┬──────┘ └─────┬──────┘ └──────┬──────┘
        │              │                │
        │              │                │
   ┌────▼────┐    ┌────▼────┐     ┌────▼────────┐
   │ MySQL   │    │ Redis   │     │Elasticsearch│
   │ (Vitess)│    │ (Feed   │     │ (Full-text  │
   │         │    │  cache, │     │  search)    │
   │ Q & A   │    │  vote   │     │             │
   │ Users   │    │  counts)│     │ Q & A index │
   │ Votes   │    │         │     │             │
   │ Follows │    │         │     │             │
   └─────────┘    └─────────┘     └─────────────┘
        │
   ┌────▼────────────────────────────────────────┐
   │           Answer Ranking Service             │
   │                                              │
   │  Score(answer) =                             │
   │    w1 × upvotes                              │
   │    - w2 × downvotes                          │
   │    + w3 × author_credibility                 │
   │    + w4 × answer_length_score                │
   │    + w5 × recency_decay                      │
   │    + w6 × has_references                     │
   │    - w7 × spam_probability                   │
   │                                              │
   │  Wilson Score Interval for confidence:       │
   │  With few votes → rank lower (uncertain)     │
   │  With many votes → rank matches true quality │
   │                                              │
   │  Periodically recompute for top questions    │
   │  Cache ranked answer order in Redis          │
   └──────────────────────────────────────────────┘
`;
