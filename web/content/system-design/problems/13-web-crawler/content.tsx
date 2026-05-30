import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";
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
  { metric: "Avg page size", calculation: "Given (typical workload assumption)", value: "100 KB" },
  { metric: "Download / day", calculation: "1B × 100 KB", value: "100 TB" },
  { metric: "Download bandwidth", calculation: "Given", value: "~10 Gbps" },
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



const kafkaEventDesign = `Topic: web_crawler-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "web_crawler-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: web_crawler-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Web Crawler (Googlebot): async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrorsForProblem("13-web-crawler");
export const content: ProblemContent = {
  slug: "13-web-crawler",
  category: "data-analytics",
  difficulty: "hard",
  stars: 4,
  title: "Design a Web Crawler (Googlebot)",
  order: 13,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>High Throughput</strong>: Crawl 1 billion pages per day</li>
          <li><strong>Politeness</strong>: Don't overload any single web server (rate limit per domain)</li>
          <li><strong>Robustness</strong>: Handle spider traps, infinite loops, malformed HTML, server errors</li>
          <li><strong>Scalability</strong>: Horizontally scalable: add machines to crawl faster</li>
          <li><strong>Freshness</strong>: Re-crawl pages based on change frequency</li>
          <li><strong>Extensible</strong>: Easy to add new modules (content extraction, language detection, etc.)</li>
          <li><strong>Fault Tolerant</strong>: A single node failure should not lose crawl progress</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <CapacityTable rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>URL Frontier: The Most Complex Component</h3>
            <p>The URL frontier is NOT a simple queue. It has two sub-systems:</p>
            <p><strong>1. Priority Queue (Front Queue)</strong>: Determines WHICH URLs to crawl first. Priority based on PageRank, change frequency, domain authority, and freshness requirement. Implementation: Multiple priority queues (P0, P1, P2, ..., PN).</p>
            <p><strong>2. Politeness Queue (Back Queue)</strong>: Ensures we don't overwhelm any single domain. One FIFO queue per domain. A rate limiter enforces max 1 request per domain per second (or per Crawl-delay in robots.txt).</p>
            <AsciiDiagram diagram={frontierQueuesAscii} />
          </section>
          <section>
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
            <h3>Content Deduplication</h3>
            <p><strong>Problem</strong>: Many pages have identical or near-identical content (mirrors, syndication, plagiarism).</p>
            <ul>
              <li><strong>Exact dedup</strong>: MD5/SHA-256 hash of page content → check against seen hashes</li>
              <li><strong>Near-dedup</strong>: SimHash or MinHash algorithm. Two pages are near-duplicates if Hamming distance of their SimHashes ≤ 3</li>
              <li><strong>Storage</strong>: Bloom filter for exact hashes, SimHash table for near-dupes</li>
            </ul>
          </section>
          <section>
            <h3>URL Deduplication (Seen URLs)</h3>
            <ul>
              <li><strong>Solution</strong>: Bloom filter with 100 billion entries (~120 GB for 1% false positive rate)</li>
              <li>Before adding a URL to the frontier, check the Bloom filter</li>
              <li>URL normalization: lowercase scheme/host, remove fragment, remove default ports, sort query parameters, resolve relative paths, remove tracking parameters</li>
            </ul>
          </section>
          <section>
            <h3>DNS Resolver</h3>
            <ul>
              <li>DNS lookups are slow (50-200ms) and become a bottleneck at scale</li>
              <li><strong>Solution</strong>: Local DNS cache + custom DNS resolver</li>
              <li>Pre-resolve DNS for URLs in the frontier (batch DNS lookups)</li>
              <li>Cache DNS results with TTL</li>
            </ul>
          </section>
          <section>
            <h3>Parser / Link Extractor</h3>
            <ul>
              <li>Parse HTML using robust parser (handles malformed HTML)</li>
              <li>Extract: links, text content, metadata, base tag</li>
              <li>Handle JavaScript-rendered pages via headless browser (expensive) or only crawl server-rendered HTML</li>
            </ul>
          </section>
          <section>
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
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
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
            <h3>Interview Walkthrough</h3>
            <ul>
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
