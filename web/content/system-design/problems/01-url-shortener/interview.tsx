import type { ProblemVersionContent } from "@/content/content-types";
import { ArchitectureDiagram } from "@/components/architecture-diagram";
import { CapacityTable, CodeBlock, ContentTable, FlowList } from "@/content/components";
import { interviewGraph } from "./interview-graph";
import { createUrlExampleForInterview, urlMappingSchemaForInterview } from "./shared";

export const interview: ProblemVersionContent = {
  quickCard: {
    kind: "hld",
    archetype: "A compact code lookup with rare writes, hot redirects, and analytics that must never slow the redirect.",
    decisions: [
      { choice: "Range-allocated Base62 codes", why: "Writers consume unique ranges without a collision check per request." },
      { choice: "Durable mapping with Redis as a copy", why: "The store owns destination, expiry, and deletion while Redis absorbs repeat reads." },
      { choice: "302 for tracked links", why: "Every visit reaches the redirect service so clicks and deletion remain observable." },
      { choice: "Conditional alias insert and idempotency record", why: "One alias wins a race and a lost creation response cannot mint another code." },
      { choice: "Replayable click events into rollups", why: "Analytics recover independently and never hold up a redirect." },
    ],
    numbers: [
      { label: "peak redirects per second", value: "19K" },
      { label: "average creates per second", value: "38" },
      { label: "five-year raw mapping storage", value: "3 TB" },
      { label: "Base62 namespace with seven characters", value: "3.52 trillion" },
    ],
    failures: [
      { what: "Redis loses a hot mapping", fix: "Coalesce misses and cap storage reads while replicas recover." },
      { what: "Two creators request one alias", fix: "One conditional insert commits and the other returns 409 Conflict." },
      { what: "Analytics consumers fall behind", fix: "Redirects continue, retained events replay, and stale reports expose their freshness." },
    ],
    followUps: [
      "When would a truncated hash be a better code allocator?",
      "How does deletion reach every cached copy?",
      "Which part of the hot-link path saturates first?",
    ],
  },
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: <div className="stack-md">
        <p>The product turns a destination into a compact code, resolves that code on every visit, and lets its owner control the link. Multiple codes may point to one destination so owners and campaigns retain independent analytics.</p>
        <ul>
          <li>Create a code for a validated HTTP or HTTPS destination, with an optional globally unique alias and expiry.</li>
          <li>Redirect an active code, report unknown codes, and stop resolving expired or deleted links.</li>
          <li>Let the owner delete a link and inspect clicks by time, country, referrer, and device.</li>
          <li>Accept creation retries without allocating a second code for the same command.</li>
        </ul>
        <p>Existing API credentials cover authentication. Accounts, billing, link previews, and destination archiving are outside this design.</p>
      </div>,
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: <div className="stack-md">
        <ContentTable headers={["Constraint", "Target", "What it forces"]} rows={[
          { constraint: "Redirect availability", target: "99.99%", consequence: "Replicated stateless reads and durable mappings; analytics cannot be a redirect dependency" },
          { constraint: "Redirect latency", target: "p99 < 10 ms within the serving region", consequence: "Hot mappings in memory, bounded misses, no synchronous aggregation" },
          { constraint: "Workload shape", target: "~100:1 redirects to creates", consequence: "Scale lookup independently from code allocation and owner writes" },
          { constraint: "Mapping safety", target: "One active mapping per code until expiry", consequence: "Unique allocation and an authoritative conditional alias write" },
          { constraint: "Analytics freshness", target: "Within 5 minutes, eventually consistent", consequence: "Replayable event log, idempotent rollups, and visible report freshness" },
        ]} />
      </div>,
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: <div className="stack-md">
        <p>Assume 100M new links per month, 10B redirects per month, 5x peak traffic, and ~500 bytes per logical mapping. These are workload assumptions, not universal Bitly benchmarks.</p>
        <CapacityTable rows={[
          { metric: "Create throughput", calculation: "100M / (30 x 86,400)", value: "~38 writes/s" },
          { metric: "Average redirects", calculation: "10B / (30 x 86,400)", value: "~3,800 reads/s" },
          { metric: "Peak redirects", calculation: "~3,800 x 5", value: "~19K reads/s" },
          { metric: "Five-year raw mappings", calculation: "100M x 60 x ~500B", value: "~3 TB before indexes and replication" },
          { metric: "Daily click payload", calculation: "~333M x ~300B", value: "~100 GB before overhead and replication" },
        ]} />
        <p>Seven Base62 characters provide <code>62^7 = 3,521,614,606,208</code> codes, about 3.52 trillion. The modest write rate does not justify a write-optimized cluster on its own. The interesting constraints are hot-key locality, bounded cache misses, and independent analytics load.</p>
      </div>,
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: <div className="stack-md">
        <p>The design separates the three workloads rather than putting every dependency on one request path. The mapping store is authoritative. Redis is a disposable acceleration layer, and analytics is a derived read model.</p>
        <ArchitectureDiagram graph={interviewGraph} />
        <h3>Create or delete a link</h3>
        <FlowList items={[
          { title: "Validate the command.", children: "The gateway authenticates the owner and applies quotas. The command service checks the destination, alias grammar, and expiry." },
          { title: "Allocate or arbitrate the code.", children: "A generated code comes from a locally reserved allocator range. A custom alias uses INSERT IF NOT EXISTS on its mapping partition." },
          { title: "Commit before responding.", children: "Persist the mapping and its owner-scoped idempotency outcome. A retry returns that outcome. Populate or invalidate derived state after the commit." },
          { title: "Delete through the authority.", children: "Write a tombstone, invalidate cached copies, and return 410 Gone on subsequent resolution. Do not rely on storage TTL to enforce visibility." },
        ]} />
        <h3>Resolve and measure a click</h3>
        <FlowList items={[
          { title: "Resolve the hot copy.", children: "The redirect service reads destination, expiry, and state from Redis. Active mappings return 302 with no-store so every tracked visit remains observable." },
          { title: "Admit a miss.", children: "Equivalent misses coalesce behind one bounded mapping-store read. Cache the result with jitter and a TTL no longer than its logical expiry." },
          { title: "Publish telemetry.", children: "Emit an event with a stable event_id, code, timestamp, and reporting dimensions. A telemetry failure does not change the redirect response." },
          { title: "Answer reports separately.", children: "Stream workers deduplicate and roll up events into the analytical store. The owner API reads aggregates and exposes their freshness." },
        ]} />
      </div>,
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: <div className="stack-md">
        <CodeBlock language="http" code={createUrlExampleForInterview} />
        <p>The idempotency record is scoped to the owner and includes a request-payload hash. A different payload with the same key returns 409. A taken alias returns 409, invalid input returns 422, and quota exhaustion returns 429 with a retry hint.</p>
        <CodeBlock language="http" code={`GET /xK9b2

302 Found
Location: https://example.com/docs/getting-started
Cache-Control: no-store

Unknown code: 404 Not Found
Expired or deleted code: 410 Gone`} />
        <CodeBlock language="http" code={`DELETE /api/v1/urls/xK9b2
Authorization: Bearer <token>

204 No Content

GET /api/v1/urls/xK9b2/analytics?period=7d&cursor=<opaque>
Authorization: Bearer <token>

200 OK
{
  "total_clicks": 152437,
  "clicks_by_day": [{"date": "2026-03-12", "count": 1234}],
  "fresh_as_of": "2026-03-13T10:25:00Z",
  "next_cursor": null
}`} />
        <p>Use 301 only when a link intentionally gives up per-click measurement and rapid deletion or destination changes. Browser and shared-cache reuse of a permanent redirect is a product choice, not a free optimization.</p>
      </div>,
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: <div className="stack-md">
        <p>The mapping partition key is <code>short_code</code>, so creation and resolution address one partition. A partitioned wide-column store fits these point lookups and horizontal growth. PostgreSQL is a reasonable initial alternative when measured capacity allows it and simpler transactions are more valuable.</p>
        <CodeBlock language="sql" code={urlMappingSchemaForInterview} />
        <p>The application evaluates <code>expires_at</code> and <code>state</code> on every resolution. Physical TTL or cleanup reclaims storage later. The owner dashboard uses a second projection keyed by <code>(owner_id, created_at)</code>. Reconcile that projection from durable mapping events rather than assuming two partitions commit atomically.</p>
        <CodeBlock language="json" code={`{
  "event_id": "9f4c26b4-0d3e-4aa1-9f56-c25f6c73a8d1",
  "short_code": "xK9b2",
  "occurred_at": "2026-03-13T10:30:00Z",
  "country": "US",
  "referrer": "https://social.example/post/123",
  "device_type": "mobile"
}`} />
        <p>Partition click events by code when per-code ordering is useful. The log does not provide global ordering or exactly-once effects. Downstream deduplication uses <code>event_id</code>, and rollup checkpoints must agree with aggregate writes. The analytics schema orders by <code>(short_code, event_date, hour, country, referrer, device_type)</code> for report scans.</p>
      </div>,
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: <div className="stack-md">
        <section><h3>Allocate codes without a lookup on every create</h3><p>A replicated allocator issues nonoverlapping ranges to command instances. The durable allocation record prevents two live instances from receiving the same range. Unused values after a crash are wasted, which the large namespace makes acceptable. A truncated hash is preferable when deterministic destination deduplication matters more than independent link ownership; it still needs an authoritative collision check.</p></section>
        <section><h3>Keep deletion and expiry stronger than the cache</h3><p>The cached value carries state and expiry rather than only a URL string. Deletion first commits a tombstone and then purges Redis and any short-lived local copies. If immediate global purge is required, avoid long-lived edge caching. TTL jitter reduces synchronized misses, and request coalescing limits a hot-key expiry storm.</p></section>
        <section><h3>Let the authority settle alias races</h3><p>Two creators can both pass an availability check. The conditional insert on the alias partition is the final arbiter, so one receives 201 and the other 409. Redis or a Bloom filter may reduce lookups but cannot reserve the alias. Generated-code retries use the persisted idempotency result instead of running allocation again.</p></section>
        <section><h3>Give analytics its own availability budget</h3><p>Kafka or an equivalent replicated log retains clicks for independent consumers and replay. Stream processing computes rollups into a columnar store. Producer buffers are bounded, malformed events are quarantined, and consumers make output writes idempotent. A lagging dashboard is visible staleness, not a redirect outage.</p></section>
      </div>,
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: <div className="stack-md">
        <ContentTable headers={["Failure", "User-visible effect", "Response"]} rows={[
          { failure: "Redis outage or cold start", effect: "More mapping-store reads", response: "Coalesce fills, cap origin concurrency, use deadlines, recover replicas, and prewarm observed hot codes" },
          { failure: "Allocator unavailable", effect: "New generated codes stop after local ranges empty", response: "Run replicated allocators with reserved ranges; return 503 rather than risking duplicate codes" },
          { failure: "Viral short code", effect: "One cache key and event partition become hot", response: "Use bounded local caching, read replicas, coalescing, and subkey aggregation if per-code order is unnecessary" },
          { failure: "Mapping replica loss", effect: "A storage replica stops responding", response: "Retry another replica within the request deadline and repair replication without weakening alias arbitration" },
          { failure: "Event log or analytics outage", effect: "Reports become stale", response: "Continue redirects, bound producer buffering, retain and replay events, and display freshness" },
        ]} />
      </div>,
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: <div className="stack-md">
        <ContentTable headers={["Choice", "What it buys", "What it costs"]} rows={[
          { choice: "Range allocator over hashing", benefit: "Compact unique codes without a collision lookup per create", cost: "Allocator operations and discarded ranges; hashing better supports content deduplication" },
          { choice: "302 over 301 for tracked links", benefit: "Per-click measurement and stronger deletion control", cost: "Every click reaches the redirect service" },
          { choice: "Redis beside a durable mapping store", benefit: "Low-latency repeated reads with recoverable state", cost: "Invalidation, hot-key, and bounded-staleness work" },
          { choice: "Partitioned store over one relational primary", benefit: "Horizontal point-lookup and storage capacity", cost: "Cross-partition owner projections and conditional-write latency" },
          { choice: "Asynchronous analytics", benefit: "Independent recovery and no aggregation latency on redirects", cost: "Delayed counts and an event pipeline to operate" },
        ]} />
        <p>Start with a modular service and PostgreSQL if its measured limits satisfy the workload. Split read scaling and analytics when those paths demonstrate the need. Multi-region reads and local caches follow measured geography and hot-key behavior, not a desire for more boxes.</p>
      </div>,
    },
  ],
};
