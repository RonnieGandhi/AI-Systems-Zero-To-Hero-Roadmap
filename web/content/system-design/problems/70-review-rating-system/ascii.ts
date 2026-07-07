export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                    WRITE PATH (new review)                             │
│                                                                        │
│  Client ──> API Gateway ──> Review Service                             │
│                                  │                                     │
│         ┌────────────────────────┼───────────────────────────┐         │
│         │                        │                           │         │
│  ┌──────▼───────┐         ┌──────▼───────┐           ┌───────▼──────┐  │
│  │ Review       │         │ Purchase     │           │ Photo/Video  │  │
│  │ Validator    │         │ Verification │           │ Upload       │  │
│  │ (rate limit, │         │ Service      │           │ Service      │  │
│  │  text check, │         │ (check if    │           │ 1. S3 + CDN  │  │
│  │  duplicate   │         │  user bought │           │ 2. resize,   │  │
│  │  detection)  │         │  product)    │           │ 3. moderation│  │
│  └──────┬───────┘         └──────┬───────┘           └───────┬──────┘  │
│         │                        │                           │         │
│  ┌──────▼────────────────────────▼───────────────────────────▼──────┐  │
│  │                    PostgreSQL                                    │  │
│  │ reviews (UNIQUE product_id + user_id)                            │  │
│  │ product_ratings (pre-computed aggregates)                        │  │
│  │ review_votes, seller_responses                                   │  │
│  └──────┬───────────────────────────┬───────────────────────────────┘  │
│         │                           │                                  │
│  ┌──────▼───────┐           ┌───────▼───────┐                          │
│  │    Kafka     │           │    Redis      │                          │
│  │ (review      │           │ - rating:{id} │                          │
│  │  events)     │           │   aggregate   │                          │
│  └────────┬─────┘           │   cache       │                          │
│           │                 │ - vote dedup  │                          │
│           │                 └───────────────┘                          │
│    ┌──────┼─────────┬──────────┬───────────┐                           │
│    │      │         │          │           │                           │
│ ┌──▼───┐ ┌▼──────┐ ┌▼───────┐ ┌▼────────┐ ┌▼─────────┐                 │
│ │Aggr- │ │Fraud  │ │Elastic │ │AI       │ │Notif     │                 │
│ │egate │ │Detect │ │search  │ │Summary  │ │Service   │                 │
│ │Worker│ │Service│ │Index   │ │Generator│ │(notify   │                 │
│ │(INCR │ │(ML:   │ │(full-  │ │(weekly  │ │ seller   │                 │
│ │score │ │ XGB,  │ │ text   │ │ batch,  │ │ of new   │                 │
│ │value)│ │ NLP)  │ │ review │ │ LLM per │ │ reviews) │                 │
│ └──────┘ └───────┘ │ search)│ │ product)│ └──────────┘                 │
│                    └────────┘ └─────────┘                              │
└────────────────────────────────────────────────────────────────────────┘

READ PATH (product page):
  Client ──> CDN ──> API Gateway ──> Review Service
                                         │
                              ┌──────────┴──────────┐
                              │                     │
                        ┌─────▼──────┐        ┌─────▼──────┐
                        │   Redis    │        │ PostgreSQL │
                        │ (aggregate │        │ (paginated │
                        │  cache,    │        │  reviews,  │
                        │  99% hit   │        │  sorted by │
                        │  rate)     │        │  Wilson    │
                        └────────────┘        │  score)    │
                                              └────────────┘
`;
