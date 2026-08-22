export const architectureAscii = `
                            ┌──────────────┐
                            │    Client    │
                            │  (App / Web) │
                            └──────┬───────┘
                                   │
                            ┌──────▼───────┐
                            │ API Gateway  │  ← Auth, rate limit, routing
                            └──────┬───────┘
                                   │
         ┌─────────────────────────┴─────────────────────────┐
         │ WRITE PATH (create post)                          │ READ PATH (get feed)
         │                                                   │
  ┌──────▼───────┐                                    ┌──────▼──────────────┐
  │ Post Service │                                    │    Feed Service     │
  └──────┬───────┘                                    │                     │
         │                                            │ 1. Fetch precomputed│
  ┌──────▼───────────────────────┐                    │    Redis timeline   │
  │ Post DB + Transaction Outbox │                    │ 2. Query followed   │
  │ (atomic database write)      │                    │    high-follower    │
  └──────────────┬───────────────┘                    │    accounts         │
                 │                                    │ 3. Fetch bounded    │
                 │                                    │    celebrity posts  │
  ┌──────────────▼───────────────┐                    │ 4. Merge candidates │
  │       Outbox Publisher       │                    │    & filter deleted/│
  │ (reliable event dispatch)    │                    │    private/blocked/ │
  └──────────────┬───────────────┘                    │    moderated posts  │
                 │                                    │ 5. Score via Ranker │
                 │                                    │ 6. Hydrate final    │
  ┌──────────────▼───────────────┐                    │    selected posts   │
  │            Kafka             │                    └──────┬─────┬──────┬─┘
  │         (new-posts)          │                           │     │      │
  └──────────────┬───────────────┘                     ┌─────▼──┐  │      │
                 │                                     │  Feed  │  │      │
  ┌──────────────▼───────────────┐                     │  Cache │  │      │
  │       Fan-Out Service        │                     │ (Redis)│  │      │
  │                              │                     │ Pre-   │  │      │
  │ • Normal account: push post  │                     │computed│  │      │
  │   ID to follower Redis feeds │                     │post IDs│  │      │
  │ • High-follower account:     │                     └────────┘  │      │
  │   skip fan-out on write      │                                 │      │
  └──────────────┬───────────────┘                     ┌───────────▼┐     │
                 │                                     │  Ranking   │     │
                 │ (Fetch author's                     │  Service   │     │
                 │  followers)                         │ (ML Model) │     │
                 │                                     └────────────┘     │
                 │                                                        │
                 │                               (Fetch user's            │
                 │                                followings)             │
                 ▼                                                        ▼
         ┌──────────────────────────────────────────────────────────────────┐
         │                       Social Graph Service                       │
         │             (Followers and Followed Accounts Lists)              │
         └──────────────────────────────────────────────────────────────────┘
`;
