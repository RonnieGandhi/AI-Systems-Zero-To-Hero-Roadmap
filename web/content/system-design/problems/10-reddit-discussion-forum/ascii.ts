export const architectureAscii = `
┌──────────────┐
│    Client    │
│ (Web/Mobile) │
└──────┬───────┘
       │
┌──────▼───────┐
│ API Gateway  │  ← Auth, rate limiting, bot detection
└──────┬───────┘
       │
       ├───────────┬───────────┬───────────┬──────────┬──────────┐
       │           │           │           │          │          │
┌──────▼───┐ ┌─────▼────┐ ┌────▼────┐ ┌────▼───┐  ┌───▼─────┐ ┌──▼───────┐
│ Post     │ │ Comment  │ │  Vote   │ │ Feed   │  │Search   │ │Subreddit │
│ Service  │ │ Service  │ │ Service │ │ Service│  │Service  │ │ Service  │
│          │ │          │ │         │ │        │  │         │ │          │
│ • CRUD   │ │ • Nested │ │ • Dedup │ │ • Home │  │ • Full  │ │ • Create │
│ • Media  │ │   tree   │ │   check │ │   feed │  │   text  │ │ • Join / │
│   upload │ │   (mat.  │ │   Redis │ │   merge│  │   posts │ │   leave  │
│ → S3     │ │   path)  │ │ • Kafka │ │   from │  │ • Sub   │ │ • Rules  │
│ • Flair  │ │ • Sort:  │ │   buffer│ │   subs │  │   name  │ │ • Mods   │
│ • Publish│ │  best,   │ │ • Async │ │ • Rank │  │   search│ │ • Ban    │
│   event  │ │  top,    │ │   DB    │ │   by   │  │         │ │   users  │
│          │ │  new,    │ │   write │ │   hot /│  │         │ │          │
│          │ │  controv.│ │         │ │   top  │  │         │ │          │
└────┬─────┘ └───┬──────┘ └───┬─────┘ └────┬───┘  └──┬──────┘ └──────────┘
     │           │            │            │         │
     │           │            │            │    ┌────▼────┐
     │           │            │            │    │Elastic  │
     │           │            │       ┌────▼──┐ │Search   │
     │           │            │       │Redis  │ └─────────┘
     │           │            │       │(Ranked│
     │           │        ┌───▼────┐  │ Feeds │
     │           │        │ Redis  │  │per sub│
     │           │        │(Vote   │  │+ home)│
     │           │        │ Counts │  └───────┘
     │           │        │+ User  │
     │           │        │ Vote   │
     │           │        │ State) │
     │           │        └────────┘
     │           │            │
┌────▼───────────▼────────────▼────────────────────────────┐
│                        Kafka                             │
│  (post-events, comment-events, vote-events)              │
└────┬───────────────────────┬─────────────────────────────┘
     │                       │
┌────▼────┐           ┌──────▼──────┐
│ Ranking │           │  Moderation │
│ Worker  │           │  Pipeline   │
│         │           │             │
│ Consume │           │ • Spam ML   │
│ vote +  │           │ • Toxicity  │
│ post    │           │ • Report    │
│ events  │           │   queue     │
│ → re-   │           │ • Auto-     │
│ compute │           │   remove    │
│ hot/top │           └─────────────┘
│ scores  │
│ → update│
│ Redis   │
│ sorted  │
│ sets    │
└────┬────┘
     │
┌────▼────────────────────────────────────────────────────┐
│                     DATA LAYER                          │
│                                                         │
│ ┌──────────────┐  ┌──────────────┐  ┌──────────────┐    │
│ │ PostgreSQL   │  │    Redis     │  │ Elasticsearch│    │
│ │              │  │              │  │              │    │
│ │ • posts      │  │ • vote counts│  │ • Post full  │    │
│ │ • comments   │  │   per post/  │  │   text index │    │
│ │   (mat. path)│  │   comment    │  │ • Subreddit  │    │
│ │ • votes      │  │ • user vote  │  │   name index │    │
│ │ • subreddits │  │   state per  │  │              │    │
│ │ • users      │  │   post       │  │              │    │
│ │ • memberships│  │ • ranked     │  │              │    │
│ │              │  │   feeds (ZSET│  │              │    │
│ │ Source of    │  │   per sub    │  │              │    │
│ │ truth        │  │   by hot/top/│  │              │    │
│ │              │  │   new)       │  │              │    │
│ └──────────────┘  └──────────────┘  └──────────────┘    │
└─────────────────────────────────────────────────────────┘
`;
