import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";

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



const commonApiErrors = buildApiErrorsForProblem("29-distributed-lock-manager");
export const content: ProblemContent = {
  slug: "29-distributed-lock-manager",
  category: "infrastructure",
  difficulty: "hard",
  stars: 4,
  title: "Design a Distributed Lock Manager",
  order: 29,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Correctness</strong>: The lock MUST provide mutual exclusion: this is the primary requirement</li>
          <li><strong>High Availability</strong>: Lock service must be highly available (SPOF means entire system blocks)</li>
          <li><strong>Low Latency</strong>: Lock acquisition in &lt; 5 ms p99</li>
          <li><strong>Fault Tolerant</strong>: Survive node failures without leaving orphaned (permanently held) locks</li>
          <li><strong>Deadlock Prevention</strong>: Auto-release via TTL prevents permanent deadlocks</li>
          <li><strong>Fairness</strong>: Optional: FIFO ordering for lock waiters</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <p>Distributed locks are lightweight: the challenge is <strong>correctness</strong>, not scale.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <div className="stack-md">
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
          <section>
            <h3>Redlock vs ZooKeeper vs etcd: When to Use Which</h3>
            <p><strong>Redis SET NX</strong>: single-node, &lt;1ms, but no fencing token and async replication can lose locks on failover. Use for non-critical coordination only.</p>
            <p><strong>Redlock</strong>: quorum on 5 independent Redis nodes; survives 2 failures. Martin Kleppmann critique: clock drift + GC pauses can still cause dual holders: always pair with <strong>fencing tokens</strong> on the protected resource.</p>
            <p><strong>ZooKeeper / etcd</strong>: consensus-backed; ephemeral znodes / leases auto-release on session expiry. Built-in monotonic fencing (zxid / revision). Use for leader election, config locks, and anything protecting shared mutable state.</p>
          </section>
          <section>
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
            <h3>Interview Walkthrough</h3>
            <ul>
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
