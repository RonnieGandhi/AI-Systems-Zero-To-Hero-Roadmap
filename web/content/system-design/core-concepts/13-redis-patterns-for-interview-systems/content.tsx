import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Redis Patterns for Interview Systems";
export const summary = "Redis is the most frequently proposed component in system design production systems. It shows up as a cache, rate limiter, counter store, leaderboard, sessio...";

const tableData_0 = [
  {
    "use_case": "Feature flags",
    "problem": "\\`GET feature:dark_mode:user:123\\`"
  },
  {
    "use_case": "Configuration cache",
    "problem": "Cached config values with TTL"
  },
  {
    "use_case": "ID counters",
    "problem": "\\`INCR global:post_id\\` (Snowflake alternative)"
  },
  {
    "use_case": "Idempotency keys",
    "problem": "\\`SETEX idempotency:txn_id \"processing\" 3600\\` (Payment)"
  },
  {
    "use_case": "Simple rate limits",
    "problem": "\\`INCR rate:user:123\\` with TTL"
  },
  {
    "use_case": "Distributed locks",
    "problem": "\\`SET lock:resource NX EX 30\\` (with fencing token)"
  }
];

const tableData_1 = [
  {
    "use_case": "User session cache",
    "problem": "Store session attributes (no need to fetch full user from DB)"
  },
  {
    "use_case": "Shopping cart",
    "problem": "Cart items by item_id → quantity"
  },
  {
    "use_case": "Per-entity counters",
    "problem": "User's login count, post view count (atomic per-field increment)"
  },
  {
    "use_case": "Configuration objects",
    "problem": "Feature config with multiple properties"
  }
];

const tableData_2 = [
  {
    "use_case": "Leaderboards",
    "problem": "Global/daily/weekly rankings (Leaderboard)"
  },
  {
    "use_case": "Rate limiting (sliding window)",
    "problem": "Store timestamps as scores; count in window"
  },
  {
    "use_case": "Priority queues",
    "problem": "ZADD queue:priority timestamp payload"
  },
  {
    "use_case": "Time-based feeds",
    "problem": "ZADD feed:user:123 timestamp tweet_json"
  }
];

const tableData_3 = [
  {
    "use_case": "Follower lists (small scale)",
    "problem": "Membership check for follow status"
  },
  {
    "use_case": "Online users",
    "problem": "\\`SADD online_users user:123\\` with TTL via heartbeat"
  },
  {
    "use_case": "Tag/interest sets",
    "problem": "User interests, post tags"
  },
  {
    "use_case": "Unique visitor tracking",
    "problem": "\\`SADD daily_visitors:{date} {user_id}\\`"
  }
];

const tableData_4 = [
  {
    "use_case": "Notification queues",
    "problem": "Per-user notification streams (Notification System)"
  },
  {
    "use_case": "Activity feeds",
    "problem": "Append-optimized; consumer group fan-out"
  },
  {
    "use_case": "Lightweight message bus",
    "problem": "When Kafka is overkill"
  }
];

const tableData_5 = [
  {
    "use_case": "Unique visitor counts",
    "problem": "Analytics dashboards"
  },
  {
    "use_case": "Unique post viewers",
    "problem": "Track unique views per post"
  }
];

const tableData_6 = [
  {
    "use_case": "User activity streaks",
    "problem": "\"Logged in 27 of 30 days\""
  },
  {
    "use_case": "Feature access tracking",
    "problem": "Per-user per-feature flags"
  },
  {
    "use_case": "Bloom filter implementation",
    "problem": "Efficient membership checks (see Bloom Filter concept)"
  }
];

const tableData_7 = [
  {
    "feature": "**Architecture**",
    "sentinel": "Master-replica with Sentinels for failover",
    "cluster": "Hash-slotted shards (16384 slots)"
  },
  {
    "feature": "**Failover**",
    "sentinel": "Sentinels detect + promote replica (quorum-based)",
    "cluster": "Each shard has own master + replicas"
  },
  {
    "feature": "**Sharding**",
    "sentinel": "No sharding (single master)",
    "cluster": "Automatic hash-slot based"
  },
  {
    "feature": "**Cross-slot ops**",
    "sentinel": "N/A (single master)",
    "cluster": "Multi-key ops must be on same slot (hash tag)"
  },
  {
    "feature": "**Client**",
    "sentinel": "Simple (connects to master)",
    "cluster": "Cluster-aware client (redirects)"
  },
  {
    "feature": "**Use when**",
    "sentinel": "< 25 GB dataset, single region",
    "cluster": "> 25 GB dataset, multi-region"
  }
];

const tableData_8 = [
  {
    "mode": "**RDB** (snapshot)",
    "how": "Dump memory to disk on timer (e.g., every 5 min if 100 keys changed)",
    "pros": "Fast recovery, small files",
    "cons": "Data loss since last snapshot (minutes)"
  },
  {
    "mode": "**AOF** (append-only)",
    "how": "Log every write command",
    "pros": "Near-zero data loss (fsync every 1s)",
    "cons": "Larger files, slower recovery"
  },
  {
    "mode": "**Hybrid**",
    "how": "RDB snapshot + AOF after snapshot",
    "pros": "Best of both",
    "cons": "Redis 5.0+"
  }
];

const tableData_9 = [
  {
    "anti_pattern": "\"We'll store everything in Redis\"",
    "why_it_s_bad": "Redis is in-memory; 100 TB dataset in Redis is impossibly expensive",
    "what_to_say_instead": "\"Redis for cache/session; Cassandra/Postgres for bulk storage\""
  },
  {
    "anti_pattern": "Using KEYS in production",
    "why_it_s_bad": "O(N) scan that blocks Redis",
    "what_to_say_instead": "Use SCAN for iteration"
  },
  {
    "anti_pattern": "No TTL on keys",
    "why_it_s_bad": "Memory leak → OOM → crash",
    "what_to_say_instead": "\"All cache keys have TTL; eviction policy allkeys-lru as safety net\""
  },
  {
    "anti_pattern": "Redis as message broker (Pub/Sub) at scale",
    "why_it_s_bad": "No persistence, no replay, fire-and-forget",
    "what_to_say_instead": "\"Redis Streams or Kafka for durable messaging\""
  },
  {
    "anti_pattern": "Transactions (MULTI/EXEC) across shards",
    "why_it_s_bad": "Not supported in cluster mode",
    "what_to_say_instead": "Use Lua scripts (executed atomically)"
  }
];

const tableData_10 = [
  {
    "trap": "Redis as primary DB",
    "why_it_kills_you": "Persistence guarantees weaker than a real DB",
    "how_to_avoid": "\"Redis is a cache + rate limiter; primary data lives in Postgres\""
  },
  {
    "trap": "No eviction strategy",
    "why_it_kills_you": "\"We'll just add more memory\" → not scalable",
    "how_to_avoid": "Specify maxmemory + allkeys-lru"
  },
  {
    "trap": "GET-then-SET race condition",
    "why_it_kills_you": "Two servers both read 99, both increment to 100 (lost update)",
    "how_to_avoid": "Use Lua script or Redis INCR (atomic)"
  },
  {
    "trap": "No hot key awareness",
    "why_it_kills_you": "Celebrity tweet cached on single Redis key → single-node bottleneck",
    "how_to_avoid": "Local caching or key replication"
  },
  {
    "trap": "Pub/Sub for critical messages",
    "why_it_kills_you": "If subscriber is down, message is lost forever",
    "how_to_avoid": "Use Redis Streams with consumer groups"
  }
];

export const content: ConceptContent = {
  slug: "13-redis-patterns-for-interview-systems",
  title,
  summary,
  order: 13,
  sections: [
    {
      type: "section-1",
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>Redis is the most frequently proposed component in system design production systems. It shows up as a cache, rate limiter, counter store, leaderboard, session store, message broker, distributed lock, and more. evaluators want to see that you understand WHICH data structure maps to WHICH problem, and that you know the operational limits — Redis is NOT a database, and using it like one is a red flag.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <h3>String — Simple Key-Value</h3>
          <CodeBlock language="text" code={"SET user:123:name \"Alice\"\nGET user:123:name\nINCR post:456:views\nSETEX idempotency:txn_abc \"processed\" 3600"} />
          <ContentTable headers={["Use Case","Problem"]} rows={tableData_0} />
          <h3>Hash — Object Cache</h3>
          <CodeBlock language="text" code={"HSET user:123 name \"Alice\" email \"alice@example.com\" plan \"premium\"\nHGET user:123 email\nHGETALL user:123\nHINCRBY user:123 login_count 1"} />
          <ContentTable headers={["Use Case","Problem"]} rows={tableData_1} />
          <h3>Sorted Set — Ordered Rankings by Score</h3>
          <CodeBlock language="text" code={"ZADD leaderboard:daily 1000 \"user:123\" 950 \"user:456\" 800 \"user:789\"\nZREVRANGE leaderboard:daily 0 9 WITHSCORES          # Top 10\nZRANK leaderboard:daily \"user:123\"                   # User's rank\nZREVRANGEBYSCORE leaderboard:daily +inf 500 LIMIT 0 20   # Top above score 500"} />
          <ContentTable headers={["Use Case","Problem"]} rows={tableData_2} />
          <p><strong>The sliding window rate limiter pattern</strong>:</p>
          <AsciiDiagram diagram={diagram1} />
          <h3>Set — Unique Membership</h3>
          <CodeBlock language="text" code={"SADD followers:123 \"user:456\" \"user:789\"\nSISMEMBER followers:123 \"user:456\"\nSINTER followers:123 followers:456    # Mutual followers (expensive at scale)\nSCARD followers:123                  # Follower count"} />
          <ContentTable headers={["Use Case","Problem"]} rows={tableData_3} />
          <h3>Stream — Append-Only Event Log</h3>
          <CodeBlock language="text" code={"XADD notifications:user:123 * type \"like\" actor \"user:456\" post \"post:789\"\nXRANGE notifications:user:123 - + COUNT 20\nXREAD COUNT 10 BLOCK 5000 STREAMS notifications:user:123 0"} />
          <ContentTable headers={["Use Case","Problem"]} rows={tableData_4} />
          <h3>HyperLogLog — Approximate Cardinality (12 KB)</h3>
          <CodeBlock language="text" code={"PFADD daily_visitors:2024-01-15 user:1 user:2 user:3 ...\nPFCOUNT daily_visitors:2024-01-15     # ~unique count (0.81% error, 12 KB)\nPFMERGE weekly_visitors day1 day2 ... day7"} />
          <ContentTable headers={["Use Case","Problem"]} rows={tableData_5} />
          <h3>Bitmap — Boolean per Bit</h3>
          <CodeBlock language="text" code={"SETBIT user:123:visited_days 1 1   # Visited on Jan 1\nSETBIT user:123:visited_days 2 1   # Visited on Jan 2\nBITCOUNT user:123:visited_days      # Days visited this month"} />
          <ContentTable headers={["Use Case","Problem"]} rows={tableData_6} />
          <h3>Redis Operational Patterns — production-Ready</h3>
          <h3>High Availability: Redis Sentinel vs Cluster</h3>
          <ContentTable headers={["Feature","Sentinel","Cluster"]} rows={tableData_7} />
          <h3>Persistence: RDB vs AOF</h3>
          <ContentTable headers={["Mode","How","Pros","Cons"]} rows={tableData_8} />
          <p><strong>architectural baseline</strong>: "For caching, RDB is fine — data loss just means cache misses. For rate limiting counters, AOF with \<code>appendfsync everysec\</code> — we can tolerate 1 second of data loss. For anything requiring durability, Redis is not the right tool."</p>
          <h3>Eviction Policies</h3>
          <p>\<code>maxmemory-policy\</code> setting:</p>
          <ul>
  <li>\<code>noeviction\</code>: Error on write when full (default — not good for caching)</li>
  <li>\<code>allkeys-lru\</code>: Evict least recently used across all keys (best for caching)</li>
  <li>\<code>volatile-lru\</code>: Evict LRU among keys with TTL</li>
  <li>\<code>allkeys-lfu\</code>: Evict least frequently used (good for skewed popularity)</li>
  <li>\<code>volatile-ttl\</code>: Evict keys closest to expiration</li>
</ul>
          <h3>Hot Key Mitigation in Redis</h3>
          <p>Redis is single-threaded. A hot key getting 100K QPS on one Redis instance = bottleneck.</p>
          <ol>
  <li><strong>Local cache in app</strong>: Cache hot key value in application memory (e.g., Caffeine/Guava cache)</li>
  <li><strong>Read replicas</strong>: Add replicas for read scaling</li>
  <li><strong>Key replication</strong>: \<code>hot:item:0\</code>, \<code>hot:item:1\</code>, ...; clients pick randomly; writes update all copies</li>
  <li><strong>Cluster mode</strong>: Hot key still on one shard {"\u2192"} key replication across shards</li>
</ol>
          <h3>Redis Anti-Patterns (Don't Do These in practical designs)</h3>
          <ContentTable headers={["Anti-Pattern","Why it's bad","What to say instead"]} rows={tableData_9} />
          <h3>Lua Scripting — Atomic Multi-Step Operations</h3>
          <CodeBlock language="lua" code={"-- Atomic rate limit check + increment\nlocal current = redis.call('INCR', KEYS[1])\nif current == 1 then\n    redis.call('EXPIRE', KEYS[1], ARGV[1])\nend\nif current > tonumber(ARGV[2]) then\n    return 0  -- rate limited\nend\nreturn 1      -- allowed"} />
          <p>Lua scripts execute atomically — no race conditions between GET and SET. This is critical for rate limiters and distributed counters.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "4. Key Technical Pitfalls & Gotchas",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_10} />
        </div>
      ),
    },
    {
      type: "section-4",
      title: "3. Practical Real-World Implementations",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <ul>
  <li><strong>Rate Limiter</strong> (Problem 2): Sorted set sliding window; Lua atomic scripts</li>
  <li><strong>News Feed</strong> (Problem 6): Precomputed timeline in Redis; celebrity key replication</li>
  <li><strong>Typeahead</strong> (Problem 12): Redis sorted sets for top-K prefix caching</li>
  <li><strong>Chat</strong> (Problem 7): Redis for online presence (Set with TTL), recent messages cache</li>
  <li><strong>Leaderboard</strong> (Problem 35 Batch 3): Sorted sets for rankings</li>
  <li><strong>UUID Generator</strong> (Problem 9): INCR for sequence numbers; HINCRBY for Snowflake-like ID generation</li>
  <li><strong>Live Likes/Reactions</strong> (Problem 10 Batch 3): Write aggregation in Redis, bulk flush to DB</li>
  <li><strong>Distributed Cache</strong> (Problem 3): This IS a Redis architecture problem</li>
  <li><strong>Notification System</strong> (Problem 8): Streams for per-user notification queues</li>
  <li><strong>Distributed Lock Manager</strong> (Problem 25): SET NX EX for locks; Redlock discussion</li>
</ul>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Takeaways & Core Concepts Summary",
      icon: "⏱️",
      content: (
        <div className="stack-md">
          <ul>
  <li>String: simple K/V, counters (INCR), locks, idempotency keys, rate limits</li>
  <li>Hash: per-object attributes, session cache, per-field atomic increments</li>
  <li>Sorted Set: rankings, sliding window rate limiters, time-ordered feeds</li>
  <li>Set: unique membership, online status, tag/interest sets</li>
  <li>Stream: append-only event log, consumer groups, notification queues</li>
  <li>HyperLogLog: approximate unique counts, 12 KB fixed size</li>
  <li>High availability: Sentinel (failover) vs Cluster (sharding)</li>
  <li>Persistence: RDB (snapshot, minute loss) vs AOF (append log, second loss)</li>
  <li>Eviction: allkeys-lru for caching, volatile-ttl for TTL-only data</li>
  <li>Golden rules: always set TTL, never use KEYS in production, Lua for atomicity</li>
</ul>
        </div>
      ),
    },
  ],
};
