import type { SeniorDepth } from "../types";

/** Hand-crafted senior/staff depth for Unique ID Generator */
export const seniorDepth: SeniorDepth = {
  slug: "04-unique-id-generator",
  targetLevel: "senior",
  sheetGuidance: {
    arch25:
      "Compare Snowflake (64-bit, time-ordered) vs UUID v4 (random) vs DB auto-increment. State k-sortable benefit for indexes, clock skew failure mode, and throughput per machine.",
    arch50:
      "Ticket server / DB segment allocation, ZooKeeper worker ID lease, and multi-DC ID schemes without central bottleneck.",
    arch75:
      "Staff: leap seconds and NTP step, epoch exhaustion, privacy (ID enumerability), and migration from auto-increment without dual-write hell.",
  },
  preamble: {
    prompt:
      "Design a unique ID generator that produces 64-bit numeric IDs at high throughput (thousands per second per core). IDs should be unique across distributed servers, roughly time-sortable for database indexing, and available with minimal latency.",
    clarifyingQuestions: [
      {
        question: "Must IDs be numeric only, or are UUID strings acceptable?",
        why: "Snowflake is 64-bit long; UUID is 128-bit string — affects storage and index locality.",
      },
      {
        question: "Roughly sortable by creation time (k-sortable) or purely random?",
        why: "K-sortable reduces B-tree page splits and enables time-range scans; random spreads write load on DB.",
      },
      {
        question: "Global uniqueness across all DCs or per-region uniqueness?",
        why: "Snowflake needs unique machine ID bits globally; regional prefixes simplify.",
      },
      {
        question: "Can IDs be predictable (enumerable) or must they be opaque?",
        why: "Security-sensitive systems avoid sequential public IDs — affects UUID vs Snowflake exposure.",
      },
    ],
    inScope: [
      "High-throughput ID generation API",
      "Uniqueness guarantees under concurrency",
      "K-sortable / time-ordered property",
      "Multi-machine deployment",
      "Clock skew handling strategy",
    ],
    outOfScope: [
      "Full distributed transaction IDs across services (2PC)",
      "Human-readable IDs (Base62 short codes)",
      "Blockchain-style global consensus per ID",
    ],
    assumptions: [
      "Target 10K IDs/sec per process, 1M IDs/sec cluster-wide",
      "64-bit integer returned to clients",
      "IDs live 50+ years — epoch bit width matters",
    ],
  },
  probes: [
    {
      question: "Walk through Snowflake layout and why it's k-sortable.",
      answer:
        "Typical 64-bit: 1 unused sign + 41-bit timestamp (ms since epoch) + 10-bit machine ID + 12-bit sequence per ms. IDs increase with time → B-tree inserts append to right edge (better than random UUID). 12 bits = 4096 IDs/ms per machine ≈ 4M/sec theoretical. Machine ID from config or coordinated service — must never duplicate.",
      level: "senior",
    },
    {
      question: "UUID v4 vs Snowflake — when do you pick each?",
      answer:
        "UUID v4: 122 random bits — no coordination, trivial in any language, no clock dependency. Downsides: 128-bit storage, poor index locality (random inserts), not time-sortable. Snowflake: half the size, index-friendly, embeds time — needs machine ID coordination and clock trust. UUID v7 (time-ordered UUID) bridges gap for string-native APIs. Pick Snowflake for OLTP primary keys at scale; UUID when opacity and zero-coordination matter more than index locality.",
      level: "senior",
    },
    {
      question: "Clock skew backward — what happens?",
      answer:
        "NTP step back: generator may produce IDs ≤ last issued → duplicate risk if sequence resets. Mitigations: (1) wait until clock catches up (refuse to generate — latency spike); (2) borrow bits from sequence space for 'logical clock' offset; (3) use Google TrueTime-style bounded uncertainty (Spanner) — staff territory. Monitor clock skew metric; alert if offset > 1s. Never silently issue duplicate — fail closed.",
      level: "staff",
    },
    {
      question: "Ticket server / DB segment — alternative to Snowflake?",
      answer:
        "Flickr ticket servers: UPDATE SET id=id+step WHERE stub='a' — batch allocate range [n, n+step) in memory, serve from RAM until exhausted. Pros: simple uniqueness, DB is source of truth. Cons: DB is bottleneck and SPoF unless sharded by stub; network hop per batch. Hi/Lo hibernate pattern similar. Use when throughput moderate (<10K/sec total) and ops comfort with DB; Snowflake when DB must stay off critical path.",
      level: "senior",
    },
    {
      question: "How do you assign machine IDs at scale?",
      answer:
        "Static config per host (error-prone). ZooKeeper/etcd ephemeral sequential node → lease worker ID, heartbeat renews — on crash ID reclaimed after TTL. Kubernetes: StatefulSet ordinal as machine ID in small clusters. Staff: discuss collision on fast restart if TTL too short — use lease + persistent identity file.",
      level: "staff",
    },
    {
      question: "K-sortable IDs and database sharding — interaction?",
      answer:
        "Time-ordered IDs concentrate writes on latest range partition — hot shard if shard key is id. Fix: don't shard by id alone; use hash(user_id) for data locality, id only for ordering within shard. Or reverse bits in shard key to spread (avoid if you need range scans). Twitter Snowflake used separate DB shards — id is not the shard key.",
      level: "staff",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — DB auto-increment",
      description:
        "Single MySQL SEQUENCE or BIGSERIAL. Simple, strictly increasing, single point of failure and max ~few K/sec.",
      components: ["MySQL AUTO_INCREMENT", "Single primary"],
      trigger: "Write QPS exceeds DB allocator or need horizontal generators",
    },
    {
      phase: "Phase 2 — Snowflake per service",
      description:
        "Embedded generator library, machine ID from ZooKeeper lease, NTP discipline on hosts. HTTP/gRPC sidecar optional for non-JVM languages.",
      components: ["Snowflake lib", "ZooKeeper leases", "NTP monitoring"],
      trigger: "Multi-region DCs need IDs without cross-DC coordination latency",
    },
    {
      phase: "Phase 3 — Federated epochs (global scale)",
      description:
        "Region prefix in high bits (e.g., 3-bit DC + 38-bit time + 10-bit worker + 12-bit seq). Separate epoch rollover runbook. UUID v7 export for external APIs while internal stays numeric.",
      components: ["Region bits", "Epoch migration", "Dual-format API"],
      trigger: "41-bit ms epoch nears end or privacy requires non-enumerable public IDs",
    },
  ],
  operational: {
    slos: [
      { metric: "ID generation availability", target: "99.99%", rationale: "Blocks all writes if generator down" },
      { metric: "Generation p99 latency", target: "< 1ms", rationale: "In-process should be microseconds; budget includes lease check" },
      { metric: "Duplicate ID rate", target: "0", rationale: "Any duplicate is Sev-1 data corruption" },
      { metric: "Clock skew alarm", target: "< 100ms offset", rationale: "Prevent backward-step duplicates" },
    ],
    incidents: [
      {
        scenario: "ZooKeeper partition — workers can't renew machine ID lease",
        detection: "Generator refuses new IDs; lease expired logs",
        mitigation: "Continue with cached machine ID until TTL safety window ends; extend lease TTL; fallback to pre-assigned static IDs for emergency read-only mode",
      },
      {
        scenario: "Leap second / NTP slew causes duplicate IDs",
        detection: "Unique constraint violations spike in downstream DB",
        mitigation: "Halt generators cluster-wide; advance logical clock offset; backfill affected rows; enable DB unique constraint as last line of defense",
      },
      {
        scenario: "Sequence exhaustion in one ms (traffic spike > 4096/ms)",
        detection: "Generator throws 'sequence overflow'; latency errors",
        mitigation: "Wait 1ms boundary; add generator instances (more machine IDs); widen sequence bits in v2 format migration",
      },
    ],
    costDrivers: [
      "ZooKeeper/etcd cluster for leases — small but always-on",
      "Downstream DB index size: 64-bit vs 128-bit UUID × row count",
      "Operational cost of NTP/chrony discipline on every generator host",
    ],
    multiRegion:
      "Embed region ID in high bits so global uniqueness needs no cross-DC RPC per ID. Accept total ordering only within region; cross-region sort by (region, time, seq). Don't run single global Snowflake coordinator — latency and SPoF.",
  },
};
