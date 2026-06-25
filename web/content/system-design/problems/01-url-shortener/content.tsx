import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "New URLs / month", calculation: "Given", value: "100M" },
  { metric: "Redirects / month", calculation: "100:1 read:write", value: "10B" },
  { metric: "Writes / sec", calculation: "100M / (30 × 86400)", value: "~38 writes/s" },
  { metric: "Reads / sec", calculation: "10B / (30 × 86400)", value: "~3,800 reads/s (peak 5×: ~19K)" },
  { metric: "Record size", calculation: "short_code + long_url + metadata", value: "~500 bytes" },
  { metric: "Storage / year", calculation: "100M × 12 × 500B", value: "~600 GB" },
  { metric: "5-year storage", calculation: "", value: "~3 TB" },
  { metric: "Cache size (20% hot)", calculation: "0.2 × daily_reads × 500B = 0.2 × 333M × 500B", value: "~33 GB" },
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
      stars: 3,
  category: "web-services",
  difficulty: "easy",
  companies: ["Google","Meta","Amazon","Microsoft","Twitter","Uber"],
  relatedConcepts: ["01-back-of-the-envelope-estimation","04-scaling-0-to-1m-users","12-caching-patterns-and-invalidation","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "01-url-shortener",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "The 'simple' problem where interviewers go deepest. Nail KGS vs hashing, 301 vs 302, read-path caching layers, and capacity math with numbers.",
    "arch50": "Add analytics pipeline depth, abuse prevention, and multi-DC failover narrative.",
    "arch75": "Staff: discuss URL normalization dedup strategy, GDPR delete propagation, and cost of 10B redirects/month."
  },
  "preamble": {
    "prompt": "Design a URL shortening service like TinyURL or Bit.ly. Users submit long URLs and receive short links. Short links redirect to the original URL. Support optional custom aliases and basic click analytics.",
    "clarifyingQuestions": [
      {
        "question": "What's the read:write ratio?",
        "why": "100:1 is standard — drives cache-first read path vs write-optimized store."
      },
      {
        "question": "Do we need per-click analytics or just redirects?",
        "why": "302 vs 301 decision. Analytics requires async pipeline (Kafka → Flink → ClickHouse)."
      },
      {
        "question": "Should the same long URL always map to the same short URL?",
        "why": "Content-addressable hashing vs KGS — fundamentally different design."
      },
      {
        "question": "Custom aliases — global uniqueness or per-user?",
        "why": "Affects collision handling (LWT vs per-user namespace prefix)."
      }
    ],
    "inScope": [
      "Create, redirect, delete URLs",
      "Custom aliases with uniqueness guarantee",
      "Click analytics (aggregate)",
      "Capacity estimation and read-path optimization"
    ],
    "outOfScope": [
      "Link preview / unfurling (Open Graph scraping)",
      "User authentication system design (assume API keys exist)",
      "Billing / tier management"
    ],
    "assumptions": [
      "100M new URLs/month, 100:1 read:write ratio",
      "7-character Base58 short codes",
      "99.99% availability for redirects (analytics can lag)"
    ]
  },
  "probes": [
    {
      "question": "Why KGS instead of hashing the long URL?",
      "answer": "Hashing gives content-addressable dedup for free but has collision risk (birthday paradox at scale) and retry loops on collision. KGS pre-generates unique 7-char keys offline — zero runtime collision checks, O(1) pop from batch. Trade-off: can't dedup identical URLs without a separate lookup table. Choose KGS when short code length is fixed and collisions are unacceptable; choose hashing when dedup is a primary requirement.",
      "level": "senior"
    },
    {
      "question": "301 or 302 — and what happens at the CDN layer?",
      "answer": "302 if analytics matter (every click hits us). 301 if pure redirect (browser caches → we lose analytics but 30% CDN hit ratio possible). Hybrid: 302 for tracked links, 301 for enterprise tier. CDN caches Location header for 301 — invalidation is painful if target URL changes. State effective latency: 0.3×5ms CDN + 0.25×0.01ms L1 + 0.4×0.5ms Redis + 0.05×3ms Cassandra ≈ 1.9ms avg.",
      "level": "senior"
    },
    {
      "question": "How do you handle a viral URL getting 1M redirects/sec?",
      "answer": "Hot key problem on Redis. Mitigations: (1) local in-process cache (Caffeine) with 60s TTL — absorbs 80% without network hop; (2) replicate hot key across Redis shards using client-side read replicas; (3) request coalescing (singleflight) on cache miss to prevent stampede; (4) for 301-enabled URLs, CDN edge caching. Monitor per-key QPS and auto-promote to L1+L2 replication when threshold exceeded.",
      "level": "staff"
    },
    {
      "question": "Custom alias race — two users pick 'sale2026' simultaneously?",
      "answer": "Cassandra LWT: INSERT IF NOT EXISTS on alias partition key. One succeeds, other gets 409 Conflict. Bloom filter pre-check rejects 99% of non-existent aliases without DB hit. For staff depth: discuss why Redis SETNX alone isn't enough (no durability guarantee before redirect goes live).",
      "level": "staff"
    },
    {
      "question": "What breaks first at 10× traffic?",
      "answer": "Read path, not writes. At 190K reads/sec peak, Redis network bandwidth and connection count become the bottleneck before Cassandra. Mitigation: L1 local cache + connection pooling + read replicas. Writes stay at ~380/sec — KGS batch prefetch handles this easily.",
      "level": "senior"
    },
    {
      "question": "How do you delete a URL and guarantee no stale redirects?",
      "answer": "Delete from Cassandra (source of truth) → invalidate Redis key → publish cache-bust event to CDN. Redirect service checks tombstone flag. Analytics deletion is async via GDPR pipeline. Accept eventual consistency on CDN (TTL max 5 min) or use CDN purge API for immediate effect.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — MVP (monolith, single region)",
      "description": "PostgreSQL for URL mappings + Redis cache-aside. MD5 hash → Base62 for short codes. Single service handles create + redirect.",
      "components": [
        "Monolith",
        "PostgreSQL",
        "Redis",
        "Hash-based IDs"
      ],
      "trigger": "Hash collision retries add latency; DB write QPS exceeds 500/sec"
    },
    {
      "phase": "Phase 2 — Scale reads (10K+ RPS)",
      "description": "Split read/write services. Introduce KGS for key generation. Cassandra for URL store. Kafka for click events. Redis cluster for cache.",
      "components": [
        "Read/Write split",
        "KGS",
        "Cassandra",
        "Kafka + Flink",
        "Redis Cluster"
      ],
      "trigger": "Analytics queries slow down redirects; need dedicated OLAP"
    },
    {
      "phase": "Phase 3 — Global (multi-DC, 100K+ RPS)",
      "description": "Multi-DC Cassandra with LOCAL_ONE reads. CDN for 301 redirects. GeoDNS routing. ClickHouse for analytics. Formal SLO/error budgets.",
      "components": [
        "Multi-DC Cassandra",
        "CDN",
        "ClickHouse",
        "GeoDNS",
        "L1 local cache"
      ],
      "trigger": "Single-region latency > 10ms p99 for international users"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Redirect availability",
        "target": "99.99%",
        "rationale": "Core product — 52 min downtime/month max"
      },
      {
        "metric": "Redirect p99 latency",
        "target": "< 10ms",
        "rationale": "Tied to 4-layer cache math"
      },
      {
        "metric": "URL creation success rate",
        "target": "99.95%",
        "rationale": "Writes can retry; redirects cannot"
      },
      {
        "metric": "Analytics pipeline lag",
        "target": "< 5 min",
        "rationale": "Async path — doesn't block redirects"
      }
    ],
    "incidents": [
      {
        "scenario": "Redis cluster failover during viral event",
        "detection": "Cache hit ratio drops from 90% to 5%, Cassandra p99 latency spikes",
        "mitigation": "L1 local cache absorbs traffic for 60s; enable read-only mode on analytics; scale Cassandra read replicas; pre-warm Redis from top-10K keys list"
      },
      {
        "scenario": "KGS key pool exhausted",
        "detection": "Alert: unused_keys count < 1M; create URL 503 rate increases",
        "mitigation": "Emergency batch key generation job; extend short code to 8 chars as fallback; rate-limit free tier creation"
      },
      {
        "scenario": "Malicious URL used in phishing campaign",
        "detection": "Abuse report spike + Safe Browsing API flag",
        "mitigation": "Immediate redirect block (tombstone in Cassandra + Redis purge); async scan all URLs from same API key; auto-suspend key"
      }
    ],
    "costDrivers": [
      "Redirect egress at 10B/month × 500 bytes = ~5 PB/month bandwidth (CDN reduces origin by 70%)",
      "Cassandra storage: ~3 TB at 5 years with TTL compaction",
      "Kafka + Flink for analytics: dominated by click event volume, not URL storage"
    ],
    "multiRegion": "Active-passive first: primary DC handles writes (QUORUM), secondary serves reads (LOCAL_ONE). Move to active-active only if write latency to single DC exceeds SLO — accept LWT conflict handling for custom aliases."
  }
} as any,
  title: "Design a URL Shortener (TinyURL / Bit.ly)",
  order: 1,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li>Given a long URL, generate a unique, short URL (e.g., <code>https://short.ly/xK9b2</code>)</li>
          <li>Given a short URL, redirect the user to the original long URL (HTTP 301/302)</li>
          <li>Users can optionally provide a custom alias for their short URL</li>
          <li>Short URLs have a configurable expiration (default: 5 years)</li>
          <li>Analytics: track total clicks, geographic data, referrer, device info</li>
          <li>Users can delete their own short URLs</li>
          <li>Duplicate long URLs by the same user return the existing short URL</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>High Availability</strong> (99.99%): Redirects must always work</li>
          <li><strong>Low Latency</strong>: Redirect in &lt; 10 ms p99</li>
          <li><strong>Read-Heavy</strong>: Read:Write ratio ≈ 100:1</li>
          <li><strong>Scalability</strong>: Billions of stored URLs, 100K+ reads/sec</li>
          <li><strong>Durability</strong>: Once created, a URL must never be lost before its expiry</li>
          <li><strong>Uniqueness</strong>: No two different long URLs should get the same short code (collision-free)</li>
          <li><strong>Eventual Consistency</strong> acceptable for analytics; strong consistency for URL creation</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <CapacityTable rows={capacityRows} />
          <h4>Short Code Length</h4>
          <p>Base62 encoding (a-z, A-Z, 0-9).</p>
          <ul>
            <li>6 chars → 62<sup>6</sup> ≈ 56.8 billion (sufficient)</li>
            <li>7 chars → 62<sup>7</sup> ≈ 3.5 trillion (future-proof)</li>
            <li><strong>Choose 7 characters</strong> for safety margin.</li>
          </ul>
        </>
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
            <h3>API Gateway</h3>
            <ul>
              <li><strong>Why</strong>: Centralized entry for rate limiting (token bucket per API key), JWT auth, SSL termination, request routing</li>
              <li><strong>How</strong>: NGINX / Kong / AWS API Gateway. Routes <code>/api/v1/urls</code> to write service, <code>/{'\u007b'}short_code{'\u007d'}</code> to read service</li>
              <li><strong>Fault Tolerance</strong>: Multiple instances behind an L4 load balancer; stateless, so horizontally scalable</li>
            </ul>
          </section>

          <section>
            <h3>Key Generation Service (KGS)</h3>
            <ul>
              <li><strong>Why</strong>: Pre-generating keys avoids real-time collision checks, which are expensive at scale</li>
              <li><strong>How it works</strong>:
                <ol>
                  <li>Offline process generates all possible 7-char Base62 keys and stores them in a key-DB (two tables: <code>unused_keys</code> and <code>used_keys</code>)</li>
                  <li>Each app server requests a <strong>batch</strong> (e.g., 1,000 keys) from KGS</li>
                  <li>KGS atomically moves keys from <code>unused</code> → <code>used</code> and hands them to the requesting server</li>
                  <li>App server serves keys from its in-memory batch (no DB hit per request)</li>
                  <li>When a server dies, its unused in-memory keys are &ldquo;lost&rdquo;: acceptable since we have trillions of keys</li>
                </ol>
              </li>
              <li><strong>Coordination</strong>: ZooKeeper or etcd assigns non-overlapping ranges to KGS instances</li>
              <li><strong>Fault Tolerance</strong>: Multiple KGS replicas with leader election; if leader fails, follower takes over with a fresh range</li>
            </ul>
          </section>

          <section>
            <h3>URL Write Service</h3>
            <ol>
              <li>Receive long URL + optional custom alias</li>
              <li>If custom alias → check uniqueness via Bloom filter (fast negative) then DB conditional write</li>
              <li>If no alias → pop a key from the local KGS batch</li>
              <li>Write <code>{'{short_code → long_url, user_id, expiry}'}</code> to Cassandra</li>
              <li>Populate Redis cache</li>
              <li>Return short URL</li>
            </ol>
          </section>

          <section>
            <h3>URL Read Service (Redirect Service)</h3>
            <ol>
              <li>Receive GET <code>/{'{'}short_code{'}'}</code></li>
              <li>Check Redis cache → if hit, redirect immediately</li>
              <li>If cache miss → query Cassandra → populate cache → redirect</li>
              <li>Async: publish click event to Kafka</li>
            </ol>
            <p><strong>301 vs 302</strong>:</p>
            <ul>
              <li><strong>301</strong> (Permanent Redirect): Browser caches it → fewer hits to our servers, but we lose per-click analytics</li>
              <li><strong>302</strong> (Temporary Redirect): Every click hits our servers → accurate analytics</li>
              <li><strong>Recommendation</strong>: Use <strong>302</strong> if analytics are important; 301 for pure shortening</li>
            </ul>
          </section>

          <section>
            <h3>Redis Cluster (Cache Layer)</h3>
            <ul>
              <li><strong>Why Redis</strong>: In-memory, sub-millisecond latency, supports TTL natively</li>
              <li><strong>Strategy</strong>: Cache-aside pattern (read-through). LRU eviction policy</li>
              <li><strong>Data</strong>: <code>key=url:{'{'}short_code{'}'}</code>, <code>value=long_url</code>, <code>TTL=24h</code></li>
              <li><strong>Size</strong>: ~33 GB fits in a single large Redis instance or a small cluster</li>
              <li><strong>Fault Tolerance</strong>: Redis Cluster mode (6 nodes = 3 masters + 3 replicas). On master failure, replica auto-promotes</li>
            </ul>
          </section>

          <section>
            <h3>Cassandra (URL Store)</h3>
            <ul>
              <li><strong>Why Cassandra</strong>:
                <ul>
                  <li>Single-key lookups (partition key = short_code) → O(1) with Cassandra</li>
                  <li>Massive write throughput (LSM-tree based)</li>
                  <li>Built-in TTL support → expired URLs auto-deleted by compaction</li>
                  <li>Multi-datacenter replication out of the box</li>
                  <li>No complex joins or transactions needed</li>
                </ul>
              </li>
              <li><strong>Replication</strong>: RF=3, consistency level QUORUM for writes, ONE for reads (fast reads, durable writes)</li>
              <li><strong>Compaction</strong>: Leveled Compaction Strategy for read-heavy workload</li>
            </ul>
          </section>

          <section>
            <h3>Kafka (Click Event Stream)</h3>
            <ul>
              <li><strong>Why Kafka</strong>: Decouple click ingestion from analytics processing; buffer against traffic spikes</li>
              <li><strong>Topic</strong>: <code>click-events</code>, partitioned by <code>short_code</code> (ensures all clicks for a URL go to same partition for ordered processing)</li>
              <li><strong>Replication</strong>: RF=3, <code>min.insync.replicas=2</code></li>
              <li><strong>Retention</strong>: 7 days (enough time for Flink to process)</li>
            </ul>
          </section>

          <section>
            <h3>Apache Flink (Stream Processing)</h3>
            <ul>
              <li><strong>Why Flink</strong>: Real-time windowed aggregations (clicks per minute, per hour, per day)</li>
              <li><strong>Processing</strong>: Consumes from Kafka, aggregates by short_code + time window + geo + device, writes to ClickHouse</li>
              <li><strong>Checkpointing</strong>: Exactly-once semantics via Flink&apos;s checkpoint mechanism</li>
            </ul>
          </section>

          <section>
            <h3>ClickHouse (Analytics Store)</h3>
            <ul>
              <li><strong>Why ClickHouse</strong>: Columnar database optimized for OLAP queries (sum, count, group by) on billions of rows</li>
              <li><strong>Queries</strong>: &ldquo;Top 10 URLs by clicks today&rdquo;, &ldquo;clicks by country for URL X&rdquo;</li>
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
          <h3>General Techniques</h3>
          <ContentTable
            headers={["Technique", "Application"]}
            rows={[
              { technique: "Replication", application: "Cassandra RF=3, Kafka RF=3, Redis Cluster 3M+3R" },
              { technique: "Health Checks", application: "LB actively health-checks all service instances" },
              { technique: "Circuit Breaker", application: "Hystrix/Resilience4j between services (e.g., Write Service → KGS)" },
              { technique: "Retry with Backoff", application: "On transient failures (DB timeout, network blip)" },
              { technique: "Idempotency", application: "Same long URL + user → returns existing short URL (no duplicates)" },
              { technique: "Graceful Degradation", application: "If analytics pipeline is down, redirects still work" },
            ]}
          />

          <h3>Problem-Specific Scenarios</h3>

          <section>
            <h4>1. KGS Failure / Key Exhaustion</h4>
            <ul>
              <li>Multiple KGS instances with pre-assigned non-overlapping key ranges</li>
              <li>Each app server pre-fetches a batch of 1,000 keys → can survive KGS downtime for thousands of requests</li>
              <li>If a server crashes, its unused keys are lost: acceptable (trillions of total keys)</li>
              <li>Monitor key pool size; alert when &lt; 10% remaining</li>
            </ul>
          </section>

          <section>
            <h4>2. Cache Stampede (Thundering Herd)</h4>
            <ul>
              <li>When a hot URL&apos;s cache expires, thousands of requests simultaneously hit DB</li>
              <li><strong>Solution</strong>: Use <strong>request coalescing</strong> (singleflight pattern). Only one thread fetches from DB; others wait for the result</li>
              <li>Also: set cache TTL with jitter (e.g., 24h ± 2h) to avoid synchronized expiration</li>
            </ul>
          </section>

          <section>
            <h4>3. Hot URL (Celebrity Problem)</h4>
            <ul>
              <li>A viral URL gets millions of redirects per second</li>
              <li><strong>Solution</strong>: Replicate the hot key across multiple Redis shards (read replicas). Use local in-process cache (Caffeine/Guava) with 60s TTL as L1 cache</li>
            </ul>
          </section>

          <section>
            <h4>4. Custom Alias Race Condition</h4>
            <ul>
              <li>Two users simultaneously request the same custom alias</li>
              <li><strong>Solution</strong>: Cassandra Lightweight Transaction (LWT): <code>INSERT IF NOT EXISTS</code>. Exactly one succeeds; the other gets an error</li>
            </ul>
          </section>

          <section>
            <h4>5. Datacenter Failure</h4>
            <ul>
              <li>Cassandra multi-DC replication ensures reads can be served from surviving DC</li>
              <li>GeoDNS automatically routes traffic away from the failed DC</li>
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
          <section>
            <h3>Cassandra: URL Table</h3>
            <p>Primary store for URL mappings. Partition key is <code>short_code</code> for O(1) lookups. Built-in TTL auto-deletes expired rows.</p>
            <CodeBlock language="sql" code={urlTableSchema} />
          </section>
          <section>
            <h3>Cassandra: User URLs Table</h3>
            <p>Enables listing all URLs created by a user (dashboard view). Clustered by creation time descending.</p>
            <CodeBlock language="sql" code={userUrlsSchema} />
          </section>
          <section>
            <h3>Cassandra: Click Events Table</h3>
            <p>Stores raw click events for per-URL analytics queries.</p>
            <CodeBlock language="sql" code={clickEventSchema} />
          </section>
          <section>
            <h3>Redis Cache</h3>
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
            <p>Columnar OLAP store for aggregated analytics queries. Uses <code>SummingMergeTree</code> for pre-aggregated counts.</p>
            <CodeBlock language="sql" code={clickHouseSchema} />
          </section>
          <section>
            <h3>KGS: Key Store (PostgreSQL)</h3>
            <p>Tracks pre-generated short code keys and their assignment status.</p>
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
          <section>
            <h3>URL Normalization</h3>
            <p>Before storing, normalize the long URL to avoid duplicates:</p>
            <ul>
              <li>Lowercase the scheme and host (<code>HTTP://Example.COM</code> → <code>http://example.com</code>)</li>
              <li>Remove default ports (<code>:80</code> for HTTP, <code>:443</code> for HTTPS)</li>
              <li>Sort query parameters alphabetically</li>
              <li>Remove trailing slashes</li>
              <li>Decode unnecessary percent-encoding</li>
            </ul>
          </section>

          <section>
            <h3>Abuse Prevention</h3>
            <ul>
              <li><strong>Rate limiting</strong>: Token bucket per API key (100 URLs/hour for free tier)</li>
              <li><strong>URL Blacklist</strong>: Integrate with Google Safe Browsing API to reject malicious URLs</li>
              <li><strong>CAPTCHA</strong>: For anonymous URL creation</li>
              <li><strong>Spam detection</strong>: Check if long URL domain is in known spam/phishing databases</li>
            </ul>
          </section>

          <section>
            <h3>Bloom Filter for Duplicate Detection</h3>
            <ul>
              <li>Before checking DB for custom alias uniqueness, check a distributed Bloom filter</li>
              <li>False positive rate ~1% means 99% of non-existent aliases are rejected without DB hit</li>
              <li>Bloom filter size: ~1 GB for 1 billion entries with 1% FPR</li>
            </ul>
          </section>

          <section>
            <h3>Monitoring &amp; Alerting</h3>
            <ul>
              <li><strong>Redirect latency</strong> (p50, p95, p99)</li>
              <li><strong>Cache hit ratio</strong> (target &gt; 80%)</li>
              <li><strong>KGS key pool remaining</strong></li>
              <li><strong>Kafka consumer lag</strong> (analytics pipeline health)</li>
              <li><strong>Error rates</strong> (4xx, 5xx by endpoint)</li>
            </ul>
          </section>

          <section>
            <h3>GDPR / Privacy</h3>
            <ul>
              <li>Allow users to delete URLs and all associated analytics data</li>
              <li>Anonymize IP addresses in analytics after 30 days</li>
              <li>Provide data export functionality</li>
            </ul>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Open with the read/write split: redirects dominate traffic (100:1 read-heavy), so optimize the redirect path first using Interview Patterns for traffic shaping.</li>
              <li>Clarify redirect semantics early — 301 (permanent, cacheable) vs 302 (temporary, analytics-friendly) — interviewers watch for this distinction.</li>
              <li>Anchor the ID-generation debate on KGS vs hashing: explain collision handling for hashes and why a pre-generated key pool avoids write-time contention.</li>
              <li>Layer Caching Patterns on hot short codes (CDN edge + Redis) and state your cache hit ratio target before diving into DB schema.</li>
              <li>Mention Bloom filter for custom-alias uniqueness checks to show you avoid a DB round-trip on every create request.</li>
              <li>Offload click analytics asynchronously via a message queue — never block the redirect path for logging.</li>
              <li>Run Back-of-the-Envelope Estimation on 7-char Base62 capacity (~3.5 trillion keys) to prove the encoding scheme scales.</li>
              <li>Common pitfall: skipping URL normalization, which creates duplicate entries for the same long URL and wastes key space.</li>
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
            <h3>Why KGS Over Hashing? (The Key Decision)</h3>
            <ContentTable
              headers={["Approach", "How", "Pros", "Cons"]}
              rows={[
                {
                  approach: "MD5/SHA256 hash → Base62",
                  how: "Hash the long URL, take first 7 chars",
                  pros: "Simple, deterministic, dedup-friendly",
                  cons: "Collisions (birthday paradox). Must handle collision retry loop",
                },
                {
                  approach: "Counter-based (auto-increment)",
                  how: "Central DB counter → Base62 encode",
                  pros: "Guaranteed unique, simple",
                  cons: "Single point of failure; sequential → predictable URLs; single-writer bottleneck",
                },
                {
                  approach: "KGS (pre-generated keys) ⭐",
                  how: "Offline batch generate keys; app servers fetch batches",
                  pros: "Zero collision risk; no runtime computation; non-sequential; no SPOF if multiple KGS; finite key pool (but 3.5T is effectively infinite)",
                  cons: "Wasted keys on server crash; requires KGS infrastructure",
                },
                {
                  approach: "UUID → Base62",
                  how: "Generate UUID v4, encode",
                  pros: "Simple, decentralized",
                  cons: "128-bit UUID → 22 Base62 chars (too long for a short URL)",
                },
                {
                  approach: "Snowflake ID → Base62",
                  how: "Time-ordered ID",
                  pros: "Unique, sortable",
                  cons: "64-bit → 11 Base62 chars (still longish); exposes creation time",
                },
              ]}
            />
            <p><strong>Why KGS wins for URL shortener specifically</strong>: The primary goal is a <em>short</em> URL (7 chars). KGS gives you exactly 7 chars with zero collision overhead. The key waste on crash is negligible (losing 1000 out of 3.5T keys is nothing). The offline generation amortizes all uniqueness-checking cost to batch time.</p>
            <p><strong>When would you choose hashing instead?</strong> If you need content-addressable dedup: i.e., same long URL always maps to the same short URL globally. Hash-based approach gives this for free. KGS does not (you&apos;d need a separate dedup lookup table).</p>
          </section>

          <section>
            <h3>Why Cassandra Over MySQL/PostgreSQL/DynamoDB?</h3>
            <ContentTable
              headers={["DB", "Strengths for This Use Case", "Weaknesses"]}
              rows={[
                {
                  db: "Cassandra ⭐",
                  strengths: "Masterless (no SPOF), linear horizontal scaling, tunable consistency, built-in TTL for auto-expiry, multi-DC replication out of the box",
                  weaknesses: "No transactions, no joins (not needed here), operational complexity",
                },
                {
                  db: "DynamoDB",
                  strengths: "Managed, auto-scaling, single-digit ms latency, built-in TTL",
                  weaknesses: "Vendor lock-in (AWS), cost at very high scale, throughput provisioning complexity",
                },
                {
                  db: "MySQL",
                  strengths: "Familiar, ACID, strong consistency",
                  weaknesses: "Single-writer primary → write bottleneck at scale, manual sharding required, no built-in TTL",
                },
                {
                  db: "PostgreSQL",
                  strengths: "Same as MySQL + better JSON support",
                  weaknesses: "Same scaling limitations as MySQL",
                },
              ]}
            />
            <p><strong>The deciding factors</strong>:</p>
            <ol>
              <li>Access pattern is pure key-value lookup: no joins, no range queries, no transactions needed</li>
              <li>Write volume (~38 writes/s avg but burst to 1000+): Cassandra&apos;s LSM-tree write path handles bursts gracefully</li>
              <li>TTL auto-expiry: Cassandra&apos;s built-in TTL deletes expired rows during compaction: zero application-level cleanup</li>
              <li>Multi-DC: Cassandra&apos;s multi-datacenter replication is native and well-proven. MySQL multi-DC requires tools like Vitess/ProxySQL and is operationally complex</li>
              <li>When to choose DynamoDB: If you&apos;re AWS-native and want zero operational overhead. Cost-effective up to ~1B records; beyond that, Cassandra can be cheaper</li>
            </ol>
          </section>

          <section>
            <h3>301 vs 302: The Subtle but Important Choice</h3>
            <ContentTable
              headers={["Status Code", "Behavior", "Pros", "Cons"]}
              rows={[
                {
                  code: "301 (Permanent)",
                  behavior: "Browser caches the redirect",
                  pros: "Faster for repeat users; less server load",
                  cons: "No per-click analytics; can&apos;t change target URL later; hard to invalidate CDN cache",
                },
                {
                  code: "302 (Temporary) ⭐",
                  behavior: "Browser does NOT cache",
                  pros: "Full per-click analytics; can change target URL anytime; full control",
                  cons: "Higher server load; extra hop every time",
                },
                {
                  code: "307 (Temporary, preserves method)",
                  behavior: "Like 302, but POST stays POST",
                  pros: "Preserves HTTP method",
                  cons: "Only matters for non-GET requests (rare for URL shorteners)",
                },
              ]}
            />
            <p><strong>Recommendation</strong>: Default to <strong>302</strong> (analytics are valuable). Offer 301 as an opt-in for high-volume, no-analytics use cases. This is what Bit.ly does.</p>
          </section>

          <section>
            <h3>Read Path Optimization: The Real Bottleneck</h3>
            <p>At 19K reads/sec peak, the read path is the bottleneck. Here&apos;s how each layer helps:</p>
            <ul>
              <li><strong>Layer 1: CDN (CloudFront/Fastly)</strong>: For 301 redirects, the CDN caches the Location header. Cache key: short URL path. Hit ratio: ~30% (many URLs are one-time use). Latency: ~5ms (edge).</li>
              <li><strong>Layer 2: Local In-Process Cache (Caffeine/Guava)</strong>: Each app server caches ~10K hottest URLs. Hit ratio: ~20-30%. Latency: ~0.01ms (memory access). TTL: 60 seconds (stale reads OK for redirects).</li>
              <li><strong>Layer 3: Redis Cluster</strong>: Caches all recently accessed URLs. Hit ratio: ~90% of remaining requests. Latency: ~0.5ms (network + memory). TTL: 24h with jitter.</li>
              <li><strong>Layer 4: Cassandra</strong>: Only ~5% of requests reach here (cold URLs). Latency: ~2-5ms (SSD + network). Consistency: LOCAL_ONE for reads (fastest).</li>
            </ul>
            <ContentTable
              headers={["Layer", "Technology", "Hit Ratio", "Latency", "TTL"]}
              rows={[
                { layer: "L1", tech: "CDN (CloudFront/Fastly)", ratio: "~30%", latency: "~5ms", ttl: "CDN cache headers" },
                { layer: "L2", tech: "Local In-Process Cache (Caffeine)", ratio: "~20-30%", latency: "~0.01ms", ttl: "60 seconds" },
                { layer: "L3", tech: "Redis Cluster", ratio: "~90% of remaining", latency: "~0.5ms", ttl: "24h with jitter" },
                { layer: "L4", tech: "Cassandra", ratio: "~5% (cold URLs)", latency: "~2-5ms", ttl: "N/A (persistent)" },
              ]}
            />
            <p><strong>Effective latency</strong>: 0.3 × 5ms + 0.25 × 0.01ms + 0.4 × 0.5ms + 0.05 × 3ms = <strong>~1.9ms average</strong>. Well under the 10ms p99 target.</p>
          </section>

          <section>
            <h3>Base62 vs Base58 vs Base64</h3>
            <ContentTable
              headers={["Encoding", "Characters", "URL-Safe?", "Ambiguity?"]}
              rows={[
                { encoding: "Base62", chars: "a-z, A-Z, 0-9", safe: "✓", ambiguous: "0/O and l/1 look similar" },
                { encoding: "Base58", chars: "Base62 minus 0, O, l, I", safe: "✓", ambiguous: "No ambiguous characters (Bitcoin uses this)" },
                { encoding: "Base64", chars: "Base62 + / + +", safe: "✗ (needs URL encoding)", ambiguous: "N/A" },
              ]}
            />
            <p><strong>Recommendation</strong>:</p>
            <p style={{ marginTop: "1rem" }}><strong>Base58</strong> if users might type URLs manually.</p>
            <p style={{ marginTop: "1rem" }}><strong>Base62</strong> if URLs are only shared as links (more combinations per character).</p>
          </section>
        </div>
      ),
    },
  ],
};
