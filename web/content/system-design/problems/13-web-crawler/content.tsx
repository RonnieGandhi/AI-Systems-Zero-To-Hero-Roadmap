import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import {
  architectureAscii,
  frontierQueuesAscii,
  priorityPolitenessAscii
} from "./ascii";

const capacityRows = [
  { metric: "Pages to crawl", calculation: "Given (assumption documented in value)", value: "15B (entire web, roughly)" },
  { metric: "Target crawl rate", calculation: "Given (assumption documented in value)", value: "1B pages/day" },
  { metric: "Pages / sec", calculation: "Given", value: "~11,500" },
  { metric: "Avg page size", calculation: "Given (typical workload assumption)", value: "50 KB" },
  { metric: "Download / day", calculation: "1B × 50 KB", value: "~50 TB" },
  { metric: "Download bandwidth", calculation: "50 TB ÷ 86400", value: "~5 Gbps sustained" },
  { metric: "URL frontier size", calculation: "10B URLs × 100 bytes", value: "1 TB" },
  { metric: "Content storage / month", calculation: "Given (assumption documented in value)", value: "3 PB" },
  { metric: "Crawl workers", calculation: "Given", value: "~1000 machines (each handles ~12 pages/sec)" },
];

const ftRows = [
  { concern: "Worker crash", solution: "URL remains in frontier (not removed until crawl confirmed). Reassigned to another worker" },
  { concern: "DNS failure", solution: "Retry with exponential backoff; fallback to secondary DNS" },
  { concern: "HTTP timeout", solution: "Retry up to 3 times with backoff; then mark URL as failed and deprioritize" },
  { concern: "Content store failure", solution: "S3 with 11 nines durability + cross-region replication" },
  { concern: "Frontier data loss", solution: "Checkpoint frontier to disk periodically; rebuild from content store's crawled URLs" },
  { concern: "Bloom filter loss", solution: "Rebuild from frontier + content store URLs (takes hours but possible)" },
];



const kafkaEventDesign = `Topics:
  page-crawled      — successful fetch + content hash (→ Content Store + Index Pipeline)
  discovered-urls   — new URLs extracted by parser (→ URL Frontier, keyed by domain)
  crawl-failures    — HTTP errors, timeouts (→ retry / deprioritize)

discovered-urls:
  Partitions: 256
  Partition key: domain (routes URLs to the worker owning that domain's politeness queue)
  Retention: 3 days
  Replication factor: 3, min.insync.replicas: 2

Producer: crawler fetch workers (idempotent producer)
  page-crawled event: { event_id, url, domain, content_hash, status_code, crawled_at, simhash }
  discovered-urls event: { event_id, url, domain, priority, depth, referrer_url }

Consumer groups:
  1. frontier-ingest   — normalize URL → Bloom filter check → enqueue in URL Frontier
  2. index-pipeline    — write raw HTML to S3 → trigger search engine indexer (#12)
  3. simhash-dedup     — near-duplicate detection before storage

Crawl workers publish asynchronously — fetch loop never blocks on downstream indexing
DLQ: discovered-urls-dlq after 3 retries; alert when frontier-ingest lag > 5 min`;

const commonApiErrors = buildApiErrors(["queue"], []);
export const content: ProblemContent = {
  slug: "13-web-crawler",
      stars: 4,
  category: "data-analytics",
  difficulty: "medium",
  companies: ["Google","Microsoft","Yahoo"],
  apiErrorDomains: ["queue"],
  relatedConcepts: ["17-message-queues-fundamentals","05-consistent-hashing","24-distributed-file-systems-gfs-hdfs","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "13-web-crawler",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "The politeness + scale problem. Nail BFS URL frontier, per-domain rate limiting, robots.txt caching, SimHash near-duplicate detection, and DNS caching. Show why naive parallel crawling gets you blocked.",
    "arch50": "Add priority crawling, freshness scheduling, and distributed coordination without single-point bottleneck.",
    "arch75": "Staff: crawl budget allocation across 100M domains, adversarial sites (crawler traps), and index pipeline backpressure."
  },
  "preamble": {
    "prompt": "Design a web crawler that discovers and downloads billions of web pages for a search engine index. Respect robots.txt, avoid overloading sites, and deduplicate near-identical content.",
    "clarifyingQuestions": [
      {
        "question": "What's the crawl rate target and how many domains?",
        "why": "1B pages/day across 100M domains needs ~11.5K pages/sec with strict per-domain politeness. 1B pages/day from 10K domains = different bottleneck."
      },
      {
        "question": "Freshness priority or breadth-first discovery?",
        "why": "BFS discovers new sites; freshness scheduler re-crawls known pages — often separate queues."
      },
      {
        "question": "Exact dedup or near-duplicate detection?",
        "why": "Exact URL dedup is a hash set; near-dedup (mirrors, templates) needs SimHash/MinHash."
      },
      {
        "question": "JavaScript-rendered pages in scope?",
        "why": "Headless browser crawling is 100× slower — usually a separate rendering pipeline."
      }
    ],
    "inScope": [
      "URL frontier with BFS and priority scheduling",
      "Politeness: per-domain rate limiting",
      "robots.txt fetch, parse, and cache",
      "Content deduplication (exact URL + SimHash near-dedup)",
      "DNS caching and resolution",
      "Distributed crawler worker architecture"
    ],
    "outOfScope": [
      "HTML parsing and index extraction (downstream indexer)",
      "JavaScript rendering (headless Chrome farm)",
      "Login/authenticated crawling",
      "Image/video binary crawling"
    ],
    "assumptions": [
      "Crawl 1B pages/day (~11.5K pages/sec sustained, ~50K peak)",
      "100M unique domains, avg 10 pages/domain",
      "Default politeness: 1 request/sec/domain, 10 concurrent per domain max",
      "Average page size 50 KB, 90% HTML text"
    ]
  },
  "probes": [
    {
      "question": "URL frontier with BFS — how do you implement it at scale?",
      "answer": "Distributed priority queue partitioned by domain hash. Each queue entry: (url, priority, depth, discovered_at). BFS: priority = f(depth) — lower depth = higher priority. Frontier stored in Redis/Cassandra (not in-memory — too big for 100B URLs discovered). Worker loop: (1) pick domain with ready slot (rate limiter allows); (2) pop highest-priority URL for that domain; (3) fetch; (4) extract links; (5) enqueue new URLs. Dedup before enqueue: Bloom filter on URL hash (100B bits ≈ 12 GB, 1% false positive acceptable — confirmed by exact check). Seen-URL store in Cassandra (url_hash → status, crawled_at). BFS ensures we discover domains breadth-first — important for PageRank seed quality. Frontier size: ~10B pending URLs × 200 bytes = 2 TB — must be disk-backed queue.",
      "level": "senior"
    },
    {
      "question": "Politeness — how do you avoid getting blocked?",
      "answer": "Per-domain token bucket rate limiter: default 1 req/sec, configurable per robots.txt Crawl-delay. Domain lock: only one worker fetches from domain X at a time (distributed lock in Redis with 30s TTL). Respect HTTP 429/503: exponential backoff, reduce rate to 0.1 req/sec for 1 hour. User-Agent: identify bot with contact URL. Concurrent connection limit: max 2 TCP connections per domain (matching browser behavior). Monitor: track 403/429 rate per domain — auto-reduce rate if >5% errors. Never crawl during target's peak hours for small domains (optional scheduling). Key insight: 100M domains × 1 req/sec = 100M req/sec theoretical max — but each domain crawled sequentially; at 1B pages/day you need ~11.5K concurrent active domains at 1 req/sec each, scheduled by the frontier.",
      "level": "senior"
    },
    {
      "question": "robots.txt — fetch, parse, cache strategy?",
      "answer": "Before first URL fetch from domain X: fetch https://X/robots.txt (cache miss). Parse: User-agent rules, Disallow paths, Crawl-delay, Sitemap directives. Cache in Redis: key=domain, value=parsed rules, TTL=24h. Re-fetch robots.txt if: (1) TTL expired; (2) 403/401 on page fetch (rules may have changed); (3) 24h since last fetch regardless. URL filter: before fetch, check path against cached Disallow globs — O(rules) per URL, typically <10 rules. Sitemap: parse sitemap.xml for seed URLs (higher priority than BFS-discovered). Failure mode: robots.txt timeout (5s) → assume allow-all but rate-limit to 0.5 req/sec (conservative). Store robots.txt hash — if unchanged on re-fetch, extend TTL to 7 days.",
      "level": "senior"
    },
    {
      "question": "SimHash for near-duplicate detection — how?",
      "answer": "Exact URL dedup catches same URL once. Near-dedup catches mirrors (example.com/page vs mirror.com/page) and template pages (every city page differs only in city name). SimHash: (1) tokenize page text into shingles (3-word grams); (2) hash each shingle to 64-bit; (3) for each bit position, count +/- based on hash bit; (4) final 64-bit fingerprint: bit i = 1 if count > 0. Compare: Hamming distance ≤ 3 → near-duplicate (99% similar). Store: SimHash → canonical_url mapping in Cassandra. On crawl: compute SimHash, query buckets (LSH: split 64 bits into 4 × 16-bit bands, index each band). If match found within Hamming 3, skip indexing (mark as duplicate of canonical). 1B pages × 8 bytes SimHash = 8 GB — manageable. False positive (different pages, similar hash): verify with Jaccard on shingles.",
      "level": "staff"
    },
    {
      "question": "DNS caching — why and how?",
      "answer": "DNS lookup adds 20-100ms per fetch if uncached. At ~11.5K fetches/sec across 100M domains, uncached DNS would overwhelm resolvers. DNS cache: LRU in-process (100K entries, ~10 MB) + shared Redis cache (10M entries, TTL = min(record TTL, 1 hour)). Cache hit rate: 95%+ after warm-up (same domains crawled repeatedly for freshness). Pre-warm: on new domain discovery, async DNS resolve before URL enters fetch queue. Use multiple upstream resolvers (Google 8.8.8.8, Cloudflare 1.1.1.1) with round-robin. Handle NXDOMAIN: cache negative results (TTL 1 hour) — prevents re-querying dead domains. DNS failure: retry 3× with backoff, then mark domain as 'dns_failed' for 24h.",
      "level": "senior"
    },
    {
      "question": "Crawler trap — infinite URL generation (calendar pages, session IDs)?",
      "answer": "Detection heuristics: (1) URL pattern counting — if >1000 URLs from same domain share path prefix /calendar/2024/, stop expanding; (2) URL length limit — reject URLs >2000 chars; (3) parameter normalization — strip session IDs, tracking params before dedup (utm_*, sid=); (4) depth limit — max depth 15 from seed; (5) page count per domain cap — 100K pages max unless sitemap declares more. Bloom filter on URL pattern (domain + path template with digits replaced by #) detects infinite parametrized URLs. Manual blacklist for known trap domains. Cost of missing trap: single domain consumes entire crawl budget — monitor pages/domain ratio, alert at >10K.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — MVP (single-process BFS)",
      "description": "Single crawler process, in-memory URL queue, SQLite for seen URLs. Sequential fetch with 1 req/sec global rate. No robots.txt (allow-all). Serves discovery for 1M pages.",
      "components": [
        "Single process",
        "In-memory queue",
        "SQLite dedup",
        "Basic HTTP fetcher"
      ],
      "trigger": "Queue exceeds memory; need parallel fetch; sites start blocking (403 rate >10%)"
    },
    {
      "phase": "Phase 2 — Distributed with politeness",
      "description": "100 worker nodes. Redis-backed URL frontier partitioned by domain. Per-domain rate limiter (token bucket). robots.txt cache. DNS cache layer. SimHash near-dedup. Kafka output to indexer pipeline.",
      "components": [
        "Worker fleet",
        "Redis frontier",
        "Rate limiter",
        "robots.txt cache",
        "SimHash dedup",
        "Kafka"
      ],
      "trigger": "1B pages/day target; 100M domains; need dedicated freshness scheduler"
    },
    {
      "phase": "Phase 3 — Priority crawl at scale",
      "description": "Dual frontier: discovery (BFS) + freshness (re-crawl by PageRank/freshness score). Domain-level crawl budget allocator. Headless renderer for top-1M JS-heavy pages (separate slow lane). Global DNS resolver fleet. Crawl metadata DB for index pipeline coordination.",
      "components": [
        "Dual frontier",
        "Budget allocator",
        "JS render lane",
        "DNS fleet",
        "Crawl metadata DB"
      ],
      "trigger": "Index pipeline backpressure; or adversarial crawl trap at scale"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Crawl throughput",
        "target": "~11.5K pages/sec sustained",
        "rationale": "1B pages/day budget (matches capacity table)"
      },
      {
        "metric": "Politeness violation rate",
        "target": "0%",
        "rationale": "One violation can get entire IP range blocked"
      },
      {
        "metric": "robots.txt compliance",
        "target": "100%",
        "rationale": "Legal and ethical requirement"
      },
      {
        "metric": "Near-dup detection recall",
        "target": "> 95%",
        "rationale": "Duplicates waste index storage and degrade search quality"
      }
    ],
    "incidents": [
      {
        "scenario": "IP range blocked by major domain (Amazon, Google)",
        "detection": "403 rate for domain >50%; zero successful fetches for 30 min",
        "mitigation": "Immediate stop crawling that domain; rotate to backup IP pool; review recent rate changes; contact domain via robots.txt contact; resume at 0.1 req/sec after 24h"
      },
      {
        "scenario": "Crawler trap domain consumes 50% of crawl budget",
        "detection": "Single domain >500K pages queued; pages/sec for other domains drops",
        "mitigation": "Emergency domain cap (1000 pages); add URL pattern to trap detector; purge frontier entries for domain; backfill budget to other domains"
      },
      {
        "scenario": "DNS resolver outage causes cascade of fetch failures",
        "detection": "DNS cache miss rate 100%; fetch error rate >90%; all workers idle",
        "mitigation": "Failover to secondary resolver pool; extend DNS cache TTL to 24h temporarily; serve from stale cache; scale resolver fleet"
      }
    ],
    "costDrivers": [
      "Egress bandwidth: 11.5K pages/sec × 100 KB = ~1.15 GB/sec ≈ 100 TB/day",
      "Worker fleet: 100 nodes × 4 CPU (mostly I/O wait) — not CPU-bound",
      "Frontier storage: 10B URLs × 200 bytes = 2 TB Redis/Cassandra",
      "SimHash + seen-URL store: 1B entries × 100 bytes ≈ 100 GB Cassandra"
    ],
    "multiRegion": "Crawl workers in multiple regions for geo-distributed content and IP diversity. URL frontier is global (single source of truth) — domain partition ensures no duplicate fetch across regions. robots.txt cache replicated globally. DNS cache regional (TTL respected). Output (page content + metadata) streamed to indexer via Kafka with region tag."
  }
} as any,
  title: "Design a Web Crawler (Googlebot)",
  order: 13,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer about seed URLs, politeness requirements, and deduplication scope. Distributed crawl vs single-machine and JavaScript rendering are the usual scope pivots.</p>
          <ul>
          <li>Crawl the web starting from a set of seed URLs</li>
          <li>Discover new URLs by extracting links from crawled pages</li>
          <li>Download and store web page content for indexing</li>
          <li>Respect robots.txt directives (politeness)</li>
          <li>Handle URL deduplication (don't crawl the same page twice)</li>
          <li>Support recrawling to detect updated content</li>
          <li>Prioritize important/popular pages for crawling first</li>
          <li>Handle different content types (HTML, PDF, images, etc.)</li>
        </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will care most about politeness and throughput on this problem. Per-domain rate limiting shapes the entire frontier design — say that early so your two-tier queue architecture does not look arbitrary.</p>
          <ul>
          <li><strong>High Throughput</strong>: Crawl 1 billion pages per day</li>
          <li><strong>Politeness</strong>: Don't overload any single web server (rate limit per domain)</li>
          <li><strong>Robustness</strong>: Handle spider traps, infinite loops, malformed HTML, server errors</li>
          <li><strong>Scalability</strong>: Horizontally scalable: add machines to crawl faster</li>
          <li><strong>Freshness</strong>: Re-crawl pages based on change frequency</li>
          <li><strong>Extensible</strong>: Easy to add new modules (content extraction, language detection, etc.)</li>
          <li><strong>Fault Tolerant</strong>: A single node failure should not lose crawl progress</li>
        </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
        <p>Run this math before you size the worker fleet. Pages per day and average page size tell you bandwidth and storage; the frontier size drives whether an in-memory queue is even possible.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: ask about politeness defaults early — naive parallel crawling gets you blocked and is an instant red flag.</p>
          </div>
          <p>
            Walk your interviewer through the diagram by data flow. We maintain a URL frontier that schedules what to fetch next while enforcing per-domain rate limits.
            Fetcher workers download pages, deduplicate content, and store raw HTML in object storage. The parser extracts links back into the frontier and publishes crawl events to Kafka for the downstream indexer.
            DNS caching and robots.txt checks sit on the hot fetch path so politeness does not add latency at scale.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            Next we walk through each box on the diagram. Start with the frontier — it is the hardest component — then the fetch path, dedup layers, and index handoff.
          </p>
          <section>
            <p>The frontier is not a simple queue — it balances priority scheduling against per-domain politeness.</p>
            <h3>URL Frontier: The Most Complex Component</h3>
            <p>The URL frontier is NOT a simple queue. It has two sub-systems:</p>
            <p><strong>1. Priority Queue (Front Queue)</strong>: Determines WHICH URLs to crawl first. Priority based on PageRank, change frequency, domain authority, and freshness requirement. Implementation: Multiple priority queues (P0, P1, P2, ..., PN).</p>
            <p><strong>2. Politeness Queue (Back Queue)</strong>: Ensures we don't overwhelm any single domain. One FIFO queue per domain. A rate limiter enforces max 1 request per domain per second (or per Crawl-delay in robots.txt).</p>
            <AsciiDiagram diagram={frontierQueuesAscii} />
          </section>
          <section>
            <p>Each fetch must respect robots.txt, connection limits, and timeouts before content ever reaches storage.</p>
            <h3>Fetcher (HTTP Downloader)</h3>
            <ul>
              <li><strong>Connection pooling</strong>: Reuse HTTP connections to the same host</li>
              <li><strong>Timeouts</strong>: Connect timeout = 5s, read timeout = 30s</li>
              <li><strong>Redirect handling</strong>: Follow up to 5 redirects (301, 302)</li>
              <li><strong>robots.txt compliance</strong>: Before crawling any page on a domain, fetch and cache robots.txt. Parse directives: Disallow, Allow, Crawl-delay, Sitemap. Cache robots.txt per domain with TTL = 24 hours</li>
              <li><strong>Content types</strong>: Accept HTML, PDF, DOC (reject binary, video, etc.)</li>
            </ul>
          </section>
          <section>
            <p>Near-duplicate detection saves index storage — exact URL dedup alone is not enough at web scale.</p>
            <h3>Content Deduplication</h3>
            <p><strong>Problem</strong>: Many pages have identical or near-identical content (mirrors, syndication, plagiarism).</p>
            <ul>
              <li><strong>Exact dedup</strong>: MD5/SHA-256 hash of page content → check against seen hashes</li>
              <li><strong>Near-dedup</strong>: SimHash or MinHash algorithm. Two pages are near-duplicates if Hamming distance of their SimHashes ≤ 3</li>
              <li><strong>Storage</strong>: Bloom filter for exact hashes, SimHash table for near-dupes</li>
            </ul>
          </section>
          <section>
            <p>URL normalization prevents crawling the same page seven different ways — apply it before the seen-URL check.</p>
            <h3>URL Deduplication (Seen URLs)</h3>
            <ul>
              <li><strong>Solution</strong>: Bloom filter with 100 billion entries (~120 GB for 1% false positive rate)</li>
              <li>Before adding a URL to the frontier, check the Bloom filter</li>
              <li>URL normalization: lowercase scheme/host, remove fragment, remove default ports, sort query parameters, resolve relative paths, remove tracking parameters</li>
            </ul>
          </section>
          <section>
            <p>Uncached DNS lookups become a bottleneck at 11K pages/sec — batch prefetch and cache aggressively.</p>
            <h3>DNS Resolver</h3>
            <ul>
              <li>DNS lookups are slow (50-200ms) and become a bottleneck at scale</li>
              <li><strong>Solution</strong>: Local DNS cache + custom DNS resolver</li>
              <li>Pre-resolve DNS for URLs in the frontier (batch DNS lookups)</li>
              <li>Cache DNS results with TTL</li>
            </ul>
          </section>
          <section>
            <p>Link extraction feeds the frontier — this is how BFS discovery actually happens.</p>
            <h3>Parser / Link Extractor</h3>
            <ul>
              <li>Parse HTML using robust parser (handles malformed HTML)</li>
              <li>Extract: links, text content, metadata, base tag</li>
              <li>Handle JavaScript-rendered pages via headless browser (expensive) or only crawl server-rendered HTML</li>
            </ul>
          </section>
          <section>
            <p>We decouple crawl throughput from index build latency — Kafka absorbs backpressure when the indexer falls behind.</p>
            <h3>Index Pipeline Handoff</h3>
            <ul>
              <li>After Content Store write, publish <code>page-crawled</code> to Kafka</li>
              <li>Downstream search engine indexer (#12) consumes events and updates the inverted index</li>
              <li>Decouples crawl throughput from index build latency — backpressure absorbed by Kafka retention</li>
            </ul>
          </section>

          <section>
            <p>The event bus decouples producers from consumers and buffers traffic spikes.</p>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>

        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <p>These are mostly internal ops APIs — sketch seed submission and status endpoints so the interviewer sees how operators interact with the crawl fleet.</p>
          <section>
            <h3>Add Seed URLs</h3>
            <CodeBlock language="http" code={"POST /api/v1/crawler/seeds\n{\n  \"urls\": [\"https://example.com\", \"https://news.ycombinator.com\"],\n  \"priority\": \"high\"\n}"} />
          </section>
          <section>
            <h3>Get Crawl Status</h3>
            <CodeBlock language="http" code={"GET /api/v1/crawler/status\nResponse: 200 OK\n{\n  \"pages_crawled_today\": 892345678,\n  \"pages_in_frontier\": 5234567890,\n  \"crawl_rate_per_sec\": 11500,\n  \"active_workers\": 980,\n  \"errors_today\": 12345\n}"} />
          </section>
          <section>
            <h3>Block Domain</h3>
            <CodeBlock language="http" code={"POST /api/v1/crawler/block\n{\n  \"domain\": \"spam-site.com\",\n  \"reason\": \"spam\"\n}"} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
          </section>

        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>Your data model mirrors the crawl lifecycle: frontier entries for scheduling, a Bloom filter for fast dedup, and blob storage for raw page content.</p>
          <section>
            <h3>URL Frontier Entry</h3>
            <CodeBlock language="text" code={"{\n  url:              \"https://example.com/page/123\",\n  normalized_url:   \"https://example.com/page/123\",\n  domain:           \"example.com\",\n  priority:         2,\n  discovered_at:    \"2026-03-13T10:00:00Z\",\n  last_crawled_at:  \"2026-03-12T08:00:00Z\",\n  recrawl_interval: 86400,         // seconds\n  retries:          0,\n  depth:            3,              // hops from seed URL\n  referrer_url:     \"https://example.com/\"\n}"} />
          </section>
          <section>
            <h3>Content Store (S3 / GFS)</h3>
            <CodeBlock language="text" code={"Bucket: crawler-content\nKey:    {content_hash}\nValue:  {\n          url: \"https://example.com/page/123\",\n          content_type: \"text/html\",\n          status_code: 200,\n          headers: {...},\n          body: \"<html>...\",\n          crawled_at: \"2026-03-13T10:00:00Z\",\n          content_hash: \"sha256:...\",\n          simhash: \"0xA3F2B1C4D5E6F7A8\"\n        }"} />
          </section>
          <section>
            <h3>Robots.txt Cache (Redis)</h3>
            <CodeBlock language="text" code={"Key:    robots:{domain}\nValue:  {\n          rules: [\n            {user_agent: \"*\", disallow: [\"/admin\", \"/private\"]},\n            {user_agent: \"Googlebot\", allow: [\"/api\"]}\n          ],\n          crawl_delay: 2,\n          sitemaps: [\"https://example.com/sitemap.xml\"],\n          fetched_at: \"2026-03-13T00:00:00Z\"\n        }\nTTL:    86400 (24 hours)"} />
          </section>
          <section>
            <h3>Bloom Filter: Seen URLs</h3>
            <CodeBlock language="text" code={"Type:       Distributed Bloom Filter (Redis-backed or custom)\nCapacity:   100 billion URLs\nFPR:        1%\nSize:       ~120 GB (10 bits per element × 100B)\nHash functions: 7"} />
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <CodeBlock language="text" code={`Topic: page-crawled      (url, content_hash, simhash → Index Pipeline)
Topic: discovered-urls   (new URLs → URL Frontier, keyed by domain)
Topic: crawl-failures    (errors → retry scheduler)`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>Poison URLs, DNS failures, and duplicate content detection are operational risks.</p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftRows}
          />
          <section>
            <h3>Spider Traps and Infinite Loops</h3>
            <ul>
              <li><strong>Defenses</strong>: Max URL depth (stop after depth 15), Max URLs per domain (cap at 1M per cycle), URL pattern detection (if {'>'} 1000 URLs match same pattern stop following), Maximum page size (skip {'>'} 10 MB), Content hash dedup (if same content at different URLs → stop following)</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>JavaScript rendering, sitemap parsing, and crawl budget allocation are senior follow-ups.</p>
          <section>
            <h3>Freshness scheduler</h3>
            <p>
              Discovery (BFS) and freshness (re-crawl) use separate frontiers. The freshness scheduler maintains a
              per-URL <code>next_crawl_at</code> timestamp derived from PageRank, sitemap <code>changefreq</code>, and
              observed change rate. A dedicated worker pool drains the freshness queue — it never competes with BFS for
              politeness slots on the same domain. When the index pipeline (#12) signals backpressure, the scheduler
              pauses low-priority recrawls first while keeping news-tier URLs on their 15-minute cadence.
            </p>
          </section>
          <section>
            <h3>Recrawl Strategy</h3>
            <ul>
              <li>News sites: Every 15 minutes</li>
              <li>E-commerce (prices): Every few hours</li>
              <li>Wikipedia/docs: Every few days</li>
              <li>Static pages: Weekly or monthly</li>
              <li><strong>Adaptive recrawl</strong>: Track how often a page changes → adjust recrawl interval dynamically. If page changed: halve interval (capped at MIN). If unchanged: double interval (capped at MAX).</li>
            </ul>
          </section>
          <section>
            <h3>Distributed Architecture</h3>
            <ul>
              <li><strong>Master-Worker</strong>: Master assigns URL batches to workers; workers fetch and report results</li>
              <li><strong>Alternative (Masterless)</strong>: Each worker manages its own set of domains via consistent hashing on domain name. No single point of failure. Workers coordinate via message queue (Kafka).</li>
            </ul>
          </section>
          <section>
            <h3>Legal and Ethical Considerations</h3>
            <ul>
              <li>robots.txt MUST be respected</li>
              <li>Crawl-delay: Honor the specified delay between requests</li>
              <li>noindex meta tag: Don't index pages with noindex</li>
              <li>Terms of service: Some sites prohibit crawling beyond robots.txt</li>
              <li>Personal data: Don't store PII discovered during crawling (GDPR)</li>
            </ul>
          </section>
          <section>
            <h3>Sitemap Processing</h3>
            <ul>
              <li>Parse sitemap.xml for a curated list of a site's pages</li>
              <li>Priority and changefreq hints from sitemap help with scheduling</li>
              <li>Sitemaps can reference other sitemaps (sitemap index files)</li>
            </ul>
          </section>

          <section>
            <h3>Related problems</h3>
            <p>
              Crawl output feeds the indexing pipeline in <strong>#12 Search Engine</strong>. Politeness and frontier
              scheduling patterns overlap with <strong>#71 Price Comparison Engine</strong> (tiered crawl) and
              <strong> #14 Top-K Rankings</strong> (velocity scoring for priority URLs).
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>FR/NFR and politeness scope (3 min)</li>
                <li>Two-tier URL frontier design (8 min)</li>
                <li>Per-domain rate limiting and robots.txt (7 min)</li>
                <li>Bloom filter dedup and crawl throughput math (7 min)</li>
              </ul>
            </li>
              <li>Start with the URL frontier as the central scheduler — it decides what to crawl next while enforcing politeness constraints.</li>
              <li>Explain the two-tier frontier: priority queues (importance) feeding per-domain back queues (rate limiting) — this is the pattern interviewers probe.</li>
              <li>Use a Bloom filter for visited-URL deduplication to keep the frontier memory-efficient at billions of URLs.</li>
              <li>Describe worker distribution: master-worker for simplicity or consistent-hashing workers by domain for fault tolerance.</li>
              <li>Cover recrawl scheduling — adaptive intervals based on page change frequency, not a fixed global timer.</li>
              <li>Emphasize robots.txt and crawl-delay compliance; ignoring politeness gets your crawler blocked and is an instant red flag.</li>
              <li>Quantify throughput with Back-of-the-Envelope Estimation: pages/sec × average page size = bandwidth and storage needs.</li>
              <li>Common pitfall: a global BFS queue with no per-domain throttle — you hammer one host and trigger IP bans.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <p>Your interviewer will push on frontier design and coordination. Walk through priority vs politeness queues, then state what you&apos;d pick for a billion-pages-per-day crawler.</p>
          <section>
            <h3>URL Frontier: Priority + Politeness Architecture</h3>
            <p>The URL Frontier acts as the central scheduler and is built as a two-tier system: **Front Queues (Priority)** and **Back Queues (Politeness)**. Together they balance finding the most important pages early while respecting domain rate limits.</p>
            <AsciiDiagram diagram={priorityPolitenessAscii} />
            
            <h4>1. Front Queues (Priority Allocation):</h4>
            <ul>
              <li>URLs are classified into multiple priority levels from critical to low:
                <ul>
                  <li><strong>Queue P1 (Critical):</strong> e.g., <code>[google.com/news, bbc.com/latest]</code></li>
                  <li><strong>Queue P2 (High):</strong> e.g., <code>[wikipedia.org/..., nytimes.com/]</code></li>
                  <li><strong>Queue P3 (Normal):</strong> e.g., <code>[example.com/about, blog.io/post]</code></li>
                  <li><strong>Queue P4 (Low):</strong> e.g., <code>[random-site.xyz/page42]</code></li>
                </ul>
              </li>
              <li>
                <strong>Priority Assignment Signals:</strong>
                <ul>
                  <li><strong>PageRank:</strong> Pages on domains with higher PageRank get prioritised first.</li>
                  <li><strong>Freshness Need:</strong> Frequently updated directories (e.g. news sites) are scheduled on higher-priority tiers.</li>
                  <li><strong>Sitemap Hints:</strong> Explicit <code>&lt;priority&gt;</code> hints in sitemaps (e.g. <code>0.8</code> high vs <code>0.2</code> low).</li>
                  <li><strong>Historical Change Frequency:</strong> If historical scans show a page mutates daily, its priority is increased.</li>
                </ul>
              </li>
              <li><strong>Selection Process:</strong> The prioritizer selects URLs using a weighted random probability distribution: <strong>P1: 40%</strong> chance, <strong>P2: 30%</strong> chance, <strong>P3: 20%</strong> chance, and <strong>P4: 10%</strong> chance.</li>
            </ul>

            <h4>2. Back Queues (Politeness Rate Limiting):</h4>
            <ul>
              <li>To avoid crashing web servers (Denial-of-Service), the crawler maintains exactly **one FIFO queue per target domain**.</li>
              <li>Each domain queue tracks performance states:
                <ul>
                  <li><strong>Queue [google.com]:</strong> Last fetch timestamp, and active <code>crawl_delay</code> (e.g. 2s) → Next crawl window is calculated dynamically.</li>
                  <li><strong>Queue [wikipedia.org]:</strong> Long crawl delay (e.g. 5s) → next fetch scheduled 5s after the last successful download.</li>
                </ul>
              </li>
              <li><strong>Worker Loop:</strong> Worker threads scan the back queues to find domains where <code>next_fetch_time ≤ now()</code>, dequeue one URL, issue the HTTP fetch, and set the next available window.</li>
            </ul>
          </section>
          
          <section>
            <h3>Crawl Execution Flow: One URL End-to-End</h3>
            <p>Processing a single target URL (e.g., <code>https://example.com/products/shoes</code>) follows a strictly ordered synchronous timeline to maximize efficiency while validating constraints:</p>
            <ol>
              <li>
                <strong>Step 1: Dequeue from Frontier (0.1 ms)</strong>
                <br />
                Checks eligibility of the back queue (e.g., <code>[example.com]</code>). If <code>last_fetch</code> was 3s ago and <code>crawl_delay</code> is 2s, the queue is eligible. Pops the URL from the queue.
              </li>
              <li>
                <strong>Step 2: DNS Resolution (1 ms: Cached)</strong>
                <br />
                Checks the local DNS cache for the host ip (e.g., <code>example.com → 93.184.216.34</code>). On a cache miss, queries recursive DNS resolvers and updates the cache with a standard TTL (e.g., 300s).
                <br />
                <i>Optimization:</i> Custom batch DNS prefetching executes in the background for upcoming back-queue items.
              </li>
              <li>
                <strong>Step 3: Robots.txt Constraint Validation (0.1 ms: Cached)</strong>
                <br />
                Fetches cached robots rules from Redis (e.g., key <code>robots:example.com</code>). If the URL is matched against a block pattern (e.g. <code>Disallow: /products/shoes</code>) for our user agent, the crawler drops the URL instantly, logs a rejection, and moves to the next candidate.
              </li>
              <li>
                <strong>Step 4: HTTP Fetch (200 ms: Network)</strong>
                <br />
                Leases a connection from the HTTP client pool for the domain. Transmits a `GET` request declaring a distinct User-Agent:
                <br />
                <code>User-Agent: MyCrawler/1.0 (+https://mycrawler.com/about)</code>
                <br />
                Follows HTTP redirects (301, 302, 307) up to 5 levels max. Imposes a 30-second absolute timeout and caps response sizes at 10 MB to prevent crawler bloat.
              </li>
              <li>
                <strong>Step 5: Content Deduplication (1 ms)</strong>
                <br />
                Computes the SimHash on the downloaded body. Checks the value against a seen-pages Bloom filter. If the Hamming distance is &lt; 3 (near-duplicate), the page is skipped to prevent indexing duplicate content. Otherwise, it is written to the filter and processing continues.
              </li>
              <li>
                <strong>Step 6: Parsing and Link Extraction (5 ms)</strong>
                <br />
                Runs robust HTML parsers to pull structured headers, meta tags, and all child anchor links (<code>&lt;a href="..."&gt;</code>) along with JSON-LD micro-data and language parameters.
              </li>
              <li>
                <strong>Step 7: Distributing Storage (10 ms)</strong>
                <br />
                Persists the raw HTML, headers, URL, and time metadata into GFS/S3 under a unique key generated by the page content hash.
                <br />
                <code>Write to S3: &#123; url, content, headers, crawled_at, content_hash &#125;</code> (Deduplication at storage level using <code>content_hash</code> key).
              </li>
              <li>
                <strong>Step 8: Discovered URLs Ingestion (1 ms)</strong>
                <br />
                Each extracted child URL is normalized, checked against the global seen-URLs Bloom filter, and added to the frontier with a calculated priority score if it is brand new.
                <br />
                <i>Trap Protection:</i> Increments <code>crawled:{"{domain}"}</code> in Redis. If a domain spans more than 1 million pages, crawling for that domain is halted to avoid infinite folder traps.
              </li>
              <li>
                <strong>Step 9: Release & Back Queue Cooling</strong>
                <br />
                Sets `last_fetch_time = now()` for <code>example.com</code>, locking the back queue from worker dequeues for the duration of the crawl delay.
              </li>
            </ol>
            <p><strong>Timeline Summary:</strong> Total time per URL:</p>
            <p style={{ marginTop: "1rem" }}><strong>~220 ms</strong> (dominated by network I/O). A single thread achieves ~4.5 URLs/sec. To scale to 1 billion pages per day, we scale up to <strong>~2,500 active worker processes</strong>.</p>
          </section>

          <section>
            <h3>Distributed Coordination: Domain-Sharded Architecture</h3>
            <p>In a large-scale system with 1,000+ crawler workers, coordinating which thread crawls which domain is critical to prevent politeness rate violations and high locking overheads.</p>
            
            <h4>The Shared Frontier Concurrency Problem:</h4>
            <ul>
              <li>If multiple workers query a single centralized queue of URLs, they might fetch from the same domain at the exact same moment.</li>
              <li>This issues sudden spike loads to web hosts, violating politeness agreements and generating massive distributed lock contention across workers.</li>
            </ul>

            <h4>The Consistent Hashing Solution:</h4>
            <ul>
              <li>We partition domains deterministically across workers using consistent hashing:
                <br />
                <code>domain_shard = hash(domain) % num_workers</code>
              </li>
              <li>For instance:
                <ul>
                  <li><strong>Worker 0:</strong> assigned to <code>[google.com, stackoverflow.com, ...]</code></li>
                  <li><strong>Worker 1:</strong> assigned to <code>[wikipedia.org, amazon.com, ...]</code></li>
                  <li>...</li>
                  <li><strong>Worker 999:</strong> assigned to domains hashing to 999</li>
                </ul>
              </li>
              <li>Each worker maintains its own local URL frontier and Back Queues for its assigned subset of domains.</li>
              <li><strong>Zero-Lock Coordination:</strong> Because a domain is only ever processed by a single writer node, no distributed locks or inter-process rate limiters are required to guarantee politeness!</li>
            </ul>

            <h4>Data Ingestion and Failover via Kafka:</h4>
            <ul>
              <li><strong>Ingestion Pipeline:</strong> Extracted child URLs are published to a Kafka topic <code>discovered-urls</code>, partitioned by domain hash. Kafka automatically routes URLs to the partition of the worker responsible for that domain.</li>
              <li>When any worker discovers new URLs, it publishes to Kafka with <code>key = domain</code>. Kafka routes to correct partition → correct worker consumes.</li>
              <li>The worker consumes URLs for its assigned domains, checks the shared seen-URLs Bloom filter (Redis-backed or local with periodic sync), and adds to the local frontier if it is brand new.</li>
              <li><strong>Failover and Rebalancing:</strong> If a worker (e.g. Worker 42) crashes, the Kafka consumer group triggers a rebalance. Another worker inherits its partition, retrieves the last crawl state and timestamps from Redis, and resumes crawling that domain's queue within 30 seconds.</li>
              <li><strong>Mitigating Hot Domains:</strong> If a massive site (like <code>wikipedia.org</code>) overloads a single worker, we split the domain into paths (e.g. <code>wikipedia.org/wiki/A-M</code> vs <code>wikipedia.org/wiki/N-Z</code>) and hash the path prefixes as separate domains.</li>
            </ul>

            <h4>Advantages over Centralized Frontier:</h4>
            <ul>
              <li><strong>✓ No Single Point of Failure:</strong> Masterless architecture ensures there is no centralized coordinator/master node to fail.</li>
              <li><strong>✓ Linear Scalability:</strong> Adding more workers/machines dynamically scales the number of domains handled.</li>
              <li><strong>✓ Politeness by Design:</strong> Guaranteed by a single writer per domain.</li>
              <li><strong>✗ Load Imbalances (Hot Domains):</strong> Hot domains (e.g., <code>google.com</code>) are assigned to one worker creating uneven loads. Mitigated by path-based sub-crawler hashing.</li>
            </ul>
          </section>

          <section>
            <h3>BFS vs DFS vs Priority-Based Crawling</h3>
            <p>Selecting the path traversal model changes which pages are crawled first and impacts memory consumption:</p>
            <ul>
              <li>
                <strong>Breadth-First Search (BFS):</strong>
                <ul>
                  <li>Crawls all root seeds, then all depth-1 pages, followed by depth-2 pages.</li>
                  <li><strong>✓ Pros:</strong> Discovers crucial landing pages early (homepage → navigation sections).</li>
                  <li><strong>✗ Cons:</strong> Tends to waste valuable network bandwidth on low-value pages at the same depth level, and cannot prioritize important content.</li>
                </ul>
              </li>
              <li>
                <strong>Depth-First Search (DFS):</strong>
                <ul>
                  <li>Follows links straight down a site structure before backtracking.</li>
                  <li><strong>✓ Pros:</strong> Low memory consumption since only the active page traversal path is stored.</li>
                  <li><strong>✗ Cons:</strong> Easily trapped in deep recursive page paths, and takes a long time to discover major sections of other domains.</li>
                </ul>
              </li>
              <li>
                <strong>Priority-Based Crawling (⭐ Recommended):</strong>
                <ul>
                  <li>Scores each URL based on relative importance and crawls the highest-scored URLs first.</li>
                  <li>
                    <strong>Scoring Equation:</strong>
                    <br />
                    <code>Score = α × PageRank(domain) + β × depth_penalty + γ × freshness_need</code>
                  </li>
                  <li><strong>✓ Pros:</strong> Guarantees the highest-value internet pages are discovered and cached first.</li>
                  <li><strong>✓ Adaptive Recrawling:</strong> Can reprioritize dynamic schedulers based on real-time change discovery.</li>
                  <li><strong>✗ Cons:</strong> Requires managing complex distributed priority queues.</li>
                </ul>
              </li>
            </ul>
            <p><strong>Practical Hybrid Implementation:</strong> Start with BFS from seeds to quickly map a website's core architecture, switch to a priority-based scheduler for daily operations (focusing on important pages), and use DFS locally to walk sitemap hierarchies efficiently.</p>
          </section>

          <section>
            <h3>URL Normalization: Why It Matters</h3>
            <p>Websites often serve the exact same page content across multiple distinct URL formats. Normalization prevents wasting network and storage bandwidth on redundant crawls.</p>
            
            <h4>The Redundancy Problem:</h4>
            <p>Without normalization, the following 7 URLs would be treated as completely different entities, causing the crawler to fetch the same page 7 separate times (wasted bandwidth):</p>
            <ul>
              <li><code>https://example.com/page</code> (Canonical template)</li>
              <li><code>https://Example.COM/page</code> &nbsp;→&nbsp; <i>lowercase host</i></li>
              <li><code>https://example.com/page/</code> &nbsp;→&nbsp; <i>trailing slash removal</i></li>
              <li><code>https://example.com/page?a=1&b=2</code> &nbsp;→&nbsp; <i>query parameter sorting</i></li>
              <li><code>https://example.com/page?b=2&a=1</code> &nbsp;→&nbsp; <i>same params, different order</i></li>
              <li><code>http://example.com/page</code> &nbsp;→&nbsp; <i>scheme normalization</i></li>
              <li><code>https://example.com/./page/../page</code> &nbsp;→&nbsp; <i>relative path segment resolution</i></li>
            </ul>
            
            <h4>Normalization Rules (Applied before Seen Bloom Filter check):</h4>
            <ol>
              <li>Lowercase the scheme and host components.</li>
              <li>Remove default protocol ports (e.g. <code>:80</code> for HTTP and <code>:443</code> for HTTPS).</li>
              <li>Strip trailing slashes (except for root domains).</li>
              <li>Sort all query parameters alphabetically.</li>
              <li>Remove tracking parameters (e.g., <code>utm_source</code>, <code>fbclid</code>, <code>gclid</code>).</li>
              <li>Resolve path references (e.g., strip <code>/.</code> and <code>/..</code>).</li>
              <li>Decode unreserved percent-encoded hex codes (e.g. <code>%41</code> → <code>A</code>).</li>
              <li>Extract and honor canonical tags (<code>&lt;link rel="canonical" href="..."&gt;</code>) where available.</li>
            </ol>
          </section>
        </div>
      ),
    },
  ],
};
