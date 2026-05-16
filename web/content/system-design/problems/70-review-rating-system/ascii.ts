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
│  │  text check, │         │ (check if    │           │ (S3 ┼ CDN,   │  │
│  │  duplicate   │         │  user bought │           │  resize,     │  │
│  │  detection)  │         │  product)    │           │  moderate)   │  │
│  └──────┬───────┘         └──────┬───────┘           └───────┬──────┘  │
│         │                        │                           │         │
│  ┌──────▼────────────────────────▼───────────────────────────▼──────┐  |
│  │                    PostgreSQL                                    │  │
│  │ reviews (UNIQUE product_id ┼ user_id)                            │  │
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
│ │(incr │ │(ML:   │ │(full-  │ │(weekly  │ │ seller   │                 │
│ │ avg, │ │ XGB,  │ │ text   │ │ batch,  │ │ of new   │                 │
│ │ hist)│ │ NLP)  │ │ review │ │ LLM per │ │ reviews) │                 │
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
