import type { ConceptContent } from "@/content/content-types";
import { CodeBlock, ContentTable, FlowList, FormulaList } from "@/content/components";
import Link from "@/components/link";

export const title = "Caching Patterns and Invalidation";
export const summary = "Size a cache from hit-driven origin relief and working-set locality. Define authority, freshness and miss admission first. then choose write behavior, eviction, and recovery so stale copies and cache loss cannot overload or corrupt the system.";

const writeRows = [
  {
    Policy: "Cache-aside + delete after commit",
    "Read/write behavior": "Misses load authority and populate. mutations commit authority, then invalidate the copy",
    "Freshness and failure": "Best default for reusable reads. failed deletes and stale backfill races leave bounded staleness",
  },
  {
    Policy: "Read/write-through cache",
    "Read/write behavior": "Cache component loads misses and synchronously participates in writes with the backing store",
    "Freshness and failure": "Warm recent writes and a uniform client API. two-resource atomicity and outages still need explicit handling",
  },
  {
    Policy: "Write-around",
    "Read/write behavior": "Writes bypass the cache. only later reads populate it",
    "Freshness and failure": "Avoids filling memory with write-once values. first read is a miss and existing copies still need invalidation",
  },
  {
    Policy: "Write-behind / write-back",
    "Read/write behavior": "Acknowledge the cache update and flush authority later, often in batches",
    "Freshness and failure": "Low write latency and coalescing. unflushed data can be lost, so the cache is temporarily authoritative",
  },
];

const pressureRows = [
  {
    Pressure: "One hot key expires",
    "Origin behavior": "Many readers rebuild the same expensive value simultaneously",
    Control: "Coalesce misses per process and across instances. serve stale briefly or refresh early. bound waiters",
  },
  {
    Pressure: "Many keys expire together",
    "Origin behavior": "Cold start or synchronized TTLs produce a broad query spike",
    Control: "TTL jitter, staged warmup, origin admission limits and load shedding",
  },
  {
    Pressure: "Random nonexistent keys",
    "Origin behavior": "Every request misses. caching only real values cannot help",
    Control: "Validate keys, rate-limit, short negative-cache TTL, optionally Bloom-filter a known key set",
  },
  {
    Pressure: "One viral key stays hot",
    "Origin behavior": "A single cache shard or network interface saturates even with a high hit ratio",
    Control: "Short-lived L1 copies, replicated read subkeys or CDN. split independent counters and aggregate",
  },
  {
    Pressure: "Working set exceeds memory",
    "Origin behavior": "Evictions churn and hit ratio collapses",
    Control: "Reduce value size/TTL, change admission/eviction, partition or add capacity. stop caching low-locality data",
  },
];

export const content: ConceptContent = {
  slug: "12-caching-patterns-and-invalidation",
  title,
  summary,
  order: 12,
  sections: [
    {
      type: "section-1",
      title: "1. A hit ratio is an origin-load multiplier",
      icon: "📉",
      content: (
        <div className="stack-md">
          <p>Start with authority. For ordinary product reads, the database or upstream service owns truth and the cache is reconstructable. For a Redis-backed cart or atomic rate-limit counter, Redis may instead be the primary state store. do not apply &ldquo;just rebuild it&rdquo. reasoning to that data.</p>
          <FormulaList items={[
            { label: "Expected origin reads", formula: String.raw`Q_{origin}=Q_{reads}(1-h)` },
            { label: "Illustrative Q=100,000/s", formula: String.raw`h=95\%\Rightarrow5{,}000/s,\qquad h=80\%\Rightarrow20{,}000/s` },
          ]} />
          <p>A drop from 95% to 80% hits does not merely cost 15 percentage points. it sends four times as many reads to the origin. That nonlinear effect is why cold starts and cluster loss need a recovery plan. The calculation assumes each miss causes one origin read, so request coalescing and multi-get fan-out must be modeled separately.</p>
          <p>Cache only when repeated reads, expensive computation, or remote latency justify the extra state. A uniformly random workload with no reusable working set gets little benefit. Also compare against an index or query fix: caching a table scan preserves the wasted work on every miss and during every refresh.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Put invalidation in the write sequence",
      icon: "✍️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Policy", "Read/write behavior", "Freshness and failure"]} rows={writeRows} />
          <CodeBlock language="python" code={`def update_profile(key, value):
    db.commit(key, value, next_version(value))
    try:
        cache.delete(key)       # after the authoritative commit
    except CacheUnavailable:
        pass                    # retry/reconcile; a short TTL bounds the miss


def read_profile(key):
    hit = cache.get(key)
    if hit is not None:
        return hit
    value, version = db.read(key)
    cache.compare_and_set_newer(key, value, version, ttl=jitter(300))
    return value`} />
          <p>Deleting before the database commit invites a reader to repopulate the old value while the write is still pending. Deleting after commit narrows that window but does not eliminate it. If deletion fails, a retry queue, CDC/outbox invalidator, version check, or TTL must eventually converge the copy.</p>
          <p>Write-through can keep fresh values hot, but &ldquo;write cache and database&rdquo. is not atomic merely because it is synchronous. Specify which commit is authoritative, how partial failure is retried, and what readers may observe. Write-behind is inappropriate for durable balances or reservations unless the entire durability and recovery model explicitly supports it.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Version the value to stop stale backfill",
      icon: "🏷️",
      content: (
        <div className="stack-md">
          <FlowList items={[
            { title: "Miss and read V1.", children: "Reader A finds an empty key and reads database version V1." },
            { title: "Writer commits V2.", children: "Writer B commits V2 and deletes the still-empty cache key." },
            { title: "Delayed fill resurrects V1.", children: "Reader A finally inserts V1. Without a version guard, that stale value survives until its TTL or the next mutation." },
            { title: "Compare before storing.", children: "Store the authoritative version with the entry and only replace a value with a newer/equal permitted version, or use a lease/versioned fill protocol." },
          ]} />
          <p>A versioned key such as <code>profile:42:v817</code> makes old and new payloads distinct, but readers must learn v817 from a fresh authoritative pointer or a version included in their route. Incrementing a database version while every reader still asks for v6 changes nothing. Old versions also need bounded cleanup.</p>
          <p>Event-driven invalidation through outbox/CDC narrows staleness without putting cache fan-out in the database transaction. It remains asynchronous and can duplicate or delay messages, so invalidation must be idempotent and freshness lag observable. Multi-instance L1 caches need the same version story. process-local TTL alone is a deliberate bounded-staleness choice.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. TTL expiry and memory eviction are different controls",
      icon: "⏳",
      content: (
        <div className="stack-md">
          <p><strong>TTL</strong> limits how long an entry is considered usable or triggers a refresh. <strong>Eviction</strong> removes entries under memory pressure according to policies such as approximate LRU, LFU, or TinyLFU-style admission. An entry can be evicted long before its TTL. a long TTL cannot protect a hot working set from churn.</p>
          <ul className="list-disc pl-4 space-y-1">
            <li><strong>LRU</strong> favors recent use and suits temporal locality, but a one-off sequential scan can displace valuable entries.</li>
            <li><strong>LFU / admission-filtered designs</strong> protect repeatedly used keys from one-hit traffic, at the cost of counters and potentially slow adaptation to new popularity.</li>
            <li><strong>TTL jitter</strong> spreads refreshes: use a bounded random fraction rather than giving every entry populated at boot exactly 300 seconds.</li>
            <li><strong>Logical deadlines</strong> are not storage reclamation. Enforce <code>expires_at</code>, authorization, and deletion on the read path even if a stale cache object remains in RAM.</li>
          </ul>
          <p>The <Link prefetch={false} href="/system-design/problems/49-ephemeral-stories" className="content-internal-link">Ephemeral Stories</Link> design checks <code>expires_at</code> and deletion before serving, then uses Cassandra TTL and object-store lifecycle rules for later physical cleanup. A cache expiry timestamp must never extend the content&apos;s actual visibility or signed-URL lifetime.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Admission control belongs on the miss path",
      icon: "🚪",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Pressure", "Origin behavior", "Control"]} rows={pressureRows} />
          <p>Singleflight/request coalescing collapses identical in-flight fills within one process. It does not coordinate other application instances. a short cross-instance lease can elect one rebuilder. Waiters need a deadline, and lease loss must not produce a deadlock. For hot values, serve an old entry briefly while one worker refreshes instead of making every reader wait.</p>
          <p>Probabilistic early refresh (XFetch) starts recomputation before expiry. With remaining TTL <code>t</code>, measured rebuild time <code>Δ</code>, random <code>U∈(0,1]</code>, and aggressiveness <code>β</code>, a common test is <code>t + βΔ ln(U) ≤ 0</code>. Probability rises near expiry and for expensive rebuilds. Bound concurrent refreshers. the formula alone is not cross-cluster coordination.</p>
          <p>Negative caching helps repeated absent-key lookups, but an attacker can fill memory with unique negative keys. Bound key validity and cache capacity, use a short TTL, and consider a Bloom filter only when its rebuild/false-positive behavior fits. A Bloom &ldquo;maybe present&rdquo. answer still requires an authoritative lookup.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Choose the cheapest layer with the right cache key",
      icon: "🥞",
      content: (
        <div className="stack-md">
          <p>A browser avoids the network. a <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">CDN</Link> absorbs public/static reads near users. an in-process L1 avoids a Redis hop. Redis/Memcached shares reusable values across instances. the database buffer pool avoids disk but not query execution. Each layer adds another freshness and invalidation boundary.</p>
          <p>Cache keys must include every input that changes representation or permission: tenant, locale, encoding, API/schema version, ranking snapshot, and authorization scope where appropriate. Do not place private responses in a shared CDN key that omits the viewer. Conversely, including needless per-request fields destroys hit ratio.</p>
          <p>For one viral object, an L1 TTL of a few seconds can remove most Redis traffic while accepting bounded cross-instance lag. Replicate read-only values under <code>key:0..R-1</code> and choose a replica, or split independent counters and sum at read time. Do not split a value whose invariant requires one atomic writer.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/27-distributed-cache" className="content-internal-link">Distributed Cache</Link> design combines these mechanisms with slot/ring placement and explicit headroom. Memory sizing must include key/object metadata, allocator overhead, replicas, fragmentation, and reserve capacity for a node loss.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. A cache outage is an origin-protection incident",
      icon: "🧯",
      content: (
        <div className="stack-md">
          <p>On cache failure, either fail open through a <strong>bounded</strong> origin path or return degraded/stale responses according to product semantics. Letting every application retry the database independently converts a cache incident into a database incident. Apply per-key and global origin concurrency limits, queue/coalesce fills, shed optional requests, and use client backoff with jitter.</p>
          <ul className="list-disc pl-4 space-y-1">
            <li><strong>Cold cluster:</strong> prewarm a measured high-value subset, stage traffic, and keep TTLs staggered. Prewarming everything can simply reproduce the origin spike.</li>
            <li><strong>Node loss:</strong> refresh routing/slot maps and retain enough origin and cache headroom for the shifted working set. minimal remapping does not mean zero misses.</li>
            <li><strong>Invalidation lag:</strong> monitor change-to-invalidate age, oldest queued event, version mismatches, and stale-read reports, not just hit ratio.</li>
            <li><strong>Authority-sensitive reads:</strong> revalidate price, stock, permissions, revocation, and balance where using a stale copy would violate an invariant.</li>
          </ul>
          <p>Track hit ratio by key family, origin reads avoided, fill latency, eviction rate, memory fragmentation, hot-key concentration, and age of the oldest stale entry. A high aggregate hit ratio can hide a failing tenant or a single collapsing hot key.</p>
          <p>Use <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">Redis Patterns</Link> for concrete structures and atomic operations, and <Link prefetch={false} href="/system-design/core-concepts/26-bloom-filter" className="content-internal-link">Bloom Filters</Link> for probabilistic absent-key rejection. Keep the cache&apos;s consistency contract separate from those implementation features.</p>
        </div>
      ),
    },
  ],
};
