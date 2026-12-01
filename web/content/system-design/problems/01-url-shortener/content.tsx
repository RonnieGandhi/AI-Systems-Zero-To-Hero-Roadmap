import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "New URLs / month", calculation: "Given", value: "100M" },
  { metric: "Redirects / month", calculation: "100:1 read:write", value: "10B" },
  { metric: "Writes / sec", calculation: "100M / (30 x 86400)", value: "~38 writes/s" },
  { metric: "Reads / sec", calculation: "10B / (30 x 86400)", value: "~3,800 reads/s (peak 5x: ~19K)" },
  { metric: "Record size", calculation: "short_code + long_url + metadata", value: "~500 bytes" },
  { metric: "Storage / year", calculation: "100M x 12 x 500B", value: "~600 GB" },
  { metric: "5-year storage", calculation: "", value: "~3 TB" },
  { metric: "Cache size (20% hot)", calculation: "0.2 x daily_reads x 500B = 0.2 x 333M x 500B", value: "~33 GB" },
];

const createUrlExample = `POST /api/v1/urls
Authorization: Bearer <token>
Content-Type: application/json

{
  "long_url": "https://example.com/some/very/long/path?query=param",
  "custom_alias": "my-brand",
  "expires_at": "2031-03-13T00:00:00Z"
}

Response: 201 Created
{
  "short_url": "https://short.ly/xK9b2",
  "long_url": "https://example.com/some/very/long/path?query=param",
  "short_code": "xK9b2",
  "expires_at": "2031-03-13T00:00:00Z",
  "created_at": "2026-03-13T10:00:00Z"
}`;

const redirectExample = `GET /{short_code}

Response: 302 Found
Location: https://example.com/some/very/long/path?query=param`;

const deleteExample = `DELETE /api/v1/urls/{short_code}
Authorization: Bearer <token>

Response: 204 No Content`;

const analyticsExample = `GET /api/v1/urls/{short_code}/analytics?period=7d
Authorization: Bearer <token>

Response: 200 OK
{
  "short_code": "xK9b2",
  "total_clicks": 152437,
  "clicks_by_day": [
    {"date": "2026-03-12", "count": 1234}
  ],
  "top_countries": [
    {"country": "US", "count": 50234}
  ],
  "top_referrers": [
    {"referrer": "twitter.com", "count": 30211}
  ]
}`;

const urlTableSchema = `CREATE TABLE url_mappings (
    short_code  TEXT,          -- Partition key
    long_url    TEXT,
    user_id     UUID,
    created_at  TIMESTAMP,
    expires_at  TIMESTAMP,
    is_custom   BOOLEAN,
    PRIMARY KEY (short_code)
) WITH default_time_to_live = 157680000;  -- 5 years in seconds`;

const userUrlsSchema = `CREATE TABLE user_urls (
    user_id     UUID,
    created_at  TIMESTAMP,
    short_code  TEXT,
    long_url    TEXT,
    PRIMARY KEY (user_id, created_at)
) WITH CLUSTERING ORDER BY (created_at DESC);`;

const clickEventSchema = `CREATE TABLE click_events (
    short_code  TEXT,
    timestamp   TIMESTAMP,
    user_agent  TEXT,
    referer     TEXT,
    country     TEXT,
    device      TEXT,
    PRIMARY KEY (short_code, timestamp)
) WITH CLUSTERING ORDER BY (timestamp DESC);`;

const clickHouseSchema = `CREATE TABLE url_analytics (
    short_code  String,
    event_date  Date,
    hour        UInt8,
    country     LowCardinality(String),
    referrer    String,
    device_type LowCardinality(String),
    click_count UInt64
) ENGINE = SummingMergeTree()
ORDER BY (short_code, event_date, hour, country);`;

const kgsSchema = `CREATE TABLE keys (
    key_value   CHAR(7) PRIMARY KEY,
    status      ENUM('unused', 'assigned', 'used'),
    assigned_to VARCHAR(64),  -- server instance ID
    assigned_at TIMESTAMP
);`;

const kafkaClickEvent = `{
  "event_id": "uuid-v4",
  "short_code": "xK9b2",
  "timestamp": "2026-03-13T10:30:00Z",
  "ip": "203.0.113.42",
  "user_agent": "Mozilla/5.0...",
  "referrer": "https://twitter.com/post/123",
  "country": "US",
  "city": "San Francisco",
  "device_type": "mobile",
  "os": "iOS"
}`;

const commonApiErrors = buildApiErrors([], []);

export const content: ProblemContent = {
  slug: "01-url-shortener",
  quickCard: {
    kind: "hld",
    archetype: "A read-heavy key-to-URL lookup at 100:1 where the real work is collision-free key allocation and a cache-first redirect path.",
    decisions: [
      { choice: "Key Generation Service over hashing", why: "Pre-generated 7-character Base62 keys remove collision checks from the write path." },
      { choice: "302 when you need analytics, 301 for static links", why: "A 301 is cached by browsers and CDNs, which hides repeat clicks from you." },
      { choice: "Redis cache-aside with LRU and a 24-hour TTL plus jitter", why: "It absorbs most redirects before they reach Cassandra." },
      { choice: "Cassandra for the mapping store", why: "Pure key lookups scale horizontally, and INSERT IF NOT EXISTS settles custom alias races." },
      { choice: "Clicks flow through Kafka to Flink and ClickHouse", why: "Analytics never sit on the redirect path." },
    ],
    numbers: [
      { label: "peak redirect reads per second", value: "190,000" },
      { label: "URL creations per second", value: "380" },
      { label: "keys in a 7-character Base62 space", value: "3.5 trillion" },
      { label: "redirect latency target", value: "< 10ms" },
    ],
    failures: [
      { what: "Redis fails over during a viral link", fix: "A per-node L1 cache absorbs traffic while replicas scale and top keys are rewarmed." },
      { what: "The KGS key pool runs dry", fix: "Alert below 1M unused keys, run an emergency batch job, fall back to 8-character codes." },
      { what: "A phishing link goes live", fix: "Tombstone it in Cassandra, purge Redis, then suspend the API key." },
    ],
    followUps: [
      "Two users claim the same custom alias at once. How do you stop both winning?",
      "What breaks first at 10x traffic, and what do you add?",
      "How do you delete a URL and guarantee no stale redirect is served?",
    ],
  },
  stars: 3,
  category: "web-services",
  difficulty: "easy",
  companies: ["Google", "Meta", "Amazon", "Microsoft", "Twitter", "Uber"],
  relatedConcepts: [
    "01-back-of-the-envelope-estimation",
    "04-scaling-0-to-1m-users",
    "12-caching-patterns-and-invalidation",
    "31-system-design-interview-patterns",
  ],
  seniorDepth: {
    slug: "01-url-shortener",
    targetLevel: "senior",
    sheetGuidance: {
      arch25:
        "This is a classic problem where interviewers explore deep architectural trade-offs. Be ready to explain Key Generation Service vs hashing, 301 vs 302 redirect behaviors, multi-layer caching, and concrete capacity calculations.",
      arch50:
        "Cover the end-to-end analytics pipeline, abuse prevention mechanisms, and multi-datacenter failover strategies.",
      arch75:
        "For staff level, discuss URL normalization and deduplication strategies, GDPR deletion propagation, and bandwidth cost models for 10 billion monthly redirects.",
    },
    preamble: {
      prompt:
        "Design a URL shortening service like TinyURL or Bit.ly. Users submit long URLs and receive short links. Short links redirect to the original URL. Support optional custom aliases and basic click analytics.",
      clarifyingQuestions: [
        {
          question: "What is the expected read-to-write ratio?",
          why: "A 100:1 read-to-write ratio is typical, which means we must design a cache-first read path alongside a write-optimized database.",
        },
        {
          question: "Do we need per-click analytics or just redirects?",
          why: "This decides between HTTP 301 and 302 redirects. If real-time analytics are required, we need an asynchronous processing pipeline with Kafka, Flink, and ClickHouse.",
        },
        {
          question: "Should the same long URL always map to the same short URL?",
          why: "This dictates whether we use content-based hashing for global deduplication or a Key Generation Service for collision-free key assignments.",
        },
        {
          question: "Are custom aliases globally unique or scoped per user?",
          why: "This determines how we handle collision detection, such as using lightweight database transactions for global aliases or namespacing aliases per user.",
        },
      ],
      inScope: [
        "Create, redirect, and delete URLs",
        "Custom aliases with uniqueness enforcement",
        "Click analytics aggregation",
        "Capacity estimation and read-path optimization",
      ],
      outOfScope: [
        "Link preview and Open Graph scraping",
        "User authentication system design (assume API keys exist)",
        "Billing and tier management",
      ],
      assumptions: [
        "100M new URLs per month with a 100:1 read-to-write ratio",
        "7-character Base62 short codes",
        "99.99% availability for redirects, while analytics can tolerate eventual consistency",
      ],
    },
    probes: [
      {
        question: "Why choose KGS instead of hashing the long URL?",
        answer:
          "Hashing automatically deduplicates identical URLs, but it introduces collision risks due to the birthday paradox at scale, requiring retry loops. A Key Generation Service pre-generates unique 7-character Base62 keys offline. This allows servers to take keys in O(1) time without runtime collision checks. The trade-off is that KGS cannot deduplicate identical URLs without an additional lookup index. Choose KGS when short code length must remain compact and collisions cannot be tolerated. Choose hashing when deduplicating identical URLs is a top priority.",
        level: "senior",
      },
      {
        question: "How do HTTP 301 and 302 redirects compare, and what happens at the CDN layer?",
        answer:
          "Use HTTP 302 temporary redirects when click tracking is required because every visit reaches the servers. Use HTTP 301 permanent redirects when maximizing redirect speed is the main goal. With 301 redirects, browsers and CDNs cache the Location header, which in a representative high-locality workload can yield an estimated 30% CDN hit ratio but prevents per-click tracking. A hybrid approach uses 302 redirects for tracked campaigns and 301 redirects for high-volume static links. Under illustrative cache-hit assumptions across CDN, local memory, Redis, and Cassandra, the weighted average latency is roughly 1.9 milliseconds.",
        level: "senior",
      },
      {
        question: "How do you handle a viral URL receiving 1 million redirects per second?",
        answer:
          "A viral URL can become a hot key, so the goal is to keep most requests away from the origin and the primary cache node. CDN edge caching should absorb cacheable redirect responses close to users. Behind the CDN, application instances can use an in-process cache such as Caffeine to serve frequently requested URLs without a network hop, while the remaining traffic is distributed across Redis replicas. The exact TTL and local-cache hit rate are workload-dependent. If a value is missing from the cache, request coalescing using a singleflight pattern ensures that many concurrent misses trigger only one origin lookup instead of stampeding Cassandra. Per-key request-rate telemetry can identify emerging hot keys and trigger appropriate measures, such as increasing replica capacity, adjusting cache policy, or explicitly prewarming selected cache layers.",
        level: "staff",
      },
      {
        question: "How do you handle race conditions when two users select the same custom alias simultaneously?",
        answer:
          "To optimize alias checks, a distributed Bloom filter quickly confirms when an alias is definitely absent, allowing the service to skip preliminary database lookups before executing the conditional insert. If the filter indicates the alias might already exist (including false positives), the service may perform an existence lookup or directly attempt the atomic conditional insert using Cassandra Lightweight Transactions with an INSERT IF NOT EXISTS condition on the partition key. One request succeeds while the competing request receives a 409 Conflict error. The conditional database write remains the authoritative uniqueness check, and the Bloom filter is updated upon successful alias creation. For deeper staff discussion, explain that Redis SETNX alone is insufficient because it lacks durable persistence if the Redis node fails before writing to disk.",
        level: "staff",
      },
      {
        question: "What components fail first when traffic scales tenfold?",
        answer:
          "The read path encounters bottlenecks first. At peak loads of 190,000 reads per second, Redis network bandwidth and connection limits saturate before Cassandra storage. To resolve this, introduce an L1 in-memory cache on each application node, enable connection pooling, and scale Redis read replicas. Write traffic remains modest at roughly 380 requests per second, which the pre-fetched KGS key batches handle without database strain.",
        level: "senior",
      },
      {
        question: "How do you delete a URL and ensure no stale redirects are served?",
        answer:
          "First, mark the record as deleted in Cassandra as the source of truth, then invalidate the Redis cache key and emit a cache-invalidation event to the CDN. The redirect service checks for a tombstone flag to return a 404 or 410 Gone status. Historical analytics data is purged asynchronously through a dedicated privacy pipeline. You can allow short CDN cache TTLs (such as 5 minutes) or invoke the CDN purge API when immediate invalidation is necessary.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: MVP with Single Region Monolith",
        description:
          "PostgreSQL stores URL mappings with Redis as a cache-aside layer. Short codes use an MD5 hash converted to Base62. A single monolithic service handles creation and redirection.",
        components: ["Monolith", "PostgreSQL", "Redis", "Hash-based IDs"],
        trigger: "Hash collision retries increase latency, and database write throughput exceeds 500 requests per second.",
      },
      {
        phase: "Phase 2: Scaled Read Path (10K+ RPS)",
        description:
          "Split the architecture into dedicated read and write services. Introduce KGS for key generation, Cassandra for mapping storage, Kafka for click events, and a clustered Redis tier for caching.",
        components: ["Read/Write split", "KGS", "Cassandra", "Kafka + Flink", "Redis Cluster"],
        trigger: "Analytics workloads slow down redirect traffic, requiring a dedicated analytical store.",
      },
      {
        phase: "Phase 3: Global Multi-Region Deployment (100K+ RPS)",
        description:
          "Deploy Cassandra across multiple datacenters with local reads. Use a CDN for permanent redirects, GeoDNS routing, ClickHouse for high-throughput analytics, and established SLOs.",
        components: ["Multi-DC Cassandra", "CDN", "ClickHouse", "GeoDNS", "L1 local cache"],
        trigger: "Single-region latency exceeds 10 milliseconds at the 99th percentile for international users.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Redirect availability",
          target: "99.99%",
          rationale: "Core service target with a maximum of 52 minutes of allowed downtime per month",
        },
        {
          metric: "Redirect p99 latency",
          target: "< 10ms",
          rationale: "Derived from the multi-layer cache latency budget",
        },
        {
          metric: "URL creation success rate",
          target: "99.95%",
          rationale: "Write requests can be safely retried, whereas redirects cannot",
        },
        {
          metric: "Analytics pipeline lag",
          target: "< 5 min",
          rationale: "Asynchronous ingestion pipeline that does not block redirects",
        },
      ],
      incidents: [
        {
          scenario: "Redis cluster failover during viral event",
          detection: "Cache hit ratio drops from 90% to 5%, and Cassandra p99 latency spikes",
          mitigation:
            "The local in-memory L1 cache absorbs traffic for 60 seconds, analytics switch to read-only mode, Cassandra read replicas scale up, and Redis caches are warmed using top keys.",
        },
        {
          scenario: "KGS key pool exhausted",
          detection: "Alert triggers when unused_keys count falls below 1M, accompanied by an increase in 503 responses on URL creation",
          mitigation:
            "Trigger an emergency batch key generation job, extend short codes to 8 characters as a fallback, and apply rate limits on free-tier link creation.",
        },
        {
          scenario: "Malicious URL used in phishing campaign",
          detection: "Abuse report volume increases alongside flags from the Google Safe Browsing API",
          mitigation:
            "Immediately block the redirect by writing a tombstone record in Cassandra and purging Redis, then scan all URLs associated with the offending API key and suspend the account.",
        },
      ],
      costDrivers: [
        "Egress bandwidth for 10 billion monthly redirects at 500 bytes per request reaches roughly 5 petabytes per month, though CDN edge caching cuts origin bandwidth by up to 70%.",
        "Cassandra storage requires approximately 3 terabytes over 5 years when leveraging TTL compaction.",
        "Kafka and Flink infrastructure costs are driven by click event volume rather than URL storage size.",
      ],
      multiRegion:
        "Adopt an active-passive setup initially where the primary datacenter processes writes with quorum consistency and secondary datacenters serve reads with local consistency. Transition to an active-active setup only when write latency to a single datacenter violates SLOs, using lightweight transactions to handle custom alias conflicts.",
    },
  },
  title: "Design a URL Shortener (TinyURL / Bit.ly)",
  order: 1,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Start by clarifying the scope with your interviewer. For a URL shortener, the core flow is shortening and redirecting links. You should also confirm whether custom aliases, expiration times, and click analytics are required.
          </p>
          <ul>
            <li>Given a long URL, generate a unique, short URL (for example, <code>https://short.ly/xK9b2</code>).</li>
            <li>Given a short URL, redirect the user to the original long URL (HTTP 301 or 302).</li>
            <li>Users can optionally provide a custom alias for their short URL.</li>
            <li>Short URLs have a configurable expiration with a default of 5 years.</li>
            <li>Analytics track total clicks, geographic distribution, referrers, and device types.</li>
            <li>Users can delete their own shortened links.</li>
            <li>Duplicate long URLs submitted by the same user return the existing short link.</li>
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
          <p>
            Redirect latency and system availability are the primary evaluation metrics for this problem. The heavy read-to-write ratio justifies aggressive caching and an isolated analytics pipeline.
          </p>
          <ul>
            <li><strong>High Availability</strong> (99.99%): Redirects must always remain accessible.</li>
            <li><strong>Low Latency</strong>: Redirect responses should complete in under 10 milliseconds at the 99th percentile.</li>
            <li><strong>Read-Heavy Workload</strong>: Expected read-to-write ratio is approximately 100:1.</li>
            <li><strong>Scalability</strong>: Support billions of stored URLs and peak traffic above 100,000 reads per second.</li>
            <li><strong>Durability</strong>: Once stored, a URL record must persist reliably until its expiration date.</li>
            <li><strong>Uniqueness</strong>: Two distinct destination URLs must never generate the same short code.</li>
            <li><strong>Consistency Model</strong>: Eventual consistency is acceptable for click analytics, whereas URL creation requires strong consistency.</li>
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
          <p>
            Calculate capacity figures before finalizing your storage architecture. The read-to-write ratio and total URL volume define the cache requirements, while the short-code length determines total namespace capacity.
          </p>
          <CapacityTable rows={capacityRows} />
          <h4>Short Code Length</h4>
          <p>We use Base62 encoding consisting of lowercase letters, uppercase letters, and numbers (a-z, A-Z, 0-9).</p>
          <ul>
            <li>6 characters yield 62<sup>6</sup> ≈ 56.8 billion unique combinations, which is sufficient for initial needs.</li>
            <li>7 characters yield 62<sup>7</sup> ≈ 3.5 trillion unique combinations, providing extensive future headroom.</li>
            <li><strong>Choose 7 characters</strong> to provide extensive long-term capacity without collision pressure.</li>
          </ul>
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
            <p className="text-sm text-muted">
              Interview tip: Ask about HTTP 301 vs 302 redirects early because it changes whether every click reaches your application servers.
            </p>
          </div>
          <p>
            Walk your interviewer through the system by tracing read and write traffic separately. URL creation and redirection have different latency constraints and scaling requirements. On the write path, the URL Write Service retrieves short codes from the Key Generation Service and persists records in Cassandra. On the read path, where most traffic occurs, requests pass from the CDN to Redis, reaching Cassandra only on cache misses. Click events are streamed asynchronously through Kafka, allowing the Analytics API to serve pre-aggregated metrics from ClickHouse without impacting redirect performance.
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
            Walk through each component in the architecture systematically. Start at the edge and follow the read path inward, then examine the write workflow and asynchronous analytics pipeline.
          </p>

          <section>
            <h3>API Gateway</h3>
            <p>
              An API gateway serves as the single entry point to centralize authentication, rate limiting, and request routing before traffic reaches backend services.
            </p>
            <ul>
              <li><strong>Purpose</strong>: Enforces rate limiting per API key using token buckets, validates JWT authentication, terminates SSL connections, and routes requests.</li>
              <li><strong>Routing</strong>: Directs <code>/api/v1/urls</code> to the URL Write Service and <code>/{'\u007b'}short_code{'\u007d'}</code> to the URL Read Service.</li>
              <li><strong>Fault Tolerance</strong>: Deployed as multiple stateless instances behind a Layer 4 load balancer for seamless horizontal scaling.</li>
            </ul>
          </section>

          <section>
            <h3>Key Generation Service (KGS)</h3>
            <p>
              Pre-generating unique keys offline eliminates runtime collision checks on the write path, keeping URL creation fast and predictable. At initial or modest traffic volume, a simpler key-generation strategy such as a database sequence or auto-increment counter may be sufficient. This batched offline KGS design is a deliberate scalability choice when independent allocation, high availability, and future scale justify the operational complexity.
            </p>
            <ul>
              <li><strong>Why KGS</strong>: Pre-generating keys avoids expensive real-time collision checks and database lookups when creating short links.</li>
              <li>
                <strong>How It Works</strong>:
                <ol>
                  <li>An offline process generates all possible 7-character Base62 keys and stores them in a key database containing two tables: <code>unused_keys</code> and <code>used_keys</code>.</li>
                  <li>Each application server requests a batch of keys (for example, 1,000 keys) from KGS.</li>
                  <li>KGS atomically moves the keys from <code>unused_keys</code> to <code>used_keys</code> and assigns them to the requesting server.</li>
                  <li>The application server allocates keys from its local in-memory batch, requiring zero database queries per user request.</li>
                  <li>If an application server crashes, its unused in-memory keys are discarded. This waste is acceptable because the 7-character keyspace contains over 3.5 trillion values.</li>
                </ol>
              </li>
              <li><strong>Coordination</strong>: ZooKeeper or etcd coordinates non-overlapping key ranges across active KGS instances.</li>
              <li><strong>Fault Tolerance</strong>: Multiple KGS replicas run with automated leader election. If a leader fails, a follower takes over with a new key range.</li>
            </ul>
          </section>

          <section>
            <h3>URL Write Service</h3>
            <p>
              The write service manages URL creation, custom alias validation, and database persistence.
            </p>
            <ol>
              <li>Receive the long destination URL and an optional custom alias.</li>
              <li>If a custom alias is requested, check the Bloom filter. If it indicates the alias is definitely absent, proceed directly to an atomic conditional insert (such as Cassandra INSERT IF NOT EXISTS) as the authoritative uniqueness check. If the filter indicates the alias might exist, verify against or attempt the conditional insert, rejecting with a 409 Conflict if already taken. On a successful insert, update the Bloom filter.</li>
              <li>If no custom alias is provided, pop the next short code from the local KGS in-memory batch.</li>
              <li>Write the record containing <code>short_code</code>, <code>long_url</code>, <code>user_id</code>, and <code>expires_at</code> to Cassandra.</li>
              <li>Populate the Redis cache with the newly created mapping.</li>
              <li>Return the generated short URL to the user.</li>
            </ol>
          </section>

          <section>
            <h3>URL Read Service (Redirect Service)</h3>
            <p>
              The redirect service is the performance-critical path of the system, designed to return HTTP redirects within 10 milliseconds.
            </p>
            <ol>
              <li>Receive an incoming <code>GET /{'{'}short_code{'}'}</code> request.</li>
              <li>Check the Redis cache. If the key exists, return the redirect immediately.</li>
              <li>If a cache miss occurs, query Cassandra for the long URL, populate the Redis cache, and return the redirect.</li>
              <li>Asynchronously publish a click event to Kafka for analytics processing.</li>
            </ol>
            <p><strong>HTTP 301 vs 302 Redirects</strong>:</p>
            <ul>
              <li><strong>HTTP 301 (Permanent Redirect)</strong>: The browser caches the redirect URL, reducing server load on repeat visits, but preventing the server from recording individual click analytics.</li>
              <li><strong>HTTP 302 (Temporary Redirect)</strong>: Every click routes through our servers, allowing comprehensive real-time click tracking.</li>
              <li><strong>Recommendation</strong>: Use <strong>302</strong> redirects when analytics are required, and offer 301 redirects as an option for high-volume static links.</li>
            </ul>
          </section>

          <section>
            <h3>Redis Cluster (Cache Layer)</h3>
            <p>
              Because read traffic heavily outweighs writes, an in-memory caching tier absorbs the majority of redirect requests ahead of Cassandra.
            </p>
            <ul>
              <li><strong>Technology Choice</strong>: Redis provides in-memory sub-millisecond lookups and native TTL support for automatic cache expiration.</li>
              <li><strong>Caching Strategy</strong>: Uses the cache-aside pattern with an LRU (Least Recently Used) eviction policy.</li>
              <li><strong>Key Structure</strong>: <code>key=url:{'{'}short_code{'}'}</code>, <code>value=long_url</code>, with a 24-hour TTL and random jitter.</li>
              <li><strong>Capacity</strong>: Approximately 33 GB of cache holds 20% of daily hot URLs comfortably on a small cluster.</li>
              <li><strong>High Availability</strong>: Redis Cluster runs with 6 nodes (3 primaries and 3 replicas) with automated failover promotion.</li>
            </ul>
          </section>

          <section>
            <h3>Cassandra (URL Store)</h3>
            <p>
              Cassandra acts as the primary distributed database for persistent URL mappings, offering horizontal scalability and low-latency point lookups.
            </p>
            <ul>
              <li><strong>Why Cassandra</strong>:
                <ul>
                  <li>Single-key lookups using <code>short_code</code> as the partition key execute in O(1) time.</li>
                  <li>High write throughput powered by an LSM-tree storage engine.</li>
                  <li>Built-in row-level TTL automatically purges expired URLs during background compaction.</li>
                  <li>Native multi-datacenter replication without requiring third-party tooling.</li>
                  <li>No complex joins or multi-table transactions are necessary.</li>
                </ul>
              </li>
              <li><strong>Replication Strategy</strong>: Replication factor of 3, with QUORUM consistency for writes and ONE for reads to deliver low read latency and high durability.</li>
              <li><strong>Compaction</strong>: Employs Leveled Compaction Strategy (LCS) to optimize for read-heavy workloads.</li>
            </ul>
          </section>

          <section>
            <h3>Kafka (Click Event Stream)</h3>
            <p>
              Streaming click events through Kafka decouples tracking analytics from the user redirect path, protecting latency and absorbing traffic spikes.
            </p>
            <ul>
              <li><strong>Purpose</strong>: Decouples click event ingestion from downstream stream processing and absorbs sudden traffic bursts.</li>
              <li><strong>Partitioning</strong>: The <code>click-events</code> topic is partitioned by <code>short_code</code>, ensuring that all events for a given URL land in the same partition for ordered processing.</li>
              <li><strong>Replication</strong>: Replication factor of 3 with a minimum of 2 in-sync replicas to prevent data loss.</li>
              <li><strong>Retention</strong>: Configured for 7-day retention to allow downstream stream processors sufficient time for recovery.</li>
            </ul>
          </section>

          <section>
            <h3>Analytics API Service</h3>
            <p>
              The Analytics API operates independently of the redirect path to handle analytical queries under a separate service level agreement.
            </p>
            <ul>
              <li><strong>Isolation</strong>: Separating analytics from redirects ensures analytical dashboard queries do not degrade redirect response times.</li>
              <li><strong>Query Path</strong>: Serves <code>GET /api/v1/urls/{'{'}short_code{'}'}/analytics</code> by querying pre-aggregated rollups in ClickHouse instead of scanning raw event logs.</li>
              <li><strong>Data Flow</strong>: The URL Read Service sends raw click events to Kafka, Apache Flink computes windowed aggregates into ClickHouse, and this service reads the aggregated views.</li>
            </ul>
          </section>

          <section>
            <h3>Apache Flink (Stream Processing)</h3>
            <p>
              Apache Flink aggregates raw click events in near real time across time windows, geographies, and device categories before storing them in ClickHouse.
            </p>
            <ul>
              <li><strong>Processing Model</strong>: Computes sliding and tumbling window aggregations (such as clicks per minute, hour, and day) directly from the Kafka stream.</li>
              <li><strong>Aggregation Dimensions</strong>: Groups events by short code, time window, geographic region, and device type before writing batches to ClickHouse.</li>
              <li><strong>Fault Tolerance</strong>: Leverages distributed checkpointing to provide consistent state recovery, and when paired with replayable Kafka sources and idempotent ClickHouse sinks, supports end-to-end exactly-once processing semantics for windowed aggregates.</li>
            </ul>
          </section>

          <section>
            <h3>ClickHouse (Analytics Store)</h3>
            <p>
              ClickHouse is a columnar database optimized for fast analytical aggregations over large datasets, powering user dashboards and metrics reports.
            </p>
            <ul>
              <li><strong>Why ClickHouse</strong>: Columnar storage and vectorized execution make it fast for aggregate queries such as sums, counts, and group-by filters over billions of rows.</li>
              <li><strong>Use Cases</strong>: Powers queries such as top URLs by clicks today, breakdown by country, and referrer trends.</li>
            </ul>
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
            Define clear REST endpoints for URL creation, redirection, deletion, and analytics retrieval before detailing the underlying data models.
          </p>
          <section>
            <h3>Create Short URL</h3>
            <CodeBlock language="http" code={createUrlExample} />
          </section>
          <section>
            <h3>Redirect</h3>
            <CodeBlock language="http" code={redirectExample} />
          </section>
          <section>
            <h3>Delete URL</h3>
            <CodeBlock language="http" code={deleteExample} />
          </section>
          <section>
            <h3>Get Analytics</h3>
            <CodeBlock language="http" code={analyticsExample} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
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
            Address critical failure scenarios to demonstrate how the system maintains high availability during infrastructure outages and traffic surges.
          </p>
          <h3>General Resilience Techniques</h3>
          <ContentTable
            headers={["Technique", "Application"]}
            rows={[
              { technique: "Replication", application: "Cassandra with RF=3, Kafka with RF=3, and Redis Cluster with 3 primaries and 3 replicas" },
              { technique: "Health Checks", application: "Load balancers continuously monitor service instance health and deregister unhealthy nodes" },
              { technique: "Circuit Breakers", application: "Applied between services (such as Write Service to KGS) to prevent cascading failures" },
              { technique: "Retry with Backoff", application: "Exponential backoff with jitter applied to transient database and network timeouts" },
              { technique: "Idempotency", application: "Submitting the same long URL and user token returns the existing short link without creating duplicates" },
              { technique: "Graceful Degradation", application: "If the analytics pipeline becomes unavailable, user redirects continue operating without interruption" },
            ]}
          />

          <h3>Problem-Specific Scenarios</h3>

          <section>
            <h4>1. KGS Failure and Key Pool Depletion</h4>
            <ul>
              <li>Deploy multiple KGS instances with pre-assigned, non-overlapping key ranges.</li>
              <li>Each application server pre-fetches a batch of 1,000 keys, allowing it to continue serving writes during brief KGS outages.</li>
              <li>If an application server crashes, its in-memory keys are discarded safely because the keyspace is vast.</li>
              <li>Automated alerts trigger when the unused key pool drops below 10% capacity.</li>
            </ul>
          </section>

          <section>
            <h4>2. Cache Stampede (Thundering Herd)</h4>
            <ul>
              <li>When a hot URL cache entry expires, thousands of concurrent requests can overwhelm the database.</li>
              <li><strong>Solution</strong>: Apply <strong>request coalescing</strong> using the singleflight pattern so only a single thread queries Cassandra while concurrent requests wait for the result.</li>
              <li>Add random jitter to cache TTL values (such as 24 hours ± 2 hours) to avoid synchronized cache expirations across keys.</li>
            </ul>
          </section>

          <section>
            <h4>3. Viral URL Traffic Spikes</h4>
            <ul>
              <li>A viral link can generate millions of redirects per second and overload a single Redis instance.</li>
              <li><strong>Solution</strong>: Add an in-process L1 cache (such as Caffeine or Guava) with a 60-second TTL on each application server, and replicate the hot key across Redis read replicas.</li>
            </ul>
          </section>

          <section>
            <h4>4. Custom Alias Concurrency Conflicts</h4>
            <ul>
              <li>Two users might simultaneously attempt to register the exact same custom alias.</li>
              <li><strong>Solution</strong>: Use Cassandra Lightweight Transactions (LWT) with <code>INSERT IF NOT EXISTS</code> on the custom alias partition key so that exactly one write succeeds and the second returns a 409 Conflict.</li>
            </ul>
          </section>

          <section>
            <h4>5. Datacenter Outages</h4>
            <ul>
              <li>Cassandra multi-datacenter replication ensures read requests can be served from surviving regions.</li>
              <li>GeoDNS automatically routes traffic away from the degraded datacenter to healthy regions.</li>
            </ul>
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
            The data model reflects key access patterns: constant-time lookups by short code for redirects, indexed queries by user ID for dashboards, and columnar rollups for click analytics.
          </p>

          <section>
            <h3>Cassandra: URL Table</h3>
            <p>Primary store for URL mappings. Partition key is <code>short_code</code> for O(1) lookups. Built-in TTL auto-deletes expired rows.</p>
            <CodeBlock language="sql" code={urlTableSchema} />
          </section>

          <section>
            <h3>Cassandra: User URLs Table</h3>
            <p>Enables listing all URLs created by a user for dashboard views, clustered by creation time in descending order.</p>
            <CodeBlock language="sql" code={userUrlsSchema} />
          </section>

          <section>
            <h3>Cassandra: Click Events Table</h3>
            <p>
              Note: In the recommended production architecture, raw click events stream through Kafka and Apache Flink directly into ClickHouse for analytics queries. The schema below represents a direct Cassandra storage alternative.
            </p>
            <CodeBlock language="sql" code={clickEventSchema} />
          </section>

          <section>
            <h3>Redis Cache Structure</h3>
            <CodeBlock language="text" code={`Key:    url:xK9b2
Value:  "https://example.com/some/very/long/path?query=param"
TTL:    86400 (24 hours)`} />
          </section>

          <section>
            <h3>Kafka Topic: <code>click-events</code></h3>
            <CodeBlock language="json" code={kafkaClickEvent} />
          </section>

          <section>
            <h3>ClickHouse: Analytics Table</h3>
            <p>Columnar analytical table for aggregated click metrics, using <code>SummingMergeTree</code> for efficient count rollups.</p>
            <CodeBlock language="sql" code={clickHouseSchema} />
          </section>

          <section>
            <h3>Key Generation Service: Key Store (PostgreSQL)</h3>
            <p>Tracks pre-generated short code keys, their assignment status, and server allocations.</p>
            <CodeBlock language="sql" code={kgsSchema} />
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
          <p>
            These additional production considerations demonstrate operational maturity and practical system awareness.
          </p>

          <section>
            <h3>URL Normalization</h3>
            <p>Normalizing destination URLs before persistence avoids allocating multiple short keys to identical target addresses:</p>
            <ul>
              <li>Lowercase the scheme and hostname (for example, convert <code>HTTP://Example.COM</code> to <code>http://example.com</code>).</li>
              <li>Remove default protocol ports (<code>:80</code> for HTTP and <code>:443</code> for HTTPS).</li>
              <li>Sort query parameters alphabetically.</li>
              <li>Remove trailing slashes where appropriate.</li>
              <li>Decode unnecessary percent-encoded characters.</li>
            </ul>
          </section>

          <section>
            <h3>Abuse Prevention</h3>
            <ul>
              <li><strong>Rate Limiting</strong>: Implement token bucket rate limiting per API key (such as 100 URL creations per hour on the free tier).</li>
              <li><strong>Malicious URL Filtering</strong>: Integrate with the Google Safe Browsing API to detect and block malicious or phishing URLs.</li>
              <li><strong>CAPTCHA Verification</strong>: Require CAPTCHA challenges for anonymous or unauthenticated URL creation.</li>
              <li><strong>Spam Detection</strong>: Validate destination domains against known spam and threat intelligence databases.</li>
            </ul>
          </section>

          <section>
            <h3>Bloom Filter for Duplicate Detection</h3>
            <ul>
              <li>Use a distributed Bloom filter to optimize custom alias creation by quickly identifying definitely absent aliases before touching the database.</li>
              <li>Because a Bloom filter has no false negatives, a negative result guarantees the alias is currently absent from the filter, allowing the system to skip preliminary existence queries and proceed directly to the conditional insert.</li>
              <li>A positive result indicates the alias might already exist due to potential false positives, prompting the system to verify against or conditionally write to the authoritative store.</li>
              <li>The authoritative datastore (such as Cassandra with Lightweight Transactions) always enforces the final uniqueness decision. On successful creation, the new alias is added to the Bloom filter.</li>
              <li>With an illustrative 1% false-positive rate, approximately 1% of truly absent aliases may be reported as possibly present and take the slower check path, while 99% of absent aliases correctly test negative and avoid preliminary database existence reads. A filter size of ~1 GB comfortably supports 1 billion entries at this false-positive rate.</li>
            </ul>
          </section>

          <section>
            <h3>Monitoring and Alerting</h3>
            <ul>
              <li><strong>Redirect Latency</strong>: Track p50, p95, and p99 latency metrics against the 10-millisecond target.</li>
              <li><strong>Cache Hit Ratio</strong>: Alert when the cache hit ratio falls below 80%.</li>
              <li><strong>KGS Key Pool Health</strong>: Monitor remaining unused keys and alert when capacity drops below threshold levels.</li>
              <li><strong>Kafka Consumer Lag</strong>: Track consumer lag on the <code>click-events</code> topic to ensure the analytics pipeline remains healthy.</li>
              <li><strong>Error Rates</strong>: Monitor 4xx and 5xx response codes across all API endpoints.</li>
            </ul>
          </section>

          <section>
            <h3>GDPR and Data Privacy</h3>
            <ul>
              <li>Allow users to permanently delete shortened links along with all associated analytics data.</li>
              <li>Anonymize IP addresses in analytics storage after 30 days.</li>
              <li>Provide data export capabilities for user records and analytics history.</li>
            </ul>
          </section>

          <section>
            <h3>Related Problems and Concepts</h3>
            <p>
              Short-link key generation and read-heavy caching strategies share patterns with <Link prefetch={false} href="/system-design/problems/26-pastebin" className="content-internal-link">Pastebin</Link>, which uses a similar database and object storage split at lower scale. Rate limiting on the URL creation endpoint applies concepts covered in <Link prefetch={false} href="/system-design/problems/02-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link>. You can also review foundational caching strategies in <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link> and back-of-the-envelope estimation guidelines in <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">Back-of-the-Envelope Estimation</Link>.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-Minute Interview Strategy</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Focus on the core read-path caching and key generation decisions unless the interviewer explicitly requests multi-datacenter depth.</p>
                <ul className="minute-cut-list">
                  <li>Functional and Non-Functional Requirements (3 min)</li>
                  <li>Capacity Calculations (5 min)</li>
                  <li>Read Path and Multi-Layer Cache Architecture (8 min)</li>
                  <li>Key Generation Service vs Hashing (5 min)</li>
                  <li>Asynchronous Analytics Pipeline (4 min)</li>
                </ul>
              </li>
              <li>Highlight the 100:1 read-to-write ratio early. Redirect performance is the core bottleneck, so design the read path before detailing URL creation.</li>
              <li>Discuss HTTP 301 vs 302 redirect trade-offs upfront, noting that 302 preserves click analytics while 301 reduces server traffic via browser and CDN caching.</li>
              <li>Compare KGS against URL hashing. Hashing offers automatic deduplication but requires collision retry handling, whereas KGS pre-allocates keys so write operations avoid runtime collision overhead.</li>
              <li>Detail the four caching layers (CDN, local memory, Redis cluster, and Cassandra) and connect the 1.9-millisecond average latency back to the 10-millisecond p99 SLO.</li>
              <li>Explain how a Bloom filter pre-check quickly identifies definitely absent custom aliases so the system can skip preliminary existence reads before Cassandra executes an authoritative conditional insert.</li>
              <li>Stream click analytics through Kafka to ensure background processing does not block the user redirect response.</li>
              <li>Use capacity calculations for 7-character Base62 encoding (approximately 3.5 trillion keys) to demonstrate that the design scales for decades.</li>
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
          <p>
            Interviewers evaluate how you navigate architectural forks and justify trade-offs. The sections below analyze the primary design decisions for this system.
          </p>

          <section>
            <h3>Key Generation Strategy: KGS vs Hashing</h3>
            <p>
              Selecting the method for producing short codes impacts collision handling, write latency, and storage deduplication.
            </p>
            <ContentTable
              headers={["Approach", "Implementation", "Pros", "Cons"]}
              rows={[
                {
                  approach: "MD5 or SHA-256 Hash with Base62",
                  how: "Hash the destination URL and take the first 7 characters",
                  pros: "Deterministic and provides automatic global deduplication of identical URLs",
                  cons: "Collision risks from the birthday paradox require runtime collision detection and retry loops",
                },
                {
                  approach: "Centralized Counter",
                  how: "Increment a centralized database counter and Base62 encode the value",
                  pros: "Simple to implement and produces unique sequential values",
                  cons: "Single point of failure, predictable URL sequences, and a single-writer bottleneck at scale",
                },
                {
                  approach: "Key Generation Service (KGS) ⭐",
                  how: "Pre-generate keys offline in batches and dispense to application servers",
                  pros: "Zero runtime collisions, non-sequential codes, O(1) allocation time, and no single point of failure with multiple instances",
                  cons: "Unused in-memory keys are lost if a server restarts, and requires dedicated KGS infrastructure",
                },
                {
                  approach: "UUID with Base62",
                  how: "Generate a UUID v4 and encode to Base62",
                  pros: "Decentralized and simple generation",
                  cons: "128-bit UUID produces 22 Base62 characters, which is too long for a short URL",
                },
                {
                  approach: "Snowflake ID with Base62",
                  how: "Generate a 64-bit time-ordered unique ID and Base62 encode",
                  pros: "Unique, decentralized, and sortable by time",
                  cons: "64-bit ID requires 11 Base62 characters and exposes the creation timestamp",
                },
              ]}
            />
            <p>
              <strong>Why KGS is chosen for high-scale URL shorteners</strong>: The primary requirement is a compact 7-character short URL. KGS delivers exactly 7 characters with zero collision checks at runtime. At initial or modest scale, a simpler approach such as a database auto-increment counter or single-node key sequence may be sufficient. The distributed KGS architecture with offline pre-generation and leader election is a deliberate scalability choice that provides collision-free, non-sequential allocation and high write availability as traffic scales.
            </p>
            <p>
              <strong>When to choose hashing instead</strong>: Choose hashing when global content deduplication is a mandatory requirement where every submission of the exact same long URL must map to the same short code without maintaining a secondary lookup index.
            </p>
          </section>

          <section>
            <h3>Database Selection: Cassandra vs Alternatives</h3>
            <p>
              The database tier must support high write throughput, massive dataset growth, and low-latency key-value lookups.
            </p>
            <ContentTable
              headers={["Database", "Strengths for This Use Case", "Weaknesses"]}
              rows={[
                {
                  db: "Cassandra ⭐",
                  strengths: "Masterless architecture with no single point of failure, linear horizontal scaling, tunable consistency, built-in row TTL for automatic expiration, and native multi-datacenter replication",
                  weaknesses: "Does not support ACID transactions or multi-table joins, and requires operational expertise",
                },
                {
                  db: "DynamoDB",
                  strengths: "Fully managed by AWS, automatic scaling, single-digit millisecond latency, and built-in TTL support",
                  weaknesses: "Vendor lock-in, higher cost profile at extreme traffic volumes, and throughput provisioning limits",
                },
                {
                  db: "MySQL",
                  strengths: "Familiar ecosystem, strong ACID guarantees, and mature tooling",
                  weaknesses: "Single-writer primary creates write bottlenecks at scale, sharding requires manual maintenance, and lacks built-in TTL support",
                },
                {
                  db: "PostgreSQL",
                  strengths: "Rich feature set, robust JSON support, and strong relational integrity",
                  weaknesses: "Shares the same horizontal scaling constraints as MySQL for massive write-heavy key-value workloads",
                },
              ]}
            />
            <p><strong>Deciding Factors</strong>:</p>
            <ol>
              <li>The primary access pattern is pure key-value point lookup: no multi-table joins or relational constraints are required.</li>
              <li>Cassandra uses an LSM-tree storage engine that handles write bursts with consistent low latency.</li>
              <li>Cassandra provides native row-level TTL, automatically purging expired records during background compaction without application cleanup jobs.</li>
              <li>Native multi-datacenter replication allows read requests to be served locally from the nearest region.</li>
              <li>DynamoDB is a viable alternative if the infrastructure is AWS-native and managed operations are preferred, though Cassandra remains cost-effective at multi-billion record scale.</li>
            </ol>
          </section>

          <section>
            <h3>HTTP Redirect Status Codes: 301 vs 302</h3>
            <p>
              The choice of HTTP status code determines how browsers and intermediate caches handle redirects.
            </p>
            <ContentTable
              headers={["Status Code", "Behavior", "Pros", "Cons"]}
              rows={[
                {
                  code: "301 (Permanent Redirect)",
                  behavior: "Browsers and CDNs cache the target URL indefinitely or according to cache headers",
                  pros: "Minimizes server load and provides the fastest redirect on repeat visits",
                  cons: "Prevents per-click tracking on cached visits, and changing destination URLs requires cache invalidation",
                },
                {
                  code: "302 (Temporary Redirect) ⭐",
                  behavior: "Browsers do not cache the redirect and query the shortener on every click",
                  pros: "Enables accurate real-time click tracking, geolocation capture, and dynamic destination updates",
                  cons: "Incurs a network hop to the redirect service on every user click",
                },
                {
                  code: "307 (Temporary Redirect, Preserves Method)",
                  behavior: "Similar to 302, but specifies that the HTTP request method remains unchanged according to RFC specifications",
                  pros: "Preserves POST or PUT methods across redirects",
                  cons: "Only relevant for non-GET requests, which are rarely used in public URL shortening",
                },
              ]}
            />
            <p>
              <strong>Recommendation</strong>: Default to <strong>HTTP 302</strong> redirects because analytics tracking and link flexibility are critical for most URL shortening platforms. Provide 301 redirects as an option for enterprise high-volume marketing campaigns where redirect speed takes precedence.
            </p>
          </section>

          <section>
            <h3>Read Path Optimization and Latency Budget</h3>
            <p>
              At peak loads exceeding 19,000 reads per second, multi-layer caching ensures the system meets its sub-10-millisecond latency target.
            </p>
            <ul>
              <li><strong>Layer 1: CDN Edge (CloudFront or Fastly)</strong>: For this illustrative design, assume that for 301 redirects the CDN caches the Location header at edge locations close to users, achieving roughly a 30% hit ratio with ~5ms response times.</li>
              <li><strong>Layer 2: In-Process Application Cache (Caffeine)</strong>: Each application server caches the top 10,000 most active URLs in memory with a 60-second TTL, absorbing an assumed 20% to 30% of remaining requests with ~0.01ms access times.</li>
              <li><strong>Layer 3: Distributed Redis Cluster</strong>: Caches active URLs with a 24-hour TTL and jitter, handling roughly 90% of requests that reach the backend with ~0.5ms network latency.</li>
              <li><strong>Layer 4: Cassandra Primary Storage</strong>: Serves cold URLs that miss the cache layers (approximately 5% of total traffic) with ~2ms to 5ms disk reads under LOCAL_ONE consistency.</li>
            </ul>
            <ContentTable
              headers={["Layer", "Technology", "Hit Ratio", "Latency", "TTL"]}
              rows={[
                { layer: "L1", tech: "CDN Edge (CloudFront or Fastly)", ratio: "~30%", latency: "~5ms", ttl: "CDN cache headers" },
                { layer: "L2", tech: "In-Process Cache (Caffeine)", ratio: "~20-30%", latency: "~0.01ms", ttl: "60 seconds" },
                { layer: "L3", tech: "Redis Cluster", ratio: "~90% of remaining", latency: "~0.5ms", ttl: "24 hours with jitter" },
                { layer: "L4", tech: "Cassandra", ratio: "~5% (cold URLs)", latency: "~2-5ms", ttl: "5 years (persistent)" },
              ]}
            />
            <p>
              <strong>Effective Latency Calculation</strong>: Under these illustrative cache-hit and component latency assumptions: 0.30 x 5ms + 0.25 x 0.01ms + 0.40 x 0.5ms + 0.05 x 3ms = <strong>~1.85 milliseconds weighted average latency</strong>, comfortably within the 10-millisecond p99 latency target.
            </p>
          </section>

          <section>
            <h3>Encoding Schemes: Base62 vs Base58 and Base64</h3>
            <p>
              The character set chosen for short codes affects URL readability, length, and transmission safety.
            </p>
            <ContentTable
              headers={["Encoding", "Character Set", "URL Safe", "Character Ambiguity"]}
              rows={[
                { encoding: "Base62", chars: "a-z, A-Z, 0-9", safe: "Yes", ambiguous: "Similar glyphs such as 0/O and 1/l can cause confusion if manually transcribed" },
                { encoding: "Base58", chars: "Base62 minus 0, O, l, and I", safe: "Yes", ambiguous: "Eliminates visually ambiguous characters, ideal for manual entry" },
                { encoding: "Base64", chars: "Base62 plus + and /", safe: "No (requires percent-encoding for URLs)", ambiguous: "Contains non-alphanumeric characters that need escaping" },
              ]}
            />
            <p>
              <strong>Recommendation</strong>: Use <strong>Base62</strong> for standard web shorteners where links are clicked digitally, as it maximizes combinations per character. Use <strong>Base58</strong> if short codes are printed or frequently entered by hand.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
