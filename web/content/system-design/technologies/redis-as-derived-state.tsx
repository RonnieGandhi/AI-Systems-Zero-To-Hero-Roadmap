import Link from "@/components/link";
import { ContentTable } from "@/content/components";
import { registerCurriculumGuide } from "@/content/system-design/guide-registry";

registerCurriculumGuide({
  kind: "technologies",
  slug: "redis-as-derived-state",
  title: "Redis: Fast State With an Exit Plan",
  summary: "Use Redis for a measured hot working set, short-lived leases, or atomic transitions. Decide what happens after eviction, failover, and replay before calling it a source of truth.",
  order: 1,
  sections: [
    {
      type: "workload",
      title: "Give Redis a narrow responsibility",
      icon: "◎",
      content: <div className="stack-md">
        <p>Redis earns its place when a workload needs memory-speed access to a bounded working set or a short atomic operation. A redirect mapping, a pair of swipe states, a presence lease, and a rate-limit budget have different lifetimes and recovery needs. Do not describe all of them as <code>cache</code> and assume one policy covers them.</p>
        <ContentTable headers={["Responsibility", "What to specify", "Recovery boundary"]} rows={[
          { responsibility: "Hot read copy", specification: "Key, payload version, TTL, invalidation, eviction, and miss admission", recovery: "Reload from authoritative storage without extending permissions or expiry" },
          { responsibility: "Lease or ephemeral session", specification: "Owner token, heartbeat interval, expiry, and fencing rule", recovery: "Expiry creates a new ownership epoch, not resurrection of the old one" },
          { responsibility: "Atomic hot-state transition", specification: "Lua or transaction inputs, key-slot colocation, and durable consequence", recovery: "Reconcile against the durable command/event record" },
          { responsibility: "Delivery hint", specification: "Subscriber/topic scope, monotonic version, and reconnect behavior", recovery: "Read a current snapshot; Pub/Sub alone has no replay log" },
        ]} />
      </div>,
    },
    {
      type: "data-model",
      title: "The key layout is part of the correctness argument",
      icon: "◫",
      content: <div className="stack-md">
        <p>A Redis Cluster Lua script or multi-key transaction needs its keys in one hash slot. Use a hashtag such as <code>{"match:{smaller-user-id}:state"}</code> and <code>{"match:{smaller-user-id}:outbox"}</code> only after deciding which entity actually owns the atomic transition. A key pattern that works on one node may fail in a cluster.</p>
        <p>Memory sizing starts with distinct active keys, not requests per second. Include key length, object encoding, allocator overhead, replication, and failover headroom. LRU/LFU eviction is a capacity decision, not a freshness guarantee. With <code>noeviction</code>, memory pressure rejects writes rather than silently discarding entries.</p>
      </div>,
    },
    {
      type: "failure",
      title: "Failure behavior belongs in the request path",
      icon: "⛨",
      content: <div className="stack-md">
        <p>On a cache miss, coalesce equivalent loads and cap origin concurrency. On failover, decide whether the request reads an authoritative fallback, serves bounded stale data, returns <code>unknown</code>, or rejects the operation. A balance or exclusive reservation cannot use the same degraded behavior as a public profile read.</p>
        <p>Asynchronous replication can lose recent writes during promotion. Redis persistence and replicas improve availability, but they do not automatically provide the same durability or linearizable ownership semantics as a database transaction. If the state matters after a crash, persist the command or fact elsewhere and make rehydration idempotent.</p>
        <p>The <Link prefetch={false} href="/system-design/playbooks/hot-state-with-an-authority" className="content-internal-link">hot-state playbook</Link> gives the general authority and freshness contract. Apply it in the <Link prefetch={false} href="/system-design/problems/02-api-rate-limiter" className="content-internal-link">rate limiter</Link>, where atomic budget updates and rule versions matter, and the <Link prefetch={false} href="/system-design/problems/01-url-shortener" className="content-internal-link">URL shortener</Link>, where the durable mapping survives Redis loss.</p>
      </div>,
    },
    {
      type: "alternatives",
      title: "When another tool is the better answer",
      icon: "⇆",
      content: <div className="stack-md">
        <p>Use process-local memory for a tiny hot set that tolerates per-instance copies. Use PostgreSQL when the transaction and query model fit measured load. Use a durable log for replay, a workflow engine for long-running recovery, and a partitioned store when durable write volume exceeds the relational boundary.</p>
        <p>Do not put Redis on the diagram just because low latency is an NFR. Explain which operation becomes faster, what it costs in memory and consistency, and how the request behaves when that operation cannot be performed.</p>
      </div>,
    },
  ],
});
