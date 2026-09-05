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
       ├───────────┬───────────┬───────────┬────────────┬─────────────┐
       │           │           │           │            │             │
┌──────▼───┐ ┌─────▼────┐ ┌────▼────┐ ┌────▼──────┐ ┌───▼────────┐ ┌──▼───────┐
│ Post     │ │ Comment  │ │  Vote   │ │ Feed      │ │ Search     │ │Subreddit │
│ Service  │ │ Service  │ │ Service │ │ Service   │ │ Service    │ │ Service  │
│          │ │          │ │         │ │           │ │            │ │          │
│ • CRUD   │ │ • Nested │ │ • Atomic│ │ • Home    │ │ • Query    │ │ • Create │
│ • Media  │ │   tree   │ │   Lua   │ │   feed    │ │   posts,   │ │ • Join / │
│   upload │ │ • Mat.   │ │   CAS   │ │ • Top     │ │   cmts &   │ │   leave  │
│   → S3   │ │   path   │ │ • Kafka │ │   25 /    │ │   subs     │ │ • Rules  │
│ • Flair  │ │ • Best / │ │   async │ │   sub     │ │ • BM25     │ │ • Mods   │
│ • Polls  │ │   Top /  │ │   DB    │ │ • Bounded │ │            │ │ • Ban    │
│ • Cross- │ │   New /  │ │   write │ │   merge   │ │            │ │   users  │
│   post   │ │   Controv│ │         │ │ • Active  │ │            │ │          │
│ • Publish│ │ • Lazy   │ │         │ │   users   │ │            │ │          │
│   event  │ │   branch │ │         │ │   refresh │ │            │ │          │
│          │ │          │ │         │ │ • Inactive│ │            │ │          │
│          │ │          │ │         │ │   users   │ │            │ │          │
│          │ │          │ │         │ │   lazy    │ │            │ │          │
│          │ │          │ │         │ │ • 300s TTL│ │            │ │          │
└────┬─────┘ └─────┬────┘ └──────┬──┘ └──────┬────┘ └──────────┬─┘ └──┬───────┘
     │             │             │           │         (search │      │
     │             │             │           │          query) │      │
     │             │             │      ┌────▼────┐            │      │
     │             │             │      │  Redis  │            │      │
     │             │             │      │ Ranked  │            │      │
     │             │             │      │  Feeds  │            │      │
     │             │             │      │ • Hot   │            │      │
     │             │             │      │ • Top   │            │      │
     │             │             │      │ • Rising│            │      │
     │             │             │      │ • New   │            │      │
     │             │             │      │ • Home  │            │      │
     │             │             │      └─────────┘            │      │
     │             │             │                             │      │
     │             │        ┌────▼─────┐                       │      │
     │             │        │  Redis   │                       │      │
     │             │        │ Vote /   │                       │      │
     │             │        │ Awards / │                       │      │
     │             │        │ Dedup /  │                       │      │
     │             │        │ User Vote│                       │      │
     │             │        │  State   │                       │      │
     │             │        └────┬─────┘                       │      │
     │             │             │                             │      │
┌────▼─────────────▼─────────────▼──────────────────┐          │      │
│                      Kafka                        │          │      │
│ post-events | comment-events | vote-events|awards │          │      │
└────┬──────────────┬────────────┬──────────────────┘          │      │
     │              │            │                             │      │
┌────▼──────┐ ┌─────▼──────┐     ├─► ┌──────────┐   ┌────────┐ │      │
│   Vote    │ │   Vote     │     │   │ Ranking  │   │  Redis │ │      │
│ DB Writer │ │  Counter   │     │   │  Worker  ├──►│ Ranked │ │      │
│           │ │            │     │   │ • Hot/Top│   │  Sets  │ │      │
│ • Dedup   │ │ • Dedup    │     │   │ • Rising │   │ • ZSETs│ │      │
│ • user_   │ │ • HINCRBY  │     │   └──────────┘   └────────┘ │      │
│   votes   │ │ • Score    │     │                    │(search │      │
│ • Score   │ │   hashes   │     ├─► ┌──────────┐     │ query) │      │
│   deltas  │ └─────┬──────┘     │   │ Search   │   ┌─▼─────┐  │      │
│ • Awards  │       │            │   │ Indexer  ├──►│Elastic│  │      │
└────┬──────┘       │            │   │ • Near-RT│   │search │◄─┘      │
     │              │            │   │ • events │   │indices│         │
     │              │            │   └──────────┘   └───────┘         │
     │              │            │                                    │
     │              │            ├─► ┌─────────────────────────┐      │
     │              │            │   │ Award Processor → DB    │      │
     │              │            │   │ • Persist awards, karma │      │
     │              │            │   │ • Redis awards counter  │      │
     │              │            │   └─────────────────────────┘      │
     │              │            │                                    │
     │              │            └─► ┌─────────────────────────┐      │
     │              │                │ Moderation Pipeline     │      │
     │              │                │ • Spam ML • Toxicity    │      │
     │              │                │ • AutoMod removal queue │      │
     │              │                └─────────────────────────┘      │
     │              │                                                 │
┌────▼──────────────▼──────────────────────────────────────────────────┐
│                              DATA LAYER                              │
│                                                                      │
│ ┌────────────────┐   ┌────────────────┐   ┌───────────────────────┐  │
│ │  PostgreSQL    │   │     Redis      │   │    Elasticsearch      │  │
│ │                │   │                │   │                       │  │
│ │ • posts        │   │ • vote counts  │   │ • posts_index         │  │
│ │   shard:       │   │ • user vote    │   │ • comments_index      │  │
│ │   subreddit_id │   │   state        │   │ • subreddits_index    │  │
│ │ • comments     │   │ • awards       │   │ • BM25 / autocomplete │  │
│ │   shard:       │   │ • dedup keys   │   │ • routing by entity   │  │
│ │   post_id      │   │ • ranked ZSETs │   │                       │  │
│ │ • user_votes   │   │   hot/top/new/ │   │                       │  │
│ │ • subreddits   │   │   rising/home  │   │                       │  │
│ │ • memberships  │   │                │   │                       │  │
│ │ • awards       │   │                │   │                       │  │
│ │ • processed_   │   │                │   │                       │  │
│ │   events       │   │                │   │                       │  │
│ │                │   │                │   │                       │  │
│ │ Durable source │   │ Cache / serving│   │ Search projection     │  │
│ │ of truth       │   │ + idempotency  │   │                       │  │
│ └────────────────┘   └────────────────┘   └───────────────────────┘  │
└──────────────────────────────────────────────────────────────────────┘
`;