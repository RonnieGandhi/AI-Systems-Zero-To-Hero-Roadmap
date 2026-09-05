export const architectureAscii = `
                        ┌──────────────┐
                        │  Seed URLs   │
                        └──────┬───────┘
                               │
┌──────────────────────────────▼────────────────────────────────┐
│                        URL Frontier                           │
│  (Priority Queue + Politeness Back Queue per domain)          │
└──────────────────────────────┬────────────────────────────────┘
                               │
                               │ select eligible domain URL
                               ▼
┌───────────────────────────────────────────────────────────────┐
│  DNS Resolver: in-process LRU cache + shared Redis layer      │
└──────────────────────────────┬────────────────────────────────┘
                               │
                               ▼
┌───────────────────────────────────────────────────────────────┐
│                           Fetcher                             │
│  HTTP downloader + timeouts + robots.txt validation (Redis)   │
│  (Redis-backed cache)                                         │
└──────────────────────────────┬────────────────────────────────┘
                               │
                               ▼
┌───────────────────────────────────────────────────────────────┐
│                    Content Deduplication                      │
│  SHA-256 exact hash + SimHash near-duplicate check            │
│  (Hamming distance ≤ 3; LSH candidate lookup)                 │
└──────────────────────────────┬────────────────────────────────┘
                               │ (if unique document)
               ├───────────────┴───────────────┐
               │                               │
               ▼                               ▼
┌──────────────────────────────┐ ┌──────────────────────────────┐
│  Content Store (S3 / GFS)    │ │  Parser / Extractor          │
│  Persists raw HTML payload   │ │  Extracts text, child links, │
│  under content_hash key      │ │  and page metadata           │
└──────────────┬───────────────┘ └──────────────┬───────────────┘
               │                                │
               │ committed (storage key)        │ extracted links
               ▼                                ▼
┌──────────────────────────────┐ ┌──────────────────────────────┐
│  Kafka: page-crawled         │ │  URL Normalize + Dedup       │
│  Event carries storage key + │ │  Canonicalize + Bloom filter │
│  metadata (decouples index)  │ │  (targets ~1% false-pos)     │
└──────────────┬───────────────┘ └──────────────┬───────────────┘
               │                                │
               │ reads raw doc by key           │ new unique URLs
               ▼                                ▼
┌──────────────────────────────┐ ┌──────────────────────────────┐
│  Index Pipeline              │ │  Kafka: discovered-urls      │
│  Search Engine indexer reads │ │  1,024 partitions, domain-   │
│  from S3 / GFS by key        │ │  keyed FIFO transport buffer │
└──────────────────────────────┘ └──────────────┬───────────────┘
                                                │
                         partition I/O balance  │
                                                ▼
                                 ┌──────────────────────────────┐
                                 │  frontier-ingest Consumer    │
                                 │  Reads Kafka partitions,     │
                                 │  consults hash ring lookup   │
                                 └──────────────┬───────────────┘
                                                │
                   ring.find_successor(domain)  │
                                                ▼
                                 ┌──────────────────────────────┐
                                 │  Consistent-Hash Ring        │
                                 │  Determines authoritative    │
                                 │  worker node domain owner    │
                                 └──────────────┬───────────────┘
                                                │
                          routes to owner node  │
                                                ▼
                                 ┌──────────────────────────────┐
                                 │  Authoritative Domain Owner  │
                                 │  Enqueues into node-local    │
                                 │  frontier & back queue       │
                                 └──────────────┬───────────────┘
                                                │
                        back to URL Frontier ◄──┘
`;

export const frontierQueuesAscii = `Front (Priority) Queues:        Back (Politeness) Queues:
┌─────────────┐                 ┌──────────────────────┐
│ P1(Critical)│ ─────────────►  │ queue: example.com   │
│ P2 (High)   │    Routing by   │ queue: wikipedia.org │
│ P3 (Normal) │    domain       │ queue: reddit.com    │
│ P4 (Low)    │                 │ ...                  │
└─────────────┘                 └──────────────────────┘`;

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
