import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Active locks", calculation: "Given concurrent workflows", value: "1M" },
  { metric: "Lock operations / sec", calculation: "Given peak", value: "100K" },
  { metric: "Avg lock hold time", calculation: "Typical lease", value: "5 seconds" },
  { metric: "Lock metadata size", calculation: "owner + token + TTL", value: "200 bytes" },
  { metric: "Total memory", calculation: "1M × 200B", value: "200 MB" },
];

const faultToleranceRows = [
  { concern: "Lock holder crashes", solution: "TTL auto-expires the lock; ZK ephemeral node auto-deletes" },
  { concern: "Network partition", solution: "Majority quorum (Redlock/ZK/etcd) ensures only one side can acquire" },
  { concern: "Clock drift (Redlock)", solution: "Use bounded clock drift assumption; set TTL conservatively" },
  { concern: "GC pause extends past TTL", solution: "Fencing tokens prevent stale holders from causing damage" },
  { concern: "Split brain (two holders)", solution: "Consensus-based systems (ZK, etcd) prevent this" },
  { concern: "Deadlock", solution: "TTL-based auto-release prevents permanent deadlocks" },
];

const comparisonRows = [
  { feature: "Consistency", redis: "Weak (async replication)", redlock: "Stronger (majority)", zk: "Strong (ZAB consensus)", etcd: "Strong (Raft)" },
  { feature: "Latency", redis: "< 1 ms", redlock: "~5-10 ms", zk: "~5-20 ms", etcd: "~5-10 ms" },
  { feature: "Complexity", redis: "Very simple", redlock: "Moderate", zk: "Complex (JVM, session mgmt)", etcd: "Moderate" },
  { feature: "Fairness", redis: "No", redlock: "No", zk: "Yes (sequential znodes)", etcd: "Yes (lease revision)" },
  { feature: "Auto-release", redis: "TTL", redlock: "TTL", zk: "Ephemeral node + session", etcd: "Lease TTL" },
  { feature: "Fencing token", redis: "Manual", redlock: "Manual", zk: "Built-in (zxid)", etcd: "Built-in (revision)" },
];



const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "29-distributed-lock-manager",
      stars: 4,
  category: "infrastructure",
  difficulty: "medium",
  companies: ["Uber","Google","Amazon","Microsoft"],
  relatedConcepts: ["07-cap-theorem-and-consistency-models","08-replication-failover-and-leader-election","13-redis-patterns-for-interview-systems","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "29-distributed-lock-manager",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "Correctness-first primitive — explain lease-based locks, why TTL alone is insufficient (Martin Kleppmann critique), and fencing tokens on the storage layer.",
    "arch50": "Compare Redlock vs etcd/ZooKeeper ephemeral nodes. Cover clock drift, GC pause exceeding TTL, and fair lock queues.",
    "arch75": "Staff: when Redis locks are acceptable (cache coherency) vs when you need consensus (financial writes). Multi-holder prevention with monotonic fencing."
  },
  "preamble": {
    "prompt": "Design a distributed lock manager that provides mutual exclusion across processes in a cluster. Support lease-based locks with TTL, fencing tokens, and high availability without permanent deadlocks.",
    "clarifyingQuestions": [
      {
        "question": "What correctness level — best-effort coherency or linearizable exclusion?",
        "why": "Redis Redlock is contested for financial paths; etcd/ZooKeeper required when stale holder can corrupt durable state."
      },
      {
        "question": "Expected lock acquire QPS and hold duration?",
        "why": "10K acquires/sec with 50ms holds drives connection pooling; long holds need heartbeat renewal."
      },
      {
        "question": "Does the protected resource support fencing tokens?",
        "why": "Without storage-layer token check, expired lease holder can still write — fencing is mandatory for correctness."
      },
      {
        "question": "Fairness required or best-effort?",
        "why": "FIFO wait queues prevent starvation but add coordination overhead vs try-lock with backoff."
      }
    ],
    "inScope": [
      "Redlock algorithm",
      "Fencing tokens",
      "Lease-based locks",
      "ZooKeeper vs etcd for coordination",
      "Lock contention & fairness",
      "Clock drift issues"
    ],
    "outOfScope": [
      "Application business logic that acquires and releases locks",
      "Building ZooKeeper or etcd from scratch (use as coordination backends)",
      "Workflow / saga orchestration (#103) — locks are a primitive, not an orchestrator",
      "Multi-region active-active lock federation (unless staff asks)"
    ],
    "assumptions": [
      "Distributed systems interview — prioritize correctness under partition/failure",
      "Clarify consistency vs availability trade-off before picking quorum sizes",
      "Team can run managed Kafka/etcd/RDS; focus on application semantics"
    ]
  },
  "probes": [
    {
      "question": "Explain Redlock and why it's controversial.",
      "answer": "Redlock: acquire lock on N independent Redis masters with TTL; quorum = N/2+1 must succeed within validity window (TTL minus clock drift buffer). Release on all nodes. Problem (Kleppmann): process can pause (GC), lock expires, another process acquires, paused process wakes and writes without knowing it lost the lock. Redlock has no fencing token — stale holder corrupts data. Acceptable for: cache stampede prevention, cron dedup where duplicate run is harmless. Not acceptable for: ledger writes, inventory decrement without CAS.",
      "level": "senior"
    },
    {
      "question": "How do fencing tokens prevent stale lock holder writes?",
      "answer": "Lock service issues monotonically increasing token with each grant (etcd revision or dedicated counter). Client passes token to storage: UPDATE account SET balance=100 WHERE id=? AND fencing_token < 42. Storage tracks max_token_seen; rejects writes with token ≤ max. Stale holder's token is lower → write dropped even if it thinks it holds the lock. Must be enforced at the resource being protected, not just the lock service.",
      "level": "senior"
    },
    {
      "question": "How do lease-based locks work and what goes wrong with clock drift?",
      "answer": "Lock has TTL (e.g., 30s). Holder heartbeats every TTL/3 to extend. If holder dies, lock auto-releases. Risks: (1) GC pause > TTL → holder thinks it has lock, another acquires → split brain without fencing. (2) Clock skew between nodes → validity window miscalculation in Redlock. Mitigation: TTL > 3× p99 GC pause; fencing token on resource; use etcd lease tied to session (wall clock less relevant). Never use wall-clock expiry alone for correctness-critical sections.",
      "level": "senior"
    },
    {
      "question": "ZooKeeper vs etcd for distributed locks?",
      "answer": "Both use consensus (ZAB/Raft) for linearizable writes. Lock recipe: create ephemeral sequential node; lowest sequence holds lock; watchers notify next waiter on release. etcd: gRPC API, K8s native, lease objects with keepalive. ZooKeeper: mature Java ecosystem, session timeout = implicit lease. Neither is high-throughput — use for coordination (locks, leader election), not data plane. Session disconnect → ephemeral node deleted → lock released. Prefer over Redis when correctness matters and QPS < 10K.",
      "level": "staff"
    },
    {
      "question": "How do you handle lock contention fairly?",
      "answer": "Try-lock with exponential backoff + full jitter on failure (prevents thundering herd). Fair queue: FIFO waiters via sequential znodes (ZK) or Redis LIST BLPOP queue. Keep critical sections short — lock protects metadata, not business logic. Metrics: lock_wait_p99, hold_duration_p99, contention_rate. Alert if hold > 5s (indicates bug or missing release). Read-write lock: multiple readers OR one writer — useful for config reload.",
      "level": "staff"
    },
    {
      "question": "What breaks first at 10× lock traffic?",
      "answer": "Coordination backend write QPS — etcd/ZooKeeper linearizable writes cap ~10K/sec per cluster. Lock acquire storms during deploy (all workers restart → simultaneous acquire). Fix: shard lock namespaces across etcd clusters; use local try-lock first; increase backoff; ensure single-writer patterns where possible (Kafka partition consumer).",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — Redis SETNX locks",
      "description": "Single Redis instance. SET lock:{name} holder_id NX EX 30. Release with Lua compare-and-del. Works for cron dedup and cache coherency at low scale.",
      "components": [
        "Redis SETNX",
        "TTL auto-release",
        "Lua unlock script"
      ],
      "trigger": "Stale holder corrupts data after GC pause — need fencing or consensus"
    },
    {
      "phase": "Phase 2 — etcd/ZooKeeper with fencing",
      "description": "Lease-based locks via etcd concurrency API. Monotonic fencing tokens passed to PostgreSQL/DynamoDB writes. Fair FIFO queue for hot locks. Heartbeat renewal every TTL/3.",
      "components": [
        "etcd leases",
        "Fencing tokens",
        "FIFO wait queue",
        "Lock metrics"
      ],
      "trigger": "10K+ acquires/sec exceeds single etcd cluster; need sharding"
    },
    {
      "phase": "Phase 3 — Sharded lock service",
      "description": "Lock namespaces hashed to etcd clusters. Lock service abstraction (Java Redisson / Go concurrency). Circuit breaker when backend slow. Prefer single-writer Kafka partitions to eliminate locks where possible.",
      "components": [
        "Sharded etcd",
        "Lock service SDK",
        "Single-writer migration",
        "Chaos testing"
      ],
      "trigger": "Operational toil from lock-related incidents; migrate hot paths to partition ownership"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Lock acquire p99",
        "target": "< 5ms",
        "rationale": "Locks on critical path — every ms adds to transaction latency"
      },
      {
        "metric": "Lock service availability",
        "target": "99.99%",
        "rationale": "SPOF — if lock service down, all guarded operations block"
      },
      {
        "metric": "False exclusion rate",
        "target": "< 0.01%",
        "rationale": "Legitimate acquires rejected due to bugs or TTL misconfig"
      },
      {
        "metric": "Orphaned lock duration",
        "target": "< TTL (30s default)",
        "rationale": "Crashed holder must not block others past lease expiry"
      }
    ],
    "incidents": [
      {
        "scenario": "GC pause causes double writer",
        "detection": "Data corruption alert; two processes logged as holding same lock",
        "mitigation": "Enable fencing tokens immediately; reduce TTL; audit critical sections; migrate to etcd"
      },
      {
        "scenario": "Lock service partition — split brain",
        "detection": "etcd quorum lost; elevated lock acquire failures",
        "mitigation": "Fail closed (reject acquires) rather than fail open; wait for quorum restore; never run with minority partition granting locks"
      },
      {
        "scenario": "Hot lock — 10K waiters thundering herd",
        "detection": "lock_wait_p99 > 1s; coordination CPU spike",
        "mitigation": "FIFO queue; increase jitter; redesign to single-writer or partition ownership"
      }
    ],
    "costDrivers": [
      "etcd/ZooKeeper cluster: 3–5 nodes minimum for quorum",
      "Watch notifications: O(waiters) per release on hot locks",
      "Client heartbeat traffic: holders × (TTL/3) renewals/sec"
    ],
    "multiRegion": "Locks are inherently single-region — cross-region latency breaks lease timing. Use per-region lock namespaces; accept that global exclusion requires single consensus cluster or CRDT/idempotent design instead."
  }
} as any,
  title: "Design a Distributed Lock Manager",
  order: 29,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer about lock acquire/release semantics, TTL-based auto-release, and fencing tokens. Redlock vs ZooKeeper/etcd is the classic backend debate.</p>
          <ul>
          <li><strong>Acquire lock</strong>: A process acquires a named lock with a timeout (lease duration)</li>
          <li><strong>Release lock</strong>: The lock holder explicitly releases the lock</li>
          <li><strong>Auto-release</strong>: Lock automatically released after TTL expires (prevents deadlocks from crashed holders)</li>
          <li><strong>Mutual exclusion</strong>: At most one process holds the lock at any time</li>
          <li><strong>Reentrant locks</strong> (optional): Same process can acquire the same lock multiple times</li>
          <li><strong>Read-Write locks</strong> (optional): Multiple readers OR one writer</li>
          <li><strong>Try-lock</strong>: Non-blocking attempt to acquire; return immediately if unavailable</li>
          <li><strong>Lock metadata</strong>: See who holds the lock, when it was acquired, when it expires</li>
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
          <p>Your interviewer will care most about correctness under network partition on this problem. Fencing tokens prevent stale lock holders from writing — mention them before diving into Redis SET NX.</p>
          <ul>
          <li><strong>Correctness</strong>: The lock MUST provide mutual exclusion: this is the primary requirement</li>
          <li><strong>High Availability</strong>: Lock service must be highly available (SPOF means entire system blocks)</li>
          <li><strong>Low Latency</strong>: Lock acquisition in &lt; 5 ms p99</li>
          <li><strong>Fault Tolerant</strong>: Survive node failures without leaving orphaned (permanently held) locks</li>
          <li><strong>Deadlock Prevention</strong>: Auto-release via TTL prevents permanent deadlocks</li>
          <li><strong>Fairness</strong>: Optional: FIFO ordering for lock waiters</li>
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
          <p>Distributed locks are lightweight: the challenge is <strong>correctness</strong>, not scale.</p>
          <p>Lock contention rate and hold duration tell you whether Redis or etcd fits. Often light math for this problem.</p>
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
            <p className="text-sm text-muted">In the room: ask when optimistic concurrency (version column) beats a distributed lock — locks are not always the right tool.</p>
          </div>
          <p>
            Walk your interviewer through the diagram by acquire path. A client requests a named lock; the lock service atomically sets a key with TTL (Redis SET NX EX or an etcd lease).
            On success, it returns a monotonically increasing fencing token. Before writing to the protected resource, the client presents the token — stale holders are rejected even if their lock has not yet expired.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <section>
            <h3>Approach 1: Single Redis Node (Fastest but Weakest)</h3>
            <CodeBlock language="text" code={`ACQUIRE:  SET lock:{name} {owner_id} NX EX {ttl_seconds}
  NX = only set if Not eXists (atomic), EX = expire after ttl_seconds
  Returns "OK" → lock acquired, nil → lock held by someone else

RELEASE:  (must be atomic — use Lua script)
  if redis.call("GET", key) == owner_id then
      return redis.call("DEL", key)
  else
      return 0  -- not the lock holder; don't delete!
  end`} />
          </section>

          <section>
            <h3>Approach 2: Redlock Algorithm (Distributed Redis: Safer)</h3>
            <CodeBlock language="text" code={`Redlock — 5 Independent Redis Nodes:
1. Record start time
2. Attempt SET key uuid NX PX ttl on all 5 nodes (in parallel)
3. Count successes: if >= 3 nodes succeed AND elapsed time < TTL → lock held
4. If quorum not reached, release on all nodes immediately

Survives up to 2 out of 5 Redis instances failing`} />
          </section>

          <section>
            <h3>Approach 3: ZooKeeper-Based Lock (Strongest Correctness)</h3>
            <CodeBlock language="text" code={`Lock path: /locks/resource-name/
Algorithm:
1. Create ephemeral sequential znode under /locks/{resource}/
2. Get all children
3. If your znode has the lowest sequence number → you hold the lock
4. If not → set a watch on the znode with the next-lower sequence number
5. When that znode is deleted → you're notified → recheck
6. To release: delete your znode
7. If client crashes: ephemeral znode auto-deleted`} />
          </section>

          <section>
            <h3>Approach 4: etcd-Based Lock (Modern Alternative)</h3>
            <CodeBlock language="go" code={`lease, _ := client.Grant(ctx, 30)  // 30-second TTL lease
_, err := client.Put(ctx, "/locks/resource", "owner-id", clientv3.WithLease(lease.ID))`} />
          </section>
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
            Lock acquisition, TTL safety, and fencing tokens are the three concepts to nail.
          </p>
          <section>
            <h3>Redlock vs ZooKeeper vs etcd: When to Use Which</h3>
            <p><strong>Redis SET NX</strong>: single-node, &lt;1ms, but no fencing token and async replication can lose locks on failover. Use for non-critical coordination only.</p>
            <p><strong>Redlock</strong>: quorum on 5 independent Redis nodes; survives 2 failures. Martin Kleppmann critique: clock drift + GC pauses can still cause dual holders: always pair with <strong>fencing tokens</strong> on the protected resource.</p>
            <p><strong>ZooKeeper / etcd</strong>: consensus-backed; ephemeral znodes / leases auto-release on session expiry. Built-in monotonic fencing (zxid / revision). Use for leader election, config locks, and anything protecting shared mutable state.</p>
          </section>
          <section>
            <p>Fencing tokens are what make locks actually safe — without them, stale holders can still write.</p>
            <h3>Fencing Tokens (Critical for Correctness)</h3>
            <CodeBlock language="text" code={`Without fencing:
  Client A acquires lock → GC pause → TTL expires
  Client B acquires lock → writes to storage
  Client A wakes up → still thinks it holds lock → corrupts B's write

With fencing:
  Lock service returns token=33 (monotonic)
  Storage rejects writes with token <= last_seen_token (32)
  Client A's stale write (token=33) rejected if B already wrote with token=34`} />
          </section>
          <section>
            <p>Correctness under partition is what interviewers probe on lock problems.</p>
            <h3>Lock Granularity &amp; Hold Time</h3>
            <ul>
              <li><strong>Coarse lock</strong> (whole table): simple but kills throughput</li>
              <li><strong>Row-level lock</strong>: higher concurrency; watch for deadlock if acquiring multiple rows</li>
              <li><strong>Keep TTL short</strong> (10–30s) + heartbeat extend for long work: limits blast radius of crashed holder</li>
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
          <p>Acquire, renew, and release lock endpoints with fencing token in response.</p>
          <section>
            <h3>Acquire Lock</h3>
            <CodeBlock language="text" code={`acquire(lock_name: string, owner_id: string, ttl_ms: int)
  → {acquired: bool, lock_token: string, expires_at: timestamp}

// With blocking wait
acquire_blocking(lock_name, owner_id, ttl_ms, wait_timeout_ms)

// Non-blocking try
try_acquire(lock_name, owner_id, ttl_ms)
  → {acquired: bool} (returns immediately)`} />
          </section>

          <section>
            <h3>Release / Extend / Info</h3>
            <CodeBlock language="text" code={`release(lock_name, lock_token) → {released: bool}
extend(lock_name, lock_token, additional_ttl_ms) → {extended: bool, new_expires_at}
info(lock_name) → {held, owner, acquired_at, expires_at}`} />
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
          <p>Lock keys in Redis with TTL; fencing token counter per resource.</p>
          <section>
            <h3>Redis Lock Entry</h3>
            <CodeBlock language="text" code={`Key:    lock:{resource_name}
Value:  {owner_id}:{uuid_token}    // identifies who holds it
TTL:    30 seconds (configurable)`} />
          </section>

          <section>
            <h3>ZooKeeper Lock Structure</h3>
            <CodeBlock language="text" code={`/locks/
  /resource-A/
    /lock-0000000001    (ephemeral sequential)
    /lock-0000000002
  /resource-B/
    /lock-0000000001`} />
          </section>

          <section>
            <h3>Fencing Token</h3>
            <CodeBlock language="text" code={`On lock acquisition, increment a global counter:
  fencing_token = INCR global:fence:{lock_name}

When making the protected operation (e.g., writing to DB):
  Include fencing_token in the request
  Storage server rejects requests with fencing_token < last_seen_token`} />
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
          <section>
            <h3>The Martin Kleppmann Problem (Zombie Lock Holders)</h3>
            <CodeBlock language="text" code={`Scenario:
1. Client A acquires lock (TTL=30s)
2. Client A starts a long GC pause (60 seconds!)
3. Lock auto-expires at 30s
4. Client B acquires the lock
5. Client A wakes up, thinks it still holds the lock
6. BOTH A and B operate on the shared resource → DATA CORRUPTION

Solution: Fencing Tokens
  T=0:   Client A acquires lock, gets fencing_token = 33
  T=31:  Client B acquires lock, gets fencing_token = 34
  T=60:  Client A wakes up, sends write with fencing_token = 33
  Storage server: "fencing_token 33 < last_seen 34 → REJECT"`} />
          </section>

          <ContentTable headers={["Concern", "Solution"]} rows={faultToleranceRows} />

          <section>
            <h3>Choosing the Right Approach</h3>
            <ContentTable
              headers={["Scenario", "Recommendation"]}
              rows={[
                { scenario: "Efficiency lock (cache dedup, non-critical)", recommendation: "Single Redis SET NX EX" },
                { scenario: "Correctness lock (billing, inventory)", recommendation: "ZooKeeper or etcd — consensus-backed" },
                { scenario: "Middle ground (important but not financial)", recommendation: "Redlock (5 independent Redis)" },
              ]}
            />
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
          <p>Redlock debate, lease renewal, and lock ordering to prevent deadlocks.</p>
          <section>
            <h3>Lock Renewal / Heartbeat Pattern</h3>
            <CodeBlock language="text" code={`Lock acquired with TTL = 30s
Background thread: Every 10s, extend lock by 30s
If holder crashes → thread stops → lock expires naturally
(Redisson implements this as RLock)`} />
          </section>

          <section>
            <h3>Read-Write Locks</h3>
            <ul>
              <li><strong>Read lock</strong>: Multiple readers allowed simultaneously</li>
              <li><strong>Write lock</strong>: Exclusive: no readers or other writers</li>
              <li>ZooKeeper: Read locks don't block other reads; write lock blocks all</li>
            </ul>
          </section>

          <section>
            <h3>Distributed Semaphore</h3>
            <p>Generalization: Allow N concurrent holders (not just 1). ZooKeeper: Allow lock if count of existing children &lt; N. Redis: <code>DECR semaphore:{"{name}"}; if result &gt;= 0 → acquired</code>.</p>
          </section>

          <section>
            <h3>Advisory vs. Mandatory Locks</h3>
            <ul>
              <li><strong>Advisory</strong>: Lock is cooperative: processes must voluntarily check the lock</li>
              <li><strong>Mandatory</strong>: Enforced by the system (e.g., DB row locks). Cannot be bypassed</li>
              <li>Distributed locks are almost always <strong>advisory</strong></li>
            </ul>
          </section>

          <section>
            <h3>When NOT to Use Distributed Locks</h3>
            <p>
              Locks add latency, failure modes, and operational toil. Prefer alternatives when contention is low or
              ownership is naturally partitionable: <strong>idempotent consumers</strong> with dedup keys,
              <strong>optimistic concurrency</strong> (version column / CAS), <strong>leader election</strong> for
              singleton cron, or <strong>partition ownership</strong> (Kafka partition = single writer). Use locks only
              when multiple workers must exclude each other on the same mutable resource and fencing tokens are feasible.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>FR/NFR and lock use cases (3 min)</li>
                <li>Redis SET NX EX vs Redlock vs ZooKeeper (8 min)</li>
                <li>Lease TTL and heartbeat renewal (5 min)</li>
                <li>Fencing tokens for stale holder prevention (5 min)</li>
                <li>Optimistic concurrency as lock alternative (4 min)</li>
              </ul>
            </li>
              <li>Start with use cases: inventory decrement, leader election, cron singleton — not every coordination need requires a lock.</li>
              <li>Compare Redis Redlock vs ZooKeeper/etcd ephemeral sequential nodes — trade speed for fencing-token safety.</li>
              <li>Explain lease TTL + heartbeat renewal so crashed holders auto-release without manual intervention.</li>
              <li>Cover fencing tokens to prevent stale lock holders from writing after losing the lease.</li>
              <li>Mention when optimistic concurrency (version column) beats a distributed lock for low-contention writes.</li>
              <li>Common pitfall: Redis lock without fencing token — a paused process can resume and corrupt shared state after TTL expiry.</li>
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
          <p>Your interviewer will push on lock implementation correctness. Walk through Redlock vs etcd vs ZooKeeper and state what you&apos;d pick for inventory decrement.</p>
          <section>
            <h3>Comparison Summary</h3>
            <ContentTable
              headers={["Feature", "Redis SET NX", "Redlock", "ZooKeeper", "etcd"]}
              rows={comparisonRows}
            />
          </section>

          <section>
            <h3>Redlock Algorithm: Step-by-Step</h3>
            <CodeBlock language="text" code={`Lock acquisition for resource "inventory:item-42":
  Generate: lock_key = "lock:inventory:item-42", owner_id = UUID "abc-123", ttl = 10s
  
  Send SET lock_key abc-123 NX PX 10000 to ALL 5 Redis instances (in parallel)
  3 out of 5 respond OK → majority →
  
  Compute validity: elapsed = 50ms, validity = ttl - elapsed - clock_drift_bound
  validity > 0 → LOCK ACQUIRED`} />
          </section>

          <section>
            <h3>ZooKeeper Lock: Why It's Stronger (and Slower)</h3>
            <CodeBlock language="text" code={`Why ZK is correct:
  - ZAB consensus: CREATE is linearizable → total order guaranteed
  - Ephemeral: if client crashes → session expires → znode deleted → lock released
  - No TTL needed: session heartbeat (not wall clock) determines liveness
  - No clock drift problem: ZK uses logical ordering, not timestamps

Performance:
  Acquire: 2 ZK operations → ~15-20ms
  Release: 1 ZK operation → ~5-10ms
  Compare: Redis SET NX → ~0.5ms`} />
          </section>

          <section>
            <h3>Lock Renewal: The Watchdog Pattern</h3>
            <CodeBlock language="text" code={`main_thread:
  lock = acquire("resource-X", ttl=30s)
  watchdog = start_renewal_thread(lock, renewal_interval=10s)
  do_critical_work()  // may take 45 seconds
  watchdog.stop()
  lock.release()

renewal_thread (runs every 10 seconds):
  success = extend_lock(lock.key, lock.owner_id, new_ttl=30s)
  if not success: signal_main_thread_to_abort()`} />
          </section>

          <section>
            <h3>Decision Tree: When to Use Each Approach</h3>
            <CodeBlock language="text" code={`Is correctness critical (financial, inventory)?
  YES → ZooKeeper or etcd + fencing tokens
  NO → Continue below

Is latency critical (< 1ms)?
  YES → Single Redis SET NX (if operations are idempotent)
  NO → Continue below

Do you need to survive Redis failover?
  YES → Redlock (5 independent Redis) + fencing tokens for critical ops
  NO → Single Redis SET NX is sufficient

Summary:
  "This is just to avoid redundant work" → Single Redis, no fencing
  "This protects a database write" → Redlock + fencing token
  "This involves money" → ZooKeeper/etcd + fencing token, always`} />
          </section>
        </div>
      ),
    },
  ],
};
