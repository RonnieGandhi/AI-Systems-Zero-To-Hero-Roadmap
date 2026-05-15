import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Pages to crawl", value: "15B (entire web, roughly)" },
  { metric: "Target crawl rate", value: "1B pages/day" },
  { metric: "Pages / sec", value: "~11,500" },
  { metric: "Avg page size", value: "100 KB" },
  { metric: "Download / day", value: "1B \u00d7 100 KB = 100 TB" },
  { metric: "Download bandwidth", value: "~10 Gbps" },
  { metric: "URL frontier size", value: "10B URLs \u00d7 100 bytes = 1 TB" },
  { metric: "Content storage / month", value: "3 PB" },
  { metric: "Crawl workers", value: "~1000 machines (each handles ~12 pages/sec)" },
];

const ftRows = [
  { concern: "Worker crash", solution: "URL remains in frontier (not removed until crawl confirmed). Reassigned to another worker" },
  { concern: "DNS failure", solution: "Retry with exponential backoff; fallback to secondary DNS" },
  { concern: "HTTP timeout", solution: "Retry up to 3 times with backoff; then mark URL as failed and deprioritize" },
  { concern: "Content store failure", solution: "S3 with 11 nines durability + cross-region replication" },
  { concern: "Frontier data loss", solution: "Checkpoint frontier to disk periodically; rebuild from content store's crawled URLs" },
  { concern: "Bloom filter loss", solution: "Rebuild from frontier + content store URLs (takes hours but possible)" },
];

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
      icon: "\u2726",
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
      icon: "\u25C8",
      content: (
        <ul>
          <li><strong>High Throughput</strong>: Crawl 1 billion pages per day</li>
          <li><strong>Politeness</strong>: Don't overload any single web server (rate limit per domain)</li>
          <li><strong>Robustness</strong>: Handle spider traps, infinite loops, malformed HTML, server errors</li>
          <li><strong>Scalability</strong>: Horizontally scalable — add machines to crawl faster</li>
          <li><strong>Freshness</strong>: Re-crawl pages based on change frequency</li>
          <li><strong>Extensible</strong>: Easy to add new modules (content extraction, language detection, etc.)</li>
          <li><strong>Fault Tolerant</strong>: A single node failure should not lose crawl progress</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "\u229E",
      content: (
        <ContentTable
          headers={["Metric", "Value"]}
          rows={capacityRows}
        />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "\u2B21",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "\u21CC",
      content: (
        <div className="stack-md">
          <section>
            <h3>URL Frontier — The Most Complex Component</h3>
            <p>The URL frontier is NOT a simple queue. It has two sub-systems:</p>
            <p><strong>1. Priority Queue (Front Queue)</strong>: Determines WHICH URLs to crawl first. Priority based on PageRank, change frequency, domain authority, and freshness requirement. Implementation: Multiple priority queues (P0, P1, P2, ..., PN).</p>
            <p><strong>2. Politeness Queue (Back Queue)</strong>: Ensures we don't overwhelm any single domain. One FIFO queue per domain. A rate limiter enforces max 1 request per domain per second (or per Crawl-delay in robots.txt).</p>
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
              <li><strong>Exact dedup</strong>: MD5/SHA-256 hash of page content {'\u2192'} check against seen hashes</li>
              <li><strong>Near-dedup</strong>: SimHash or MinHash algorithm. Two pages are near-duplicates if Hamming distance of their SimHashes {'\u2264'} 3</li>
              <li><strong>Storage</strong>: Bloom filter for exact hashes, SimHash table for near-dupes</li>
            </ul>
          </section>
          <section>
            <h3>URL Deduplication (Seen URLs)</h3>
            <ul>
              <li><strong>Solution</strong>: Bloom filter with 100 billion entries (~10 GB for 1% false positive rate)</li>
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
        </div>
      ),
    },
    {
      type: "api-design",
      title: "APIs",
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
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "\u25EB",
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
            <h3>Bloom Filter — Seen URLs</h3>
            <CodeBlock language="text" code={"Type:       Distributed Bloom Filter (Redis-backed or custom)\nCapacity:   100 billion URLs\nFPR:        1%\nSize:       ~120 GB (10 bits per element \u00d7 100B)\nHash functions: 7"} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "\u26E8",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftRows}
          />
          <section>
            <h3>Spider Traps and Infinite Loops</h3>
            <ul>
              <li><strong>Defenses</strong>: Max URL depth (stop after depth 15), Max URLs per domain (cap at 1M per cycle), URL pattern detection (if {'>'} 1000 URLs match same pattern stop following), Maximum page size (skip {'>'} 10 MB), Content hash dedup (if same content at different URLs {'\u2192'} stop following)</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "\u25CE",
      content: (
        <div className="stack-md">
          <section>
            <h3>Recrawl Strategy</h3>
            <ul>
              <li>News sites: Every 15 minutes</li>
              <li>E-commerce (prices): Every few hours</li>
              <li>Wikipedia/docs: Every few days</li>
              <li>Static pages: Weekly or monthly</li>
              <li><strong>Adaptive recrawl</strong>: Track how often a page changes {'\u2192'} adjust recrawl interval dynamically. If page changed: halve interval (capped at MIN). If unchanged: double interval (capped at MAX).</li>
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
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "\u21C6",
      content: (
        <div className="stack-md">
          <section>
            <h3>URL Frontier: Priority + Politeness Architecture</h3>
            <p>The URL Frontier is a two-tier system: Front Queues (Priority with P1-P4 queues and weighted random selection) and Back Queues (Politeness with one queue PER DOMAIN ensuring per-domain rate limiting). Workers select domains whose next_fetch_time {'\u2264'} now(). Front queues ensure important pages are crawled first; back queues ensure we don't hammer any single domain.</p>
          </section>
          <section>
            <h3>Crawl Execution Flow — One URL End-to-End</h3>
            <p>Total time per URL: ~220 ms (dominated by network fetch). Throughput per worker: ~4.5 URLs/sec. 1000 workers = ~4,500 URLs/sec = ~390M pages/day. Target of 1B pages/day needs ~2,500 workers.</p>
          </section>
          <section>
            <h3>Distributed Coordination: Domain-Sharded Architecture</h3>
            <p>Shard domains across workers using consistent hashing: domain_shard = hash(domain) % num_workers. Each worker maintains its OWN back queues for its assigned domains {'\u2192'} no coordination needed for politeness, no distributed locks. Kafka topic discovered-urls partitioned by domain hash routes new URLs to the correct worker.</p>
          </section>
          <section>
            <h3>BFS vs DFS vs Priority-Based Crawling</h3>
            <p>Practical approach: hybrid — start with BFS from seeds (discover site structure), switch to priority-based after initial crawl (focus on important pages), use DFS within a domain (follow sitemap structure).</p>
          </section>
          <section>
            <h3>URL Normalization: Why It Matters</h3>
            <p>The same page accessible via many URLs: different schemes, trailing slashes, query param order, case differences. Normalization rules applied before Bloom filter check prevent wasted bandwidth from crawling the same page multiple times.</p>
          </section>
        </div>
      ),
    },
  ],
};
