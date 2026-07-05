import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, coordinatorAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Total ID generation rate", calculation: "Given (cluster-wide)", value: "1M IDs/sec" },
  { metric: "Number of workers", calculation: "5 DC bits × 5 worker bits", value: "1,024 max" },
  { metric: "IDs per worker per sec", calculation: "1M / 1024 workers", value: "~1K (well under 4K/ms cap)" },
  { metric: "Sequence bits (12)", calculation: "Given", value: "4096 per millisecond per worker" },
  { metric: "Epoch lifespan (41 bits)", calculation: "Given", value: "2^41 ms ≈ 69.7 years" },
  { metric: "Storage per ID", calculation: "Given", value: "8 bytes (BIGINT)" },
];

const approachRows = [
  { approach: "UUID (v4)", pros: "No coordination, simple", cons: "128 bits, not sortable, poor index performance" },
  { approach: "DB Auto-Increment", pros: "Simple, ordered", cons: "Single point of failure, not scalable" },
  { approach: "DB with Ranges", pros: "Scalable", cons: "Requires coordination to assign ranges" },
  { approach: "Twitter Snowflake ⭐", pros: "64-bit, sortable, no coordination, fast", cons: "Requires clock synchronization" },
  { approach: "MongoDB ObjectId", pros: "96-bit, sortable", cons: "Larger than 64-bit" },
];

const idBitLayout = `
| Field | Bits | Range | Purpose |
|---|---|---|---|
| Sign | 1 | 0 | Always positive |
| Timestamp | 41 | 0 – 2,199,023,255,551 ms (~69 years) | Time ordering |
| Datacenter ID | 5 | 0 – 31 | 32 data centers |
| Worker ID | 5 | 0 – 31 | 32 workers per DC |
| Sequence | 12 | 0 – 4095 | 4096 IDs per ms per worker |
`;

const snowflakeImpl = `class SnowflakeIdGenerator {
    private final long epoch = 1577836800000L; // 2020-01-01 UTC
    private final long datacenterIdBits = 5L;
    private final long workerIdBits = 5L;
    private final long sequenceBits = 12L;

    private final long maxDatacenterId = ~(-1L << datacenterIdBits); // 31
    private final long maxWorkerId = ~(-1L << workerIdBits);         // 31
    private final long maxSequence = ~(-1L << sequenceBits);         // 4095

    private final long workerIdShift = sequenceBits;                 // 12
    private final long datacenterIdShift = sequenceBits + workerIdBits; // 17
    private final long timestampShift = sequenceBits + workerIdBits + datacenterIdBits; // 22

    private final long datacenterId;
    private final long workerId;
    private long sequence = 0L;
    private long lastTimestamp = -1L;

    public synchronized long nextId() {
        long timestamp = currentTimeMillis();

        // Clock moved backwards — refuse to generate
        if (timestamp < lastTimestamp) {
            throw new RuntimeException(
                "Clock moved backwards by " + (lastTimestamp - timestamp) + "ms");
        }

        if (timestamp == lastTimestamp) {
            // Same millisecond — increment sequence
            sequence = (sequence + 1) & maxSequence;
            if (sequence == 0) {
                // Sequence exhausted — wait for next millisecond
                timestamp = waitNextMillis(lastTimestamp);
            }
        } else {
            // New millisecond — reset sequence
            sequence = 0L;
        }

        lastTimestamp = timestamp;

        return ((timestamp - epoch) << timestampShift)
             | (datacenterId << datacenterIdShift)
             | (workerId << workerIdShift)
             | sequence;
    }

    private long waitNextMillis(long lastTs) {
        long ts = currentTimeMillis();
        while (ts <= lastTs) {
            ts = currentTimeMillis();
        }
        return ts;
    }
}`;

const apiExample = `// Core API — typically an in-process library call
long nextId()

// Decompose an ID back to its components (for debugging)
IdComponents parse(long id)
// Returns: {timestamp, datacenterId, workerId, sequence}

// Batch generation for efficiency
long[] nextIds(int count)`;

const workerSchema = `CREATE TABLE worker_assignments (
    datacenter_id  SMALLINT NOT NULL,
    worker_id      SMALLINT NOT NULL,
    hostname       VARCHAR(256),
    assigned_at    TIMESTAMP,
    heartbeat_at   TIMESTAMP,
    PRIMARY KEY (datacenter_id, worker_id)
);`;

const altBitRows = [
  { variant: "Standard Snowflake", ts: "41", dc: "5", worker: "5", seq: "12", tradeoff: "Balanced" },
  { variant: "High Throughput", ts: "39", dc: "4", worker: "5", seq: "15", tradeoff: "32K IDs/ms, 17 year lifespan" },
  { variant: "Many Workers", ts: "41", dc: "0", worker: "12", seq: "10", tradeoff: "4096 workers, 1K IDs/ms" },
  { variant: "Long Lifespan", ts: "43", dc: "5", worker: "5", seq: "10", tradeoff: "278 years, 1K IDs/ms" },
];



const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "04-unique-id-generator",
      stars: 3,
  category: "infrastructure",
  difficulty: "easy",
  companies: ["Twitter","Meta","Microsoft","Amazon"],
  relatedConcepts: ["01-back-of-the-envelope-estimation","05-consistent-hashing","08-replication-failover-and-leader-election","07-cap-theorem-and-consistency-models"],
  seniorDepth: {
  "slug": "04-unique-id-generator",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "Compare Snowflake (64-bit, time-ordered) vs UUID v4 (random) vs DB auto-increment. State k-sortable benefit for indexes, clock skew failure mode, and throughput per machine.",
    "arch50": "Ticket server / DB segment allocation, ZooKeeper worker ID lease, and multi-DC ID schemes without central bottleneck.",
    "arch75": "Staff: leap seconds and NTP step, epoch exhaustion, privacy (ID enumerability), and migration from auto-increment without dual-write hell."
  },
  "preamble": {
    "prompt": "Design a unique ID generator that produces 64-bit numeric IDs at high throughput (thousands per second per core). IDs should be unique across distributed servers, roughly time-sortable for database indexing, and available with minimal latency.",
    "clarifyingQuestions": [
      {
        "question": "Must IDs be numeric only, or are UUID strings acceptable?",
        "why": "Snowflake is 64-bit long; UUID is 128-bit string — affects storage and index locality."
      },
      {
        "question": "Roughly sortable by creation time (k-sortable) or purely random?",
        "why": "K-sortable reduces B-tree page splits and enables time-range scans; random spreads write load on DB."
      },
      {
        "question": "Global uniqueness across all DCs or per-region uniqueness?",
        "why": "Snowflake needs unique machine ID bits globally; regional prefixes simplify."
      },
      {
        "question": "Can IDs be predictable (enumerable) or must they be opaque?",
        "why": "Security-sensitive systems avoid sequential public IDs — affects UUID vs Snowflake exposure."
      }
    ],
    "inScope": [
      "High-throughput ID generation API",
      "Uniqueness guarantees under concurrency",
      "K-sortable / time-ordered property",
      "Multi-machine deployment",
      "Clock skew handling strategy"
    ],
    "outOfScope": [
      "Full distributed transaction IDs across services (2PC)",
      "Human-readable IDs (Base62 short codes)",
      "Blockchain-style global consensus per ID"
    ],
    "assumptions": [
      "Target 10K IDs/sec per process, 1M IDs/sec cluster-wide",
      "64-bit integer returned to clients",
      "IDs live 50+ years — epoch bit width matters"
    ]
  },
  "probes": [
    {
      "question": "Walk through Snowflake layout and why it's k-sortable.",
      "answer": "Typical 64-bit: 1 unused sign + 41-bit timestamp (ms since epoch) + 10-bit machine ID + 12-bit sequence per ms. IDs increase with time → B-tree inserts append to right edge (better than random UUID). 12 bits = 4096 IDs/ms per machine ≈ 4M/sec theoretical. Machine ID from config or coordinated service — must never duplicate.",
      "level": "senior"
    },
    {
      "question": "UUID v4 vs Snowflake — when do you pick each?",
      "answer": "UUID v4: 122 random bits — no coordination, trivial in any language, no clock dependency. Downsides: 128-bit storage, poor index locality (random inserts), not time-sortable. Snowflake: half the size, index-friendly, embeds time — needs machine ID coordination and clock trust. UUID v7 (time-ordered UUID) bridges gap for string-native APIs. Pick Snowflake for OLTP primary keys at scale; UUID when opacity and zero-coordination matter more than index locality.",
      "level": "senior"
    },
    {
      "question": "Clock skew backward — what happens?",
      "answer": "NTP step back: generator may produce IDs ≤ last issued → duplicate risk if sequence resets. Mitigations: (1) wait until clock catches up (refuse to generate — latency spike); (2) borrow bits from sequence space for 'logical clock' offset; (3) use Google TrueTime-style bounded uncertainty (Spanner) — staff territory. Monitor clock skew metric; alert if offset > 1s. Never silently issue duplicate — fail closed.",
      "level": "staff"
    },
    {
      "question": "Ticket server / DB segment — alternative to Snowflake?",
      "answer": "Flickr ticket servers: UPDATE SET id=id+step WHERE stub='a' — batch allocate range [n, n+step) in memory, serve from RAM until exhausted. Pros: simple uniqueness, DB is source of truth. Cons: DB is bottleneck and SPoF unless sharded by stub; network hop per batch. Hi/Lo hibernate pattern similar. Use when throughput moderate (<10K/sec total) and ops comfort with DB; Snowflake when DB must stay off critical path.",
      "level": "senior"
    },
    {
      "question": "How do you assign machine IDs at scale?",
      "answer": "Static config per host (error-prone). ZooKeeper/etcd ephemeral sequential node → lease worker ID, heartbeat renews — on crash ID reclaimed after TTL. Kubernetes: StatefulSet ordinal as machine ID in small clusters. Staff: discuss collision on fast restart if TTL too short — use lease + persistent identity file.",
      "level": "staff"
    },
    {
      "question": "K-sortable IDs and database sharding — interaction?",
      "answer": "Time-ordered IDs concentrate writes on latest range partition — hot shard if shard key is id. Fix: don't shard by id alone; use hash(user_id) for data locality, id only for ordering within shard. Or reverse bits in shard key to spread (avoid if you need range scans). Twitter Snowflake used separate DB shards — id is not the shard key.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — DB auto-increment",
      "description": "Single MySQL SEQUENCE or BIGSERIAL. Simple, strictly increasing, single point of failure and max ~few K/sec.",
      "components": [
        "MySQL AUTO_INCREMENT",
        "Single primary"
      ],
      "trigger": "Write QPS exceeds DB allocator or need horizontal generators"
    },
    {
      "phase": "Phase 2 — Snowflake per service",
      "description": "Embedded generator library, machine ID from ZooKeeper lease, NTP discipline on hosts. HTTP/gRPC sidecar optional for non-JVM languages.",
      "components": [
        "Snowflake lib",
        "ZooKeeper leases",
        "NTP monitoring"
      ],
      "trigger": "Multi-region DCs need IDs without cross-DC coordination latency"
    },
    {
      "phase": "Phase 3 — Federated epochs (global scale)",
      "description": "Region prefix in high bits (e.g., 3-bit DC + 38-bit time + 10-bit worker + 12-bit seq). Separate epoch rollover runbook. UUID v7 export for external APIs while internal stays numeric.",
      "components": [
        "Region bits",
        "Epoch migration",
        "Dual-format API"
      ],
      "trigger": "41-bit ms epoch nears end or privacy requires non-enumerable public IDs"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "ID generation availability",
        "target": "99.99%",
        "rationale": "Blocks all writes if generator down"
      },
      {
        "metric": "Generation p99 latency",
        "target": "< 1ms",
        "rationale": "In-process should be microseconds; budget includes lease check"
      },
      {
        "metric": "Duplicate ID rate",
        "target": "0",
        "rationale": "Any duplicate is Sev-1 data corruption"
      },
      {
        "metric": "Clock skew alarm",
        "target": "< 100ms offset",
        "rationale": "Prevent backward-step duplicates"
      }
    ],
    "incidents": [
      {
        "scenario": "ZooKeeper partition — workers can't renew machine ID lease",
        "detection": "Generator refuses new IDs; lease expired logs",
        "mitigation": "Continue with cached machine ID until TTL safety window ends; extend lease TTL; fallback to pre-assigned static IDs for emergency read-only mode"
      },
      {
        "scenario": "Leap second / NTP slew causes duplicate IDs",
        "detection": "Unique constraint violations spike in downstream DB",
        "mitigation": "Halt generators cluster-wide; advance logical clock offset; backfill affected rows; enable DB unique constraint as last line of defense"
      },
      {
        "scenario": "Sequence exhaustion in one ms (traffic spike > 4096/ms)",
        "detection": "Generator throws 'sequence overflow'; latency errors",
        "mitigation": "Wait 1ms boundary; add generator instances (more machine IDs); widen sequence bits in v2 format migration"
      }
    ],
    "costDrivers": [
      "ZooKeeper/etcd cluster for leases — small but always-on",
      "Downstream DB index size: 64-bit vs 128-bit UUID × row count",
      "Operational cost of NTP/chrony discipline on every generator host"
    ],
    "multiRegion": "Embed region ID in high bits so global uniqueness needs no cross-DC RPC per ID. Accept total ordering only within region; cross-region sort by (region, time, seq). Don't run single global Snowflake coordinator — latency and SPoF."
  }
} as any,
  title: "Design a Unique ID Generator (Twitter Snowflake)",
  order: 4,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Ask your interviewer what properties the IDs need. Globally unique, 64-bit, and roughly time-ordered are the usual baseline — confirm throughput and whether IDs must be opaque.</p>
          <ul>
          <li>Generate globally unique IDs across a distributed system</li>
          <li>IDs must be <strong>64-bit integers</strong> (fit in a long)</li>
          <li>IDs must be <strong>roughly sortable by time</strong> (IDs generated later are larger)</li>
          <li>Generate IDs with extremely high throughput (100K+ IDs/sec per node)</li>
          <li>No coordination between nodes required for ID generation</li>
          <li>IDs should not expose sensitive information (e.g., exact count of objects)</li>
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
          <p>Uniqueness and zero coordination on the hot path are non-negotiable. Clock skew handling is where most candidates stumble.</p>
          <ul>
          <li><strong>Uniqueness</strong>: No two IDs are ever the same across all nodes and all time</li>
          <li><strong>High Availability</strong>: ID generation must never block (no single point of failure)</li>
          <li><strong>Low Latency</strong>: &lt; 1 ms per ID generation (ideally sub-microsecond)</li>
          <li><strong>Scalability</strong>: Support 1000+ nodes generating IDs concurrently</li>
          <li><strong>Time-Ordered</strong>: IDs generated at time T1 &lt; IDs generated at time T2 (within same node, guaranteed; across nodes, approximately)</li>
          <li><strong>Compact</strong>: 64-bit (not UUIDs which are 128-bit)</li>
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
          <p>Quick sanity check: sequence bits per millisecond and machine ID headroom tell you whether Snowflake fits your scale.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: mention clock skew handling before your interviewer asks — backward timestamps cause duplicate IDs.</p>
          </div>
          <p>
            Start with the bit layout, then walk how each app server generates IDs locally. We only touch ZooKeeper at startup for worker ID assignment — never per ID.
          </p>
          <h3>Approaches Compared</h3>
          <ContentTable
            headers={["Approach", "Pros", "Cons"]}
            rows={approachRows}
          />
          <h3>Snowflake ID Structure (64 bits)</h3>
          <AsciiDiagram diagram={architectureAscii} />
          <h3>Architecture</h3>
          <AsciiDiagram diagram={coordinatorAscii} />
        </>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <p>ID generation happens in-process with no network hop — this is the hot path.</p>
            <h3>Snowflake Engine (In-Process Library)</h3>
            <ul>
              <li><strong>Why in-process</strong>: Zero network latency. Each app server has the Snowflake library embedded</li>
              <li><strong>How it works</strong>:
                <ol>
                  <li>Get current timestamp in milliseconds since custom epoch (e.g., 2020-01-01)</li>
                  <li>If same millisecond as last ID → increment sequence counter</li>
                  <li>If sequence overflows (&gt; 4095) → <strong>wait</strong> until next millisecond</li>
                  <li>If timestamp moved backward (clock skew) → <strong>reject</strong> or wait</li>
                  <li>Combine: <code>(timestamp &lt;&lt; 22) | (datacenter_id &lt;&lt; 17) | (worker_id &lt;&lt; 12) | sequence</code></li>
                </ol>
              </li>
            </ul>
          </section>

          <section>
            <p>We only touch coordination at startup for worker ID assignment.</p>
            <h3>ZooKeeper / etcd (Worker ID Assignment)</h3>
            <ul>
              <li><strong>Why</strong>: Need to assign unique <code>(datacenter_id, worker_id)</code> pairs to each node</li>
              <li><strong>How</strong>:
                <ul>
                  <li>On startup, each node creates an ephemeral sequential znode in ZooKeeper</li>
                  <li>The znode's sequence number becomes the worker ID</li>
                  <li>If the node dies, the ephemeral znode is deleted → worker ID can be reused</li>
                </ul>
              </li>
              <li><strong>Lease semantics</strong>: Ephemeral znodes expire when the session dies — set session timeout to 2× expected GC pause (typically 30–60s) so a slow restart does not reuse a live worker&apos;s ID. Pre-assign datacenter_id from config; only worker_id comes from ZooKeeper sequence.</li>
            </ul>
          </section>

          <section>
            <p>Clock sync is an operational requirement, not an afterthought.</p>
            <h3>NTP Synchronization</h3>
            <ul>
              <li><strong>Why</strong>: Snowflake depends on clock timestamps. Clocks must be reasonably synchronized</li>
              <li><strong>How</strong>: All servers run NTP daemon synced to the same NTP server pool</li>
              <li><strong>Tolerance</strong>: Clocks within 10ms of each other is acceptable (IDs are time-sorted within a node, approximately sorted across nodes)</li>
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
          <p>This is usually an in-process library, not a network service. Mention both patterns if your interviewer asks about a centralized ID service.</p>
          <section>
            <h3>Core API</h3>
            <CodeBlock language="java" code={apiExample} />
          </section>
          <section>
            <h3>Snowflake Implementation (Java-like pseudocode)</h3>
            <CodeBlock language="java" code={snowflakeImpl} />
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
          <p>There's almost no persistent data model — the ID itself is the payload. Focus on the 64-bit layout and lease metadata in ZooKeeper.</p>
          <section>
            <h3>ID Bit Layout</h3>
            <ContentTable
              headers={["Field", "Bits", "Range", "Purpose"]}
              rows={[
                { field: "Sign", bits: "1", range: "0", purpose: "Always positive" },
                { field: "Timestamp", bits: "41", range: "0 – 2,199,023,255,551 ms (~69 years)", purpose: "Time ordering" },
                { field: "Datacenter ID", bits: "5", range: "0 – 31", purpose: "32 data centers" },
                { field: "Worker ID", bits: "5", range: "0 – 31", purpose: "32 workers per DC" },
                { field: "Sequence", bits: "12", range: "0 – 4095", purpose: "4096 IDs per ms per worker" },
              ]}
            />
          </section>
          <section>
            <h3>Custom Epoch Choice</h3>
            <CodeBlock language="text" code={`Standard Epoch:  1970-01-01 (Unix)
Custom Epoch:    2020-01-01 00:00:00 UTC = 1577836800000 ms

Why custom? Extends the 41-bit lifespan. Starting from 2020 gives us until ~2089.
Starting from 1970 would only last until ~2039.`} />
          </section>
          <section>
            <h3>Worker ID Assignment Table (ZooKeeper / DB)</h3>
            <CodeBlock language="sql" code={workerSchema} />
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
          <h3>General</h3>
          <ContentTable
            headers={["Issue", "Solution"]}
            rows={[
              { issue: "Single node failure", solution: "No impact on other nodes: each generates IDs independently" },
              { issue: "No SPOF", solution: "ID generation is decentralized; no central service needed at runtime" },
              { issue: "Worker ID reuse", solution: "ZooKeeper ephemeral nodes auto-cleanup; new instance gets a fresh ID" },
            ]}
          />

          <h3>Problem-Specific Fault Tolerance</h3>

          <section>
            <h4>1. Clock Backward Jump (NTP Adjustment)</h4>
            <ul>
              <li>NTP can adjust clock backward (e.g., -5ms correction)</li>
              <li><strong>If small (&lt; 5ms)</strong>: Wait until clock catches up to <code>lastTimestamp</code></li>
              <li><strong>If large (&gt; 5ms)</strong>: Throw exception, alert ops team, refuse to generate IDs until clock is fixed</li>
              <li><strong>Prevention</strong>: Configure NTP for slew mode (gradually adjust, never jump)</li>
            </ul>
          </section>

          <section>
            <h4>2. Sequence Exhaustion (&gt; 4096 IDs in 1ms)</h4>
            <ul>
              <li><strong>Solution</strong>: Spin-wait until the next millisecond (waitNextMillis)</li>
              <li>In practice, 4096/ms = 4M IDs/sec per node: rarely a bottleneck</li>
              <li>If needed: Use 13 sequence bits (8192/ms) by reducing worker bits</li>
            </ul>
          </section>

          <section>
            <h4>3. Worker ID Exhaustion</h4>
            <ul>
              <li>10 bits = 1024 unique workers (5 DC bits × 5 worker bits)</li>
              <li><strong>If not enough</strong>: Reduce timestamp bits by 1 (still ~34 years) → use 11 bits for worker (2048)</li>
              <li>Or: Dynamic worker ID assignment with lease renewal</li>
            </ul>
          </section>

          <section>
            <h4>4. ZooKeeper Failure</h4>
            <ul>
              <li>Worker IDs are assigned once on startup and cached locally</li>
              <li>ZooKeeper being down doesn't affect running generators</li>
              <li>Only affects new node registration</li>
            </ul>
          </section>

          <section>
            <h4>5. Duplicate IDs After Crash/Restart</h4>
            <ul>
              <li>Node crashes, restarts within the same millisecond with sequence=0</li>
              <li><strong>Solution</strong>: On startup, wait 1ms or persist lastTimestamp to disk and read on startup</li>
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
          <p>Leap seconds, sequence overflow, and multi-region ID layout are strong senior-level follow-ups.</p>
          <section>
            <h3>Alternative Bit Allocations</h3>
            <ContentTable
              headers={["Variant", "Timestamp", "DC", "Worker", "Sequence", "Trade-off"]}
              rows={altBitRows}
            />
          </section>

          <section>
            <h3>Comparison with Other Approaches</h3>
            <h4>UUID v4</h4>
            <ul>
              <li>128 bits, truly random, no ordering</li>
              <li>B-tree index performance is poor (random inserts)</li>
              <li>Good when ordering doesn't matter and 128 bits is acceptable</li>
            </ul>
            <h4>ULID (Universally Unique Lexicographically Sortable Identifier)</h4>
            <ul>
              <li>128 bits: 48-bit timestamp + 80-bit randomness</li>
              <li>Lexicographically sortable (string comparison works)</li>
              <li>No worker coordination needed</li>
              <li>Collision probability: negligible for &lt; 2^80 IDs per millisecond</li>
            </ul>
            <h4>Database Ticket Server (Flickr approach)</h4>
            <ul>
              <li>Two MySQL servers, one generates odd IDs, one generates even</li>
              <li>Simple but limited scalability, requires network round-trip</li>
              <li>Use <code>auto_increment_increment=2</code> and <code>auto_increment_offset=1/2</code></li>
            </ul>
          </section>

          <section>
            <h3>ID as Database Primary Key</h3>
            <ul>
              <li>Snowflake IDs are monotonically increasing within a node → excellent B-tree insert performance</li>
              <li>Across nodes, IDs are roughly time-ordered → much better than random UUIDs</li>
              <li>64-bit fits in a <code>BIGINT</code> column → half the storage of UUID</li>
            </ul>
          </section>

          <section>
            <h3>Embedding Metadata in IDs</h3>
            <CodeBlock language="text" code={`| Timestamp | Service Type (4 bits) | Shard ID (8 bits) | Sequence |`} />
            <p>This allows routing a request to the correct shard just by looking at the ID: no separate lookup needed.</p>
          </section>

          <section>
            <h3>Monitoring</h3>
            <ul>
              <li>Track IDs generated per second per node</li>
              <li>Alert if clock skew detected (lastTimestamp &gt; currentTimestamp)</li>
              <li>Monitor sequence utilization (if consistently hitting 4095, need more capacity)</li>
              <li>Dashboard showing worker ID assignments across datacenters</li>
            </ul>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>comparing ID approaches (5 min)</li>
                <li>the 64-bit layout (timestamp, datacenter ID, worker… (6 min)</li>
                <li>worker ID assignment via ZooKeeper/etcd coordination… (5 min)</li>
                <li>clock synchronization: NTP drift,… (5 min)</li>
                <li>sortability benefits: B-tree index locality in… (4 min)</li>
              </ul>
            </li>
              <li>Start by comparing ID approaches — UUID v4, UUID v7 (time-ordered 128-bit), DB auto-increment, range allocation — and justify Snowflake for 64-bit, time-ordered, coordination-free IDs at web scale.</li>
              <li>Draw the 64-bit layout (timestamp, datacenter ID, worker ID, sequence) and show Back-of-the-Envelope Estimation: 12 sequence bits = 4096 IDs/ms per worker.</li>
              <li>Explain worker ID assignment via ZooKeeper/etcd coordination service — each machine gets a unique (datacenter, worker) pair at startup.</li>
              <li>Address clock synchronization: NTP drift, wait-if-clock-moves-backward logic, and why leap seconds matter for monotonicity.</li>
              <li>Discuss sortability benefits: B-tree index locality in databases, time-range queries without a separate created_at column.</li>
              <li>Cover failure modes: worker crash (ID reuse risk if not deregistered), datacenter failover (worker ID pool exhaustion).</li>
              <li>Common pitfall: using system clock without backward-clock handling — duplicate IDs after NTP correction can corrupt primary keys silently.</li>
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
          <p>Compare UUID, auto-increment, Snowflake, and DB sequences. Pick Snowflake for distributed scale and explain the clock-skew risk.</p>
          <section>
            <h3>Why Snowflake Over UUID? The Critical Trade-off</h3>
            <CodeBlock language="text" code={`UUID v4 (128-bit random):
  ID: 550e8400-e29b-41d4-a716-446655440000

  ✓ Zero coordination (generate anywhere, anytime)
  ✓ Collision probability: ~10^-18 even at 1B IDs (effectively zero)
  ✗ 128 bits → 16 bytes per ID (vs 8 bytes for Snowflake)
  ✗ NOT sortable by time → terrible as DB primary key:
    - Random UUIDs cause B-tree page splits on INSERT
    - Index fragmentation → 5-10× worse write performance vs sequential IDs
    - No natural ordering for "get recent records"
  ✗ 36-character string representation (ugly in URLs, logs)

Snowflake (64-bit, time-ordered):
  ID: 1541815603606036480

  ✓ 64 bits → 8 bytes → fits in BIGINT column (half UUID's storage)
  ✓ Time-sortable → EXCELLENT B-tree performance (sequential inserts)
  ✓ Embeds timestamp → "when was this created?" from ID alone
  ✓ Compact: 19-digit decimal, 11-char Base62
  ✗ Requires worker ID coordination (ZooKeeper or similar)
  ✗ Clock-dependent (must handle clock skew)
  ✗ 4096 IDs/ms/worker limit (enough for most, but a ceiling)

Benchmark (PostgreSQL, 1M INSERTs):
  UUID v4 as PK:      ~45 seconds (random inserts, page splits)
  Snowflake as PK:    ~12 seconds (sequential inserts, no splits)
  Auto-increment:     ~10 seconds (perfectly sequential, but centralized)

Use Snowflake when: Performance matters, time-ordering is useful,
                     and you can coordinate worker IDs
Use UUID when: Simplicity > performance, or in serverless/stateless
               environments where worker ID coordination is impractical`} />
          </section>

          <section>
            <h3>Clock Skew: The Hardest Problem in Snowflake</h3>
            <CodeBlock language="text" code={`Problem:
  Snowflake depends on wall clock for the timestamp component.
  If the clock jumps BACKWARD (NTP correction, VM migration, leap second):

  T=1000: Generate ID with timestamp 1000
  T=1001: Clock jumps back to 999
  T=999:  Generate ID with timestamp 999 → DUPLICATE possible!
           Also: IDs are now OUT OF ORDER (999 < 1000)

Solutions:

1. Wait/Block ⭐ (Twitter's original approach):
   if currentTimestamp < lastTimestamp:
       sleep(lastTimestamp - currentTimestamp)  // wait for clock to catch up
   Pro: Simple, guaranteed correctness
   Con: Blocks ID generation during skew (could be seconds)

2. Throw Exception:
   if currentTimestamp < lastTimestamp:
       throw ClockMovedBackwardException()
   Pro: Caller decides how to handle
   Con: Caller must implement retry logic

3. Logical Clock Fallback:
   if currentTimestamp < lastTimestamp:
       use lastTimestamp, increment sequence
   Pro: No blocking, no exceptions
   Con: Timestamp in ID is slightly wrong (acceptable for ordering purposes)

4. Hybrid Logical Clock (HLC):
   Combine wall clock with a logical counter
   When clock moves backward, increment the logical counter instead
   HLC provides causal ordering even with clock skew
   Used by CockroachDB, TiDB

Prevention:
  - Use hardware clock sources (GPS, PTP) instead of NTP
  - Monitor clock drift with alerting (alert if drift > 100ms)
  - AWS: use ClockBound service for bounded clock uncertainty`} />
          </section>

          <section>
            <h3>Worker ID Assignment: Coordination Strategies</h3>
            <CodeBlock language="text" code={`Option 1: ZooKeeper / etcd (Persistent Coordination)
  Each worker acquires a unique sequential ID from ZK
  ✓ Guaranteed unique across restarts
  ✗ Dependency on ZK (SPOF if ZK cluster fails)
  ✗ Operational complexity of maintaining ZK
  Used by: Twitter Snowflake (original)

Option 2: Database Sequence
  Each worker claims an ID from a DB table at startup
  ✓ Simple, uses existing infrastructure
  ✗ DB is a bottleneck at startup (many workers starting at once)

Option 3: MAC Address / IP Hash
  worker_id = hash(mac_address) % max_workers
  ✓ No external coordination
  ✗ MAC collisions possible (VMs, containers)
  ✗ Worker ID changes if machine moves

Option 4: Kubernetes Pod Ordinal
  In StatefulSet: pod-0, pod-1, pod-2 → worker_id = ordinal
  ✓ Natural for K8s environments
  ✓ No external service needed
  ✗ Only works with StatefulSets
  Used by: Many modern microservice deployments

Option 5: Pre-assigned Range (Instagram approach)
  Each shard has a fixed worker_id embedded in its configuration
  ✓ No runtime coordination
  ✗ Static, doesn't scale dynamically`} />
          </section>
        </div>
      ),
    },
  ],
};
