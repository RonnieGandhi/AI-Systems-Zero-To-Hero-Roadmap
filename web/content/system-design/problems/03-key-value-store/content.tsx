import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, sstableLayout } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Total logical data", calculation: "Given", value: "1 PB" },
  { metric: "Average key size", calculation: "Given", value: "~100 bytes" },
  { metric: "Average value size", calculation: "Given", value: "1 KB" },
  { metric: "Storage per entry", calculation: "100B + 1 KB", value: "~1.1 KB" },
  { metric: "Replication factor 3", calculation: "1 PB × 3", value: "~3 PB physical" },
  { metric: "Writes/sec (peak)", calculation: "Given", value: "1M" },
  { metric: "Reads/sec (peak)", calculation: "Given", value: "3M" },
  { metric: "Nodes (10 TB each)", calculation: "3 PB ÷ 10 TB", value: "~300 nodes" },
];

const walEntryFormat = `| CRC (4B) | Timestamp (8B) | Key Length (4B) | Value Length (4B) | Key | Value |`;

const putExample = `put(key: bytes, value: bytes, context: Context) → void
    context contains: version info (vector clock), consistency level

get(key: bytes, consistency: Level) → {value: bytes, context: Context}
    Returns value + metadata for conflict resolution

delete(key: bytes, context: Context) → void
    Actually writes a tombstone (deleted marker)`;

const internalExample = `replicate(key, value, timestamp, vector_clock) → ack
    Node-to-node replication

handoff(key_range, data) → ack
    Transfer data during node join/leave

repair(key_range) → void
    Anti-entropy repair: Merkle tree comparison`;

const vectorClockExample = `{
  "key": "user:123:profile",
  "value": "{name: 'Alice'}",
  "vector_clock": {
    "node_A": 3,
    "node_B": 1,
    "node_C": 2
  },
  "timestamp": 1710320000
}`;

const memTableLayout = `Data Structure: Skip List (O(log n) insert, lookup, range scan)
Max Size: 64 MB
On flush: Becomes immutable, new MemTable created`;

const consistencyRows = [
  { config: "W=1, R=1", behavior: "Fastest, eventual consistency", useCase: "Session data, click tracking" },
  { config: "W=2, R=2, N=3", behavior: "Strong consistency", useCase: "User profiles, inventory" },
  { config: "W=3, R=1", behavior: "Strong write, fast read", useCase: "Write-once, read-many" },
  { config: "W=1, R=3", behavior: "Fast write, strong read", useCase: "Logging with reliable reads" },
];



const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "03-key-value-store",
      stars: 4,
  category: "storage",
  difficulty: "medium",
  companies: ["Amazon","Google","Meta","Microsoft"],
  relatedConcepts: ["06-sql-vs-nosql","09-sharding-and-partitioning","23-wal-and-data-durability","08-replication-failover-and-leader-election"],
  seniorDepth: {
  "slug": "03-key-value-store",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "Storage engine choice (LSM vs B-tree) with write amplification math. Partitioning via consistent hashing, replication quorum (N/R/W), and CAP trade-off for your consistency model.",
    "arch50": "Compaction strategies (leveled vs sized-tiered), read repair, hinted handoff, anti-entropy with Merkle trees, and failure detection (phi accrual).",
    "arch75": "Staff: tunable consistency per request, conflict resolution (LWW vs vector clocks), and operating LSM under sustained write-heavy workloads without read p99 blowups."
  },
  "preamble": {
    "prompt": "Design a distributed key-value store like Dynamo or Cassandra. Support put/get/delete by key, replication across nodes, and configurable durability. Target web-scale workloads with partition tolerance.",
    "clarifyingQuestions": [
      {
        "question": "What consistency does the client need — eventual or linearizable reads?",
        "why": "Determines R/W quorum sizes and whether you need a leader or CRDT-style merge."
      },
      {
        "question": "Workload shape — read-heavy, write-heavy, or mixed? Value size?",
        "why": "LSM favors writes; B-tree favors read-heavy small values. Value size drives compaction and network cost."
      },
      {
        "question": "Do we need compare-and-swap, transactions, or only single-key ops?",
        "why": "Multi-key transactions require coordination (Percolator-style) vs simple KV is partition-local only."
      },
      {
        "question": "Tunable consistency per request or cluster-wide policy?",
        "why": "Dynamo model: ONE, QUORUM, ALL — staff differentiator for mixed SLAs."
      }
    ],
    "inScope": [
      "Partitioning and replication",
      "Put/get/delete with quorum reads/writes",
      "Failure handling (node down, network partition)",
      "On-disk persistence and recovery",
      "Basic conflict resolution for concurrent writes"
    ],
    "outOfScope": [
      "SQL queries, secondary indexes (unless brief mention)",
      "Full consensus layer like Raft for every key (optional compare to leader-based)",
      "Cross-datacenter active-active product semantics"
    ],
    "assumptions": [
      "1 PB total data, 1M keys/sec write peak, 3M reads/sec",
      "N=3 replicas, replication factor configurable",
      "Values 1 KB average; keys are opaque strings"
    ]
  },
  "probes": [
    {
      "question": "LSM-tree vs B-tree — which storage engine and why?",
      "answer": "LSM (LevelDB/RocksDB/Cassandra): writes go to memtable + WAL, flush to immutable SSTables — sequential writes, high ingest throughput. Cost: compaction CPU/IO (write amplification 10–50×), read may touch multiple SSTable levels. B-tree (InnoDB): in-place page updates — better read latency for point lookups, worse write random I/O. Choose LSM for write-heavy, append-heavy KV at scale; B-tree for read-heavy with moderate writes. Interview: show awareness of compaction backlog causing read amp spike.",
      "level": "senior"
    },
    {
      "question": "What is the WAL for, and what happens if you lose it?",
      "answer": "Write-Ahead Log: append every mutation to durable log before acknowledging client — replay on crash to recover memtable state. Lose WAL = lose acknowledged writes not yet flushed to SSTable. Group commit batches fsync for throughput. Separate WAL per node vs distributed log (Kafka) for multi-DC — staff discusses trade-off between local recovery speed and cross-DC durability.",
      "level": "senior"
    },
    {
      "question": "Explain consistent hashing and virtual nodes.",
      "answer": "Hash ring: key → position on ring, walk clockwise to find owner node. Adding/removing node moves only K/N keys (vs modulo which moves almost everything). Virtual nodes (vnodes): each physical node owns many ring positions — evens load when nodes differ in capacity, faster rebalancing when node joins. Replica placement: walk ring for N successors; rack-aware placement puts replicas on different failure domains.",
      "level": "senior"
    },
    {
      "question": "Quorum reads and writes — N=3, what R and W?",
      "answer": "N replicas, W write acks, R read nodes. Strong consistency when R + W > N (e.g., R=2, W=2). W=1, R=1 gives eventual (fast, stale reads possible). QUORUM often means ceil(N/2)+1. Sloppy quorum + hinted handoff: write to W healthy nodes, buffer for down node when it returns. Read repair on read: if versions differ, write back latest. Staff: mention R=1 analytics paths vs R=QUORUM for billing.",
      "level": "staff"
    },
    {
      "question": "Vector clocks vs last-write-wins for conflicts?",
      "answer": "Concurrent puts to same key from two clients without coordination: LWW by timestamp loses data (clock skew makes wrong winner). Vector clocks track causal history per replica — detect concurrent siblings, return both to client for application merge (Dynamo shopping cart). Production often uses LWW with server-side hybrid logical clocks to reduce surprises; vector clocks where business requires merge (rare at pure KV layer).",
      "level": "staff"
    },
    {
      "question": "Compaction falls behind — what do you see and do?",
      "answer": "Symptoms: disk usage climbs, read latency p99 spikes (more SSTables to check), write stalls if L0 backpressure. Mitigations: throttle writes, increase compaction threads, switch leveled → tiered temporarily, drop TTL tables, add nodes to spread load. Prevent: size-tiered compaction for write-heavy, limit memtable size, monitor pending compaction bytes.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — Single-node RocksDB",
      "description": "Embedded LSM, replication via nightly backup. Proves API and on-disk format.",
      "components": [
        "RocksDB",
        "REST API",
        "Single host"
      ],
      "trigger": "Durability and availability require multi-node replication"
    },
    {
      "phase": "Phase 2 — Dynamo-style ring (AP)",
      "description": "Consistent hashing, gossip membership, quorum R/W, read repair, Merkle tree anti-entropy. Sloppy quorum + hinted handoff.",
      "components": [
        "Consistent hash ring",
        "Gossip",
        "Quorum",
        "Merkle repair"
      ],
      "trigger": "Clients need stronger consistency or range queries"
    },
    {
      "phase": "Phase 3 — Operational scale (multi-DC)",
      "description": "Per-DC rings with cross-DC async replication. Separate compaction service. Tunable CL per request. Formal SLIs on compaction lag and repair backlog.",
      "components": [
        "Multi-DC async rep",
        "CL=LOCAL_QUORUM",
        "Compaction isolation"
      ],
      "trigger": "Clock skew conflicts or compliance requires linearizable subset of keys"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Put/Get availability",
        "target": "99.99%",
        "rationale": "Infrastructure tier — many services depend on it"
      },
      {
        "metric": "Read p99 latency (QUORUM)",
        "target": "< 10ms",
        "rationale": "User-facing apps block on KV"
      },
      {
        "metric": "Durability",
        "target": "99.999999% annual",
        "rationale": "WAL + RF=3 across racks"
      },
      {
        "metric": "Compaction backlog",
        "target": "< 24h to drain",
        "rationale": "Prevents read amp death spiral"
      }
    ],
    "incidents": [
      {
        "scenario": "Node join causes mass partition migration",
        "detection": "Streaming throughput saturates network; latency spike cluster-wide",
        "mitigation": "Throttle stream rate; add node during low traffic; use incremental rebuild; verify vnode count pre-planned"
      },
      {
        "scenario": "Network partition splits ring",
        "detection": "Phi accrual marks half cluster down; conflicting write volumes",
        "mitigation": "CAP choice: favor availability with sloppy quorum, run reconciliation post-heal; pause writes if policy is CP"
      },
      {
        "scenario": "SSTable corruption on one replica",
        "detection": "Read repair failures, checksum errors in logs",
        "mitigation": "Rebuild replica from healthy peer streaming; verify Merkle subtree; mark node unhealthy until rebuild completes"
      }
    ],
    "costDrivers": [
      "Disk: raw data × replication × (1 + write amplification from compaction)",
      "Cross-AZ replication bandwidth during repair and new node bootstrap",
      "Compaction compute — often 20–30% of cluster CPU at steady state"
    ],
    "multiRegion": "Leaderless per region with async cross-region replication (last-writer metadata includes region). Reads LOCAL_QUORUM in home region; global strong consistency only for small metadata keys via separate consensus service — don't force Paxos on every KV op."
  }
} as any,
  title: "Design a Key-Value Store",
  order: 3,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Clarify scope with your interviewer: basic get/put/delete is the core, then confirm TTL support, versioning, and whether you need multi-datacenter replication in this round.</p>
          <ul>
          <li><code>put(key, value)</code> — Store a key-value pair; overwrite if key exists</li>
          <li><code>get(key)</code> → value — Retrieve the value for a given key; return null if not found</li>
          <li><code>delete(key)</code> — Remove a key-value pair</li>
          <li>Support keys up to 256 bytes, values up to 10 KB</li>
          <li>Support versioning / conflict resolution (optional: last-write-wins or vector clocks)</li>
          <li>Support TTL-based expiration on keys</li>
          <li>Support range queries on keys (if ordered store)</li>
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
          <p>For a Dynamo-style store, your interviewer cares about availability under partition, write throughput, and tunable consistency — not ACID transactions.</p>
          <ul>
          <li><strong>High Availability</strong>: AP system (prefer availability over consistency) — always writable</li>
          <li><strong>Tunable Consistency</strong>: Allow clients to choose (eventual, quorum, strong)</li>
          <li><strong>Low Latency</strong>: &lt; 10 ms p99 for reads and writes</li>
          <li><strong>Scalability</strong>: Horizontal scaling — add nodes to increase capacity linearly</li>
          <li><strong>Durability</strong>: Data must survive node failures (replicated)</li>
          <li><strong>Partition Tolerant</strong>: System continues operating during network partitions</li>
          <li><strong>Automatic failure detection and recovery</strong></li>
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
        <p>Run this before picking replication factor and node count. Read:write ratio and QPS drive how many coordinators you need — your interviewer will ask what happens when a node dies mid-write.</p>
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
            <p className="text-sm text-muted">In the room: state your CAP choice before naming Cassandra — interviewers want AP with tunable quorum, not ACID transactions.</p>
          </div>
          <p>
            Walk the ring first. Clients send reads and writes to a coordinator node that hashes the key onto the ring, picks N replica successors, and applies quorum rules before returning.
          </p>
          <p>
            On the write path, data lands in the coordinator&apos;s local LSM engine (WAL → MemTable → SSTable) and replicates asynchronously to successors. On the read path, the coordinator contacts R replicas, resolves version conflicts with vector clocks or last-write-wins, and returns the winning value. Hinted handoff covers temporary replica outages without sacrificing availability.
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
            Dynamo trades strong consistency for partition tolerance. We&apos;ll cover hashing, quorums, the storage engine, and conflict resolution in that order.
          </p>
          <section>
            <p>We distribute keys across the ring so adding a node only reshuffles a fraction of data.</p>
            <h3>Consistent Hashing with Virtual Nodes</h3>
            <ul>
              <li><strong>Why</strong>: Distributes data evenly across nodes; adding/removing nodes only affects neighboring keys</li>
              <li><strong>How</strong>:
                <ul>
                  <li>Hash ring with 2^128 positions (MD5/SHA-256 of key)</li>
                  <li>Each physical node owns multiple virtual nodes (150-200 vnodes)</li>
                  <li>Key is placed on the ring → walk clockwise to find the first node → that's the coordinator</li>
                  <li>Next N-1 distinct physical nodes clockwise are the replicas</li>
                </ul>
              </li>
              <li><strong>Why Virtual Nodes</strong>: Without vnodes, data distribution is uneven. Vnodes ensure uniform distribution and smooth rebalancing when nodes join/leave</li>
            </ul>
          </section>

          <section>
            <p>The LSM engine is why this store handles write-heavy workloads — walk through write and read paths.</p>
            <h3>Storage Engine — LSM Tree (Log-Structured Merge Tree)</h3>
            <p><strong>Why LSM over B-Tree</strong>: Optimized for write-heavy workloads (sequential disk writes)</p>

            <h4>Write Path</h4>
            <ol>
              <li>Write to <strong>WAL</strong> (Write-Ahead Log) — append-only file, fsynced on every write for durability
                <ul>
                  <li>Format per entry: <code>| CRC (4B) | Timestamp (8B) | Key_Len (4B) | Val_Len (4B) | Key | Value |</code></li>
                  <li>On crash: replay WAL entries to reconstruct the MemTable (no data loss)</li>
                  <li>Truncated after MemTable successfully flushes to SSTable</li>
                </ul>
              </li>
              <li>Write to <strong>MemTable</strong> — in-memory sorted skip list (O(log n) insert/lookup)</li>
              <li>When MemTable reaches threshold (~64 MB) → freeze current MemTable (still readable), create a new empty MemTable for new writes → flush frozen MemTable to disk as an immutable <strong>SSTable</strong></li>
              <li>Background <strong>compaction</strong> merges SSTables to reduce read amplification</li>
            </ol>

            <h4>Read Path</h4>
            <ol>
              <li>Check <strong>MemTable</strong> (most recent data, in-memory, fastest)</li>
              <li>Check <strong>Bloom Filter</strong> for each SSTable (probabilistic: "definitely not here" or "maybe here" — eliminates ~99% of unnecessary disk reads)</li>
              <li>If Bloom filter says "maybe" → check SSTable's sparse index → locate data block → read and decompress</li>
              <li>Check SSTables from newest to oldest (Level 0 first, then Level 1, etc.)</li>
              <li>Return first match found</li>
            </ol>

            <h4>SSTable Internal Structure</h4>
            <ul>
              <li><strong>Data blocks</strong>: Sorted key-value pairs, compressed (LZ4/Snappy)</li>
              <li><strong>Sparse index</strong>: Every Nth key → block offset (binary search to find the right block)</li>
              <li><strong>Bloom filter</strong>: Per-SSTable, ~1% false positive rate with 10 bits per entry</li>
              <li><strong>Footer</strong>: Metadata, compression codec, format version, checksum</li>
            </ul>

            <h4>SSTable Levels</h4>
            <ul>
              <li><strong>Level 0</strong>: Freshly flushed from MemTable — key ranges MAY overlap (multiple SSTables can contain the same key)</li>
              <li><strong>Level 1+</strong>: Compacted — key ranges are non-overlapping within a level (each key exists in at most one SSTable per level)</li>
              <li>Each level is ~10× the size of the previous level</li>
            </ul>

            <h4>Compaction Strategies</h4>
            <ul>
              <li><strong>Size-Tiered Compaction (STCS)</strong>: Merge similarly-sized SSTables when count exceeds threshold. Good for write-heavy workloads. Trade-off: high space amplification (up to 2× during compaction)</li>
              <li><strong>Leveled Compaction (LCS)</strong>: Promote SSTables from Level N to Level N+1, re-splitting to maintain non-overlapping ranges. Good for read-heavy workloads. Trade-off: high write amplification (rewrites entire level on merge)</li>
            </ul>
          </section>

          <section>
            <p>Quorum reads and writes are how we tune the consistency vs availability trade-off.</p>
            <h3>Replication</h3>
            <ul>
              <li><strong>Replication Factor (N)</strong>: Configurable, default 3</li>
              <li><strong>Replication Strategy</strong>:
                <ul>
                  <li>Coordinator writes to N replicas</li>
                  <li>Quorum-based: W + R &gt; N ensures consistency
                    <ul>
                      <li>W=2, R=2, N=3 → strong consistency</li>
                      <li>W=1, R=1 → eventual consistency (fast)</li>
                      <li>W=3, R=1 → write-heavy consistency</li>
                    </ul>
                  </li>
                </ul>
              </li>
            </ul>
          </section>

          <section>
            <p>Decentralized membership avoids a single coordinator for failure detection.</p>
            <h3>Gossip Protocol (Failure Detection + Membership)</h3>
            <ul>
              <li><strong>Why</strong>: Decentralized — no single point of failure (unlike Raft/Paxos leader)</li>
              <li><strong>How</strong>: Every node periodically (every 1 second) picks a random node and exchanges membership state</li>
              <li><strong>Failure detection</strong>: Uses <strong>Phi Accrual Failure Detector</strong> — calculates a suspicion level (phi) based on heartbeat intervals. Declares node dead when phi exceeds threshold (e.g., 8)</li>
              <li><strong>Information propagated</strong>: Node liveness, token ranges, load metrics</li>
              <li><strong>Convergence</strong>: With N nodes, information reaches all nodes in O(log N) gossip rounds (~10 rounds for 1000 nodes)</li>
            </ul>
          </section>

          <section>
            <p>When a replica is temporarily down, we still accept writes without blocking the client.</p>
            <h3>Hinted Handoff (Temporary Failure Handling)</h3>
            <ul>
              <li><strong>When</strong>: A write's designated replica is DOWN but the write must still succeed (AP system)</li>
              <li><strong>How</strong>:
                <ol>
                  <li>Coordinator detects that replica B is unreachable</li>
                  <li>Instead of failing the write, coordinator writes B's copy to substitute node D</li>
                  <li>D stores the data with a hint: <code>{'\u007b'}target: B, key: K, value: V, timestamp: T{'\u007d'}</code></li>
                  <li>When B recovers (detected via gossip heartbeat resuming), D forwards all hinted data to B</li>
                  <li>D deletes the hints after B acknowledges receipt</li>
                </ol>
              </li>
              <li><strong>Hint TTL</strong>: 3 hours — if B doesn't recover within this window, hints are dropped. Full repair via Merkle trees is then needed to restore consistency.</li>
              <li><strong>Sloppy quorum interaction</strong>: During partitions, writes can go to ANY W available nodes (not necessarily the "correct" replicas). This is what makes the system AP — always writable.</li>
            </ul>
          </section>

          <section>
            <p>Background repair catches drift that hinted handoff missed.</p>
            <h3>Anti-Entropy Repair (Merkle Trees)</h3>
            <ul>
              <li><strong>Purpose</strong>: Detect and repair data inconsistencies between replicas that hinted handoff couldn't fix (e.g., node was down longer than hint TTL)</li>
              <li><strong>How</strong>:
                <ol>
                  <li>Each node maintains a Merkle tree per key range it owns</li>
                  <li>Leaf node = hash(key + value) for each key-value pair</li>
                  <li>Parent node = hash(left_child + right_child)</li>
                  <li>Periodically (e.g., every hour), two replica nodes compare their Merkle tree root hashes</li>
                  <li>If roots match → replicas are identical, done</li>
                  <li>If roots differ → recursively walk down the tree comparing children until divergent leaf nodes are found</li>
                  <li>Only the divergent keys are synchronized between replicas</li>
                </ol>
              </li>
              <li><strong>Efficiency</strong>: For 1 million keys, a Merkle tree has ~20 levels. If only 10 keys differ, you compare ~200 hashes (not 1 million) — O(log N × diff_count) bandwidth.</li>
              <li><strong>Rebuild</strong>: Merkle tree is rebuilt after compaction (SSTables changed)</li>
            </ul>
          </section>

          <section>
            <p>Your interviewer will ask what happens when two clients write the same key concurrently.</p>
            <h3>Conflict Resolution</h3>
            <ul>
              <li><strong>When</strong>: Two clients write to the same key concurrently (or during a network partition)</li>
              <li><strong>Option 1 — Vector Clocks (Amazon Dynamo)</strong>:
                <ul>
                  <li>Each version carries a vector clock: <code>{'\u007b'}node_A: 3, node_B: 1{'\u007d'}</code></li>
                  <li>On read, compare vector clocks: if one dominates (all entries ≥), take the dominant one</li>
                  <li>If neither dominates (concurrent) → <strong>conflict</strong> → return BOTH versions to the client → client merges (application-aware resolution, e.g., union of shopping cart items)</li>
                  <li><strong>Problem</strong>: Vector clock size grows with number of writers — mitigate by truncating oldest entries when clock exceeds N entries</li>
                </ul>
              </li>
              <li><strong>Option 2 — Last-Write-Wins (Cassandra)</strong>:
                <ul>
                  <li>Compare timestamps → highest wins → other version silently discarded</li>
                  <li>Simpler but can <strong>lose data</strong> — concurrent writes, one is dropped</li>
                  <li>Use <strong>Hybrid Logical Clocks (HLC)</strong> instead of wall clock to avoid clock skew issues (HLC = max(wall_clock, last_HLC) + 1)</li>
                </ul>
              </li>
            </ul>
          </section>

          <section>
            <p>The coordinator node owns routing for a key range — explain its read and write paths.</p>
            <h3>Coordinator Node</h3>
            <ul>
              <li><strong>Role</strong>: The node that receives the client request (determined by consistent hashing of the key)</li>
              <li><strong>Write coordination</strong>:
                <ol>
                  <li>Append to local WAL (fsync for durability — survives crashes)</li>
                  <li>Write to local MemTable (in-memory, fast)</li>
                  <li>Forward write to N-1 replica nodes in parallel</li>
                  <li>Wait for W total acknowledgments (including own)</li>
                  <li>Return success to client</li>
                  <li>If a replica is DOWN: Coordinator uses <strong>Hinted Handoff</strong> — writes the data to a substitute node with a hint. When the target recovers, the substitute forwards the hinted data.</li>
                </ol>
              </li>
              <li><strong>Read coordination</strong>:
                <ol>
                  <li>Send read request to all N replica nodes in parallel</li>
                  <li>Wait for R responses</li>
                  <li>Return the value with the highest timestamp (or latest vector clock) to the client</li>
                  <li><strong>Read Repair</strong>: If the R responses contain different versions, the coordinator sends the latest version to the stale replicas in the background — eventually converges all replicas</li>
                  <li><strong>Per-node read flow</strong>:
                    <ul>
                      <li>a. Check MemTable (newest data, in-memory)</li>
                      <li>b. Check Bloom Filter for each SSTable — if BF says "definitely not here," skip that SSTable entirely (saves disk I/O)</li>
                      <li>c. If BF says "maybe" → read SSTable's sparse index → find the data block offset → read and decompress the data block</li>
                      <li>d. Return the first match found (newest SSTable first)</li>
                    </ul>
                  </li>
                </ol>
              </li>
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
          <p>Keep the API minimal — get, put, delete. I&apos;d default to a simple REST or Thrift interface unless asked for something else.</p>
          <section>
            <h3>Client APIs</h3>
            <CodeBlock language="text" code={putExample} />
          </section>
          <section>
            <h3>Internal APIs</h3>
            <CodeBlock language="text" code={internalExample} />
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
          <p>Partition keys and replication placement drive the schema. There are no joins here — design around key lookups.</p>
          <section>
            <h3>On-Disk SSTable Format</h3>
            <p>The file is divided into sequential blocks, each compressed independently:</p>
            <AsciiDiagram diagram={sstableLayout} />
            <ul>
              <li><strong>Data Blocks</strong> — The actual key/value pairs sorted by key. Each entry stores: <code>key | timestamp | value</code>. Multiple data blocks exist for large files.</li>
              <li><strong>Index Block (sparse)</strong> — A sparse index mapping the first key of each data block to its byte offset, enabling binary search to locate the right block.</li>
              <li><strong>Filter Block</strong> — A Bloom filter for each data block. Check the filter first before reading the block to avoid unnecessary disk I/O.</li>
              <li><strong>Meta Block</strong> — Compression type, encoding info, file creation metadata.</li>
              <li><strong>Footer</strong> — Fixed-size (48 bytes), located at the end of the file. Contains offsets for the index block and filter block, plus a magic number for validation.</li>
            </ul>
          </section>
          <section>
            <h3>In-Memory MemTable</h3>
            <CodeBlock language="text" code={memTableLayout} />
          </section>
          <section>
            <h3>WAL Entry Format</h3>
            <CodeBlock language="text" code={walEntryFormat} />
          </section>
          <section>
            <h3>Vector Clock (for conflict resolution)</h3>
            <CodeBlock language="json" code={vectorClockExample} />
            <p><strong>Conflict Resolution</strong>:</p>
            <ul>
              <li>If one vector clock dominates the other → no conflict, take the dominant one</li>
              <li>If concurrent (neither dominates) → return both to client, let application resolve (Amazon Dynamo approach)</li>
              <li>Alternative: Last-Write-Wins (LWW) using timestamps — simpler but can lose data</li>
            </ul>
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
          <p>Hinted handoff, anti-entropy repair, and sloppy quorum are the failure-mode topics interviewers love on this problem.</p>
          <h3>Core Mechanisms</h3>
          <ContentTable
            headers={["Mechanism", "How It Works"]}
            rows={[
              { mechanism: "Replication", how: "Each key stored on N=3 nodes. Survives up to N-1 simultaneous failures" },
              { mechanism: "WAL", how: "Every write is first logged to WAL before MemTable. On crash, replay WAL to recover MemTable" },
              { mechanism: "Hinted Handoff", how: "If a replica is down during write, coordinator stores a 'hint' locally. When the replica recovers, the hint is forwarded" },
              { mechanism: "Anti-Entropy (Merkle Trees)", how: "Background process compares Merkle trees between replicas to detect and repair inconsistencies" },
              { mechanism: "Read Repair", how: "During a read, if replicas return different versions, coordinator sends the latest version to stale replicas" },
            ]}
          />

          <h3>Problem-Specific Fault Tolerance</h3>

          <section>
            <h4>1. Node Failure (Temporary)</h4>
            <ul>
              <li>Hinted Handoff ensures writes are not lost</li>
              <li>Gossip protocol detects failure and informs all nodes</li>
              <li>Reads still succeed from remaining replicas (if R ≤ remaining replicas)</li>
            </ul>
          </section>

          <section>
            <h4>2. Node Failure (Permanent)</h4>
            <ul>
              <li>Gossip declares node permanently dead after timeout</li>
              <li>Token reassignment: Virtual nodes of dead node are distributed to remaining nodes</li>
              <li>Data re-replicated from surviving replicas to maintain RF=3</li>
            </ul>
          </section>

          <section>
            <h4>3. Network Partition</h4>
            <ul>
              <li>AP system: Both sides of the partition continue accepting reads and writes</li>
              <li>Conflict resolution via vector clocks when partition heals</li>
              <li>Sloppy quorum: Write to any W available nodes (not necessarily the "correct" replicas)</li>
            </ul>
          </section>

          <section>
            <h4>4. Data Corruption</h4>
            <ul>
              <li>CRC checksums on every SSTable data block and WAL entry</li>
              <li>Detected during reads → repair from replica</li>
            </ul>
          </section>

          <section>
            <h4>5. Compaction Storms</h4>
            <ul>
              <li>Too many SSTables → background compaction consumes all I/O</li>
              <li><strong>Mitigation</strong>: Rate-limit compaction I/O, prioritize user reads/writes, use leveled compaction</li>
            </ul>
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
          <p>These are below-the-line for a 45-minute round unless your interviewer asks about operations.</p>
          <section>
            <h3>Merkle Trees for Anti-Entropy</h3>
            <ul>
              <li>Each node maintains a Merkle tree per key range</li>
              <li>Leaf = hash of a key-value pair</li>
              <li>Parent = hash of children</li>
              <li>Two nodes compare root hashes → if different, recursively compare children to find divergent keys</li>
              <li>Only divergent keys are synchronized → efficient bandwidth usage</li>
            </ul>
          </section>

          <section>
            <h3>Bloom Filters</h3>
            <ul>
              <li>One Bloom filter per SSTable</li>
              <li>Before reading an SSTable from disk, check its Bloom filter</li>
              <li>False positive rate ~1% with 10 bits per entry</li>
              <li>Eliminates 99% of unnecessary disk reads</li>
            </ul>
          </section>

          <section>
            <h3>Tombstones and Garbage Collection</h3>
            <ul>
              <li>Deletes write a tombstone (marker) with a timestamp</li>
              <li>Tombstones must persist for a grace period (e.g., 10 days) so all replicas learn about the delete</li>
              <li>After grace period, compaction removes the tombstone</li>
            </ul>
          </section>

          <section>
            <h3>Hot Keys</h3>
            <ul>
              <li>If one key is extremely popular → one node becomes a bottleneck</li>
              <li><strong>Solution</strong>: Read from all replicas (load balance reads), add a cache layer in front</li>
            </ul>
          </section>

          <section>
            <h3>Tunable Consistency Examples</h3>
            <ContentTable
              headers={["Config", "Behavior", "Use Case"]}
              rows={consistencyRows}
            />
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip Merkle trees and vector-clock deep dive unless staff.</p>
              <ul className="minute-cut-list">
                <li>CAP/AP choice (3 min)</li>
                <li>consistent hashing (5 min)</li>
                <li>quorum R/W (5 min)</li>
                <li>LSM write path (7 min)</li>
                <li>hinted handoff (5 min)</li>
              </ul>
            </li>
              <li>Frame the problem as a write-heavy, partition-tolerant store — state CAP Theorem choice (AP) and why most KV workloads prefer availability over linearizability.</li>
              <li>Walk through Consistent Hashing with virtual nodes before naming a storage engine; interviewers expect you to explain rebalancing when nodes join or leave.</li>
              <li>Contrast LSM-Tree vs B-Tree using Back-of-the-Envelope Estimation on write amplification — sequential writes matter at millions of ops/sec.</li>
              <li>Explain quorum reads/writes (R + W &gt; N) and when sloppy quorum with hinted handoff is acceptable vs when strict quorum is required.</li>
              <li>Cover conflict resolution: vector clocks preserve concurrent writes, Last-Write-Wins is simpler but silently drops data — pick one and defend it.</li>
              <li>Mention Bloom filters and MemTable as read-path optimizations that keep LSM-Tree latency predictable under Caching Patterns at the hot-key layer.</li>
              <li>Common pitfall: designing as CP (like etcd) when the use case is session/cart data that tolerates seconds of staleness — over-engineering consistency kills availability.</li>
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
          <p>Compare CAP trade-offs and compaction strategies — state what you'd optimize for given a write-heavy workload.</p>
          <section>
            <h3>Why LSM-Tree Over B-Tree?</h3>
            <ContentTable
              headers={["Factor", "LSM-Tree (This Design)", "B-Tree (MySQL/PostgreSQL)"]}
              rows={[
                { factor: "Write performance", lsm: "O(1) amortized (sequential append)", btree: "O(log N) per write (random I/O)" },
                { factor: "Read performance", lsm: "O(N) worst case (check multiple SSTables)", btree: "O(log N) guaranteed" },
                { factor: "Write amplification", lsm: "High (data rewritten during compaction)", btree: "Low (in-place updates)" },
                { factor: "Read amplification", lsm: "High (may check multiple levels)", btree: "Low (single tree traversal)" },
                { factor: "Space amplification", lsm: "Moderate (old versions during compaction)", btree: "Low (in-place updates)" },
                { factor: "Disk I/O pattern", lsm: "Sequential (HDD-friendly, SSD-excellent)", btree: "Random (SSD preferred)" },
              ]}
            />
            <p><strong>Why LSM wins for a KV store</strong>: KV stores are typically write-heavy (ingesting events, session data, caches). The sequential write pattern of LSM trees achieves 10-100× higher write throughput compared to B-trees. The read penalty is mitigated by Bloom filters (eliminating 99% of false lookups) and the MemTable (most-recent data served from memory).</p>
            <p><strong>When B-Tree is better</strong>: Read-heavy OLTP workloads with point queries and range scans where predictable read latency matters more than write throughput (e.g., relational databases).</p>
          </section>

          <section>
            <h3>CAP Theorem: Why AP Over CP?</h3>
            <CodeBlock language="text" code={`This design chooses AP (Availability + Partition Tolerance):
  → During a network partition, BOTH sides continue serving reads AND writes
  → Conflicts are resolved after partition heals (vector clocks / LWW)

Alternative CP choice (e.g., etcd, ZooKeeper):
  → During partition, the minority side REJECTS writes
  → Guarantees no conflicting writes, but reduces availability

Why AP for a general-purpose KV store?
  1. Most KV store use cases tolerate stale reads for seconds
  2. Shopping cart, session data, user preferences → availability > consistency
  3. Downtime costs more than temporary inconsistency
  4. Conflict resolution (vector clocks) handles the rare actual conflicts

When CP is better:
  → Configuration management (etcd), leader election, distributed locks
  → Financial transactions, inventory counters
  → Any case where "two different values for the same key" is unacceptable`} />
          </section>

          <section>
            <h3>Vector Clocks vs Last-Write-Wins: The Conflict Resolution Trade-off</h3>
            <CodeBlock language="text" code={`Vector Clocks (Dynamo approach):
  ✓ No data loss — concurrent writes are BOTH preserved
  ✓ Client chooses how to merge (application-aware resolution)
  ✗ Vector clock size grows with number of writers (unbounded in theory)
  ✗ Client must handle merge complexity
  ✗ Garbage collection of old clock entries is tricky

  Mitigation: Truncate vector clock when it exceeds N entries (e.g., 10)
              → Lose some causal tracking but bounds size

Last-Write-Wins (Cassandra approach):
  ✓ Simple — highest timestamp wins, no client merge logic
  ✓ Fixed-size metadata (just a timestamp)
  ✗ LOSES data — concurrent writes, one is silently discarded
  ✗ Depends on synchronized clocks (NTP)
  ✗ Wall clock issues: clock skew can cause "future" writes to always win

  Mitigation: Use Hybrid Logical Clocks (HLC) instead of wall clock
              → Combines wall clock + logical counter for causality without clock skew issues`} />
            <p><strong>Recommendation</strong>: For interview, discuss vector clocks (shows depth). In production, most systems use LWW (Cassandra) or CRDTs (Riak) because vector clocks&apos; operational complexity is high.</p>
          </section>

          <section>
            <h3>Consistent Hashing: Why Virtual Nodes Are Essential</h3>
            <CodeBlock language="text" code={`Without virtual nodes (3 physical nodes on the ring):
  Node A: owns 60% of keys (unlucky hash distribution)
  Node B: owns 25% of keys
  Node C: owns 15% of keys
  → Massively unbalanced! Node A is overloaded.

With virtual nodes (each node has 200 vnodes):
  Node A: 200 points on ring → ~33.3% of keys
  Node B: 200 points on ring → ~33.3% of keys
  Node C: 200 points on ring → ~33.3% of keys
  → Nearly perfectly balanced (law of large numbers)

Additional benefit — heterogeneous hardware:
  Beefy server with 32GB RAM → assign 300 vnodes
  Small server with 8GB RAM → assign 75 vnodes
  → Capacity-proportional data distribution

When a node DIES:
  Without vnodes: ALL its data shifts to ONE neighbor → overload
  With vnodes: Its 200 vnodes are spread across the ring →
               load spreads evenly across ALL surviving nodes`} />
          </section>

          <section>
            <h3>Compaction Strategy: Size-Tiered vs Leveled</h3>
            <ContentTable
              headers={["Factor", "Size-Tiered (STCS)", "Leveled (LCS)"]}
              rows={[
                { factor: "Write amplification", stcs: "Low (compact only similarly-sized files)", lcs: "High (rewrite entire level on promotion)" },
                { factor: "Read amplification", stcs: "High (many overlapping SSTables to check)", lcs: "Low (no overlap within a level)" },
                { factor: "Space amplification", stcs: "High (up to 2× during compaction)", lcs: "Low (~10% overhead)" },
                { factor: "Best for", stcs: "Write-heavy, space-insensitive", lcs: "Read-heavy, space-sensitive" },
              ]}
            />
            <p><strong>Decision</strong>: Start with STCS (better write performance). If read latency becomes a problem (too many SSTables to check), switch to LCS. Many production deployments use STCS for recent data (high write rate) and LCS for older levels (optimize reads).</p>
          </section>

          <section>
            <h3>Sloppy Quorum vs Strict Quorum</h3>
            <CodeBlock language="text" code={`Strict Quorum:
  Write MUST go to the designated N replicas for this key
  If 2 of 3 replicas are down → write FAILS
  → Higher consistency, lower availability

Sloppy Quorum (this design):
  Write goes to ANY W available nodes (even if they're not the "correct" replicas)
  Temporarily stored on substitute nodes → "hinted handoff" when original recovers
  → Higher availability, but data temporarily on wrong nodes

Trade-off:
  Sloppy quorum during partition:
    Client writes to nodes X, Y (substitutes) instead of A, B (correct replicas)
    Read from node C (the only correct replica online) → MISS (data on X, Y!)
    → Consistency violation until hinted handoff completes

  This is acceptable for AP systems where availability > consistency`} />
          </section>
        </div>
      ),
    },
  ],
};
