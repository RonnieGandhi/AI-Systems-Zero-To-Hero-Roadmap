import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, Formula, FlowList } from "@/content/components";

const capacityRows = [
  { metric: "Active locks", calculation: "Given concurrent workflows", value: "1M" },
  { metric: "Lock operations / sec", calculation: "Given peak", value: "100K" },
  { metric: "Avg lock hold time", calculation: "Typical lease", value: "5 seconds" },
  { metric: "Lock metadata size", calculation: "owner + token + TTL", value: "200 bytes" },
  { metric: "Total memory", calculation: "1M x 200B", value: "200 MB" },
];

const faultToleranceRows = [
  { concern: "Lock holder crashes", solution: "TTL auto-expires the lock lease, and ZooKeeper ephemeral znodes are automatically deleted upon session loss" },
  { concern: "Network partition", solution: "ZooKeeper and etcd require quorum for linearizable lock updates. Redlock relies on quorum and timing assumptions and does not provide consensus-level split-brain guarantees" },
  { concern: "Clock drift (Redlock)", solution: "Enforce bounded clock drift assumptions and deduct a drift safety margin from the TTL validity window" },
  { concern: "GC pause extends past TTL", solution: "Storage-level fencing tokens reject stale writes from holders whose leases expired during a pause" },
  { concern: "Split-brain multiple holders", solution: "Consensus-backed coordination engines (ZooKeeper and etcd) enforce strict linearizable ownership" },
  { concern: "Deadlock", solution: "Bounded lease TTLs guarantee automatic lock reclamation if an executor crashes before releasing" },
];

const comparisonRows = [
  { feature: "Consistency", redis: "Single node only. replica failover can lose locks", redlock: "No consensus linearizability guarantee", zk: "Strong (ZAB consensus)", etcd: "Strong (Raft consensus)" },
  { feature: "Latency", redis: "< 1 ms", redlock: "~5-10 ms", zk: "~5-20 ms", etcd: "~5-10 ms" },
  { feature: "Complexity", redis: "Minimal", redlock: "Moderate", zk: "High (JVM tuning and session management)", etcd: "Moderate" },
  { feature: "Fairness", redis: "No", redlock: "No", zk: "Application implemented with sequential znodes", etcd: "Application implemented with revision-ordered queue" },
  { feature: "Auto-release", redis: "TTL", redlock: "TTL", zk: "Ephemeral znode session timeout", etcd: "Lease TTL heartbeat" },
  { feature: "Fencing token", redis: "External ordered source required", redlock: "External ordered source required", zk: "Application derived from ordered znode transaction or sequence", etcd: "Application derived from monotonic revision" },
];

export const content: ProblemContent = {
  slug: "29-distributed-lock-manager",
  quickCard: {
    kind: "hld",
    archetype: "A mutual exclusion primitive built on expiring leases, where safety comes from fencing tokens that the storage layer enforces, not from the lock service alone.",
    decisions: [
      { choice: "Fencing token checked by the storage engine", why: "A holder paused past its TTL wakes up and writes. Storage rejects token 33 once it has seen 34." },
      { choice: "etcd or ZooKeeper for correctness locks", why: "Raft and ZAB give linearizable ownership. Redlock rests on quorum and timing assumptions, so dual holders remain possible." },
      { choice: "Single Redis `SET NX EX` for advisory locks only", why: "It is sub-millisecond and fine for cache stampede dedup, but replica failover can lose locks and no fencing token exists." },
      { choice: "30 second lease with a watchdog renewing every 10", why: "A crashed holder frees the lock within one TTL, while long critical sections keep ownership by heartbeat." },
      { choice: "Sequential znodes for fair FIFO queueing", why: "Each waiter watches only the znode below it, so order is preserved and starvation is avoided under contention." },
    ],
    numbers: [
      { label: "peak lock operations per second", value: "100K" },
      { label: "active locks", value: "1M" },
      { label: "lock acquire p99 target", value: "< 5ms" },
      { label: "lock service availability", value: "99.99%" },
    ],
    failures: [
      { what: "A GC pause lets two workers write at once", fix: "Turn on storage level fencing token validation, shorten lease TTLs, and move correctness locks to etcd." },
      { what: "A network partition costs the lock service its quorum", fix: "Fail closed by rejecting acquires, so a minority partition never grants a lock, and wait for quorum to return." },
      { what: "A contested lock triggers a thundering herd", fix: "Use FIFO wait queues and randomized jittered retries, then redesign hot workflows around single writer partition ownership." },
    ],
    followUps: [
      "Redlock got a 3 of 5 quorum. Why is that still unsafe for a ledger write?",
      "Could optimistic concurrency or Kafka partition ownership replace the lock here?",
      "Lock traffic outgrows one etcd cluster. How do you scale the service?",
    ],
  },
  stars: 4,
  category: "infrastructure",
  difficulty: "medium",
  companies: ["Uber", "Google", "Amazon", "Microsoft"],
  relatedConcepts: ["07-cap-theorem-and-consistency-models", "08-replication-failover-and-leader-election", "13-redis-patterns-for-interview-systems", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "29-distributed-lock-manager",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "A correctness first primitive: master lease based locks, the rationale behind Martin Kleppmann's critique of TTL only leases, and fencing tokens enforced at the storage tier.",
      "arch50": "Compare Redlock against consensus backed etcd and ZooKeeper ephemeral znodes, addressing bounded clock drift, long GC pauses exceeding TTLs, and fair FIFO lock queues.",
      "arch75": "At the staff level, evaluate when single node or Redlock Redis locks suffice, such as cache stampede deduplication, vs when Raft or Paxos consensus is mandatory, such as financial ledger mutations, and guarantee multi holder prevention using monotonic fencing tokens."
    },
    "preamble": {
      "prompt": "Design a distributed lock manager that provides mutual exclusion across processes in a cluster. Support lease based locks with TTL, fencing tokens, and high availability without permanent deadlocks.",
      "clarifyingQuestions": [
        {
          "question": "What correctness level is required: best effort coherency or linearizable mutual exclusion?",
          "why": "Redis Redlock is contested for financial paths because etcd or ZooKeeper is required when a stale holder can corrupt durable state."
        },
        {
          "question": "What is the expected lock acquire QPS and hold duration?",
          "why": "A 10,000 acquires/sec workload with 50ms hold times requires connection pooling, whereas long-held locks require background heartbeat renewal. Treat 10,000 QPS as an illustrative workload threshold rather than a universal backend limit."
        },
        {
          "question": "Does the protected resource support fencing tokens?",
          "why": "Without a storage-layer token check, an expired lease holder can still write, making fencing mandatory for linearizable correctness."
        },
        {
          "question": "Is fairness required or is best effort acquisition acceptable?",
          "why": "FIFO wait queues prevent starvation but add coordination overhead compared to try lock with backoff."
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
        "Workflow and saga orchestration, as explored in Workflow Orchestration with Temporal, because locks serve as a mutual exclusion primitive rather than a workflow orchestrator",
        "Multi region active active lock federation unless staff asks"
      ],
      "assumptions": [
        "Distributed systems interview prioritizing linearizable correctness under network partition and node failures",
        "Clarify consistency vs availability trade offs before deciding on quorum topologies",
        "The engineering team can provision managed Kafka, etcd, or RDS clusters, allowing interview focus on application semantics"
      ]
    },
    "probes": [
      {
        "question": "Explain Redlock and why it remains controversial.",
        "answer": "Redlock attempts to acquire a lock across N independent Redis master nodes with a TTL, requiring a quorum of N/2 + 1 nodes to succeed within a validity window that subtracts an assumed clock drift buffer from the TTL before the lock is considered held, releasing on all nodes when done. As Martin Kleppmann highlighted, Redlock is vulnerable to timing anomalies: a process can experience a stop the world garbage collection pause, allow its TTL to expire, and wake up while another process has legally acquired the lock, resulting in concurrent writes without the paused holder realizing it lost ownership. Because Redlock lacks monotonic fencing tokens, a stale holder can corrupt durable state. Redlock is acceptable for advisory tasks like cache stampede deduplication or idempotent cron execution where duplicate runs are harmless, but unacceptable for non-idempotent operations like financial ledger writes or inventory reservation without storage level compare-and-swap checks.",
        "level": "senior"
      },
      {
        "question": "How do fencing tokens prevent stale lock holder writes?",
        "answer": "A lock service must issue a strictly monotonically increasing fencing token with each grant. The token can come from an etcd revision or another independently strongly ordered sequence source. The client includes this token with every write request to the storage engine (for example, UPDATE account SET balance = 100 WHERE id = 1 AND fencing_token < 42). The storage engine records the maximum token seen to date and rejects any mutation containing a token less than or equal to that maximum. Even if a stale lock holder wakes up believing it still owns the lock, its lower token causes the storage engine to drop the write. Fencing is effective only when the token source is sufficiently ordered for the required correctness level and the protected storage engine enforces the token itself rather than relying on the lock service alone.",
        "level": "senior"
      },
      {
        "question": "How do lease based locks work and what goes wrong with clock drift?",
        "answer": "A lease based lock grants ownership for a bounded TTL duration, such as 30 seconds, while a background watchdog thread sends heartbeats at one-third of the TTL interval to extend the lease. If the holder crashes, the lease expires naturally and frees the lock. However, two primary failure modes exist: first, a garbage collection pause exceeding the TTL allows the lock to expire and be granted to another client, creating a split-brain condition unless prevented by fencing tokens. Second, non-monotonic wall-clock jumps between nodes can corrupt Redlock validity calculations. Mitigations require provisioning TTLs greater than three times the p99 GC pause duration, enforcing storage level fencing tokens, and binding leases to active heartbeat sessions (as implemented in etcd) rather than relying on wall-clock expiration alone.",
        "level": "senior"
      },
      {
        "question": "How do ZooKeeper and etcd compare for distributed locking?",
        "answer": "Both systems rely on consensus protocols, ZAB in ZooKeeper and Raft in etcd, to deliver linearizable writes. In a classic lock recipe, a client creates an ephemeral sequential node. The client with the lowest sequence number owns the lock, while subsequent clients place event watches on the immediate preceding node to receive notifications upon release. etcd provides a modern gRPC API, native Kubernetes integration, and first-class lease objects with automated keepalive heartbeats. ZooKeeper offers a mature ecosystem where session timeouts serve as implicit leases. Neither engine is designed for ultra high throughput data plane workloads. Treat 10,000 QPS as an illustrative planning threshold rather than a universal limit, and size the coordination cluster from measured write latency, request size, storage, and quorum behavior.",
        "level": "staff"
      },
      {
        "question": "How do you handle lock contention fairly?",
        "answer": "High contention can be mitigated using non blocking try lock with exponential backoff and randomized full jitter to prevent thundering herds. When strict FIFO ordering is required, fair wait queues can be constructed using sequential znodes in ZooKeeper or ordered wait queues in etcd. Critical sections must be kept minimal by using locks strictly to guard shared metadata rather than long running application logic. Teams should track p99 wait times, p99 hold durations, and contention rates, alerting whenever lock hold times exceed 5 seconds. Read-write locks allow concurrent readers while ensuring exclusive access for writers, which is especially useful for dynamic configuration reloads.",
        "level": "staff"
      },
      {
        "question": "What breaks first when lock traffic scales by 10x?",
        "answer": "The coordination consensus cluster can become the first bottleneck as linearizable write traffic rises, depending on hardware, request size, storage, quorum behavior, and workload. Additionally, deployment restarts trigger stampede storms where hundreds of workers reboot and contend for identical locks simultaneously. Solutions include sharding lock namespaces across independent etcd clusters, checking local in-process try locks before contacting the network, increasing jittered backoff, and refactoring shared writes to partitioned single writer streams like Kafka partition consumers.",
        "level": "senior"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: Single Redis instance with SETNX locks",
        "description": "Single Redis instance executing SET lock:{name} holder_id NX EX 30, released via Lua compare-and-delete scripts. Suitable for cron deduplication and advisory caching at moderate scale.",
        "components": [
          "Redis SETNX",
          "TTL auto-release",
          "Lua unlock script"
        ],
        "trigger": "A stale lock holder corrupts shared data following a long GC pause, necessitating monotonic fencing tokens and consensus coordination."
      },
      {
        "phase": "Phase 2: etcd and ZooKeeper with fencing tokens",
        "description": "Lease-based locks via etcd concurrency APIs with monotonically ordered fencing tokens passed to PostgreSQL or DynamoDB write paths, where the storage layer enforces the token. Fair FIFO queue manages contested locks, and heartbeat threads renew leases every TTL/3.",
        "components": [
          "etcd leases",
          "Fencing tokens",
          "FIFO wait queue",
          "Lock metrics"
        ],
        "trigger": "Lock acquisition volume approaches the tested throughput or latency budget of a single consensus cluster. Around 10,000 QPS is an illustrative threshold for this scenario, not a universal limit."
      },
      {
        "phase": "Phase 3: Sharded lock service and partition ownership",
        "description": "Lock namespaces hashed across independent etcd clusters with SDK abstractions like Java Redisson or Go concurrency libraries. Circuit breakers protect backends, while hot paths migrate to single writer Kafka partitions to eliminate locks entirely.",
        "components": [
          "Sharded etcd",
          "Lock service SDK",
          "Single-writer migration",
          "Chaos testing"
        ],
        "trigger": "Operational complexity from distributed locking incidents leads the team to replace lock coordination with partition ownership."
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Lock acquire p99",
          "target": "< 5ms",
          "rationale": "Locks reside on the critical transaction path where every millisecond directly degrades end to end latency."
        },
        {
          "metric": "Lock service availability",
          "target": "99.99%",
          "rationale": "The lock manager acts as a single point of failure because an outage blocks all guarded write paths."
        },
        {
          "metric": "False exclusion rate",
          "target": "< 0.01%",
          "rationale": "Legitimate acquire attempts rejected due to transient bugs or misconfigured TTL parameters."
        },
        {
          "metric": "Orphaned lock duration",
          "target": "< TTL (30s default)",
          "rationale": "A crashed lock holder must never block competing workers past its provisioned lease expiry."
        }
      ],
      "incidents": [
        {
          "scenario": "GC pause causes double writer",
          "detection": "Data corruption alert where two distinct worker processes are logged as holding the identical lock concurrently.",
          "mitigation": "Enable storage level fencing token validation immediately, shorten lease TTLs, audit critical sections, and migrate to etcd."
        },
        {
          "scenario": "Lock service partition causing split-brain risk",
          "detection": "Loss of etcd quorum accompanied by an elevated volume of rejected lock acquire attempts.",
          "mitigation": "Fail closed by rejecting acquires rather than failing open, wait for quorum restoration, and ensure minority partitions never grant locks."
        },
        {
          "scenario": "Contested lock triggers a thundering herd",
          "detection": "Lock wait p99 latency spikes above 1 second alongside coordination CPU saturation.",
          "mitigation": "Enforce FIFO wait queues, increase randomized retry jitter, and redesign contested workflows toward single writer partition ownership."
        }
      ],
      "costDrivers": [
        "Consensus cluster footprint requiring 3 to 5 nodes minimum for Raft or Paxos quorum",
        "Watch event notifications scaling with O(waiters) per lock release on contested resources",
        "Client heartbeat renewal overhead scaling with holders multiplied by (TTL/3) renewal requests per second"
      ],
      "multiRegion": "Locks should normally be scoped to a single region because cross region WAN latency increases lease and quorum latency. If global mutual exclusion is required, use a globally consistent coordination authority or redesign the workflow around idempotent or partitioned ownership semantics."
    }
  },
  title: "Design a Distributed Lock Manager",
  order: 29,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by clarifying lock acquisition semantics, TTL lease expirations, and storage-tier fencing tokens before comparing Redis Redlock with consensus engines like ZooKeeper or etcd.</p>
          <ul>
            <li><strong>Acquire Lock</strong>: A client process acquires a named lock with a specified lease duration (TTL) and timeout.</li>
            <li><strong>Release Lock</strong>: The verified lock owner explicitly releases the lock upon completing its critical section.</li>
            <li><strong>Automatic Expiration</strong>: Locks automatically release after their TTL expires to prevent deadlocks when an executor crashes.</li>
            <li><strong>Mutual Exclusion</strong>: At most one process can hold an exclusive lock on a named resource at any given moment.</li>
            <li><strong>Reentrant Locking</strong> (optional): The same owner identity can acquire the lock recursively without causing a self-deadlock.</li>
            <li><strong>Read-Write Separation</strong> (optional): Support concurrent shared read locks alongside exclusive single writer locks.</li>
            <li><strong>Non-Blocking Try-Lock</strong>: Immediate acquisition attempt that returns failure rather than blocking when contested.</li>
            <li><strong>Lock Inspection</strong>: Query which owner holds the lock, when it was acquired, and its remaining lease duration.</li>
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
          <p>Interviewers focus heavily on correctness under network partitions. Storage-level fencing tokens prevent stale lock holders from writing, making them essential to establish before discussing Redis SET NX.</p>
          <ul>
            <li><strong>Linearizable Correctness</strong>: For correctness-critical resources whose storage layer enforces fencing, the coordination system must provide linearizable ownership semantics across node failures and network partitions.</li>
            <li><strong>High Availability</strong>: Target high availability (99.99%) through multi node consensus quorums and tested failover, because a lock service outage halts critical transactions.</li>
            <li><strong>Low Latency</strong>: Deliver sub-5ms p99 lock acquisition latency to avoid bottlenecking downstream business logic.</li>
            <li><strong>Fault Tolerance</strong>: Survive node and network partition failures without stranding orphaned locks or granting split-brain ownership.</li>
            <li><strong>Deadlock Prevention</strong>: Automated lease expiration ensures that crashed holders cannot block progress indefinitely.</li>
            <li><strong>Fairness</strong>: Provide optional FIFO ordering for queued lock waiters to prevent starvation under heavy contention.</li>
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
          <p>Distributed lock systems are bounded by correctness rather than high storage volume. Memory demands are modest because lock metadata is compact, but throughput and hold durations dictate whether an in-memory datastore or a consensus cluster fits. The 1M active-lock figure and 100K operations/sec peak are independent capacity assumptions. At a steady 5-second average hold time, 100K new acquisitions/sec would imply roughly 500K concurrently held locks, so the 1M active-lock target represents additional burstiness, other operation types, or peak headroom.</p>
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
            <p className="text-sm text-muted">In the room: evaluate whether optimistic concurrency with version columns or database-level record locks beats a distributed lock manager, because external locks add significant operational complexity.</p>
          </div>
          <p>
            Walk your interviewer through the architecture along the acquire request path. A client submits a named lock request to the lock manager, which atomically registers the lease with an associated TTL using Redis SET NX EX or an etcd lease. For correctness-critical modes, the coordination backend must also provide a sufficiently ordered source for a monotonically increasing fencing token. Prior to applying state changes, the client presents this fencing token to the protected storage engine, which rejects any operation bearing an outdated token even if a previous lock holder resumes execution. A basic single-node Redis lock does not inherently provide such a fencing token.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <section>
            <h3>Approach 1: Single Redis Node (Fastest but Weakest)</h3>
            <p>Acquire the lock atomically:</p>
            <CodeBlock language="redis" code={`SET lock:{name} {owner_id} NX EX {ttl_seconds}`} />
            <p>
              <code>NX</code> means only set if Not eXists (atomic), and <code>EX</code> means expire after <code>ttl_seconds</code>. Redis returns <code>&quot;OK&quot;</code> if the lock is acquired, or <code>nil</code> if the lock is already held by someone else.
            </p>
            <p>Release must be executed atomically using a Lua script:</p>
            <CodeBlock language="lua" code={`if redis.call("GET", KEYS[1]) == ARGV[1] then
    return redis.call("DEL", KEYS[1])
else
    return 0  -- not the lock holder, so abort deletion
end`} />
          </section>

          <section>
            <h3>Approach 2: Redlock Algorithm (Distributed Redis Quorum)</h3>
            <p>Set up Redlock across 5 independent Redis nodes:</p>
            <FlowList
              items={[
                { title: "Record initial start timestamp", children: "Capture the time before acquisition begins." },
                { title: "Attempt acquisition on every node", children: "Attempt SET key uuid NX PX ttl on all 5 nodes, preferably in parallel to reduce elapsed time." },
                { title: "Count successful responses", children: "If >= 3 nodes respond OK and elapsed time < TTL, the lock is held." },
                { title: "Release after quorum failure", children: "If majority quorum is not reached, dispatch DEL commands to all 5 nodes immediately." },
              ]}
            />
            <p>
              <strong>Fault tolerance:</strong> Redlock can still form a 3-node quorum after 2 host failures, assuming the remaining nodes are reachable and the algorithm&apos;s timing assumptions hold.
            </p>
          </section>

          <section>
            <h3>Approach 3: ZooKeeper-Based Lock (Strongest Consensus Correctness)</h3>
            <p>The lock path is <code>/locks/resource-name/</code>.</p>
            <FlowList
              items={[
                { title: "Create", children: "Create an ephemeral sequential znode under /locks/{resource}/." },
                { title: "Query", children: "Query all existing child znodes in the path." },
                { title: "Check ownership", children: "If your znode owns the lowest sequence number, you hold the lock." },
                { title: "Watch", children: "Otherwise, place an event watch on the znode with the next-lower sequence number." },
                { title: "Recheck", children: "When that watched znode is deleted, receive event notification and recheck sequence." },
                { title: "Release", children: "Delete your assigned znode." },
                { title: "Recover from a crash", children: "If the client process crashes, the ZooKeeper session expires and auto-deletes the ephemeral znode." },
              ]}
            />
          </section>

          <section>
            <h3>Approach 4: etcd-Based Lock (Modern Raft Alternative)</h3>
            <CodeBlock language="go" code={`// Grant a 30-second TTL lease
lease, _ := client.Grant(ctx, 30)

// Put key with lease attachment, which auto-expires if heartbeats cease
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
            Lock acquisition mechanics, lease safety margins, and storage-tier fencing tokens represent the core architectural pillars of distributed coordination.
          </p>
          <section>
            <h3>Redlock vs ZooKeeper vs etcd: When to Use Which</h3>
            <p>
              Selecting the appropriate coordination backend requires matching system safety requirements with latency and operational constraints.
            </p>
            <ul>
              <li><strong>Redis SET NX</strong>: Single-node execution delivers sub-millisecond latency, but lacks fencing token generation while asynchronous replica replication risks losing active locks during failover. Suitable strictly for advisory coordination.</li>
              <li><strong>Redlock</strong>: Gathers quorum across 5 independent Redis master nodes to survive up to 2 host outages. However, timing anomalies like clock drift and long GC pauses can still cause dual holders, requiring mandatory pairing with storage-layer fencing tokens.</li>
              <li><strong>ZooKeeper and etcd</strong>: Consensus backed engines where ephemeral znodes or lease objects auto release upon session loss. Their ordered metadata can be used to derive fencing tokens, but the protected storage engine must enforce those tokens.</li>
            </ul>
          </section>

          <section>
            <h3>Fencing Tokens (Critical for Correctness)</h3>
            <p>
              When the token source is strictly ordered and the protected storage engine enforces it, fencing tokens protect against stale writes during timing anomalies. Without storage enforcement, a stale lock holder whose lease expired during a pause can still issue corrupting writes to persistent storage.
            </p>
            <h4>Execution without fencing tokens</h4>
            <FlowList
              items={[
                { title: "Client A acquires", children: "Client A acquires a lock with 30s TTL." },
                { title: "Client A pauses", children: "Client A enters a 60s stop the world garbage collection pause." },
                { title: "The lease expires", children: "The lock TTL expires at T=30s." },
                { title: "Client B writes", children: "Client B acquires the released lock and writes updated state to storage." },
                { title: "Client A overwrites", children: "Client A wakes up, mistakenly believes it still holds the lock, and overwrites Client B's update." },
              ]}
            />
            <h4>Execution with fencing tokens</h4>
            <FlowList
              items={[
                { title: "Token 33", children: "The lock service issues monotonic fencing token 33 to Client A." },
                { title: "The lease expires", children: "Client A pauses, and the lock expires at T=30s." },
                { title: "Token 34", children: "Client B acquires the lock and receives monotonic fencing token 34." },
                { title: "Client B writes", children: "Client B writes to storage with token 34, causing storage to record last_seen_token = 34." },
                { title: "Client A resumes", children: "Client A wakes up and attempts to write with token 33." },
                { title: "Storage rejects the stale write", children: "The storage server evaluates token (33 <= 34) and rejects Client A's stale write." },
              ]}
            />
          </section>

          <section>
            <h3>Lock Granularity and Hold Time</h3>
            <p>
              Lock granularity directly dictates system concurrency and partition resilience, requiring careful trade-offs between contention overhead and deadlock risk.
            </p>
            <ul>
              <li><strong>Coarse-Grained Locking</strong>: Locking an entire database table or resource collection simplifies conflict detection but severely constrains throughput.</li>
              <li><strong>Fine-Grained Row Locking</strong>: Locking individual entity rows enables high concurrency, but requires strict global key acquisition ordering to avoid deadlocks when transactions touch multiple rows.</li>
              <li><strong>Short TTL with Watchdog Heartbeats</strong>: Provisioning short lease durations (10 to 30 seconds) coupled with background heartbeat renewal limits the blast radius and recovery delay if a holder crashes.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "⚡",
      content: (
        <div className="stack-md">
          <section>
            <h3>Lock Acquisition Interface</h3>
            <p>The lock manager client exposes explicit lease acquisition, renewal heartbeats, and release primitives with monotonic fencing tokens returned on every successful grant.</p>
            <CodeBlock language="typescript" code={`type LockName = string;
type OwnerId = string;
type LockToken = string;
type FencingToken = bigint;
type DurationMs = number;
type EpochMs = number;

export interface LockGrant {
  lockToken: LockToken;
  fencingToken: FencingToken;
  expiresAtMs: EpochMs;
}

export interface DistributedLockClient {
  // Acquire a named lock with lease duration and return a fencing token on success
  acquire(lockName: LockName, ownerId: OwnerId, ttlMs: DurationMs): Promise<LockGrant | null>;

  // Blocking acquisition that waits until granted or waitTimeoutMs elapses
  acquireBlocking(
    lockName: LockName,
    ownerId: OwnerId,
    ttlMs: DurationMs,
    waitTimeoutMs: DurationMs
  ): Promise<LockGrant | null>;

  // Non blocking attempt that returns immediately with acquisition status
  tryAcquire(lockName: LockName, ownerId: OwnerId, ttlMs: DurationMs): Promise<LockGrant | null>;
}`} />
          </section>

          <section>
            <h3>Lock Lifecycle and Inspection</h3>
            <CodeBlock language="typescript" code={`export interface LockInfo {
  held: boolean;
  ownerId: OwnerId | null;
  fencingToken: FencingToken | null;
  acquiredAtMs: EpochMs | null;
  expiresAtMs: EpochMs | null;
}

export interface DistributedLockManagement {
  // Explicitly release lock only if the caller's lockToken still matches the current owner
  release(lockName: LockName, lockToken: LockToken): Promise<boolean>;

  // Extend the lease only if the caller's lockToken still matches the current owner
  extend(lockName: LockName, lockToken: LockToken, additionalTtlMs: DurationMs): Promise<LockGrant | null>;

  // Query metadata regarding lock holder and remaining lease validity
  info(lockName: LockName): Promise<LockInfo | null>;
}`} />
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
          <p>Lock storage models span lightweight Redis lease keys, hierarchical ZooKeeper sequential nodes, and monotonically tracked storage-tier fencing tokens.</p>
          <section>
            <h3>Redis Lock Entry</h3>
            <ContentTable
              headers={["Field", "Value"]}
              rows={[
                { field: "Key", value: "lock:{resource_name}" },
                { field: "Value", value: "{owner_id}:{uuid_token} — identifies verified owner and token" },
                { field: "TTL", value: "30 seconds (configured lease window)" },
              ]}
            />
          </section>

          <section>
            <h3>ZooKeeper Lock Structure</h3>
            <CodeBlock language="text" code={`/locks/
  /resource-A/
    /lock-0000000001    (ephemeral sequential znode owned by leader)
    /lock-0000000002    (ephemeral sequential znode watching node 0001)
  /resource-B/
    /lock-0000000001    (ephemeral sequential znode)`} />
          </section>

          <section>
            <h3>Fencing Token Enforcement (Storage Engine)</h3>
            <CodeBlock language="sql" code={`-- When writing to storage, include the monotonic fencing_token
UPDATE user_balance
SET balance = balance - 50,
    last_fencing_token = 42
WHERE user_id = 'user_123'
  AND last_fencing_token < 42;

-- If rows affected == 0, the write was rejected because a newer lock holder already updated the record.`} />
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
            <p>
              A distributed lock with a lease duration cannot guarantee mutual exclusion if a client experiences an unexpected delay, such as a major garbage collection pause, network freeze, or process paging. If the lease expires while the client is paused, another client acquires the lock, resulting in dual active writers.
            </p>
            <FlowList
              items={[
                { title: "Client A acquires", children: "Client A acquires the lock with TTL = 30s." },
                { title: "Client A pauses", children: "Client A enters a long garbage collection pause (60s)." },
                { title: "The lease expires", children: "The lock auto-expires at 30s due to lease expiration." },
                { title: "Client B acquires", children: "Client B acquires the same lock." },
                { title: "Client A resumes", children: "Client A wakes up and assumes it still holds valid lease ownership." },
                { title: "Both clients write", children: "Both Client A and Client B concurrently write to the shared resource, causing silent data corruption." },
              ]}
            />
            <h4>Solution: monotonically increasing fencing tokens</h4>
            <ContentTable
              headers={["Time", "Event"]}
              rows={[
                { time: "T=0", event: "Client A acquires lock with fencing_token = 33" },
                { time: "T=31", event: "Client B acquires lock with fencing_token = 34" },
                { time: "T=60", event: "Client A resumes and issues write with fencing_token = 33" },
                { time: "Storage engine validation", event: "fencing_token 33 < last_seen 34 (write rejected)" },
              ]}
            />
          </section>

          <ContentTable headers={["Concern", "Solution"]} rows={faultToleranceRows} />

          <section>
            <h3>Choosing the Right Approach</h3>
            <p>
              Select the lock coordination tier based on the business consequence of concurrent execution and latency tolerance.
            </p>
            <ContentTable
              headers={["Scenario", "Recommendation"]}
              rows={[
                { scenario: "Efficiency lock (cache dedup, non-critical)", recommendation: "Single Redis SET NX EX" },
                { scenario: "Correctness lock (billing, inventory)", recommendation: "ZooKeeper or etcd with storage enforced fencing" },
                { scenario: "Advisory coordination where timing risk is acceptable", recommendation: "Redlock (5 independent Redis instances)" },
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
          <section>
            <h3>Lock Renewal and Heartbeat Patterns</h3>
            <p>
              Redlock quorum coordination, lease extension, and lock acquisition ordering can help reduce deadlocks and contention during long running background tasks, but Redlock does not provide consensus semantics.
            </p>
            <p>
              The lock is acquired with <code>TTL = 30s</code>. A background thread extends the lock lease by 30s every 10s. If the holder crashes, the heartbeat thread terminates and the lock expires naturally. Redisson implements this pattern as <code>RLock</code>.
            </p>
          </section>

          <section>
            <h3>Read-Write Locks</h3>
            <p>Read-write locks permit concurrent read access while ensuring exclusive write access.</p>
            <ul>
              <li><strong>Read lock</strong>: Multiple readers are allowed simultaneously without blocking each other.</li>
              <li><strong>Write lock</strong>: Exclusive access is enforced, blocking both readers and other writers.</li>
              <li><strong>ZooKeeper implementation</strong>: Read locks do not block other reads, while a write lock blocks all subsequent operations until released.</li>
            </ul>
          </section>

          <section>
            <h3>Distributed Semaphore</h3>
            <p>
              A distributed semaphore generalizes locks by allowing up to N concurrent leaseholders rather than restricting access to a single client. In ZooKeeper, clients acquire a permit only if the total count of active child nodes remains strictly below N. In Redis, permit acquisition must use an atomic check and decrement, together with an owner token and lease cleanup so a crashed holder cannot permanently consume a permit.
            </p>
            <FlowList
              items={[
                { title: "Acquire", children: "Atomically verify available_permits > 0, then decrement available_permits. Store an owner token with a lease for the acquired permit." },
                { title: "Release", children: "Validate the owner token, then increment available_permits." },
                { title: "Recovery", children: "Expired permit leases are reclaimed so crashed holders do not leak capacity." },
              ]}
            />
          </section>

          <section>
            <h3>Advisory vs. Mandatory Locks</h3>
            <p>Distributed locks differ in how strictly compliance is enforced across systems.</p>
            <ul>
              <li><strong>Advisory</strong>: Cooperative locking where clients must voluntarily query the lock manager before acting on the shared resource.</li>
              <li><strong>Mandatory</strong>: System-enforced locking where the storage engine (such as database row locks) rejects uncoordinated modifications directly.</li>
              <li>Distributed lock managers operate almost exclusively as <strong>advisory</strong> mechanisms, making client side discipline and fencing tokens essential.</li>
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
            <h3>Related Problems and Core Concepts</h3>
            <p>
              Distributed coordination and state management intersect with{" "}
              <Link prefetch={false} href="/system-design/problems/28-distributed-job-scheduler" className="content-internal-link">
                Distributed Job Scheduler
              </Link>{" "}
              and{" "}
              <Link prefetch={false} href="/system-design/problems/103-workflow-orchestration-temporal" className="content-internal-link">
                Workflow Orchestration (Temporal)
              </Link>.
              High-concurrency inventory reservation and reservation guarantees are analyzed in{" "}
              <Link prefetch={false} href="/system-design/problems/68-flash-sale-system" className="content-internal-link">
                Flash Sale System
              </Link>{" "}
              and{" "}
              <Link prefetch={false} href="/system-design/problems/23-ticketing-system" className="content-internal-link">
                Ticketing System
              </Link>.
              For underlying storage and caching mechanisms, refer to{" "}
              <Link prefetch={false} href="/system-design/problems/03-key-value-store" className="content-internal-link">
                Key-Value Store
              </Link>{" "}
              and{" "}
              <Link prefetch={false} href="/system-design/problems/27-distributed-cache" className="content-internal-link">
                Distributed Cache
              </Link>.
              To master the theoretical consensus and coordination primitives, review{" "}
              <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">
                CAP Theorem and Consistency Models
              </Link>,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">
                Replication, Failover, and Leader Election
              </Link>,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">
                Redis Patterns for Interview Systems
              </Link>,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">
                Distributed Transactions (2PC vs. Saga)
              </Link>, and{" "}
              <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">
                System Design Interview Patterns
              </Link>.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50 and arch75 depth unless interviewing for a staff-level role.</p>
                <ul className="minute-cut-list">
                  <li>FR/NFR and lock use cases (3 min)</li>
                  <li>Redis SET NX EX vs Redlock vs ZooKeeper (8 min)</li>
                  <li>Lease TTL and heartbeat renewal (5 min)</li>
                  <li>Fencing tokens for stale holder prevention (5 min)</li>
                  <li>Optimistic concurrency as lock alternative (4 min)</li>
                </ul>
              </li>
              <li>Start with use cases: inventory decrement, leader election, and cron singleton execution, noting that not every coordination need requires a lock.</li>
              <li>Compare Redis Redlock against ZooKeeper or etcd ephemeral sequential nodes, weighing low-latency throughput against consensus backed fencing-token guarantees.</li>
              <li>Explain lease TTL and heartbeat renewal so crashed holders auto-release without manual operator intervention.</li>
              <li>Cover fencing tokens to prevent stale lock holders from writing after losing the lease.</li>
              <li>Mention when optimistic concurrency (version column) beats a distributed lock for low contention writes.</li>
              <li>Address the common pitfall of using Redis locks without fencing tokens, where a paused process can resume and corrupt shared state after lease expiry.</li>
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
            <h3>Comparison Summary</h3>
            <p>
              Your interviewer will push on lock implementation correctness. Walk through Redlock, etcd, and ZooKeeper and justify your selection based on data integrity and latency requirements.
            </p>
            <ContentTable
              headers={["Feature", "Redis SET NX", "Redlock", "ZooKeeper", "etcd"]}
              rows={comparisonRows}
            />
          </section>

          <section>
            <h3>Redlock Algorithm: Step-by-Step</h3>
            <p>For lock acquisition on resource <code>inventory:item-42</code>:</p>
            <FlowList
              items={[
                {
                  title: "Generate identifiers",
                  children: <><code>lock_key = &quot;lock:inventory:item-42&quot;</code>; <code>owner_id = UUID &quot;abc-123&quot;</code>; <code>ttl = 10000ms</code>.</>,
                },
                {
                  title: "Request acquisition across all 5 independent Redis nodes in parallel",
                  children: <code>SET lock_key abc-123 NX PX 10000</code>,
                },
                {
                  title: "Evaluate quorum",
                  children: "3 out of 5 instances respond OK (majority quorum achieved).",
                },
                {
                  title: "Compute validity window",
                  children: <>With <code>elapsed = 50ms</code>, compute the validity below. If <code>validity &gt; 0</code>, the lock is acquired and the lease is valid for the remaining validity window.</>,
                },
              ]}
            />
            <Formula>{String.raw`\text{validity} = \text{ttl} - \text{elapsed} - \text{clock\_drift\_bound}`}</Formula>
          </section>

          <section>
            <h3>ZooKeeper Lock: Why It&apos;s Stronger (and Slower)</h3>
            <p>ZooKeeper provides strict correctness through four properties:</p>
            <ul>
              <li><strong>ZAB consensus</strong>: CREATE operations are linearizable, ensuring total order guarantees.</li>
              <li><strong>Ephemeral nodes</strong>: If a client crashes, the session expires, the znode is deleted, and the lock releases automatically.</li>
              <li><strong>Heartbeat-driven liveness</strong>: Session keepalive heartbeats replace fragile wall-clock TTLs.</li>
              <li><strong>Monotonic ordering</strong>: ZooKeeper avoids clock drift issues by relying on zxid logical sequence counters.</li>
            </ul>
            <ContentTable
              headers={["Operation", "Round-trips and latency"]}
              rows={[
                { operation: "Acquire", latency: "2 ZooKeeper round-trips (~15-20ms)" },
                { operation: "Release", latency: "1 ZooKeeper round-trip (~5-10ms)" },
                { operation: "Compare: Redis SET NX in-memory command", latency: "~0.5ms" },
              ]}
            />
          </section>

          <section>
            <h3>Lock Renewal: The Watchdog Pattern</h3>
            <CodeBlock language="python" code={`# main_thread
lock = acquire("resource-X", owner_id, ttl="30s")
watchdog = start_renewal_thread(lock, renewal_interval="10s")
do_critical_work()  # may take 45 seconds
watchdog.stop()
lock.release()

# renewal_thread (runs every 10 seconds)
success = extend_lock(lock.key, lock.lockToken, new_ttl="30s")
if not success:
    signal_main_thread_to_abort()`} />
          </section>

          <section>
            <h3>Decision Tree: When to Use Each Approach</h3>
            <FlowList
              items={[
                {
                  title: "Is absolute correctness required (such as financial transactions or inventory decrement)?",
                  children: "YES: Choose ZooKeeper or etcd with monotonic fencing tokens. NO: Proceed to step 2.",
                },
                {
                  title: "Is ultra low latency critical (< 1ms)?",
                  children: "YES: Choose Single Redis SET NX (acceptable if underlying operations are idempotent). NO: Proceed to step 3.",
                },
                {
                  title: "Is losing lock state during Redis master failover acceptable?",
                  children: "YES: A single Redis SET NX lock can be used when duplicate execution is acceptable. NO: Use a consensus-backed coordination system such as ZooKeeper or etcd, because Redlock provides fault tolerance under its timing assumptions rather than consensus semantics.",
                },
              ]}
            />
            <ContentTable
              caption="Summary guide"
              headers={["Workload", "Approach"]}
              rows={[
                { workload: "Non-critical deduplication", approach: "Single Redis instance without fencing tokens" },
                { workload: "Database mutation protection", approach: "ZooKeeper or etcd with storage enforced fencing" },
                { workload: "Financial ledgers and stateful resources", approach: "ZooKeeper or etcd with end to end fencing enforced by the storage layer" },
              ]}
            />
          </section>
        </div>
      ),
    },
  ],
};
