import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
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
  { metric: "Download / day", calculation: "1B x 50 KB", value: "~50 TB" },
  { metric: "Download bandwidth", calculation: "50 TB ÷ 86400", value: "~5 Gbps sustained" },
  { metric: "URL frontier size", calculation: "10B URLs x 200 bytes", value: "~2 TB" },
  { metric: "Content storage / month", calculation: "Raw payload: ~50 TB/day ≈ ~1.5 PB/month. Planned storage: ~3 PB/month including replication, metadata, retention/versioning, and storage overhead", value: "~3 PB planned (~1.5 PB raw payload)" },
  { metric: "Worker fleet", calculation: "~11,500 pages/sec ÷ ~4.5 pages/sec/worker ≈ ~2,500 concurrent fetch workers across 100 nodes", value: "100 nodes (~2,500 worker processes, ~25 per node)" },
];

const ftRows = [
  { concern: "Worker crash", solution: "URL remains in the frontier until crawl completion is confirmed, then reassigned to another active worker" },
  { concern: "DNS failure", solution: "Retry with exponential backoff, then fall back to secondary DNS resolvers" },
  { concern: "HTTP timeout", solution: "Retry up to 3 times with backoff, then mark the URL as failed and deprioritize it" },
  { concern: "Content store failure", solution: "Persist to S3 with 11 nines of durability and enable cross-region replication" },
  { concern: "Frontier data loss", solution: "Checkpoint the frontier to disk periodically, and rebuild from crawled URLs stored in the content store if lost" },
  { concern: "Bloom filter loss", solution: "Rebuild the filter from frontier state and stored document URLs during recovery" },
];

const kafkaEventDesign = `# Kafka Event Bus Topology for Crawler Coordination and Search Index Ingestion

topics:
  page-crawled:
    purpose: "Notifies search index pipeline of successfully crawled pages already committed to S3/GFS content store"
    event_schema:
      event_id: "string"
      url: "string"
      domain: "string"
      content_hash: "string (lookup key in S3/GFS content store)"
      storage_key: "string (s3://crawler-content/{content_hash})"
      status_code: "number"
      crawled_at: "timestamp"
      simhash: "string"

  discovered-urls:
    purpose: "New URLs extracted by parser routed to URL Frontier, keyed by domain"
    partitions: 1024
    partition_key: "domain (ensures per-domain ordering and partition affinity within Kafka transport)"
    retention: "3 days"
    replication_factor: 3
    min_insync_replicas: 2
    event_schema:
      event_id: "string"
      url: "string"
      domain: "string"
      priority: "number"
      depth: "number"
      referrer_url: "string"

  crawl-failures:
    purpose: "HTTP errors, connection resets, and timeouts routed to retry and deprioritization queues"

producers:
  crawler_fetch_workers:
    type: "Idempotent producer"
    behavior: "Crawl workers persist raw HTML to S3/GFS, then publish page-crawled and discovered-urls events asynchronously so the fetch loop never blocks on downstream indexing"

consumer_groups:
  frontier-ingest:
    responsibility: "Consumes domain-keyed URL partitions from Kafka, verifies against Bloom filter, consults the consistent-hash ring to route URLs to the authoritative domain owner, and enqueues into local frontiers"
    dead_letter_queue: "discovered-urls-dlq after 3 retries"
    alerting: "Trigger alert when consumer group lag exceeds 5 minutes"
  index-pipeline:
    responsibility: "Consumes page-crawled events and uses the stored content reference to trigger downstream Search Engine indexing"
    dead_letter_queue: "page-crawled-dlq after 3 retries"
    alerting: "Trigger alert when consumer lag exceeds 15 minutes"`;

const commonApiErrors = buildApiErrors(["queue"], []);
export const content: ProblemContent = {
  slug: "13-web-crawler",
  quickCard: {
    kind: "hld",
    archetype: "A politeness-bound fetch pipeline. A two-tier URL frontier plus one owner worker per domain lets 1B pages a day run without hammering any single host.",
    decisions: [
      { choice: "Two-tier frontier, priority front queues and per-domain back queues", why: "Front queues order by PageRank and freshness. Back queues allow 1 request per domain per second or the robots.txt Crawl-delay." },
      { choice: "Consistent hashing assigns each domain to one worker", why: "A single owner enforces politeness with an in-memory token bucket and no locks. A crash moves only about 1% of domains." },
      { choice: "Bloom filter first, then an exact Cassandra check for seen URLs", why: "100 billion URLs fit in about 120 to 125 GB at roughly 1% false positives, and only a hit pays for the exact lookup." },
      { choice: "SimHash with Hamming distance of 3 or less for near duplicates", why: "A 64-bit fingerprint costs 8 bytes per page, and an LSH candidate index in Cassandra avoids scanning every stored hash." },
    ],
    numbers: [
      { label: "crawl target", value: "1B pages/day" },
      { label: "sustained fetch rate", value: "~11,500" },
      { label: "download bandwidth", value: "~5 Gbps sustained" },
      { label: "URL frontier size", value: "~2 TB" },
    ],
    failures: [
      { what: "One spider-trap domain eats the crawl budget", fix: "Cap depth at 15, require a sitemap past 100,000 URLs, alert at 500,000, stop at 1 million pages, and register the URL pattern." },
      { what: "A major site blocks the crawler IP range with 403s", fix: "Halt that domain, rotate to a secondary IP pool, notify the operator from robots.txt, and resume at 0.1 requests per second after 24 hours." },
      { what: "A worker crashes while owning a slice of domains", fix: "The ring hands its domains to the next clockwise node, which reads Redis checkpoints. URLs stay queued until completion is confirmed." },
    ],
    followUps: [
      "robots.txt returns a 5xx. Do you crawl, wait, or skip the domain?",
      "One huge domain overloads its owner node. How do you split it politely?",
      "How do you schedule recrawls so news stays fresh without starving discovery?",
    ],
  },
  stars: 4,
  category: "data-analytics",
  difficulty: "medium",
  companies: ["Google", "Microsoft", "Yahoo"],
  apiErrorDomains: ["queue"],
  relatedConcepts: ["17-message-queues-fundamentals", "05-consistent-hashing", "24-distributed-file-systems-gfs-hdfs", "31-system-design-interview-patterns", "40-search-and-inverted-index-fundamentals"],
  seniorDepth: {
    slug: "13-web-crawler",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "The politeness and scale problem. Nail BFS URL frontier, per-domain rate limiting, robots.txt caching, SimHash near-duplicate detection, and DNS caching. Show why naive parallel crawling gets you blocked.",
      arch50: "Add priority crawling, freshness scheduling, and distributed coordination without single-point bottlenecks.",
      arch75: "Staff depth: crawl budget allocation across 100M domains, adversarial sites (crawler traps), and index pipeline backpressure.",
    },
    preamble: {
      prompt: "Design a web crawler that discovers and downloads billions of web pages for a search engine index. Respect robots.txt, avoid overloading sites, and deduplicate near-identical content.",
      clarifyingQuestions: [
        {
          question: "What's the crawl rate target and how many domains?",
          why: "Crawling 1B pages/day across 100M domains needs ~11.5K pages/sec with strict per-domain politeness. Crawling 1B pages/day from 10K domains creates an entirely different host bottleneck.",
        },
        {
          question: "Freshness priority or breadth-first discovery?",
          why: "BFS discovers new sites, whereas the freshness scheduler recrawls known pages using separate queues.",
        },
        {
          question: "Exact dedup or near-duplicate detection?",
          why: "Exact URL deduplication uses a hash set, while near-duplicate detection across mirrors and templates requires SimHash or MinHash.",
        },
        {
          question: "JavaScript-rendered pages in scope?",
          why: "Headless browser crawling is roughly 100 times slower, requiring a dedicated rendering pipeline.",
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
        "Crawl 1B pages/day (~11.5K pages/sec sustained, ~50K peak)",
        "100M unique domains, avg 10 pages/domain",
        "Default politeness: 1 request/sec/domain, 10 concurrent per domain max",
        "Average page size 50 KB, 90% HTML text",
      ],
    },
    probes: [
      {
        question: "URL frontier with BFS: how do you implement it at scale?",
        answer: "Use a distributed priority queue partitioned by domain hash. Each queue entry stores url, priority, depth, and discovered_at. For breadth-first search, priority is a function of depth where a lower depth yields higher priority. The frontier is stored in Redis or Cassandra rather than in-memory because holding 100 billion discovered URLs exceeds memory limits. The worker execution loop follows five steps: first, pick a domain with an available rate-limiting slot, second, pop the highest-priority URL for that domain, third, fetch the page, fourth, extract child links, and fifth, enqueue new URLs. Before enqueuing, perform deduplication using a Bloom filter on the URL hash, which requires approximately 120–125 GB for 1 trillion bits (10 bits per element across 100 billion URLs) targeting an expected ~1% false-positive rate confirmed by an exact check. The seen-URL store in Cassandra maps url_hash to crawl status and crawled_at. Breadth-first search ensures that the crawler discovers domains breadth-first, which helps broad discovery and early seed coverage. With approximately 10 billion pending URLs requiring 200 bytes each, the frontier size reaches 2 TB and must be backed by persistent disk storage.",
        level: "senior",
      },
      {
        question: "Politeness: how do you avoid getting blocked?",
        answer: "Implement a per-domain token bucket rate limiter defaulting to 1 request per second, configurable based on robots.txt Crawl-delay directives. Avoid distributed locks on the hot path by using consistent hashing to assign domain ownership deterministically to a single worker node, which enforces politeness using an in-memory local token bucket. Redis is reserved for persisting domain checkpoint state, tracking crawl delays across node failovers, and coordinating shared rate limits for exceptional path-sharded hot domains. When encountering HTTP 429 or 503 responses, apply exponential backoff and temporarily reduce the crawl rate to 0.1 requests per second for one hour. Identify the crawler clearly in the User-Agent header with a contact URL. Limit concurrent TCP connections to a maximum of two per domain to mirror standard browser behavior. Monitor domain health by tracking the rate of 403 and 429 status codes, automatically throttling traffic if error rates exceed 5%. Avoid crawling small domains during their local peak traffic hours. Key insight: while 100 million domains at 1 request per second yields a theoretical maximum of 100 million requests per second, each domain is crawled sequentially. Reaching 1 billion pages per day requires approximately 11,500 concurrent active domains operating at 1 request per second, coordinated across the worker fleet.",
        level: "senior",
      },
      {
        question: "robots.txt: fetch, parse, and cache strategy?",
        answer: "Before the first URL fetch from a domain, retrieve https://domain/robots.txt on a cache miss. Parse the User-agent rules, Disallow paths, Crawl-delay, and Sitemap directives. Cache the parsed rules in Redis with key domain and a 24-hour TTL. Refetch robots.txt when the TTL expires, when encountering a 403 or 401 response during page fetching because permissions may have changed, or after 24 hours have elapsed. For URL filtering, evaluate the path against cached Disallow rules before fetching, which executes in O(rules) time and typically involves fewer than 10 rules. Parse sitemap.xml to extract seed URLs with higher scheduling priority than standard BFS-discovered links. In failure modes such as network timeouts or 5xx server errors when fetching robots.txt, strictly adhere to a conservative hold policy: retry up to 3 times with exponential backoff and a secondary DNS check, and if robots.txt remains unreachable, pause all crawling on that domain and quarantine its URLs for 24 hours rather than assuming permissive allow-all access. However, if the server explicitly returns HTTP 404 (Not Found), treat robots.txt as intentionally absent and proceed under standard politeness guidelines. Store a checksum of robots.txt so that if the content remains unchanged on refetch, the TTL can safely extend to 7 days.",
        level: "senior",
      },
      {
        question: "SimHash for near-duplicate detection: how does it work?",
        answer: "Exact URL deduplication identifies identical URLs once, but near-duplicate detection catches mirrors such as example.com/page vs mirror.com/page, as well as template-driven pages that differ only by local parameters. SimHash operates in four steps: first, tokenize page text into 3-word shingles, second, hash each shingle into a 64-bit value, third, increment a counter if the bit is 1 or decrement if 0 for each bit position across all shingle hashes, and fourth, form a final 64-bit fingerprint where bit i is 1 if the counter is positive. Comparing two pages with a Hamming distance of 3 or less (Hamming distance ≤ 3) identifies them as near-duplicates with approximately 99% similarity. Store the SimHash to canonical_url mapping in Cassandra. When crawling a page, compute its SimHash and query an LSH multi-index candidate table in Cassandra, which indexes prefix and sub-band projections to retrieve likely nearby fingerprint candidates. Then, compute the exact bitwise XOR and popcount against those candidates. The candidate index acts as a search-space optimization rather than an exhaustive guarantee, and any candidate with an exact Hamming distance of 3 or less (Hamming distance ≤ 3) is confirmed as a near-duplicate and skipped. Storing 8 bytes per SimHash across 1 billion pages requires only 8 GB. If suspected false positives arise, verify content overlap using Jaccard similarity across the shingles.",
        level: "staff",
      },
      {
        question: "DNS caching: why is it necessary and how is it structured?",
        answer: "Uncached DNS resolution introduces 20 to 100 milliseconds of latency per fetch. At 11,500 fetches per second across 100 million domains, uncached lookups would overwhelm external resolvers. The DNS cache employs an in-process LRU cache of 100,000 entries consuming approximately 10 MB, paired with a shared Redis cache storing 10 million entries with TTL set to the minimum of the DNS record TTL and 1 hour. This achieves an estimated hit rate above 95% once warmed because active domains are recrawled regularly for freshness. Pre-warm records by resolving DNS asynchronously when a new domain is discovered before its URLs enter the fetch queue. Distribute upstream lookups across multiple public resolvers, such as Google 8.8.8.8 and Cloudflare 1.1.1.1, using round-robin balancing. Cache NXDOMAIN responses for 1 hour to prevent repeatedly querying nonexistent domains. If DNS fails, retry three times with backoff, then flag the domain as failed for 24 hours.",
        level: "senior",
      },
      {
        question: "Crawler traps: how do you detect and handle infinite URL generation?",
        answer: "Apply five defense heuristics: first, use URL pattern counting to halt crawling if more than 1,000 URLs from the same domain share an identical path prefix such as /calendar/2024/, second, reject URLs exceeding a 2,000-character length limit, third, normalize query strings by stripping session identifiers and analytics parameters like utm_* and sid= before deduplication, fourth, enforce a maximum crawl depth of 15 hops from the seed URL, and fifth, enforce layered per-domain volumetric thresholds: an early warning heuristic threshold at 100,000 pages per domain that requires verified sitemap hints before further expansion, an operational emergency trigger at 500,000 queued pages that alerts on runaway generation, and a hard absolute ceiling at 1,000,000 pages per domain that halts crawling for that cycle. A Bloom filter on URL patterns, where digits in path templates are replaced by wildcard tokens, detects infinite parameterized URL generation. Maintain an operational blocklist for known trap domains. The cost of missing a trap is severe because a single adversarial domain can exhaust the entire crawl budget, so monitor the pages-per-domain ratio and trigger alerts when it exceeds 10,000.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: MVP (single-process BFS)",
        description: "Single crawler process, in-memory URL queue, and SQLite for seen URLs. Sequential fetch with 1 request/sec global rate. No robots.txt (allow-all). Serves discovery for 1M pages.",
        components: [
          "Single process",
          "In-memory queue",
          "SQLite dedup",
          "Basic HTTP fetcher",
        ],
        trigger: "Queue exceeds memory, parallel fetching is required, and target sites begin blocking with 403 error rates exceeding 10%",
      },
      {
        phase: "Phase 2: Distributed crawling with politeness",
        description: "Fleet of 100 worker nodes running ~2,500 concurrent fetch processes (~25 per node). Redis-backed URL frontier partitioned by domain. Per-domain token bucket rate limiter, robots.txt cache, DNS cache layer, SimHash near-duplicate detection, and Kafka output to indexer pipeline.",
        components: [
          "Worker fleet",
          "Redis frontier",
          "Rate limiter",
          "robots.txt cache",
          "SimHash dedup",
          "Kafka",
        ],
        trigger: "Crawl target scales to 1 billion pages per day across 100 million domains, requiring a dedicated freshness scheduler",
      },
      {
        phase: "Phase 3: Priority crawl at scale",
        description: "Dual frontier separating discovery (BFS) from freshness (recrawl by PageRank and freshness score). Domain-level crawl budget allocator, headless renderer for top-1M JavaScript-heavy pages, global DNS resolver fleet, and crawl metadata store for index pipeline coordination.",
        components: [
          "Dual frontier",
          "Budget allocator",
          "JS render lane",
          "DNS fleet",
          "Crawl metadata DB",
        ],
        trigger: "Downstream index pipeline experiences backpressure, or large-scale adversarial crawler traps emerge",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Crawl throughput",
          target: "~11.5K pages/sec sustained",
          rationale: "1B pages/day budget (matches capacity table)",
        },
        {
          metric: "Politeness violation rate",
          target: "0%",
          rationale: "One violation can get entire IP range blocked",
        },
        {
          metric: "robots.txt compliance",
          target: "100%",
          rationale: "Legal and ethical requirement",
        },
        {
          metric: "Near-dup detection recall",
          target: "> 95%",
          rationale: "Duplicates waste index storage and degrade search quality",
        },
      ],
      incidents: [
        {
          scenario: "IP range blocked by major domain (Amazon, Google)",
          detection: "HTTP 403 error rate for a target domain exceeds 50%, or zero successful fetches occur over a 30-minute window",
          mitigation: "Immediately halt crawling for that domain, rotate to a secondary IP pool, review recent rate changes, notify the site operator using the contact details in robots.txt, and resume crawling at a conservative 0.1 requests per second after 24 hours",
        },
        {
          scenario: "Crawler trap domain consumes 50% of crawl budget",
          detection: "A single domain triggers the 500,000 queued pages operational emergency threshold, causing the crawl throughput for other domains to drop",
          mitigation: "Apply an emergency domain cap of 1,000 pages, register the URL pattern in the trap detector, purge pending frontier entries for that domain, and reallocate crawl budget to other waiting domains",
        },
        {
          scenario: "DNS resolver outage causes cascade of fetch failures",
          detection: "DNS cache miss rate hits 100%, fetch error rate exceeds 90%, and crawler worker nodes become idle",
          mitigation: "Fail over to a secondary resolver pool, temporarily extend DNS cache TTL to 24 hours to serve from stale cache records, and scale the resolver cluster",
        },
      ],
      costDrivers: [
        "Download bandwidth: 11.5K pages/sec x 50 KB = ~575 MB/sec (~4.6 Gbps payload, ~5 Gbps sustained wire traffic) ≈ 50 TB/day",
        "Worker fleet: 100 nodes with 4 CPUs each running ~2,500 concurrent fetch processes (~25 per node), primarily bound by I/O wait rather than CPU consumption",
        "Frontier storage: 10B URLs x 200 bytes = 2 TB Redis/Cassandra",
        "SimHash + seen-URL store: 1B entries x 100 bytes ≈ 100 GB Cassandra",
      ],
      multiRegion: "Crawl workers run across multiple regions to provide geo-distributed content access and IP diversity. The URL frontier acts as a global single source of truth where domain-level partitioning prevents duplicate fetches across regions. The robots.txt cache is replicated globally, while regional DNS caches honor upstream TTLs. Output containing page metadata and content storage keys is streamed to the search indexer through regional Kafka topics.",
    },
  },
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
          <p>Your interviewer will care most about politeness and throughput on this problem. Per-domain rate limiting shapes the entire frontier design, so explain this requirement early to justify your two-tier queue architecture.</p>
          <ul>
            <li><strong>High Throughput</strong>: Crawl 1 billion pages per day</li>
            <li><strong>Politeness</strong>: Don't overload any single web server (rate limit per domain)</li>
            <li><strong>Robustness</strong>: Handle spider traps, infinite loops, malformed HTML, and server errors</li>
            <li><strong>Scalability</strong>: Horizontally scalable by adding worker nodes to increase crawl throughput linearly</li>
            <li><strong>Freshness</strong>: Recrawl pages adaptively based on content change frequency</li>
            <li><strong>Extensible</strong>: Modular architecture to easily add content extraction, language detection, and metadata processing</li>
            <li><strong>Fault Tolerant</strong>: Node failures must not cause data loss or interrupt overall crawl progress</li>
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
          <p>Run this math before sizing the worker fleet. Pages per day and average page size determine bandwidth and storage, while the frontier size drives whether an in-memory queue is even possible.</p>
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
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: ask about politeness defaults early because naive parallel crawling gets you blocked and is an instant red flag.</p>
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
            Next we walk through each component in the system architecture. Start with the frontier because it represents the most complex scheduling component, then cover the fetch path, deduplication layers, and index handoff.
          </p>
          <section>
            <h3>URL Frontier: The Most Complex Component</h3>
            <p>
              The URL frontier is not a simple queue because it must balance priority scheduling against per-domain politeness constraints. To achieve this, the frontier operates as a two-tier queue system:
            </p>
            <p>
              <strong>1. Priority Queue (Front Queue)</strong>: Determines which URLs to crawl first based on PageRank, change frequency, domain authority, and freshness requirements. This tier is implemented using multiple priority queues spanning P0 through PN.
            </p>
            <p>
              <strong>2. Politeness Queue (Back Queue)</strong>: Prevents overwhelming any individual web server by allocating one dedicated FIFO queue per target domain. A rate limiter enforces a default limit of one request per domain per second, or strictly honors the <code>Crawl-delay</code> specified in robots.txt.
            </p>
            <AsciiDiagram diagram={frontierQueuesAscii} />
          </section>
          <section>
            <h3>Fetcher (HTTP Downloader)</h3>
            <p>
              Each fetch request must respect robots.txt rules, connection limits, and network timeouts before downloaded content ever reaches persistent storage.
            </p>
            <ul>
              <li><strong>Connection pooling</strong>: Reuse persistent HTTP connections to the same host</li>
              <li><strong>Timeouts</strong>: Connect timeout of 5 seconds and read timeout of 30 seconds</li>
              <li><strong>Redirect handling</strong>: Follow up to 5 HTTP redirects (handling 301 and 302 status codes)</li>
              <li><strong>robots.txt compliance</strong>: Before crawling any page on a domain, fetch and cache robots.txt. Parse directives including Disallow, Allow, Crawl-delay, and Sitemap, caching parsed rules per domain with a 24-hour TTL</li>
              <li><strong>Content types</strong>: Accept text-based formats including HTML, PDF, and DOC while rejecting raw binary media like video and audio</li>
            </ul>
          </section>
          <section>
            <h3>Content Deduplication</h3>
            <p>
              Near-duplicate detection saves index storage because exact URL deduplication alone is insufficient at web scale. Many pages share identical or near-identical content due to mirrors, syndication, and boilerplate templates.
            </p>
            <ul>
              <li><strong>Exact deduplication</strong>: Compute an MD5 or SHA-256 hash of the page body and verify it against the database of previously seen content hashes.</li>
              <li><strong>Near-duplicate detection</strong>: Execute the SimHash or MinHash algorithm over tokenized shingles. Two pages are classified as near-duplicates when the Hamming distance between their 64-bit SimHashes is 3 or less (Hamming distance ≤ 3).</li>
              <li><strong>Storage layers</strong>: Maintain an in-memory Bloom filter for exact body hashes alongside a locality-sensitive candidate index in Cassandra, calculating exact Hamming distance against retrieved candidates for near-duplicate confirmation.</li>
            </ul>
          </section>
          <section>
            <h3>URL Deduplication (Seen URLs)</h3>
            <p>
              URL normalization prevents crawling the same page under multiple distinct URL representations, and should always be applied before checking the seen-URL repository.
            </p>
            <ul>
              <li><strong>Seen-URLs Bloom filter</strong>: Use a distributed Bloom filter configured for 100 billion entries, consuming approximately 120–125 GB of memory (10 bits per URL = 1 trillion bits) targeting an expected ~1% false-positive rate (with 7 hash functions).</li>
              <li><strong>Frontier admission check</strong>: Query the Bloom filter before adding any candidate URL to the frontier, falling back to an exact database check in Cassandra if a match occurs.</li>
              <li><strong>URL normalization rules</strong>: Distinguish safe, semantics-preserving normalizations (lowercasing scheme and host, removing fragments and default ports, resolving dot-segments) from configurable heuristics (stripping tracking parameters, trailing-slash policy, query parameter sorting/stripping depending on application semantics).</li>
            </ul>
          </section>
          <section>
            <h3>DNS Resolver</h3>
            <p>
              Uncached DNS lookups introduce 50 to 200 milliseconds of latency and quickly become a major bottleneck at 11,500 pages per second, requiring aggressive prefetching and multi-tiered caching.
            </p>
            <ul>
              <li><strong>Tiered caching</strong>: Combine an in-memory LRU cache inside each worker process with a shared Redis cache layer for high hit rates.</li>
              <li><strong>Batch DNS prefetching</strong>: Pre-resolve DNS records asynchronously for upcoming domains queued in the frontier before workers dequeue their URLs.</li>
              <li><strong>TTL and negative caching</strong>: Honor upstream DNS record TTLs while caching negative responses (NXDOMAIN) for 1 hour to prevent repeated lookups for dead domains.</li>
            </ul>
          </section>
          <section>
            <h3>Parser / Link Extractor</h3>
            <p>
              Link extraction feeds newly discovered links back into the frontier, providing the underlying engine that drives breadth-first web discovery.
            </p>
            <ul>
              <li><strong>Resilient HTML parsing</strong>: Parse document structures with a fault-tolerant parser capable of recovering from malformed HTML and unclosed tags.</li>
              <li><strong>Entity and metadata extraction</strong>: Extract hyperlinks, plain text content, OpenGraph metadata, JSON-LD micro-data, and base tags.</li>
              <li><strong>JavaScript handling strategy</strong>: Offload client-rendered JavaScript pages to a specialized headless browser cluster for high-value targets, while processing standard pages through fast server-rendered HTML parsers.</li>
            </ul>
          </section>
          <section>
            <h3>Index Pipeline Handoff</h3>
            <p>
              Decoupling crawl throughput from index construction latency ensures that the crawler can operate at peak network speeds while Kafka absorbs downstream backpressure whenever index builds fall behind.
            </p>
            <ul>
              <li>After committing raw page content to the object store (S3/GFS), fetch workers emit a <code>page-crawled</code> event to Kafka carrying URL metadata, content hash, and the object storage content reference.</li>
              <li>The downstream <Link prefetch={false} href="/system-design/problems/12-search-engine" className="content-internal-link">Search Engine</Link> indexer consumes these events asynchronously, fetching the stored document by storage key to update inverted indices and posting lists.</li>
              <li>Decoupling crawl throughput and raw document persistence from index build latency allows Kafka message retention to absorb downstream pipeline backpressure without pausing active fetchers.</li>
            </ul>
          </section>

          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              The event bus decouples crawl workers from downstream search indexing consumers and buffers discovered URLs for frontier ingestion, absorbing traffic spikes and enabling independent pipeline scaling.
            </p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
          <p>
            These are internal operational APIs, so present seed submission and cluster status endpoints to demonstrate how operators manage and inspect the crawl fleet.
          </p>
          <section>
            <h3>Crawler Service API Interface</h3>
            <CodeBlock
              language="typescript"
              code={`// Internal service contracts for crawl coordination and administrative operations
interface AddSeedsRequest {
  urls: string[];
  priority?: "critical" | "high" | "normal" | "low";
  crawlDelayOverrideMs?: number;
}

interface AddSeedsResponse {
  accepted: number;
  duplicateCount: number;
  status: "queued" | "rejected";
}

interface CrawlStatusResponse {
  pagesCrawledToday: number;
  pagesInFrontier: number;
  crawlRatePerSec: number;
  activeNodes: number;
  activeWorkerProcesses: number;
  errorsToday: number;
}

interface BlockDomainRequest {
  domain: string;
  reason: string;
  expiresAt?: string;
}

interface CrawlerAdminService {
  addSeeds(request: AddSeedsRequest): Promise<AddSeedsResponse>;
  getCrawlStatus(): Promise<CrawlStatusResponse>;
  blockDomain(request: BlockDomainRequest): Promise<{ success: boolean; blockedAt: string }>;
}`}
            />
          </section>
          <section>
            <h3>Add Seed URLs</h3>
            <CodeBlock
              language="http"
              code={`POST /api/v1/crawler/seeds
Content-Type: application/json

{
  "urls": ["https://example.com", "https://news.ycombinator.com"],
  "priority": "high"
}

HTTP/1.1 202 Accepted
Content-Type: application/json

{
  "accepted": 2,
  "duplicateCount": 0,
  "status": "queued"
}`}
            />
          </section>
          <section>
            <h3>Get Crawl Status</h3>
            <CodeBlock
              language="http"
              code={`GET /api/v1/crawler/status

HTTP/1.1 200 OK
Content-Type: application/json

{
  "pages_crawled_today": 892345678,
  "pages_in_frontier": 5234567890,
  "crawl_rate_per_sec": 11500,
  "active_nodes": 98,
  "active_worker_processes": 2450,
  "errors_today": 12345
}`}
            />
          </section>
          <section>
            <h3>Block Domain</h3>
            <CodeBlock
              language="http"
              code={`POST /api/v1/crawler/block
Content-Type: application/json

{
  "domain": "spam-site.com",
  "reason": "spam"
}

HTTP/1.1 200 OK
Content-Type: application/json

{
  "success": true,
  "blockedAt": "2026-03-13T10:00:00Z"
}`}
            />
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
          <p>
            The data model mirrors the crawl lifecycle by maintaining structured queue entries for frontier scheduling, Bloom filter states for fast deduplication, and immutable blob records for page content storage.
          </p>
          <section>
            <h3>URL Frontier Entry</h3>
            <CodeBlock
              language="json"
              code={`{
  "url": "https://example.com/page/123",
  "normalized_url": "https://example.com/page/123",
  "domain": "example.com",
  "priority": 2,
  "discovered_at": "2026-03-13T10:00:00Z",
  "last_crawled_at": "2026-03-12T08:00:00Z",
  "recrawl_interval": 86400,
  "retries": 0,
  "depth": 3,
  "referrer_url": "https://example.com/"
}`}
            />
          </section>
          <section>
            <h3>Content Store (S3 / GFS)</h3>
            <CodeBlock
              language="yaml"
              code={`bucket: "crawler-content"
key: "{content_hash}"
value:
  url: "https://example.com/page/123"
  content_type: "text/html"
  status_code: 200
  headers:
    content-type: "text/html; charset=UTF-8"
    server: "nginx"
  body: "<html>...</html>"
  crawled_at: "2026-03-13T10:00:00Z"
  content_hash: "sha256:7f83b1657ff1fc53b92dc18148a1d65dfc2d4b1fa3d677284addd200126d9069"
  simhash: "0xA3F2B1C4D5E6F7A8"`}
            />
          </section>
          <section>
            <h3>Robots.txt Cache (Redis)</h3>
            <CodeBlock
              language="yaml"
              code={`key: "robots:{domain}"
ttl_seconds: 86400
value:
  rules:
    - user_agent: "*"
      disallow:
        - "/admin"
        - "/private"
    - user_agent: "Googlebot"
      allow:
        - "/api"
  crawl_delay: 2
  sitemaps:
    - "https://example.com/sitemap.xml"
  fetched_at: "2026-03-13T00:00:00Z"`}
            />
          </section>
          <section>
            <h3>Bloom Filter: Seen URLs</h3>
            <CodeBlock
              language="yaml"
              code={`type: "Distributed Bloom Filter (Redis-backed or custom off-heap)"
capacity: "100 billion URLs"
false_positive_rate: "~1% (expected with 7 hash functions)"
memory_size: "~120–125 GB (10 bits per element x 100B URLs = ~1 trillion bits)"
hash_functions: 7`}
            />
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <CodeBlock
              language="yaml"
              code={`topics:
  page-crawled:
    payload: "(url, content_hash, storage_key, simhash, crawled_at)"
    destination: "Search Engine Index Pipeline (indexer reads raw document from S3/GFS by storage_key)"
  discovered-urls:
    partitions: 1024
    partition_key: "domain"
    payload: "(new URLs extracted from parsed pages)"
    destination: "URL Frontier (Kafka buffers domain-keyed URLs, consumer consults consistent-hash ring to forward to authoritative domain owner)"
  crawl-failures:
    payload: "(HTTP errors, timeouts, connection resets)"
    destination: "Retry and backoff scheduler"`}
            />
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
          <p>
            Operational resilience requires mitigating worker failures, resolver outages, and adversarial crawler traps before they consume cluster resources.
          </p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftRows}
          />
          <section>
            <h3>Spider Traps and Infinite Loops</h3>
            <p>
              Adversarial and poorly designed websites can generate infinite URL loops using dynamic calendars, recursive directory structures, or session-tracking tokens. The crawler enforces five distinct defensive layers to isolate and mitigate traps:
            </p>
            <ul>
              <li><strong>Maximum crawl depth</strong>: Terminate link traversal once a branch reaches depth 15 from its originating seed URL.</li>
              <li><strong>Layered per-domain page caps</strong>: Require a verified sitemap once a domain surpasses 100,000 discovered URLs, trigger an automated operational alert and quarantine throttling at 500,000 URLs, and enforce a hard stop at 1 million pages per crawl cycle.</li>
              <li><strong>URL pattern detection</strong>: Halt expansion when more than 1,000 URLs from a single host match an identical path prefix or template structure.</li>
              <li><strong>Maximum page size</strong>: Discard any document exceeding 10 MB to protect worker memory and avoid decompression bombs.</li>
              <li><strong>Content hash deduplication</strong>: Compare SHA-256 checksums of downloaded content so that identical bodies served under distinct URLs are dropped immediately without link expansion.</li>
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
            <h3>Freshness Scheduler</h3>
            <p>
              Discovery and freshness operations use separate frontiers. The freshness scheduler maintains a per-URL <code>next_crawl_at</code> timestamp derived from PageRank, sitemap <code>changefreq</code> metadata, and observed historical change rates. A dedicated worker pool drains the freshness queue so that it never competes with breadth-first discovery workers for politeness slots on the same domain. When the index pipeline (<Link prefetch={false} href="/system-design/problems/12-search-engine" className="content-internal-link">Search Engine</Link>) signals backpressure, the scheduler pauses low-priority recrawls first while preserving the 15-minute recrawl cadence for high-priority news URLs.
            </p>
          </section>
          <section>
            <h3>Recrawl Strategy</h3>
            <ul>
              <li><strong>News sites</strong>: Recrawled every 15 minutes to capture breaking updates.</li>
              <li><strong>E-commerce product pages</strong>: Recrawled every few hours to track price and inventory fluctuations.</li>
              <li><strong>Reference and documentation sites</strong>: Recrawled every few days.</li>
              <li><strong>Static content pages</strong>: Recrawled on a weekly or monthly cadence.</li>
              <li><strong>Adaptive recrawling algorithm</strong>: Track how often a page changes historically and adjust the recrawl interval dynamically. If content changed since the last fetch, halve the interval down to the minimum threshold. If the content remained unchanged, double the interval up to the maximum threshold.</li>
            </ul>
          </section>
          <section>
            <h3>Distributed Architecture</h3>
            <ul>
              <li><strong>Master-Worker coordination</strong>: A central master node assigns URL batches to worker nodes, which execute fetches and report status back to the coordinator.</li>
              <li><strong>Masterless coordination with consistent hashing</strong>: Each worker node manages an independent subset of domains assigned through <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">Consistent Hashing</Link> on domain names. This design eliminates any single point of failure because workers coordinate asynchronously through Kafka partitions.</li>
            </ul>
          </section>
          <section>
            <h3>Legal and Ethical Considerations</h3>
            <ul>
              <li><strong>robots.txt compliance</strong>: Always fetch and strictly respect robots.txt directives for every visited domain.</li>
              <li><strong>Crawl-delay adherence</strong>: Honor requested delays between successive HTTP requests to avoid degrading host performance.</li>
              <li><strong>noindex directives</strong>: Forward <code>noindex</code> robots metadata to the indexer to ensure excluded pages are never searchable.</li>
              <li><strong>Terms of service</strong>: Respect published terms of service where domains explicitly disallow automated scraping beyond robots.txt.</li>
              <li><strong>Privacy regulations</strong>: Redact and discard personally identifiable information (PII) during extraction to comply with GDPR and privacy mandates.</li>
            </ul>
          </section>
          <section>
            <h3>Sitemap Processing</h3>
            <ul>
              <li>Parse <code>sitemap.xml</code> documents to obtain curated manifests of authoritative site URLs.</li>
              <li>Extract <code>priority</code> and <code>changefreq</code> XML hints to initialize priority queues and recrawl timers.</li>
              <li>Support nested sitemap index hierarchies that point to multiple compressed child sitemap files.</li>
            </ul>
          </section>

          <section>
            <h3>Related Problems</h3>
            <p>
              Crawl output feeds the indexing pipeline in <Link prefetch={false} href="/system-design/problems/12-search-engine" className="content-internal-link">Search Engine</Link>. Politeness and frontier scheduling patterns overlap with <Link prefetch={false} href="/system-design/problems/71-price-comparison-engine" className="content-internal-link">Price Comparison Engine</Link> for tiered crawling and <Link prefetch={false} href="/system-design/problems/14-top-k-rankings" className="content-internal-link">Top-K Rankings</Link> for velocity scoring of priority URLs. You can also explore foundational architecture primitives in <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues Fundamentals</Link>, <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">Consistent Hashing</Link>, <Link prefetch={false} href="/system-design/core-concepts/24-distributed-file-systems-gfs-hdfs" className="content-internal-link">Distributed File Systems (GFS/HDFS)</Link>, and <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">System Design Interview Patterns</Link>.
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
              <li>Start with the URL frontier as the central scheduler that decides what to crawl next while enforcing politeness constraints.</li>
              <li>Explain the two-tier frontier where front priority queues feed per-domain back queues for politeness rate limiting, as this architecture is a primary interview probe.</li>
              <li>Use a Bloom filter for visited-URL deduplication to keep the frontier memory-efficient at billions of URLs.</li>
              <li>Describe worker distribution: master-worker for simplicity or consistent-hashing workers by domain for fault tolerance.</li>
              <li>Cover recrawl scheduling using adaptive intervals calculated from page change frequency rather than a static global timer.</li>
              <li>Emphasize robots.txt and crawl-delay compliance because ignoring politeness gets your crawler blocked and creates an immediate red flag.</li>
              <li>Quantify throughput using <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">Back-of-the-Envelope Estimation</Link> where pages per second multiplied by average page size determines network bandwidth and storage needs.</li>
              <li>Highlight a common pitfall: relying on a naive global BFS queue without per-domain rate limiting, which floods individual hosts and triggers IP bans.</li>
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
            <p>The URL Frontier acts as the central scheduler and is built as a two-tier system: <strong>Front Queues (Priority)</strong> and <strong>Back Queues (Politeness)</strong>. Together they balance finding the most important pages early while respecting domain rate limits.</p>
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
              <li>To avoid crashing web servers (Denial-of-Service), the crawler maintains exactly <strong>one FIFO queue per target domain</strong>.</li>
              <li>Each domain queue tracks performance states:
                <ul>
                  <li><strong>Queue [google.com]:</strong> Tracks the last fetch timestamp and active <code>crawl_delay</code> (such as 2 seconds) so that the next crawl window is calculated dynamically.</li>
                  <li><strong>Queue [wikipedia.org]:</strong> With a longer crawl delay (such as 5 seconds), the next fetch is scheduled 5 seconds after the last successful download.</li>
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
                Checks the local DNS cache for the host IP (such as resolving <code>example.com</code> to <code>93.184.216.34</code>). On a cache miss, queries recursive DNS resolvers and updates the cache with a standard TTL (such as 300 seconds).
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
                Leases a connection from the HTTP client pool for the domain. Transmits an HTTP GET request declaring a distinct User-Agent:
                <br />
                <code>User-Agent: MyCrawler/1.0 (+https://mycrawler.com/about)</code>
                <br />
                Follows HTTP redirects (301, 302, 307) up to 5 levels max. Imposes a 30-second absolute timeout and caps response sizes at 10 MB to prevent crawler bloat.
              </li>
              <li>
                <strong>Step 5: Content Deduplication (1 ms)</strong>
                <br />
                Computes the 64-bit SimHash on the downloaded body. Queries the LSH candidate index using 16-bit sub-bands to retrieve candidate fingerprints sharing at least one band, then calculates the exact bitwise Hamming distance against each candidate. If the Hamming distance is ≤ 3, the page is confirmed as a near-duplicate and skipped. Otherwise, the fingerprint is written to the index and processing continues.
              </li>
              <li>
                <strong>Step 6: Parsing and Link Extraction (5 ms)</strong>
                <br />
                Runs robust HTML parsers to pull structured headers, meta tags, and all child anchor links (<code>&lt;a href="..."&gt;</code>) along with JSON-LD micro-data and language parameters.
              </li>
              <li>
                <strong>Step 7: Distributing Storage & Index Handoff (10 ms)</strong>
                <br />
                Persists the raw HTML, headers, URL, and time metadata into GFS/S3 under a unique key generated by the page content hash:
                <br />
                <code>Write to S3: {'{ url, content, headers, crawled_at, content_hash }'}</code> (Deduplication at storage level using <code>content_hash</code> key).
                <br />
                Once successfully written to object storage, emits a <code>page-crawled</code> event to Kafka containing the URL metadata and the <code>content_hash</code> storage reference, allowing downstream Search Engine indexers to ingest the document asynchronously without blocking the crawler.
              </li>
              <li>
                <strong>Step 8: Discovered URLs Ingestion (1 ms)</strong>
                <br />
                Each extracted child URL is normalized, checked against the global seen-URLs Bloom filter, and added to the frontier with a calculated priority score if it is brand new.
                <br />
                <i>Trap Protection:</i> Increments <code>crawled:{"{domain}"}</code> in Redis. Employs layered thresholds: requires a verified sitemap after 100,000 URLs, triggers an operational alert and quarantine throttling at 500,000 URLs, and halts crawl operations for that domain at 1 million pages to prevent infinite crawler traps.
              </li>
              <li>
                <strong>Step 9: Release & Back Queue Cooling</strong>
                <br />
                Sets <code>last_fetch_time = now()</code> for <code>example.com</code>, locking the back queue from worker dequeues for the duration of the crawl delay.
              </li>
            </ol>
            <p style={{ marginTop: "1rem" }}><strong>Timeline Summary:</strong> The total time per URL is approximately <strong>220 ms</strong> (dominated by network I/O). A single thread achieves roughly 4.5 URLs per second. To scale to 1 billion pages per day, the crawler scales up to <strong>~2,500 active worker processes</strong> deployed across a fleet of <strong>100 worker nodes</strong> (averaging ~25 concurrent fetch processes per node, with each node handling ~115 pages/sec).</p>
          </section>

          <section>
            <h3>Distributed Coordination: Domain-Sharded Architecture</h3>
            <p>In a large-scale system with ~2,500 concurrent fetch workers across 100 nodes, coordinating which worker crawls which domain is critical to prevent politeness rate violations and high locking overheads.</p>

            <h4>The Shared Frontier Concurrency Problem:</h4>
            <ul>
              <li>If multiple workers query a single centralized queue of URLs, they might fetch from the same domain at the exact same moment.</li>
              <li>This issues sudden spike loads to web hosts, violating politeness agreements and generating massive distributed lock contention across workers.</li>
            </ul>

            <h4>The Consistent Hashing Solution:</h4>
            <ul>
              <li>We partition domains deterministically across workers using a <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">Consistent Hashing</Link> ring with virtual nodes:
                <br />
                <code>node = ring.find_successor(hash(domain))</code>
              </li>
              <li>How the ring assigns and distributes domains:
                <ul>
                  <li><strong>Hash Ring Mapping:</strong> A 64-bit cryptographic hash ring places both worker nodes (with 100 to 200 virtual node tokens per physical machine) and target domain names on the same keyspace.</li>
                  <li><strong>Deterministic Ownership:</strong> For any domain, the worker node located first clockwise from the domain's hash coordinates crawl operations for that domain.</li>
                  <li><strong>Smooth Rebalancing:</strong> When a worker node crashes or scales out, only a fraction (1/N = ~1%) of domains migrate to adjacent nodes, avoiding the catastrophic global reshuffling of naive modulo hashing.</li>
                </ul>
              </li>
              <li>Each worker node maintains its own local URL frontier and Back Queues for its assigned subset of domains.</li>
              <li><strong>Zero-Lock Politeness for Normal Domains:</strong> Because each standard domain is owned by a single worker node at any given moment, the node manages politeness using an in-memory local token bucket with zero distributed lock overhead on the hot fetch path.</li>
            </ul>

            <h4>Data Ingestion, Failover, and Hot-Domain Politeness via Kafka:</h4>
            <ul>
              <li><strong>Ingestion Pipeline:</strong> Extracted child URLs are published to the Kafka topic <code>discovered-urls</code>, configured with 1,024 partitions and keyed by domain hash (<code>key = domain</code>). Kafka provides durable, ordered buffering and decouples URL ingestion from crawl execution. Keying by domain guarantees that all URLs for a single domain arrive on the same partition in FIFO order.</li>
              <li><strong>Ingestion Routing and Hash Ring Decoupling:</strong> Worker nodes participate in a unified Kafka consumer group (<code>frontier-ingest</code>). While Kafka's consumer group protocol dynamically balances the 1,024 partitions across consumer nodes (~10 partitions per node) for ingestion I/O, Kafka consumer assignment does not determine domain crawl ownership. Instead, the consumer node reads newly discovered URLs, verifies them against the seen-URLs Bloom filter, and then consults the consistent-hashing ring (<code>ring.find_successor(hash(domain))</code>) to route deduplicated URLs to the authoritative worker node managing that domain's local frontier.</li>
              <li><strong>Local Frontier Management:</strong> The authoritative worker node receives candidate URLs for its assigned domains and enqueues them into its local frontier back queues, enforcing rate limits with zero distributed lock overhead.</li>
              <li><strong>Failover and Rebalancing:</strong> If a worker node crashes, the consistent-hashing ring smoothly shifts ownership of its domains to the next clockwise node in the ring. The new owner node retrieves crawl checkpoints and timestamps from Redis, resuming frontier execution without duplicate fetches or lost state. Separately, the Kafka consumer group detects heartbeat loss within 10 to 30 seconds and automatically rebalances partition ingestion across surviving nodes.</li>
              <li><strong>Hot-Domain Sharding with Shared Host Politeness:</strong> If an exceptionally massive domain (such as <code>wikipedia.org</code>) overloads a single node's queue memory or network bandwidth, the crawler splits the domain across multiple worker nodes by path prefix (e.g. <code>wikipedia.org/wiki/A-M</code> vs <code>wikipedia.org/wiki/N-Z</code>). Crucially, to prevent overloading the target server, all worker nodes crawling that host coordinate against a shared host-level rate-limit budget (persisted in Redis as a token-leasing bucket). Path sharding scales queue throughput while preserving domain-level politeness.</li>
            </ul>

            <h4>Advantages over Centralized Frontier:</h4>
            <ul>
              <li><strong>✓ No Single Point of Failure:</strong> Masterless ring architecture ensures there is no centralized coordinator or master node bottleneck to fail.</li>
              <li><strong>✓ Linear Scalability:</strong> Adding more worker nodes dynamically expands queue memory and domain capacity across the fleet.</li>
              <li><strong>✓ Zero-Lock Politeness for Normal Domains:</strong> Single-owner worker nodes enforce rate limits via local in-memory token buckets without distributed lock contention.</li>
              <li><strong>✗ Hot-Domain Coordination Overhead:</strong> When massive domains are split across nodes by path prefix, workers must coordinate against a shared Redis rate-limit lease pool to protect target hosts.</li>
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
                  <li><strong>✓ Pros:</strong> Discovers crucial landing pages early, traversing from root homepages into major navigation sections.</li>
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
                    <code>Score = α x PageRank(domain) + β x depth_penalty + γ x freshness_need</code>
                  </li>
                  <li><strong>✓ Pros:</strong> Helps prioritize high-value pages for earlier discovery and caching.</li>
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
              <li><code>https://Example.COM/page</code> (normalizes host casing to lowercase)</li>
              <li><code>https://example.com/page/</code> (strips trailing slash)</li>
              <li><code>https://example.com/page?a=1&b=2</code> (sorts query parameters alphabetically)</li>
              <li><code>https://example.com/page?b=2&a=1</code> (normalizes query parameters to canonical ordering)</li>
              <li><code>http://example.com/page</code> (normalizes protocol scheme)</li>
              <li><code>https://example.com/./page/../page</code> (resolves relative path segments)</li>
            </ul>

            <h4>Normalization Hierarchy: Safe Rules vs Configurable Heuristics:</h4>
            <p>The normalization pipeline distinguishes universally semantics-preserving rules from policy-dependent canonicalization heuristics:</p>
            <ul>
              <li>
                <strong>1. Universally Safe Normalizations (Strict Semantics Preservation):</strong>
                <ul>
                  <li><strong>Scheme and Host Lowercasing:</strong> Protocol schemes and DNS hostnames are strictly case-insensitive per RFC 3986 (e.g. <code>HTTP://Example.COM</code> becomes <code>http://example.com</code>).</li>
                  <li><strong>Default Port Removal:</strong> Eliminate standard protocol ports (e.g. <code>:80</code> for HTTP and <code>:443</code> for HTTPS).</li>
                  <li><strong>Fragment Identifier Removal:</strong> Strip URI fragments (<code>#section</code>) because fragments reference client-side DOM anchors and are never transmitted in HTTP requests.</li>
                  <li><strong>Path Segment Resolution:</strong> Resolve dot-segments by resolving and removing inline <code>/.</code> and <code>/..</code> path references.</li>
                  <li><strong>Unreserved Percent-Encoding Decoding:</strong> Decode percent-encoded uppercase hex sequences for unreserved characters (such as converting <code>%41</code> to <code>A</code>).</li>
                </ul>
              </li>
              <li>
                <strong>2. Configurable Canonicalization Heuristics (Policy-Dependent):</strong>
                <ul>
                  <li><strong>Trailing Slash Handling:</strong> Stripping trailing slashes is safe on root hosts (e.g. <code>example.com/</code>), but must be configured per site on path hierarchies where servers differentiate directory indexes from file resources.</li>
                  <li><strong>Query Parameter Sorting:</strong> Reordering query parameters alphabetically helps match identical parameter sets, but is policy-dependent because dynamic applications and APIs may treat parameter order as semantically significant.</li>
                  <li><strong>Tracking Parameter Removal:</strong> Strip recognized marketing and analytics query keys (e.g. <code>utm_source</code>, <code>utm_campaign</code>, <code>fbclid</code>, <code>gclid</code>, <code>ref</code>), but preserve functional parameters required for page rendering.</li>
                  <li><strong>Canonical Tag Adherence:</strong> Extract and honor HTML canonical link tags (<code>&lt;link rel="canonical" href="..."&gt;</code>) when verified by the downstream parser to collapse duplicate parameter variants into a single canonical target.</li>
                </ul>
              </li>
            </ul>
          </section>
        </div>
      ),
    },
  ],
};
