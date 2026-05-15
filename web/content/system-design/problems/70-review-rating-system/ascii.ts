export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                    WRITE PATH (new review)                             │
│                                                                        │
│  Client ──> API Gateway ──> Review Service                              │
│                                  |                                     │
│         ┌────────────────────────┼───────────────────────────┐         │
│         |                        |                           |         │
│  ┌──────v───────┐         ┌──────v───────┐           ┌───────v──────┐  │
│  | Review       |         | Purchase     |           | Photo/Video  |  │
│  | Validator    |         | Verification |           | Upload       |  │
│  | (rate limit, |         | Service      |           | Service      |  │
│  |  text check, |         | (check if    |           | (S3 ┼ CDN,   |  │
│  |  duplicate   |         |  user bought |           |  resize,     |  │
│  |  detection)  |         |  product)    |           |  moderate)   |  │
│  └──────┬───────┘         └──────┬───────┘           └───────┬──────┘  │
│         |                        |                           |         │
│  ┌──────v────────────────────────────────────────────────v──v──────┘  │
│  |                    PostgreSQL                                    |  │
│  | reviews (UNIQUE product_id ┼ user_id)                            |  │
│  | product_ratings (pre-computed aggregates)                        |  │
│  | review_votes, seller_responses                                   |  │
│  └──────┬───────────────────────────┬───────────────────────────────┘  │
│         |                           |                                  │
│  ┌──────v───────┐           ┌───────v───────┐                         │
│  |    Kafka     |           |    Redis      |                         │
│  | (review      |           | - rating:{id} |                         │
│  |  events)     |           |   aggregate   |                         │
│  └──────┬───────┘           |   cache       |                         │
│         |                   | - vote dedup  |                         │
│         |                   └───────────────┘                         │
│    ┌────┼──────────┬──────────┬──────────┐                            │
│    |    |          |          |          |                            │
│ ┌──v──┐ ├v──────┐ ┌v───────┐ ┌v────────┐ ├v─────────┐               │
│ |Aggr-| |Fraud  | |Elastic | |AI       | |Notif     |               │
│ |egate| |Detect | |search  | |Summary  | |Service   |               │
│ |Worker| |Service| |Index   | |Generator| |(notify   |               │
│ |(incr | |(ML:   | |(full-  | |(weekly  | | seller   |               │
│ | avg, | | XGB,  | | text   | | batch,  | | of new   |               │
│ | hist)| | NLP)  | | review | | LLM per | | reviews) |               │
│ └──────┘ └───────┘ | search)| | product)| └─────────┘               │
│                     ┌────────┘ ┌─────────┘                            │
└────────────────────────────────────────────────────────────────────────┘

READ PATH (product page):
  Client ──> CDN ──> API Gateway ──> Review Service
                                         │
                              ┌──────────┴──────────┐
                              │                     │
                        ┌─────v──────┐        ┌─────v──────┐
                        │   Redis    │        │ PostgreSQL │
                        │ (aggregate │        │ (paginated │
                        │  cache,    │        │  reviews,  │
                        │  99% hit   │        │  sorted by │
                        │  rate)     │        │  Wilson    │
                        └────────────┘        │  score)    │
                                              └────────────┘
`;
