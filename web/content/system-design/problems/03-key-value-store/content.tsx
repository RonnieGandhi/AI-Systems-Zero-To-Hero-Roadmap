import Link from "@/components/link";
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
  { metric: "Replication factor 3", calculation: "1 PB x 3", value: "~3 PB physical" },
  { metric: "Writes/sec (peak)", calculation: "Given", value: "1M" },
  { metric: "Reads/sec (peak)", calculation: "Given", value: "3M" },
  { metric: "Nodes (10 TB each)", calculation: "3 PB ÷ 10 TB", value: "~300 nodes" },
];

const walEntryFormat = `| CRC (4B) | Timestamp (8B) | Key Length (4B) | Value Length (4B) | Key (variable) | Value (variable) |`;

const clientApiExample = `export interface RequestContext {
  vectorClock?: Record<string, number>;
  timestamp?: number;
  consistencyLevel: "ONE" | "QUORUM" | "ALL" | "LOCAL_QUORUM";
}

export interface PutRequest {
  key: string;
  value: string;
  context: RequestContext;
}

export interface GetResponse {
  value: string | null;
  context: RequestContext;
  siblings?: string[];
}

export interface KeyValueClientApi {
  put(request: PutRequest): Promise<{ success: boolean }>;
  get(key: string, consistency: RequestContext["consistencyLevel"]): Promise<GetResponse>;
  delete(key: string, context: RequestContext): Promise<{ success: boolean }>;
}`;

const internalApiExample = `export interface KeyValueInternalApi {
  replicate(
    key: string,
    value: string,
    timestamp: number,
    vectorClock: Record<string, number>
  ): Promise<{ ack: boolean }>;

  hintedHandoff(
    targetNodeId: string,
    key: string,
    value: string,
    timestamp: number
  ): Promise<{ ack: boolean }>;

  antiEntropyRepair(
    tokenRange: string,
    merkleRootHash: string
  ): Promise<{ syncedKeys: number }>;
}`;

const vectorClockExample = `{
  "key": "user:123:profile",
  "value": "{\\"name\\": \\"Alice\\"}",
  "vector_clock": {
    "node_A": 3,
    "node_B": 1,
    "node_C": 2
  },
  "timestamp": 1710320000
}`;

const memTableLayout = `Data Structure: Skip List (O(log n) concurrent inserts, lookups, and range scans)
Capacity Threshold: 64 MB
Lifecycle: When full, becomes an immutable MemTable and a new active MemTable is initialized while a background worker flushes the frozen instance to an on-disk SSTable.`;

const consistencyRows = [
  { config: "W=1, R=1", behavior: "Fastest response with eventual consistency", useCase: "Ephemeral session state and click tracking" },
  { config: "W=2, R=2, N=3", behavior: "Quorum overlap (R + W > N), ensuring read and write quorums intersect in at least one replica", useCase: "User profiles, shopping carts, and inventory counts" },
  { config: "W=3, R=1", behavior: "Fast low-latency reads with durable synchronous writes", useCase: "Write-rarely, read-frequently reference data" },
  { config: "W=1, R=3", behavior: "Fast writes with heavyweight quorum reads", useCase: "High-volume logging and audit trails requiring verified reads" },
];

const commonApiErrors = buildApiErrors([], []);

export const content: ProblemContent = {
  slug: "03-key-value-store",
  quickCard: {
    kind: "hld",
    archetype: "A masterless Dynamo-style AP store. Consistent hashing places keys, tunable N, R, W quorums set consistency, and an LSM engine absorbs the writes.",
    decisions: [
      { choice: "Consistent hashing with 128 to 256 vnodes per node", why: "A join or leave moves only about K/N keys, and a dead node's load spreads across all survivors." },
      { choice: "Quorum overlap with R + W > N", why: "W=2, R=2 at N=3 forces read and write sets to share a replica. W=1, R=1 trades that for speed." },
      { choice: "LSM tree with WAL, MemTable and SSTables", why: "Writes become sequential appends. The cost is 10x to 50x write amplification from compaction." },
      { choice: "Sloppy quorum with hinted handoff", why: "A substitute node holds the write for about 3 hours, then Merkle tree repair covers longer outages." },
      { choice: "Last-Write-Wins with Hybrid Logical Clocks", why: "Metadata stays fixed size and clients never merge, while HLC avoids clock skew. Vector clocks return siblings instead." },
    ],
    numbers: [
      { label: "peak writes per second", value: "1 million" },
      { label: "peak reads per second", value: "3 million" },
      { label: "storage nodes at 10 TB each", value: "~300 nodes" },
      { label: "read p99 latency target at QUORUM", value: "< 10ms" },
    ],
    failures: [
      { what: "Compaction falls behind", fix: "Read p99 spikes and Level 0 backpressure stalls writes. Throttle writes, add compaction threads, or switch to size-tiered." },
      { what: "Network partition splits the ring", fix: "Both sides accept writes via sloppy quorum. Merkle tree repair and vector clocks reconcile them after healing." },
      { what: "SSTable block corruption on a replica", fix: "CRC32 checksums catch it on read. Stream the range from healthy peers and verify Merkle subtree hashes." },
    ],
    followUps: [
      "When would you choose W=3, R=1 over W=2, R=2, and what does it cost?",
      "One key gets hammered. How do you protect its replica set?",
      "How do you extend this across datacenters without global consensus?",
    ],
  },
  stars: 4,
  category: "storage",
  difficulty: "medium",
  companies: ["Amazon", "Google", "Meta", "Microsoft"],
  relatedConcepts: [
    "05-consistent-hashing",
    "06-sql-vs-nosql",
    "07-cap-theorem-and-consistency-models",
    "08-replication-failover-and-leader-election",
    "09-sharding-and-partitioning",
    "23-wal-and-data-durability",
    "38-multi-region-and-disaster-recovery",
  ],
  seniorDepth: {
    slug: "03-key-value-store",
    targetLevel: "senior",
    sheetGuidance: {
      arch25:
        "Storage engine selection comparing LSM-trees against B-trees with write amplification mathematics. Partitioning via consistent hashing with virtual nodes, replication quorum sizing (N, R, W), and CAP trade-off alignment for the chosen consistency model.",
      arch50:
        "Compaction strategies contrasting leveled vs size-tiered compaction, read repair workflows, hinted handoff, anti-entropy repair with Merkle trees, and failure detection using phi accrual metrics.",
      arch75:
        "Staff-level depth: per-request tunable consistency levels, conflict resolution comparing Last-Write-Wins with vector clocks and Hybrid Logical Clocks, and operating LSM engines under sustained write bursts without read p99 latency degradation.",
    },
    preamble: {
      prompt:
        "Design a distributed key-value store modeled after Amazon Dynamo and Apache Cassandra. Support put, get, and delete operations by key, masterless replication across nodes, and configurable durability. Target web-scale workloads with partition tolerance.",
      clarifyingQuestions: [
        {
          question: "What level of consistency does the client require between eventual consistency and linearizable reads?",
          why: "Determines read and write quorum sizes, leaderless coordination models, and conflict resolution strategies.",
        },
        {
          question: "What is the workload distribution across reads and writes, and what is the typical value size?",
          why: "LSM trees optimize write-heavy append workloads, whereas B-trees benefit read-heavy small-record lookups. Value size governs compaction overhead and network replication costs.",
        },
        {
          question: "Do we need compare-and-swap semantics, multi-key transactions, or single-key operations only?",
          why: "Multi-key transactions require distributed consensus protocols, whereas single-key operations execute locally within partition token ranges.",
        },
        {
          question: "Should consistency levels be tunable per request or enforced as a cluster-wide policy?",
          why: "Supporting per-request consistency levels such as ONE, QUORUM, and ALL allows systems to satisfy diverse service level agreements across distinct workloads.",
        },
      ],
      inScope: [
        "Consistent hashing and virtual node partitioning",
        "Put, get, and delete operations with quorum reads and writes",
        "Failure detection and fault recovery across nodes and network partitions",
        "On-disk LSM persistence with Write-Ahead Logging and SSTable compaction",
        "Conflict resolution for concurrent writes using vector clocks and Last-Write-Wins",
      ],
      outOfScope: [
        "Relational SQL queries and secondary indexing engines",
        "Cluster-wide Paxos or Raft consensus on every individual key mutation",
        "Cross-datacenter synchronous multi-master transactions",
      ],
      assumptions: [
        "1 PB total dataset capacity, 1 million writes per second peak, and 3 million reads per second peak",
        "Replication factor of N=3 across distinct failure domains",
        "Values average 1 KB in size, and keys are opaque byte strings up to 256 bytes",
      ],
    },
    probes: [
      {
        question: "LSM-tree vs B-tree: which storage engine should be chosen and why?",
        answer:
          "LSM trees (such as LevelDB, RocksDB, and Cassandra) write mutations sequentially to an in-memory MemTable and a Write-Ahead Log before flushing immutable SSTables to disk. This sequential write pattern yields high ingestion throughput. However, background compaction introduces CPU and I/O overhead with write amplification between 10x and 50x, and reads may need to check multiple SSTable levels. B-trees (such as InnoDB in MySQL) perform in-place page updates, offering predictable read latency for point lookups at the expense of random disk I/O on writes. Choose LSM trees for write-heavy key-value storage at scale, and choose B-trees for read-heavy workloads with moderate write volume. In an interview, highlight how compaction backlogs can cause read latency spikes.",
        level: "senior",
      },
      {
        question: "What is the purpose of the Write-Ahead Log, and what happens if it is lost?",
        answer:
          "The Write-Ahead Log protects a node's recently accepted mutations until they are persisted to immutable SSTables on disk. If an individual node loses its WAL before the in-memory MemTable flushes, those unflushed mutations may be lost locally from that specific node. In a replicated Dynamo-style system, however, losing a mutation on one node does not necessarily cause global data loss because other replicas in the token range may still hold the mutation. Global durability depends on the write acknowledgement policy, replication factor, WAL fsync guarantees on replicas, and whether correlated failures affect all replica nodes simultaneously. Group commit optimizations batch fsync operations to sustain high write throughput. At staff level, contrast a local per-node WAL with a distributed log like Apache Kafka across datacenters, evaluating the trade-off between rapid local recovery and cross-region durability.",
        level: "senior",
      },
      {
        question: "Explain consistent hashing and the role of virtual nodes.",
        answer:
          "A consistent hash ring maps keys to positions on a 128-bit ring, and requests walk clockwise to locate the responsible node. Adding or removing a node migrates only roughly K/N keys, compared to modulo hashing which reassigns nearly all keys. Virtual nodes assign multiple ring tokens to each physical node, balancing load across heterogeneous hardware and smoothing partition rebalancing during node joins. Replicas are placed on the next N distinct physical nodes clockwise, with rack awareness ensuring replicas span separate failure domains.",
        level: "senior",
      },
      {
        question: "How do quorum reads and writes operate with N=3 replicas, and how are R and W chosen?",
        answer:
          "In a cluster with N replicas, the coordinator requires W write acknowledgments and R read responses. Choosing R and W such that R + W > N creates quorum overlap (such as R=2 and W=2 when N=3), ensuring that a successful read quorum and write quorum intersect in at least one replica. This improves read-after-write visibility under the protocol assumptions, although it does not by itself make a Dynamo-style system universally linearizable because concurrent writes, versioning semantics, and failure timing still affect the observed result. Setting W=1 and R=1 provides high-throughput eventual consistency where stale reads are possible. QUORUM typically requires a strict majority of ceil(N/2)+1 nodes. During temporary node outages, sloppy quorum and hinted handoff allow writes to succeed on substitute nodes until the primary replica recovers. Read repair reconciles divergent versions during read operations. Staff engineers distinguish between low-latency R=1 analytics queries and strict R=QUORUM paths for billing operations.",
        level: "staff",
      },
      {
        question: "How do vector clocks compare to Last-Write-Wins for conflict resolution?",
        answer:
          "When two clients write to the same key concurrently without coordination, Last-Write-Wins (LWW) compares timestamps and silently discards older writes, which risks data loss due to clock skew. Vector clocks capture causal history across replicas to detect concurrent siblings, returning all conflicting versions to the client for application-level merging (such as taking the union of items in a shopping cart). In practice, production systems frequently rely on Last-Write-Wins paired with server-side Hybrid Logical Clocks (HLC) to avoid clock skew anomalies, reserving vector clocks for specialized business domains where application merge logic is mandatory.",
        level: "staff",
      },
      {
        question: "What symptoms and mitigations occur when SSTable compaction falls behind?",
        answer:
          "When compaction falls behind, disk utilization climbs, read p99 latency spikes because queries must scan more SSTables, and write stalls occur if Level 0 SSTable counts trigger backpressure. Mitigations include throttling incoming writes, increasing compaction worker threads, temporarily switching from leveled to size-tiered compaction, and adding storage nodes to redistribute token ranges. Preventative measures include configuring size-tiered compaction for write-heavy workloads, bounding MemTable sizes, and monitoring pending compaction bytes.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Single-Node RocksDB Implementation",
        description:
          "Deploy an embedded LSM storage engine with nightly backup snapshots to validate the client API and on-disk SSTable format.",
        components: ["RocksDB", "REST / gRPC Layer", "Single Host"],
        trigger: "Durability and availability requirements necessitate multi-node clustering and automatic failover.",
      },
      {
        phase: "Phase 2: Dynamo-Style Distributed Ring (AP)",
        description:
          "Implement consistent hashing, gossip-based membership, quorum reads and writes, read repair, and Merkle tree anti-entropy with sloppy quorum and hinted handoff.",
        components: ["Consistent Hash Ring", "Gossip Protocol", "Tunable Quorums", "Merkle Trees"],
        trigger: "Client workloads expand to require fine-grained tunable consistency and cross-datacenter operational scale.",
      },
      {
        phase: "Phase 3: Multi-Datacenter Global Deployment",
        description:
          "Deploy independent rings per datacenter with asynchronous cross-region replication, dedicated compaction scheduling, and per-request LOCAL_QUORUM consistency levels.",
        components: ["Multi-DC Replication", "LOCAL_QUORUM Routing", "Compaction Isolation", "Hybrid Logical Clocks"],
        trigger: "Cross-region latency and regulatory compliance require regional isolation and bounded compaction lag.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Put and Get availability",
          target: "99.99%",
          rationale: "Core storage tier supporting business-critical upstream application services",
        },
        {
          metric: "Read p99 latency (QUORUM)",
          target: "< 10ms",
          rationale: "Low latency required for user-facing interactive services dependent on key-value lookups",
        },
        {
          metric: "Data durability",
          target: "99.999999% annual",
          rationale: "Protected by Write-Ahead Logging and replication factor of 3 across distinct failure domains",
        },
        {
          metric: "Compaction backlog recovery",
          target: "< 24 hours to drain",
          rationale: "Prevents read amplification spirals and bounded disk space consumption",
        },
      ],
      incidents: [
        {
          scenario: "Node join triggers excessive partition migration",
          detection: "Streaming throughput saturates network interfaces and causes cluster-wide latency spikes",
          mitigation:
            "Throttle partition streaming bandwidth, schedule node additions during off-peak hours, and utilize incremental stream rebuilding with verified virtual node allocations.",
        },
        {
          scenario: "Network partition divides the consistent hash ring",
          detection: "Phi Accrual Failure Detector flags isolated nodes as unreachable while write divergence metrics climb",
          mitigation:
            "Under AP configuration, accept writes using sloppy quorums and execute Merkle tree reconciliation when the partition heals, or pause minority partition writes if configured in CP mode.",
        },
        {
          scenario: "SSTable block corruption on a storage replica",
          detection: "Read repair checksum validations fail and error logs record disk read exceptions",
          mitigation:
            "Rebuild the corrupted replica by streaming data ranges from healthy peers, verify Merkle subtree hashes, and keep the node marked unhealthy until synchronization completes.",
        },
      ],
      costDrivers: [
        "Storage footprint: Raw data volume multiplied by replication factor and LSM write amplification during active compactions",
        "Inter-datacenter network bandwidth incurred during background anti-entropy repairs and node bootstraps",
        "Compaction compute resources, commonly consuming 20% to 30% of total cluster CPU at steady state",
      ],
      multiRegion:
        "Deploy a leaderless cluster per region with asynchronous cross-region replication where metadata includes the originating region timestamp. Serve reads using LOCAL_QUORUM within the local region, reserving global consensus protocols for critical metadata catalogs rather than applying heavy consensus algorithms to standard key-value operations.",
    },
  },
  title: "Design a Key-Value Store",
  order: 3,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Clarify the exact operational scope with the interviewer. Core operations focus on key-based access, alongside expiration policies, versioning, and replication behaviors.
          </p>
          <ul>
            <li><code>put(key, value)</code>: Store a key-value pair, overwriting any existing value for the key.</li>
            <li><code>get(key)</code>: Retrieve the value associated with a given key, returning null if the key is not present.</li>
            <li><code>delete(key)</code>: Remove a key-value pair by writing a deletion tombstone marker.</li>
            <li>Support keys up to 256 bytes and values up to 10 KB in size.</li>
            <li>Support versioning and conflict resolution using vector clocks or Last-Write-Wins.</li>
            <li>Support configurable time-to-live (TTL) expiration on individual keys.</li>
            <li>Support range scans across ordered token ranges where appropriate.</li>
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
            For a Dynamo-style distributed store, evaluations focus on partition tolerance, high write throughput, and tunable consistency rather than relational multi-table transactions.
          </p>
          <ul>
            <li><strong>High Availability</strong>: Operate as an AP system under the CAP Theorem, prioritizing write availability during partial network outages by utilizing sloppy quorums when requested consistency levels allow.</li>
            <li><strong>Tunable Consistency</strong>: Allow clients to specify consistency levels per request, ranging from eventual consistency (ONE) to quorum overlap consistency (QUORUM).</li>
            <li><strong>Low Latency</strong>: Achieve sub-10-millisecond p99 latency for both read and write operations.</li>
            <li><strong>Horizontal Scalability</strong>: Scale storage and throughput linearly by adding commodity nodes to the cluster.</li>
            <li><strong>Durability</strong>: Acknowledged writes are designed to survive individual node failures through synchronous local Write-Ahead Logging and quorum replication across distinct failure domains.</li>
            <li><strong>Partition Tolerance</strong>: Maintain cluster operation and data availability during inter-rack or cross-zone network partitions.</li>
            <li><strong>Automated Fault Recovery</strong>: Detect node outages and synchronize divergent data automatically through gossip and anti-entropy protocols.</li>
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
            Establish capacity figures before finalizing cluster node sizing and storage parameters. Peak query rates determine coordinator throughput requirements, while total data volume dictates the number of storage nodes.
          </p>
          <CapacityTable rows={capacityRows} />
          <h4>Storage and Node Sizing Calculations</h4>
          <ul>
            <li><strong>Raw Logical Volume</strong>: 1 PB of logical data with an average entry size of 1.1 KB represents approximately 909 billion keys.</li>
            <li><strong>Replicated Physical Footprint</strong>: With a replication factor of N=3, raw storage requirements reach 3 PB before accounting for compaction overhead.</li>
            <li><strong>Node Allocation</strong>: Assuming commodity storage nodes equipped with 10 TB NVMe SSDs and maintaining a 70% storage utilization ceiling to accommodate compaction spikes, the cluster requires approximately 300 to 400 storage nodes.</li>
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
              Interview strategy: State your CAP Theorem alignment upfront. Emphasize that the system implements a masterless AP architecture with tunable quorums rather than centralized single-leader transactions.
            </p>
          </div>
          <p>
            Client requests arrive at any cluster node, which acts as the coordinator for that operation. The coordinator hashes the requested key onto the 128-bit consistent hash ring, identifies the primary owner node and its next N-1 successor replica nodes, and orchestrates the quorum interaction.
          </p>
          <p>
            On the write path, data is appended to the local Write-Ahead Log for crash recovery and inserted into the in-memory MemTable before being dispatched to replica nodes. On the read path, the coordinator queries R replica nodes in parallel, evaluates versions using vector clocks or timestamps, returns the winning value to the client, and initiates background read repair for any stale replicas.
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
            The masterless key-value architecture combines consistent hashing, an LSM storage engine, gossip membership, and quorum protocols to balance throughput, availability, and durability.
          </p>

          <section>
            <h3>Consistent Hashing with Virtual Nodes</h3>
            <p>
              Consistent hashing maps keys and physical nodes onto a shared 128-bit ring, ensuring that cluster resizing operations only migrate a minimal fraction of token ranges.
            </p>
            <ul>
              <li><strong>Ring Layout</strong>: The keyspace spans from 0 to 2<sup>128</sup> minus 1 using cryptographic hashing (such as MD5 or MurmurHash3) applied to the partition key.</li>
              <li><strong>Virtual Nodes (vnodes)</strong>: Each physical node is assigned multiple virtual tokens (typically 128 to 256 vnodes) spread across the ring. This balances token distribution, handles heterogeneous hardware capacities, and ensures smooth load redistribution when nodes join or leave.</li>
              <li><strong>Replica Selection</strong>: A key maps to a point on the ring, and the first physical node encountered clockwise serves as the primary replica. The next N-1 distinct physical nodes clockwise form the replica set.</li>
              <li><strong>Rack Awareness</strong>: The ring topology maps replica assignments across distinct server racks and availability zones to prevent concurrent outages from single-switch or power failures.</li>
            </ul>
          </section>

          <section>
            <h3>Storage Engine: LSM-Tree Architecture</h3>
            <p>
              Log-Structured Merge-trees optimize write performance by converting random updates into sequential disk operations across memory and disk structures.
            </p>

            <h4>Write Workflow</h4>
            <ol>
              <li>
                <strong>Write-Ahead Log (WAL)</strong>: The mutation is appended to an on-disk sequential log and flushed to provide durable local crash recovery.
                <ul>
                  <li>Entry format: <code>CRC (4B) | Timestamp (8B) | Key Length (4B) | Value Length (4B) | Key | Value</code></li>
                  <li>Recovery: On unexpected node restart, the system replays WAL records to reconstruct the active MemTable state locally. If a node suffers unrecoverable local disk loss, the cluster reconstructs its partitions by streaming data from surviving replica peers.</li>
                  <li>Lifecycle: WAL segments are truncated once their corresponding MemTable has fully flushed to disk.</li>
                </ul>
              </li>
              <li>
                <strong>In-Memory MemTable</strong>: The record is inserted into a concurrent skip list that maintains keys in sorted order in memory with O(log n) time complexity.
              </li>
              <li>
                <strong>MemTable Flushing</strong>: When the active MemTable reaches its memory threshold (such as 64 MB), it transitions to an immutable state and a new active MemTable is initialized. A background thread writes the immutable MemTable to disk as a sorted, immutable SSTable file.
              </li>
            </ol>

            <h4>Read Workflow</h4>
            <ol>
              <li>Check the active in-memory MemTable for the most recent version of the key.</li>
              <li>Check any pending immutable MemTables awaiting disk flush.</li>
              <li>Evaluate the Bloom filter for each relevant on-disk SSTable. If the filter indicates the key is definitely not present, skip disk access for that file entirely.</li>
              <li>If the Bloom filter indicates the key may be present, perform a binary search on the SSTable sparse index to locate the target data block offset on disk.</li>
              <li>Read and decompress the data block from disk, scan for the exact key match, and return the record with the latest timestamp or vector clock.</li>
            </ol>

            <h4>SSTable Internal Structure</h4>
            <ul>
              <li><strong>Data Blocks</strong>: Compressed sequential blocks containing sorted key-value pairs along with mutation timestamps and deletion markers.</li>
              <li><strong>Sparse Index Block</strong>: Contains offsets for every Nth key (such as every 4 KB boundary), enabling binary searches across data blocks with minimal memory overhead.</li>
              <li><strong>Filter Block</strong>: Contains a Bloom filter configured with 10 bits per key, providing an illustrative 1% false-positive rate. This significantly reduces unnecessary disk seeks for absent keys, with the exact reduction depending on key access patterns and the number of SSTables consulted.</li>
              <li><strong>Footer Block</strong>: A fixed-size 48-byte trailer containing byte offsets and lengths for the index and filter blocks, along with format versions and magic verification bytes.</li>
            </ul>

            <h4>Compaction Strategies</h4>
            <ul>
              <li><strong>Size-Tiered Compaction Strategy (STCS)</strong>: Merges SSTables of similar file sizes into larger files when the table count exceeds a threshold. This approach minimizes write amplification and works well for write-heavy workloads, though it requires up to 50% temporary free disk space.</li>
              <li><strong>Leveled Compaction Strategy (LCS)</strong>: Organizes SSTables into fixed levels where each level is 10 times the size of the previous level, and key ranges within levels above Level 0 are non-overlapping. This approach lowers read amplification and space overhead at the expense of higher write amplification during background merges.</li>
            </ul>
          </section>

          <section>
            <h3>Replication and Quorum Models</h3>
            <p>
              Replication ensures fault tolerance, while tunable quorums allow applications to balance consistency and latency according to their operational needs.
            </p>
            <ul>
              <li><strong>Replication Factor (N)</strong>: Specifies the total number of distinct physical nodes that store copies of each key-value pair, with N=3 being a common production choice. The exact factor is chosen based on durability targets, availability requirements, storage costs, and failure domain boundaries.</li>
              <li><strong>Quorum Overlap (R + W &gt; N)</strong>: Choosing R and W such that R + W &gt; N ensures that the read quorum and write quorum intersect in at least one replica. This significantly improves read-after-write visibility under the protocol assumptions. However, quorum overlap alone does not guarantee universal linearizability, as concurrent writes, conflict resolution, clock skew, and failure timing still govern final data convergence.</li>
              <li><strong>Tunable Quorum Modes</strong>:
                <ul>
                  <li><code>W=1, R=1</code>: Delivers lowest latency and highest availability with eventual consistency.</li>
                  <li><code>W=2, R=2 (with N=3)</code>: Provides quorum overlap across standard read-write workloads.</li>
                  <li><code>W=3, R=1</code>: Provides fast read access with synchronous write durability across all replicas.</li>
                  <li><code>LOCAL_QUORUM</code>: Restricts quorum evaluation to the local datacenter to avoid cross-region network latency.</li>
                </ul>
              </li>
            </ul>
          </section>

          <section>
            <h3>Gossip Protocol and Failure Detection</h3>
            <p>
              A decentralized peer-to-peer gossip protocol maintains cluster membership state and detects node outages without requiring a centralized master.
            </p>
            <ul>
              <li><strong>State Exchange</strong>: Every second, each node selects a random peer and exchanges heartbeat sequences, token ownership maps, and schema metadata.</li>
              <li><strong>Convergence</strong>: Information propagates across a cluster of N nodes in O(log N) gossip rounds, achieving global cluster state synchronization within seconds.</li>
              <li><strong>Phi Accrual Failure Detector</strong>: Rather than using binary up or down timeouts, nodes calculate a continuous suspicion value ($\Phi$) based on historical heartbeat arrival distributions. A node is declared unreachable when $\Phi$ crosses a configured threshold (such as $\Phi \ge 8$), adapting dynamically to network latency fluctuations.</li>
            </ul>
          </section>

          <section>
            <h3>Hinted Handoff for Temporary Outages</h3>
            <p>
              Hinted handoff allows write operations to succeed even when one of the designated replica nodes is temporarily unreachable, preserving write availability in AP mode.
            </p>
            <ul>
              <li><strong>Mechanism</strong>: If a coordinator fails to contact a designated replica during a write, it writes the payload to a healthy substitute node along with a hint containing the target node ID, key, value, and timestamp.</li>
              <li><strong>Replay Delivery</strong>: The substitute node monitors gossip heartbeats for the target replica. Once the primary replica returns to service, the substitute streams the buffered hinted writes and deletes the hints upon verified acknowledgment.</li>
              <li><strong>Hint Expiration Window</strong>: Hints are retained for a bounded duration (typically 3 hours). If the target node remains down past the TTL window, the hints are discarded and the node is reconciled via Merkle tree anti-entropy repair.</li>
            </ul>
          </section>

          <section>
            <h3>Anti-Entropy Repair Using Merkle Trees</h3>
            <p>
              Anti-entropy repair runs as a background process to detect and reconcile data divergence across replicas caused by dropped hints or extended network partitions.
            </p>
            <ul>
              <li><strong>Tree Structure</strong>: Each node maintains a binary Merkle tree for each token range it manages. Leaf nodes represent hashes of individual key-value pairs, while parent nodes represent cryptographic hashes of their children.</li>
              <li><strong>Comparison Workflow</strong>: Two replicas compare root hashes for a shared token range. If root hashes match, the replicas are identical and no data transfer occurs. If root hashes differ, nodes traverse down tree branches to pinpoint the exact divergent subtrees.</li>
              <li><strong>Bandwidth Optimization</strong>: For a token range with 1 million keys, comparing Merkle tree branches identifies divergent keys in O(log N x diff_count) operations, synchronizing only out-of-date records without transferring the full dataset.</li>
            </ul>
          </section>

          <section>
            <h3>Conflict Resolution Mechanisms</h3>
            <p>
              Concurrent writes across distributed replicas require deterministic conflict resolution strategies to resolve divergent versions.
            </p>
            <ul>
              <li><strong>Vector Clocks (Amazon Dynamo)</strong>:
                <ul>
                  <li>Each mutation attaches a vector clock tracking logical version counters per node (such as <code>node_A: 3, node_B: 1</code>).</li>
                  <li>If one version causally dominates the other, the dominant version is selected automatically. If versions are concurrent, the system preserves both siblings and returns them to the client application for domain-specific reconciliation.</li>
                  <li>To prevent unbounded vector clock growth, clocks are pruned using threshold timestamps when the entry count exceeds configured limits.</li>
                </ul>
              </li>
              <li><strong>Last-Write-Wins (Apache Cassandra)</strong>:
                <ul>
                  <li>Each write attaches a timestamp, and the mutation with the highest timestamp is chosen as the authoritative winner while older versions are discarded.</li>
                  <li>To prevent physical clock skew from silently overwriting newer data, production implementations use Hybrid Logical Clocks (HLC) that combine physical wall-clock time with logical sequence counters.</li>
                </ul>
              </li>
            </ul>
          </section>

          <section>
            <h3>Coordinator Node Workflow</h3>
            <p>
              Any node in the cluster can accept a client request and coordinate its execution across the appropriate replica set.
            </p>
            <ul>
              <li><strong>Write Coordination</strong>:
                <ol>
                  <li>The coordinator appends the mutation to its local Write-Ahead Log and inserts it into its active MemTable.</li>
                  <li>The coordinator forwards the write request concurrently to the remaining N-1 replica nodes responsible for the key's token range.</li>
                  <li>The coordinator waits for W total acknowledgments (including its own local write).</li>
                  <li>Once W acknowledgments are received, the coordinator returns success to the client. If a replica is unreachable, a hinted handoff payload is stored on an available node.</li>
                </ol>
              </li>
              <li><strong>Read Coordination and Read Repair</strong>:
                <ol>
                  <li>The coordinator sends read requests in parallel to R replica nodes.</li>
                  <li>The coordinator collects the responses and compares their version metadata.</li>
                  <li>The latest value is returned immediately to the client to satisfy the read latency SLA.</li>
                  <li>If any replica returned an older version, the coordinator asynchronously dispatches the latest record to the stale replicas in the background via Read Repair.</li>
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
          <p>
            The store exposes a minimal, high-throughput key-value interface alongside internal node-to-node replication and anti-entropy repair contracts.
          </p>

          <section>
            <h3>Client API Interface</h3>
            <p>External client contract supporting version-aware, tunable-consistency operations:</p>
            <CodeBlock language="typescript" code={clientApiExample} />
          </section>

          <section>
            <h3>Internal Replication and Cluster APIs</h3>
            <p>Inter-node communication protocols for data replication, hinted handoff, and background anti-entropy repairs:</p>
            <CodeBlock language="typescript" code={internalApiExample} />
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
          <p>
            The physical storage model centers on immutable on-disk SSTable files, in-memory MemTables, Write-Ahead Logs, and version metadata.
          </p>

          <section>
            <h3>On-Disk SSTable Layout</h3>
            <p>SSTable files consist of contiguous, independently compressed blocks with sparse indexing:</p>
            <AsciiDiagram diagram={sstableLayout} />
            <ul>
              <li><strong>Data Blocks</strong>: Sequential key-value pairs sorted lexicographically by partition key. Each entry contains key bytes, mutation timestamp, value length, and payload bytes.</li>
              <li><strong>Index Block (Sparse)</strong>: Maps the first key of every data block to its physical byte offset within the SSTable file, enabling binary search lookups without loading the entire index into memory.</li>
              <li><strong>Filter Block</strong>: Bloom filter bit arrays corresponding to data blocks, checked before issuing disk seeks.</li>
              <li><strong>Meta Block</strong>: Stores table compression codecs, dictionary tables, and creation metadata.</li>
              <li><strong>Footer</strong>: A fixed 48-byte structure at the end of the file containing exact offsets and lengths for the index and meta blocks, along with magic verification bytes.</li>
            </ul>
          </section>

          <section>
            <h3>In-Memory MemTable Structure</h3>
            <CodeBlock language="text" code={memTableLayout} />
          </section>

          <section>
            <h3>Write-Ahead Log Entry Format</h3>
            <CodeBlock language="text" code={walEntryFormat} />
          </section>

          <section>
            <h3>Vector Clock Payload Structure</h3>
            <CodeBlock language="json" code={vectorClockExample} />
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
            Masterless architectures achieve resilience through decentralized redundancy, automated failover routing, and eventual convergence mechanisms.
          </p>

          <h3>Resilience Mechanisms Summary</h3>
          <ContentTable
            headers={["Mechanism", "Operational Function"]}
            rows={[
              { mechanism: "Replication Factor (N=3)", how: "Stores data across three distinct physical nodes to tolerate up to two simultaneous node outages for eventual reads." },
              { mechanism: "Write-Ahead Logging (WAL)", how: "Appends mutations to a local sequential disk log with fsync before acknowledging writes, ensuring local crash recovery before MemTable flushes." },
              { mechanism: "Hinted Handoff", how: "Buffers writes on substitute nodes when designated replicas are unreachable, replaying data once nodes recover." },
              { mechanism: "Anti-Entropy (Merkle Trees)", how: "Compares cryptographic hash trees between replicas in the background to detect and synchronize divergent key ranges." },
              { mechanism: "Read Repair", how: "Reconciles divergent version data in the background whenever a quorum read detects stale replica responses." },
            ]}
          />

          <h3>Failure Scenarios and Mitigations</h3>

          <section>
            <h4>1. Transient Node Outage</h4>
            <ul>
              <li>The coordinator buffers mutations intended for the offline replica as hinted handoffs on surviving nodes.</li>
              <li>Gossip failure detectors broadcast node unavailability across the cluster.</li>
              <li>Read requests continue to succeed from remaining replicas as long as active replicas satisfy read quorum requirements.</li>
            </ul>
          </section>

          <section>
            <h4>2. Permanent Node Loss and Hardware Decommissioning</h4>
            <ul>
              <li>The node is marked dead after exceeding the gossip suspicion threshold timeout.</li>
              <li>Surviving nodes redistribute the dead node's virtual token ranges across remaining cluster members.</li>
              <li>New replicas stream missing token ranges from surviving replica peers to restore the replication factor of N=3.</li>
            </ul>
          </section>

          <section>
            <h4>3. Network Partitions</h4>
            <ul>
              <li>Under AP configuration, nodes on both sides of the partition accept reads and writes using sloppy quorums.</li>
              <li>When the network partition heals, background Merkle tree anti-entropy repairs and vector clock reconciliations merge divergent histories.</li>
            </ul>
          </section>

          <section>
            <h4>4. SSTable Block Corruption</h4>
            <ul>
              <li>CRC32 checksums validate every SSTable data block and WAL entry during disk reads.</li>
              <li>If corruption is detected, the coordinator rejects the corrupted block and streams a verified replacement block from healthy replica peers.</li>
            </ul>
          </section>

          <section>
            <h4>5. Compaction Backpressure and I/O Starvation</h4>
            <ul>
              <li>Excessive flush rates can lead to compaction backlogs and high read amplification.</li>
              <li>Mitigations include rate-limiting compaction I/O bandwidth, prioritizing client reads and writes, and dynamically increasing worker thread pools.</li>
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
          <p>
            Advanced production considerations cover probabilistic data structures, tombstone lifecycles, and hot key mitigation strategies.
          </p>

          <section>
            <h3>Bloom Filter Optimization</h3>
            <ul>
              <li>Each SSTable includes an in-memory Bloom filter to prevent unnecessary disk seeks for keys not present in that file.</li>
              <li>Configured with 10 bits per key and 7 hash functions, yielding an approximate 1% false-positive rate.</li>
              <li>Because Bloom filters have zero false negatives, a negative result guarantees the key is absent, allowing queries to safely skip checking that SSTable file.</li>
            </ul>
          </section>

          <section>
            <h3>Tombstones and Garbage Collection Lifecycles</h3>
            <ul>
              <li>Delete operations append a deletion tombstone record containing a deletion timestamp rather than immediately removing data in place.</li>
              <li>Tombstones persist across a configurable grace period (typically 10 days, corresponding to <code>gc_grace_seconds</code>) to ensure all replicas and offline nodes learn of the deletion.</li>
              <li>Once the grace period expires, subsequent compaction cycles permanently purge the tombstone and all older shadowed versions from disk.</li>
            </ul>
          </section>

          <section>
            <h3>Hot Key Mitigation</h3>
            <ul>
              <li>Excessive traffic to a single popular key can saturate the responsible replica nodes.</li>
              <li>Mitigations include placing an in-memory cache layer in front of the cluster, distributing reads across all N replicas, and prefixing partition keys with shard identifiers for high-write hot keys.</li>
            </ul>
          </section>

          <section>
            <h3>Tunable Consistency Profiles</h3>
            <ContentTable
              headers={["Configuration", "Consistency Model", "Typical Use Case"]}
              rows={consistencyRows}
            />
          </section>

          <section>
            <h3>Related Problems and Concepts</h3>
            <p>
              Storage engine internals and partition management connect directly to patterns in <Link prefetch={false} href="/system-design/problems/26-pastebin" className="content-internal-link">Pastebin</Link> and <Link prefetch={false} href="/system-design/problems/01-url-shortener" className="content-internal-link">Design a URL Shortener</Link>. Review foundational concepts in <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">Consistent Hashing</Link>, <Link prefetch={false} href="/system-design/core-concepts/06-sql-vs-nosql" className="content-internal-link">SQL vs NoSQL</Link>, <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">CAP Theorem and PACELC</Link>, <Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">Replication, Failover, and Leader Election</Link>, <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Sharding and Partitioning</Link>, and <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">WAL and Data Durability</Link>.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-Minute Interview Strategy</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Focus on the core AP architecture, consistent hashing, and LSM storage engine mechanics before diving into operational edge cases.</p>
                <ul className="minute-cut-list">
                  <li>CAP Theorem and AP System Choice (3 min)</li>
                  <li>Consistent Hashing with Virtual Nodes (5 min)</li>
                  <li>Replication Quorums and Tunable Consistency (5 min)</li>
                  <li>LSM Storage Engine Write and Read Paths (7 min)</li>
                  <li>Hinted Handoff and Fault Tolerance (5 min)</li>
                </ul>
              </li>
              <li>Frame the problem as a write-heavy, partition-tolerant distributed store, clarifying why web-scale key-value workloads generally choose availability over linearizable transactions.</li>
              <li>Explain Consistent Hashing and virtual nodes upfront to demonstrate how data distribution remains balanced during cluster resizing.</li>
              <li>Contrast LSM-trees with B-trees using <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">Back-of-the-Envelope Estimation</Link> on write amplification, emphasizing why sequential disk appends excel at millions of writes per second.</li>
              <li>Detail the quorum formula (R + W &gt; N) and explain how sloppy quorums with hinted handoffs maintain write availability during node outages.</li>
              <li>Discuss conflict resolution options by contrasting vector clocks with Last-Write-Wins and Hybrid Logical Clocks.</li>
              <li>Explain how Bloom filters and in-memory MemTables optimize the read path to keep latency predictable under <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link>.</li>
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
            Architectural decisions in distributed storage balance write throughput, read latency, consistency guarantees, and operational complexity.
          </p>

          <section>
            <h3>Storage Engine: LSM-Tree vs B-Tree</h3>
            <p>
              Selecting the on-disk storage engine represents a fundamental trade-off between write amplification and point lookup latency. The complexity labels in the table below provide simplified intuition for interview comparison rather than exact production costs. Real-world behavior depends on indexing depth, Bloom filter efficiency, caching, level structures, compaction schedules, and storage engine implementations.
            </p>
            <ContentTable
              headers={["Evaluation Factor", "LSM-Tree (This Architecture)", "B-Tree (InnoDB / PostgreSQL)"]}
              rows={[
                { factor: "Write performance", lsm: "O(1) amortized via sequential disk append", btree: "O(log N) per write with random page I/O" },
                { factor: "Read performance", lsm: "O(N) worst case across multiple SSTables", btree: "O(log N) predictable single tree traversal" },
                { factor: "Write amplification", lsm: "High (10x to 50x rewritten during compaction)", btree: "Low to moderate (in-place page updates)" },
                { factor: "Read amplification", lsm: "Higher (may check multiple SSTable levels)", btree: "Low (single tree traversal per lookup)" },
                { factor: "Space amplification", lsm: "Moderate (temporary versions during compaction)", btree: "Low (in-place updates with page fragmentation)" },
                { factor: "Disk I/O pattern", lsm: "Sequential append-only writes", btree: "Random I/O page updates" },
              ]}
            />
            <p>
              <strong>Why LSM-Tree is selected</strong>: Distributed key-value workloads are predominantly write-heavy, ingesting continuous mutations and session updates. The sequential append architecture of LSM-trees provides substantially higher write throughput than in-place B-tree updates. Read latency penalties are mitigated using Bloom filters to filter out the vast majority of absent key lookups and serving recent data directly from the in-memory MemTable.
            </p>
            <p>
              <strong>When B-Tree is preferred</strong>: Read-heavy relational workloads requiring predictable single-digit point reads and complex range scans where write volume is moderate.
            </p>
          </section>

          <section>
            <h3>CAP Theorem: AP vs CP Architecture</h3>
            <p>
              Choosing between availability and consistency defines system behavior during network partitions.
            </p>
            <ContentTable
              headers={["Dimension", "AP Configuration (Dynamo / Cassandra)", "CP Configuration (etcd / ZooKeeper)"]}
              rows={[
                { factor: "Partition behavior", lsm: "Both partition halves continue accepting reads and writes", btree: "Minority partition rejects writes to prevent split-brain" },
                { factor: "Consistency guarantee", lsm: "Eventual consistency with asynchronous reconciliation", btree: "Linearizable strong consistency via Raft or Paxos" },
                { factor: "Availability SLA", lsm: "High write availability via sloppy quorum (subject to requested consistency level)", btree: "Degraded availability during leader election or partitions" },
                { factor: "Best use cases", lsm: "Shopping carts, user sessions, telemetry, and profiles", btree: "Distributed locks, configuration catalogs, and leader election" },
              ]}
            />
            <p>
              <strong>Why AP is chosen for general key-value storage</strong>: Most web-scale services (such as shopping carts and session registries) prefer accepting writes with temporary staleness over returning errors to users during network disruptions.
            </p>
          </section>

          <section>
            <h3>Conflict Resolution: Vector Clocks vs Last-Write-Wins</h3>
            <p>
              Resolving divergent concurrent writes requires balancing data safety against client implementation complexity.
            </p>
            <ContentTable
              headers={["Approach", "Strengths", "Weaknesses", "Mitigation Strategy"]}
              rows={[
                {
                  approach: "Vector Clocks (Amazon Dynamo)",
                  how: "Preserves concurrent sibling versions without silent overwrites, and supports domain-specific application merges",
                  pros: "Vector clock sizes grow with writer count, and requires client merge logic",
                  cons: "Prune oldest vector clock entries when size exceeds a threshold (such as 10 entries)",
                },
                {
                  approach: "Last-Write-Wins (Apache Cassandra)",
                  how: "Simple evaluation with fixed-size timestamp metadata and no client merge burden",
                  pros: "Can silently discard concurrent writes if timestamps collide or drift",
                  cons: "Use Hybrid Logical Clocks (HLC) combining physical time with monotonic counters to avoid clock skew errors",
                },
              ]}
            />
            <p>
              <strong>Recommendation</strong>: Vector clocks demonstrate architectural depth in interviews. In enterprise production environments, Last-Write-Wins paired with Hybrid Logical Clocks is widely favored due to lower operational overhead.
            </p>
          </section>

          <section>
            <h3>Virtual Nodes: Uniformity vs Management Overhead</h3>
            <p>
              Virtual nodes solve ring token imbalance and simplify cluster rebalancing operations.
            </p>
            <ContentTable
              headers={["Architecture", "Key Distribution", "Rebalancing Behavior", "Hardware Heterogeneity"]}
              rows={[
                {
                  approach: "Single Token per Physical Node",
                  how: "High variance in token ownership, leading to hotspot nodes",
                  pros: "Removing a node dumps all its data onto a single neighbor node",
                  cons: "Cannot easily adapt to servers with differing CPU and storage capacities",
                },
                {
                  approach: "Virtual Nodes (128-256 vnodes/node) ⭐",
                  how: "Near-uniform statistical distribution across all nodes via the law of large numbers",
                  pros: "Removing a node redistributes its vnodes evenly across all surviving cluster members",
                  cons: "Assign proportional vnode counts to hardware tiers (such as 256 vnodes for large nodes and 64 for small nodes)",
                },
              ]}
            />
          </section>

          <section>
            <h3>Compaction Strategy: Size-Tiered vs Leveled</h3>
            <p>
              Compaction manages disk space and read performance as SSTables accumulate on disk.
            </p>
            <ContentTable
              headers={["Compaction Strategy", "Write Amplification", "Read Amplification", "Space Overhead", "Recommended Workload"]}
              rows={[
                {
                  factor: "Size-Tiered Compaction (STCS)",
                  lsm: "Low (merges similarly sized files)",
                  btree: "High (many overlapping SSTables to check)",
                  write: "High (up to 50% temporary disk headroom required)",
                  read: "Write-heavy workloads where disk capacity is ample",
                },
                {
                  factor: "Leveled Compaction (LCS)",
                  lsm: "High (rewrites entire levels during promotion)",
                  btree: "Low (non-overlapping key ranges within levels)",
                  write: "Low (approximately 10% disk overhead)",
                  read: "Read-heavy workloads requiring predictable read latency",
                },
              ]}
            />
            <p>
              <strong>Recommendation</strong>: Start with Size-Tiered Compaction for high-throughput write ingestion. Transition to Leveled Compaction if read p99 latency degrades due to scanning excessive SSTables.
            </p>
          </section>

          <section>
            <h3>Quorum Execution: Strict vs Sloppy Quorum</h3>
            <p>
              Sloppy quorums provide high availability during temporary node failures at the cost of short-term read consistency.
            </p>
            <ContentTable
              headers={["Model", "Execution Rule", "Availability Guarantee", "Consistency Guarantee"]}
              rows={[
                {
                  factor: "Strict Quorum",
                  lsm: "Writes must be acknowledged exclusively by designated primary replicas for the token range",
                  btree: "Fails writes if fewer than W primary replicas are available",
                  write: "Ensures strict replica membership without temporary misplaced writes",
                  read: "Strict consistency applications",
                },
                {
                  factor: "Sloppy Quorum (Hinted Handoff) ⭐",
                  lsm: "Writes are accepted by any W available healthy nodes, buffering hints for offline replicas",
                  btree: "Maintains high write availability during multi-node outages when configured consistency thresholds are met",
                  write: "Eventual consistency until hinted handoffs and anti-entropy repairs complete",
                  read: "High-availability AP storage systems",
                },
              ]}
            />
          </section>
        </div>
      ),
    },
  ],
};
