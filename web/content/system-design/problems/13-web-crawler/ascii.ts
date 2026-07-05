export const architectureAscii = `
┌──────────────┐
│  Seed URLs   │
└──────┬───────┘
       │
┌──────▼───────────────────────────────────────────┐
│                 URL Frontier                     │
│  (Priority Queue + Politeness Queue per domain)  │
└──────┬───────────────────────────────────────────┘
       │
┌──────▼───────┐
│  DNS Resolver│  ← Local DNS cache
└──────┬───────┘
       │
┌──────▼───────┐
│  Fetcher     │  ← HTTP downloader (with timeout, redirect handling)
│  (Workers)   │  ← robots.txt cache (Redis, per domain)
└──────┬───────┘
       │
┌──────▼───────┐
│  Content     │  ← Duplicate? Already seen? (content fingerprint check)
│  Dedup       │
└──────┬───────┘
       │
┌──────▼───────┐
│  Content     │  ← Store raw HTML in distributed file system
│  Store       │
│  (S3 / GFS)  │
└──────┬───────┘
       │
┌──────▼───────┐
│  Parser /    │  ← Extract text, links, metadata
│  Extractor   │
└──────┬───────┘
       │
       ├────────────────────┐
       │                    │
┌──────▼───────┐     ┌──────▼───────┐
│  URL Filter  │     │    Kafka     │
│  + Dedup     │     │ page-crawled │
│  (Bloom      │     │ discovered-  │
│   Filter)    │     │ urls         │
└──────┬───────┘     └──────┬───────┘
       │                    │
       │                    ├──────────────┐
       │                    │              │
       │             ┌──────▼───────┐ ┌────▼───────┐
       │             │  Index       │ │  URL       │
       │             │  Pipeline    │ │  Frontier  │
       │             │  (→ #12)     │ │  (re-enq)  │
       │             └──────────────┘ └────────────┘
       │ (new URLs discovered)
       │
┌──────▼────────┐
│  URL Frontier │  ← Back to the beginning (cycle)
└───────────────┘
`;

export const frontierQueuesAscii = `Front (Priority) Queues:        Back (Politeness) Queues:
┌─────────┐                     ┌──────────────────────┐
│ P0 (VIP)│ ────────────────►   │ queue: example.com   │
│ P1 (High│     Routing by      │ queue: wikipedia.org │
│ P2 (Med)│     domain          │ queue: reddit.com    │
│ P3 (Low)│                     │ ...                  │
└─────────┘                     └──────────────────────┘`;

export const priorityPolitenessAscii = `
┌──────────────────────────────────────────────────────────┐
│                    FRONT QUEUES (Priority)               │
│                                                          │
│  Queue P1 (critical):  [google.com/news, bbc.com/latest] │
│  Queue P2 (high):      [wikipedia.org/..., nytimes.com/] │
│  Queue P3 (normal):    [example.com/about, blog.io/post] │
│  Queue P4 (low):       [random-site.xyz/page42]          │
│                                                          │
│  Priority assignment:                                    │
│    PageRank of domain → high PR = high priority          │
│    Freshness need → news sites = high priority           │
│    Sitemap priority hint → 0.8 = high, 0.2 = low         │
│    Previous change rate → frequently changing = higher   │
│                                                          │
│  Selection: weighted random from front queues            │
│    P1: 40% chance, P2: 30%, P3: 20%, P4: 10%             │
└───────────────────┬──────────────────────────────────────┘
                    │ URL selected by priority
┌───────────────────▼──────────────────────────────────────┐
│                    BACK QUEUES (Politeness)              │
│                                                          │
│  One queue PER DOMAIN (ensures per-domain rate limiting) │
│                                                          │
│  Queue [google.com]:     [url1, url2, url3]              │
│    last_fetch: 10:00:05, crawl_delay: 2s                 │
│    → next fetch allowed: 10:00:07                        │
│                                                          │
│  Queue [wikipedia.org]:  [url4, url5]                    │
│    last_fetch: 10:00:03, crawl_delay: 5s                 │
│    → next fetch allowed: 10:00:08                        │
│                                                          │
│  Queue [tiny-blog.com]:  [url6]                          │
│    last_fetch: 10:00:01, crawl_delay: 10s                │
│    → next fetch allowed: 10:00:11                        │
│                                                          │
│  Worker selects: domain whose next_fetch_time <= now()   │
│  → Dequeue one URL from that domain's back queue         │
│  → Fetch → update last_fetch timestamp                   │
└──────────────────────────────────────────────────────────┘`;
