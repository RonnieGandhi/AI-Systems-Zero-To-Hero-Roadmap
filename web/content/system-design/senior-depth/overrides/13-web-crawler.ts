import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "13-web-crawler",
  targetLevel: "senior",
  sheetGuidance: {
    arch25:
      "The politeness + scale problem. Nail BFS URL frontier, per-domain rate limiting, robots.txt caching, SimHash near-duplicate detection, and DNS caching. Show why naive parallel crawling gets you blocked.",
    arch50: "Add priority crawling, freshness scheduling, and distributed coordination without single-point bottleneck.",
    arch75: "Staff: crawl budget allocation across 100M domains, adversarial sites (crawler traps), and index pipeline backpressure.",
  },
  preamble: {
    prompt:
      "Design a web crawler that discovers and downloads billions of web pages for a search engine index. Respect robots.txt, avoid overloading sites, and deduplicate near-identical content.",
    clarifyingQuestions: [
      {
        question: "What's the crawl rate target and how many domains?",
        why: "1B pages/month across 100M domains = strict per-domain politeness. 1B pages from 10K domains = different bottleneck.",
      },
      {
        question: "Freshness priority or breadth-first discovery?",
        why: "BFS discovers new sites; freshness scheduler re-crawls known pages — often separate queues.",
      },
      {
        question: "Exact dedup or near-duplicate detection?",
        why: "Exact URL dedup is a hash set; near-dedup (mirrors, templates) needs SimHash/MinHash.",
      },
      {
        question: "JavaScript-rendered pages in scope?",
        why: "Headless browser crawling is 100× slower — usually a separate rendering pipeline.",
      },
    ],
    inScope: [
      "URL frontier with BFS and priority scheduling",
      "Politeness: per-domain rate limiting",
      "robots.txt fetch, parse, and cache",
      "Content deduplication (exact URL + SimHash near-dedup)",
      "DNS caching and resolution",
      "Distributed crawler worker architecture",
    ],
    outOfScope: [
      "HTML parsing and index extraction (downstream indexer)",
      "JavaScript rendering (headless Chrome farm)",
      "Login/authenticated crawling",
      "Image/video binary crawling",
    ],
    assumptions: [
      "Crawl 1B pages/month (~400 pages/sec sustained)",
      "100M unique domains, avg 10 pages/domain",
      "Default politeness: 1 request/sec/domain, 10 concurrent per domain max",
      "Average page size 50 KB, 90% HTML text",
    ],
  },
  probes: [
    {
      question: "URL frontier with BFS — how do you implement it at scale?",
      answer:
        "Distributed priority queue partitioned by domain hash. Each queue entry: (url, priority, depth, discovered_at). BFS: priority = f(depth) — lower depth = higher priority. Frontier stored in Redis/Cassandra (not in-memory — too big for 100B URLs discovered). Worker loop: (1) pick domain with ready slot (rate limiter allows); (2) pop highest-priority URL for that domain; (3) fetch; (4) extract links; (5) enqueue new URLs. Dedup before enqueue: Bloom filter on URL hash (100B bits ≈ 12 GB, 1% false positive acceptable — confirmed by exact check). Seen-URL store in Cassandra (url_hash → status, crawled_at). BFS ensures we discover domains breadth-first — important for PageRank seed quality. Frontier size: ~10B pending URLs × 200 bytes = 2 TB — must be disk-backed queue.",
      level: "senior",
    },
    {
      question: "Politeness — how do you avoid getting blocked?",
      answer:
        "Per-domain token bucket rate limiter: default 1 req/sec, configurable per robots.txt Crawl-delay. Domain lock: only one worker fetches from domain X at a time (distributed lock in Redis with 30s TTL). Respect HTTP 429/503: exponential backoff, reduce rate to 0.1 req/sec for 1 hour. User-Agent: identify bot with contact URL. Concurrent connection limit: max 2 TCP connections per domain (matching browser behavior). Monitor: track 403/429 rate per domain — auto-reduce rate if >5% errors. Never crawl during target's peak hours for small domains (optional scheduling). Key insight: 100M domains × 1 req/sec = 100M req/sec theoretical max — but each domain crawled sequentially, actual throughput = active_domains × rate ≈ 400/sec with frontier scheduling.",
      level: "senior",
    },
    {
      question: "robots.txt — fetch, parse, cache strategy?",
      answer:
        "Before first URL fetch from domain X: fetch https://X/robots.txt (cache miss). Parse: User-agent rules, Disallow paths, Crawl-delay, Sitemap directives. Cache in Redis: key=domain, value=parsed rules, TTL=24h. Re-fetch robots.txt if: (1) TTL expired; (2) 403/401 on page fetch (rules may have changed); (3) 24h since last fetch regardless. URL filter: before fetch, check path against cached Disallow globs — O(rules) per URL, typically <10 rules. Sitemap: parse sitemap.xml for seed URLs (higher priority than BFS-discovered). Failure mode: robots.txt timeout (5s) → assume allow-all but rate-limit to 0.5 req/sec (conservative). Store robots.txt hash — if unchanged on re-fetch, extend TTL to 7 days.",
      level: "senior",
    },
    {
      question: "SimHash for near-duplicate detection — how?",
      answer:
        "Exact URL dedup catches same URL once. Near-dedup catches mirrors (example.com/page vs mirror.com/page) and template pages (every city page differs only in city name). SimHash: (1) tokenize page text into shingles (3-word grams); (2) hash each shingle to 64-bit; (3) for each bit position, count +/- based on hash bit; (4) final 64-bit fingerprint: bit i = 1 if count > 0. Compare: Hamming distance ≤ 3 → near-duplicate (99% similar). Store: SimHash → canonical_url mapping in Cassandra. On crawl: compute SimHash, query buckets (LSH: split 64 bits into 4 × 16-bit bands, index each band). If match found within Hamming 3, skip indexing (mark as duplicate of canonical). 1B pages × 8 bytes SimHash = 8 GB — manageable. False positive (different pages, similar hash): verify with Jaccard on shingles.",
      level: "staff",
    },
    {
      question: "DNS caching — why and how?",
      answer:
        "DNS lookup adds 20-100ms per fetch if uncached. At 400 fetches/sec across 100M domains, uncached DNS would overwhelm resolvers. DNS cache: LRU in-process (100K entries, ~10 MB) + shared Redis cache (10M entries, TTL = min(record TTL, 1 hour)). Cache hit rate: 95%+ after warm-up (same domains crawled repeatedly for freshness). Pre-warm: on new domain discovery, async DNS resolve before URL enters fetch queue. Use multiple upstream resolvers (Google 8.8.8.8, Cloudflare 1.1.1.1) with round-robin. Handle NXDOMAIN: cache negative results (TTL 1 hour) — prevents re-querying dead domains. DNS failure: retry 3× with backoff, then mark domain as 'dns_failed' for 24h.",
      level: "senior",
    },
    {
      question: "Crawler trap — infinite URL generation (calendar pages, session IDs)?",
      answer:
        "Detection heuristics: (1) URL pattern counting — if >1000 URLs from same domain share path prefix /calendar/2024/, stop expanding; (2) URL length limit — reject URLs >2000 chars; (3) parameter normalization — strip session IDs, tracking params before dedup (utm_*, sid=); (4) depth limit — max depth 15 from seed; (5) page count per domain cap — 100K pages max unless sitemap declares more. Bloom filter on URL pattern (domain + path template with digits replaced by #) detects infinite parametrized URLs. Manual blacklist for known trap domains. Cost of missing trap: single domain consumes entire crawl budget — monitor pages/domain ratio, alert at >10K.",
      level: "staff",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — MVP (single-process BFS)",
      description:
        "Single crawler process, in-memory URL queue, SQLite for seen URLs. Sequential fetch with 1 req/sec global rate. No robots.txt (allow-all). Serves discovery for 1M pages.",
      components: ["Single process", "In-memory queue", "SQLite dedup", "Basic HTTP fetcher"],
      trigger: "Queue exceeds memory; need parallel fetch; sites start blocking (403 rate >10%)",
    },
    {
      phase: "Phase 2 — Distributed with politeness",
      description:
        "100 worker nodes. Redis-backed URL frontier partitioned by domain. Per-domain rate limiter (token bucket). robots.txt cache. DNS cache layer. SimHash near-dedup. Kafka output to indexer pipeline.",
      components: ["Worker fleet", "Redis frontier", "Rate limiter", "robots.txt cache", "SimHash dedup", "Kafka"],
      trigger: "1B pages/month target; 100M domains; need freshness scheduling",
    },
    {
      phase: "Phase 3 — Priority crawl at scale",
      description:
        "Dual frontier: discovery (BFS) + freshness (re-crawl by PageRank/freshness score). Domain-level crawl budget allocator. Headless renderer for top-1M JS-heavy pages (separate slow lane). Global DNS resolver fleet. Crawl metadata DB for index pipeline coordination.",
      components: ["Dual frontier", "Budget allocator", "JS render lane", "DNS fleet", "Crawl metadata DB"],
      trigger: "Index pipeline backpressure; or adversarial crawl trap at scale",
    },
  ],
  operational: {
    slos: [
      { metric: "Crawl throughput", target: "400 pages/sec sustained", rationale: "1B pages/month budget" },
      { metric: "Politeness violation rate", target: "0%", rationale: "One violation can get entire IP range blocked" },
      { metric: "robots.txt compliance", target: "100%", rationale: "Legal and ethical requirement" },
      { metric: "Near-dup detection recall", target: "> 95%", rationale: "Duplicates waste index storage and degrade search quality" },
    ],
    incidents: [
      {
        scenario: "IP range blocked by major domain (Amazon, Google)",
        detection: "403 rate for domain >50%; zero successful fetches for 30 min",
        mitigation: "Immediate stop crawling that domain; rotate to backup IP pool; review recent rate changes; contact domain via robots.txt contact; resume at 0.1 req/sec after 24h",
      },
      {
        scenario: "Crawler trap domain consumes 50% of crawl budget",
        detection: "Single domain >500K pages queued; pages/sec for other domains drops",
        mitigation: "Emergency domain cap (1000 pages); add URL pattern to trap detector; purge frontier entries for domain; backfill budget to other domains",
      },
      {
        scenario: "DNS resolver outage causes cascade of fetch failures",
        detection: "DNS cache miss rate 100%; fetch error rate >90%; all workers idle",
        mitigation: "Failover to secondary resolver pool; extend DNS cache TTL to 24h temporarily; serve from stale cache; scale resolver fleet",
      },
    ],
    costDrivers: [
      "Egress bandwidth: 400 pages/sec × 50 KB = 20 MB/sec = 50 TB/month",
      "Worker fleet: 100 nodes × 4 CPU (mostly I/O wait) — not CPU-bound",
      "Frontier storage: 10B URLs × 200 bytes = 2 TB Redis/Cassandra",
      "SimHash + seen-URL store: 1B entries × 100 bytes ≈ 100 GB Cassandra",
    ],
    multiRegion:
      "Crawl workers in multiple regions for geo-distributed content and IP diversity. URL frontier is global (single source of truth) — domain partition ensures no duplicate fetch across regions. robots.txt cache replicated globally. DNS cache regional (TTL respected). Output (page content + metadata) streamed to indexer via Kafka with region tag.",
  },
};
