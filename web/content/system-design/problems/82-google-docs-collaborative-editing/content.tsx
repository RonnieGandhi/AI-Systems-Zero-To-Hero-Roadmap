import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FormulaList, FlowList } from "@/content/components";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Total documents", calculation: "Given (product assumption)", value: "500M" },
  { metric: "DAU", calculation: "Given (product assumption)", value: "50M users" },
  { metric: "Concurrently open documents", calculation: "Given. Documents that have at least one connected user, mostly just viewed", value: "10M" },
  { metric: "WebSocket connections", calculation: "Given. 20M ÷ 10M open documents is 2 connections per document, which matches 2 to 5 editors on the busiest ones", value: "20M concurrent" },
  { metric: "Editors per actively coedited doc", calculation: "Given. Typical collaboration assumption, with a design cap", value: "2-5 (cap 200)" },
  { metric: "Operations / sec (global peak)", calculation: "Given as a peak. At about 5 ops/s per typing user that is 100K users typing at once, which is 0.5% of the 20M connections", value: "500K" },
  { metric: "Outbound op deliveries / sec", calculation: "500K ops/s x 2 other editors on average (assumption)", value: "~1M" },
  { metric: "Gateway instances", calculation: "20M connections ÷ 100K connections per instance (assumption)", value: "200" },
  { metric: "Collaboration servers", calculation: "10M open docs ÷ 20K docs per server (assumption). Each then handles about 1K ops/s at peak", value: "~500" },
  { metric: "Collaboration server memory", calculation: "10M docs x 50 KB text state = 500 GB in total, or about 1 GB per server before metadata and the op tail", value: "~500 GB" },
  { metric: "Operation log write rate", calculation: "500K ops/s x ~100 B per op = 50 MB/s logical. With RF=3 that is about 150 MB/s of replicated writes", value: "50 MB/s" },
  { metric: "Operation log / day", calculation: "50 MB/s x 86,400 s. This is an upper bound because it treats the peak as constant all day", value: "~4.3 TB/day" },
  { metric: "Snapshot write rate", calculation: "500K ops/s ÷ 1,000 ops per snapshot = 500 snapshots/s x 50 KB (upper bound)", value: "~25 MB/s" },
  { metric: "Storage (docs)", calculation: "500M x 550 KB = 275 TB, of which 500M x 50 KB = 25 TB is text and about 250 TB is images and embeds in blob storage", value: "~275 TB" },
  { metric: "Version history (30 days)", calculation: "4.3 TB/day x 30 = 130 TB logical, x 3 for RF=3", value: "~390 TB" },
];

const faultToleranceRows = [
  { concern: "Collaboration server failure", solution: "A ZooKeeper session timeout of about 3 s detects it. The shard's new owner loads the latest snapshot, replays the operation log tail, and clients reconnect with exponential backoff and jitter" },
  { concern: "Stale owner after a pause", solution: "Every ownership change bumps an epoch. Op rows carry the epoch and the new owner discards anything from an older epoch beyond what it read" },
  { concern: "Conflict resolution", solution: "OT transforms concurrent operations against one server order, while the durable operation log prevents loss of acknowledged operations" },
  { concern: "Offline edits", solution: "Edits are buffered in IndexedDB and rebased against the current document on reconnect, with CRDT as the alternative when offline-first is a hard requirement" },
  { concern: "Data durability", solution: "Cassandra RF=3 across 3 availability zones with LOCAL_QUORUM writes holds every acknowledged operation, and snapshots speed up recovery without being the durability boundary" },
  { concern: "Hot document overload", solution: "Batch operations every 50 ms, batch presence every 100 ms, and switch editors beyond 200 to view-only mode" },
  { concern: "Duplicate operation delivery", solution: "The server keeps the highest client_seq applied per client_id. A retried operation with a lower or equal client_seq is acknowledged again but not applied twice" },
  { concern: "Home region lost", solution: "Failover to the asynchronously replicated secondary region. This has a recovery point of a few seconds, which is outside the zero-loss failure model" },
];

export const content: ProblemContent = {
  slug: "82-google-docs-collaborative-editing",
  quickCard: {
    kind: "hld",
    archetype: "A convergence problem. One collaboration server per active document orders operations, and a durable op log plus snapshots makes a crash recoverable.",
    decisions: [
      { choice: "One collaboration server per active document, assigned by shard", why: "It owns ordering on the OT path, so no coordination is needed. ZooKeeper holds 4,096 shard assignments, not 10M leases." },
      { choice: "OT for server-ordered text, CRDT when offline merge matters", why: "OT rebases offline ops against a canonical order. CRDT ops carry unique IDs and merge with no authority, at the cost of metadata and tombstones." },
      { choice: "Acknowledge only after a Cassandra quorum write", why: "RF=3 gives zero acknowledged op loss. PostgreSQL snapshots every 1,000 ops or 5 minutes are recovery checkpoints, not the durability boundary." },
      { choice: "Cursors on a separate throttled presence channel", why: "Cursors are not persisted. Throttling to 10 updates/sec and batching every 100ms cuts about 398K deliveries per second to about 1,990." },
      { choice: "Dedupe on the highest client_seq per client_id", why: "A retry after a reconnect is acknowledged again, not applied twice. Marks are stored in each snapshot." },
    ],
    numbers: [
      { label: "operations per second globally (peak)", value: "500K" },
      { label: "concurrent WebSocket connections", value: "20M concurrent" },
      { label: "remote op delivery p99", value: "< 200ms" },
      { label: "editors per doc before view-only mode", value: "200" },
    ],
    failures: [
      { what: "Collaboration server crashes mid-edit", fix: "ZooKeeper reassigns its shards in about 3 s. The new server loads the latest snapshot, replays later Cassandra ops, and clients reconnect." },
      { what: "Hot document with 200+ editors", fix: "Batch ops every 50ms and presence every 100ms, and switch excess editors to view-only." },
      { what: "Clients diverge after an offline merge", fix: "Snapshot comparison detects it. Restore server state and replay the log (OT) or the last snapshot (CRDT)." },
    ],
    followUps: [
      "Two users edit at once. Why does last-write-wins lose data, and how does OT fix it?",
      "How does per-user undo work without erasing other people's edits?",
      "A user far from the document's home region edits. How do you keep delivery fast?",
    ],
  },
  category: "realtime-systems",
  difficulty: "hard",
  companies: ["Google", "Microsoft", "Atlassian", "Figma"],
  relatedConcepts: ["31-system-design-interview-patterns", "07-cap-theorem-and-consistency-models", "03-network-protocols-http-grpc-websocket-dns", "19-event-sourcing-and-cqrs", "39-real-time-delivery-websocket-sse-and-polling", "08-replication-failover-and-leader-election"],
  seniorDepth: {
    slug: "82-google-docs-collaborative-editing",
    targetLevel: "staff",
    sheetGuidance: {
      arch25:
        "Pick OT and say why. One collaboration server per active document assigns a server_seq, clients apply their own keystrokes instantly and rebase against incoming operations, and every operation is written to a quorum op log before it is acknowledged and broadcast.",
      arch50:
        "Add the sizing and the recovery path. 20M connections over 200 gateways, about 500 collaboration servers, a 50 MB/s op log, snapshots every 1,000 ops, cursors on a separate throttled channel, and failover by loading a snapshot and replaying the log tail.",
      arch75:
        "Go to staff depth with shard-based ownership and epoch fencing, the OT worked example, the OT vs CRDT cost trade-off, a hot document at 200 editors, the home-region latency budget with its region-loss recovery point, and what breaks first at 10x.",
    },
    preamble: {
      prompt:
        "Design Google Docs. Many users type into the same document at once, see each other's cursors, and every client converges to the same text. There are 50M daily users, 20M concurrent WebSocket connections, a 500K operations per second peak, remote edits must show within 200 ms, and no acknowledged edit may be lost.",
      clarifyingQuestions: [
        {
          question: "Do we need offline editing, and is a central server acceptable as the ordering authority?",
          why: "A central authority makes OT simple, with one server_seq per document. If offline-first or peer-to-peer merge is required, CRDT removes the authority at the cost of per-character metadata and tombstones.",
        },
        {
          question: "How many people edit one document at once, typically and at the maximum?",
          why: "2 to 5 is typical, and we cap at 200. The cap bounds the hot-document load at about 1,000 ops per second and the presence fan-out at about 398K naive deliveries per second.",
        },
        {
          question: "Must undo work across collaborators, and how long is version history kept?",
          why: "Undo must be per user and cannot restore an old snapshot, because that would erase other people's edits. History kept for 30 days sets the op log at about 130 TB logical.",
        },
        {
          question: "What is the failure model for acknowledged edits, and is region loss included?",
          why: "Zero loss of acknowledged edits under a node or availability zone failure is achievable with RF=3 and a quorum write. Surviving the loss of a whole region needs cross-region replication with a nonzero recovery point.",
        },
      ],
      inScope: [
        "OT as the primary merge strategy, with CRDT as the alternative and its trade-offs",
        "Per-document server ownership, failover and epoch fencing",
        "A durable operation log, snapshots, and version history",
        "Cursor and presence sync on a separate channel",
        "Offline edits, duplicate delivery and reconnect behavior",
        "Collaborative undo and hot-document protection",
      ],
      outOfScope: [
        "Rich text rendering, fonts and layout on every client",
        "Export to PDF and DOCX, which run as an async job",
        "Comment threads and suggestion mode beyond their storage model",
        "Search across documents and the sharing UI",
      ],
      assumptions: [
        "500M documents, 50M DAU, 10M open documents, 20M concurrent connections, and a 500K ops/sec global peak at about 100 bytes per operation",
        "Local keystrokes apply instantly, and remote operations are visible within 200 ms at p99 inside the home region",
        "A document is held by one collaboration server at a time, at about 20K open documents per server, so about 500 servers. Gateways hold about 100K connections each, so 200 instances",
        "Cassandra RF=3 across 3 availability zones in the home region. A whole-region loss is handled by async replication with a recovery point of a few seconds",
      ],
    },
    probes: [
      {
        question: "Walk through OT with a concrete example. Why does last-write-wins lose data, and how does OT fix it?",
        answer:
          "Take the text abcdefgh. User A inserts X at position 5 and user B deletes position 3 (the d), both against revision 100. Last-write-wins on the whole document would drop one of the edits. With OT the server applies A first as server_seq 101 and then transforms B's delete against it. Because 3 is before 5, B's delete stays at 3. B's client has already applied its delete, so when it receives A's insert at 5 it transforms the insert to 4. Both clients end with abceXfgh. Equal-position inserts need a tie-break such as user id. A client keeps one batch in flight and buffers the rest. The cost is that every operation type pairs with every other in the transform functions, which is hard to get right for rich text and why OT bugs are notorious.",
        level: "senior",
      },
      {
        question: "When would you choose CRDT over OT, and what does it cost?",
        answer:
          "Choose OT when a central server per document is acceptable. That is our case, and operations stay small. Choose CRDT when offline-first or peer-to-peer editing matters, because each character gets a unique ID such as (siteId, lamportClock) and merges are commutative, associative and idempotent, so no ordering authority is needed. The cost is metadata per character and tombstones for deleted text that cannot be garbage collected until every replica has seen the delete, so a client that stays offline holds back cleanup. Libraries such as Yjs reduce the cost by merging runs of consecutive characters into one item. Google Docs is built on OT, Yjs and Automerge are CRDT libraries, and Figma describes a server-authoritative design inspired by CRDTs. Offline edits work in OT too, by rebasing them on reconnect, which is the price of a central server rather than a blocker.",
        level: "senior",
      },
      {
        question: "What is the path of one keystroke, and why do you acknowledge only after a quorum write?",
        answer:
          "The client applies the keystroke locally in under 50 ms and sends an operation with client_id and client_seq. The gateway forwards it to the document's collaboration server, which dedupes, checks editor permission, transforms it, assigns server_seq, and writes it to the Cassandra op log with LOCAL_QUORUM. Only then does it acknowledge the sender and broadcast to the other editors. Broadcasting before the write would let other users see an operation that a crash could erase, so the document would diverge from the log. An assumed latency budget is about 30 ms for the network hop in, a few ms to transform, about 20 ms for the quorum write, and about 30 ms to deliver, which is around 100 ms and leaves headroom under the 200 ms p99. Writes for one document are grouped (group commit) so a typing burst is one write.",
        level: "senior",
      },
      {
        question: "200 editors each send cursor updates 10 times a second. Why is that a problem and how do you fix it?",
        answer:
          "The inbound rate is 200 x 10 = 2K updates per second, but fanning each to the other 199 editors makes 2K x 199 = about 398K deliveries per second for one document. Cursors are ephemeral, so they go on a separate presence channel and are never written to the op log. Clients throttle to 10 updates a second, and the server batches all positions and broadcasts every 100 ms, which is 10 batches x 199 recipients = 1,990 messages per second, about 200x fewer. Bytes fall less than messages do, since each batch carries every position, so per-message overhead is what we save. Under OT a cursor offset is transformed along with concurrent operations, and under CRDT it anchors on a character ID, so it does not drift after concurrent inserts.",
        level: "senior",
      },
      {
        question: "A user is offline for ten minutes, edits, and reconnects. What happens, and how are duplicate sends handled?",
        answer:
          "The client queues operations in IndexedDB with increasing client_seq values. On reconnect it sends its last seen server_seq and its queued operations. Under OT the server transforms each queued operation against the operations that happened since that base revision, applies and logs them, and returns the transformed operations plus everything the client missed. The server keeps the highest client_seq applied per client_id, so a batch resent after a dropped acknowledgement is acknowledged again but not applied twice. That high-water mark is stored in every snapshot, so it survives failover. The weak spot is a long offline gap, where many transforms are costly, so past a threshold (say a few thousand queued operations) the client reloads the document and replays only what it can. Convergence is verified by comparing snapshots, and a mismatch alerts engineering.",
        level: "senior",
      },
      {
        question: "How is a document assigned to a collaboration server, and what happens when that server dies?",
        answer:
          "Putting 10M documents into ZooKeeper would be far too many nodes, so we hash doc_id into 4,096 shards and ZooKeeper stores only the shard-to-server map, with each server holding an ephemeral node. Gateways cache the map and route by hash, so a document always reaches one server and ordering needs no coordination. If a server dies, its session expires after about 3 s, ZooKeeper bumps the epoch of each of its shards and reassigns them, and clients reconnect with exponential backoff and jitter. The new owner loads each document lazily on first connect from the latest snapshot and replays up to 1,000 ops, about 100 KB, so a document is live in about 5 s. The danger is a paused old server that still writes. Each op row carries its epoch, and the new owner discards older-epoch rows past the point it read. The trade-off of a short 3 s timeout is false failovers during long garbage collection pauses.",
        level: "staff",
      },
      {
        question: "One company-wide document has 200 editors typing. What breaks, and what do you do?",
        answer:
          "The hot document lives on one server, so 200 editors x 5 keys per second is up to 1,000 ops per second to transform, log and fan out to 199 peers, which is about 200K deliveries per second. CPU and egress saturate before storage does. We batch operations every 50 ms and merge adjacent inserts, which cuts both the op count and the Cassandra writes, and batch presence every 100 ms. The 201st editor and beyond join in view-only mode and receive the same broadcast, since a cap keeps the worst case bounded and predictable. Because of one document, one server, we cannot spread it across servers without losing the single ordering point, so the answer is a hard cap and batching, not more servers. A heavily edited log is bucketed by 1M sequence numbers, which is a new Cassandra partition about every 1,000 seconds at 1,000 ops per second.",
        level: "staff",
      },
      {
        question: "How do snapshots and version history work, and how much storage does 30 days of history take?",
        answer:
          "The op log is the history and a snapshot is a shortcut. The server writes a snapshot every 1,000 ops or 5 minutes, whichever comes first. Recovery then replays at most 1,000 ops (about 100 KB from one Cassandra partition). A 100-op cadence would write about 5K snapshots per second at peak and 250 MB/s, ten times more than needed. At 1,000 ops it is 500 per second and about 25 MB/s. The latest snapshot lives in PostgreSQL, and older history checkpoints are stored as compressed deltas in object storage. To view version T, take the latest snapshot before T and replay to T. The op log is 50 MB/s, or about 4.3 TB a day, so 30 days is about 130 TB logical and about 390 TB at RF=3. Beyond 30 days we keep only user-named versions and daily checkpoints, which is a product decision.",
        level: "staff",
      },
      {
        question: "A user in Singapore edits a document whose home region is Virginia. How do you keep it near 200 ms, and what if the region fails?",
        answer:
          "A document has one home region, normally where it was created, and its collaboration server and op log live there, so ordering stays single-writer. The user connects to the nearest gateway, which relays over the backbone. Typing still feels instant because the local echo never leaves the browser. Delivery to others is different, since an edit crosses the ocean, waits for the quorum write, and crosses back, so Asia to the US East coast is roughly 200 ms or more of round trip on top of the in-region budget. That is why the 200 ms p99 applies inside the home region, and why a document whose editors are mostly elsewhere is re-homed while it is idle. Cassandra writes use LOCAL_QUORUM across three zones, so a node or zone failure loses nothing. Losing the whole home region is different. Async replication to a secondary region gives a recovery point of a few seconds, so some acknowledged edits could be lost, which must be an explicit business decision. A cross-region quorum would add the round trip to every keystroke.",
        level: "staff",
      },
      {
        question: "Traffic grows 10x to 5M ops per second. What breaks first?",
        answer:
          "The op log breaks first. Logical writes reach 500 MB/s, which is about 1.5 GB/s at RF=3 and 43 TB a day, and 30 days of history would be about 1.3 PB logical. The compute tiers scale roughly linearly with connections and open documents, so gateways go from 200 to 2,000 instances for 200M connections and the collaboration fleet from 500 to 5,000 servers. A single document is capped at 200 editors, so the hot-document load does not grow. We cut the op log first. Clients merge keystrokes into larger operations, hot documents batch inserts, snapshots are compacted sooner, and old ops move to cheaper storage after a few days. Snapshot traffic grows to 250 MB/s, so it is moved to object storage. We also revisit the 500K ops/s peak assumption with real traffic data, as bursts around a company meeting can be much higher than the average.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: One server per document, snapshots in PostgreSQL",
        description:
          "One collaboration server holds each actively coedited document in memory and relays operations over WebSocket with OT. Operations are appended to a PostgreSQL table, and a snapshot is written on save. This works for 2 to 5 editors per document and a single region.",
        components: ["Collaboration server", "WebSocket gateway", "PostgreSQL ops and snapshots"],
        trigger: "Operation volume outgrows PostgreSQL, or a document with 50 editors pushes transform latency past 200 ms.",
      },
      {
        phase: "Phase 2: Cassandra op log and shard-based ownership",
        description:
          "Move the op log to Cassandra with RF=3 and LOCAL_QUORUM, acknowledge only after the write, and snapshot every 1,000 ops or 5 minutes. Hash documents into 4,096 shards owned through ZooKeeper with epoch fencing, and put presence on its own throttled channel.",
        components: ["Cassandra op log", "Snapshot service", "ZooKeeper shard map with epochs", "Presence channel"],
        trigger: "Global load reaches 500K ops/s, or a server failure takes down documents without a fast, safe takeover.",
      },
      {
        phase: "Phase 3: Global scale with home regions",
        description:
          "Run about 200 gateway instances for 20M connections and about 500 collaboration servers, give each document a home region with nearest-gateway relay, add hot-document batching and the 200-editor cap, and replicate to a secondary region for disaster recovery.",
        components: ["200 gateway instances", "500 collaboration servers", "Home-region routing", "Cross-region replication", "Hot-document batching"],
        trigger: "Users far from a document's home region see more than 200 ms, or a region-level outage becomes an unacceptable risk.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Local keystroke latency",
          target: "< 50 ms (client-side apply)",
          rationale: "Edits are applied optimistically before the server acknowledges them, so typing never waits on the network.",
        },
        {
          metric: "Remote operation delivery p99",
          target: "< 200 ms inside the home region",
          rationale: "About 30 ms in, a few ms to transform, about 20 ms for the quorum write, and about 30 ms out is around 100 ms, which leaves headroom. A cross-region relay adds one inter-region round trip, about 50 ms between nearby regions and more across oceans.",
        },
        {
          metric: "Failover time for a shard",
          target: "about 5 s",
          rationale: "About 3 s to detect through the ZooKeeper session timeout, plus loading a snapshot and replaying up to 1,000 ops.",
        },
        {
          metric: "Collaboration availability",
          target: "99.99%",
          rationale: "That allows about 4.3 minutes of downtime a month, and each document recovers independently when its shard is reassigned.",
        },
        {
          metric: "Operation durability",
          target: "0 acknowledged ops lost on a node or zone failure",
          rationale: "An operation is acknowledged only after a LOCAL_QUORUM write at RF=3. Snapshots are recovery checkpoints, and region loss has a recovery point of a few seconds.",
        },
      ],
      incidents: [
        {
          scenario: "Collaboration server crashes mid-edit",
          detection: "Editors lose their WebSocket, and the server's ephemeral node in ZooKeeper expires.",
          mitigation: "ZooKeeper bumps the shard epoch and reassigns the shard. The new owner loads the latest snapshot, replays the op log tail, and clients reconnect with backoff and resend queued ops, which are deduped by client_seq.",
        },
        {
          scenario: "A paused old owner writes after a takeover",
          detection: "Op rows appear with an epoch lower than the shard's current epoch.",
          mitigation: "The new owner discards older-epoch rows beyond what it read at takeover, the old server stops itself when it sees its session has expired, and we alert on the event.",
        },
        {
          scenario: "Hot document with 200+ editors",
          detection: "Transform p99 exceeds 200 ms or the server's CPU reaches its limit.",
          mitigation: "Enable operation batching, throttle presence, and switch editors beyond the cap to view-only mode.",
        },
        {
          scenario: "Convergence failure after an offline merge",
          detection: "Automated snapshot comparison finds that two clients disagree on the document state.",
          mitigation: "For OT, restore the server-authoritative state and replay the op log. For CRDT, recover the last consistent snapshot and reconcile missing operations. Alert engineering because it indicates a transform or delivery defect.",
        },
        {
          scenario: "A Cassandra node or zone is lost",
          detection: "Write latency rises and quorum writes time out for some partitions.",
          mitigation: "LOCAL_QUORUM still succeeds with 2 of 3 replicas, so edits continue. Repair the replacement node, and shed presence updates if write latency threatens the 200 ms budget.",
        },
      ],
      costDrivers: [
        "WebSocket gateway compute: 200 instances for 20M connections, and the egress for about 1M op deliveries per second",
        "Cassandra op log: 500K ops/s x ~100 B = 50 MB/s logical, about 150 MB/s replicated, and about 4.3 TB a day before compaction",
        "Version history: about 130 TB logical and about 390 TB at RF=3 for 30 days",
        "Collaboration server memory: 10M open docs x ~50 KB = ~500 GB, before structural metadata and operation tails. Binary embeds stay in blob storage",
        "Snapshot storage and writes: about 25 MB/s at peak into PostgreSQL and object storage",
      ],
      multiRegion:
        "Each document has a home region, typically the creator's. Its collaboration server and op log run there with Cassandra RF=3 across three zones and LOCAL_QUORUM writes, so ordering stays single-writer and a node or zone failure loses nothing. Users connect through the nearest gateway, which relays to the home region. That adds an inter-region round trip, which suits typing because the local echo is instant, but not a sub-100 ms cursor budget. A secondary region receives asynchronous replication, so losing the home region means promoting it with a recovery point of a few seconds, and that nonzero loss needs an explicit owner decision.",
    },
  },
  title: "Design Google Docs (Real-Time Collaborative Editing)",
  order: 82,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer which conflict resolution approach is expected, OT or CRDT, and confirm offline editing, presence cursors, and the version history window for this round. The real-time transport choices are covered in <Link prefetch={false} href="/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns" className="content-internal-link">Network Protocols: HTTP, gRPC, WebSocket and DNS</Link>.</p>
          <ul>
            <li>Multiple users can edit the same document at the same time</li>
            <li>Each user sees the live cursors and selections of other collaborators</li>
            <li>Changes appear on all clients within 200 ms at p99, and local typing is instant</li>
            <li>Version history for 30 days, with the ability to view and restore any retained version</li>
            <li>Commenting and suggestion mode (track changes)</li>
            <li>Offline editing with automatic conflict resolution on reconnect</li>
            <li>Rich text formatting: bold, italic, headings, lists, tables, images</li>
            <li>Permissions: owner, editor, commenter, viewer</li>
            <li>Document sharing by link with configurable access levels</li>
            <li>Export to PDF, DOCX and plain text</li>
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
          <p>Your interviewer will care most about convergence and about never losing an acknowledged edit. Call out OT vs CRDT early because it decides whether the design needs a single ordering authority.</p>
          <ul>
            <li><strong>Low latency</strong>: Local keystrokes are applied instantly. Remote changes are visible within 200 ms at p99 inside the home region</li>
            <li><strong>Consistency</strong>: All clients converge to the same document state. This is eventual convergence, not strong consistency, and it holds whenever the merge rules are correct and all operations are eventually delivered</li>
            <li><strong>Availability</strong>: 99.99%, with a failed collaboration server replaced in about 5 s</li>
            <li><strong>Scalability</strong>: 500M documents, 20M concurrent connections, and up to 200 concurrent editors per actively coedited document</li>
            <li><strong>Durability</strong>: Zero loss of acknowledged edits on a node or zone failure. An edit is acknowledged only after the operation log confirms a quorum write</li>
            <li><strong>Conflict resolution</strong>: Concurrent edits merge automatically without user intervention</li>
            <li><strong>Offline support</strong>: Edits queue locally and sync on reconnect</li>
            <li><strong>Security</strong>: TLS in transit, encryption at rest, role-based access control and audit logs</li>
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
          <p>Run this math before assigning documents to servers. Open documents and connections size the gateways, operations per second size the collaboration tier and the log, and snapshot cadence sizes the rest of the storage.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            Three points matter in an interview. First, 500K ops per second is a peak, and it implies only about 100K people typing at once, because a typing user sends about 5 operations per second and most of the 20M connections are readers. Second, a hot document is a different limit from the global rate. One document capped at 200 editors produces at most 200 x 5 = 1,000 operations per second. Third, the log and snapshot figures treat the peak as constant all day, so they are upper bounds. Real storage will be lower, and the shape of the design does not depend on the exact number.
          </p>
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
            <p className="text-sm text-muted">In the room, ask about OT vs CRDT before drawing. This is the architectural fork that determines the conflict resolution design.</p>
          </div>

          <p>
            Walk your interviewer through the per-document server model first. We design the OT path. One collaboration server per active document owns operation ordering. Clients send operations over WebSocket, the server transforms concurrent edits, writes each operation to a durable log, acknowledges it, and then broadcasts it to the other editors. Cursors travel on a separate presence channel.
          </p>
          <AsciiDiagram diagram={architectureAscii} />

          <section>
            <h3>Core Design Decision: OT vs CRDT</h3>
            <p>
              The choice decides where ordering happens. OT needs one authority per document, and we have it. CRDT removes the authority and pays for it in metadata. We pick OT and keep CRDT as the answer when offline-first or peer-to-peer editing is a hard requirement.
            </p>
            <ContentTable
              headers={["Aspect", "OT (Operational Transformation)", "CRDT (Conflict-free Replicated Data Type)"]}
              rows={[
                { aspect: "How it works", ot: "Transform concurrent ops against a shared server order", crdt: "Each element carries a unique ID. Merge is commutative, associative and idempotent" },
                { aspect: "Single ordering server required?", ot: "Yes. The server assigns the canonical order", crdt: "No. Replicas merge without an authority, though servers still relay and persist" },
                { aspect: "Offline support", ot: "Possible, by rebasing queued ops on reconnect", crdt: "Natural, merge on reconnect" },
                { aspect: "Cost", ot: "Small ops, but transform logic is hard to get right for rich text", crdt: "Metadata per character and tombstones until all replicas have seen a delete" },
                { aspect: "Used by", ot: "Google Docs, Etherpad", crdt: "Yjs and Automerge. Figma uses a server-authoritative design inspired by CRDTs" },
              ]}
            />
          </section>

          <section>
            <h3>Collaboration Server: Why One Per Document</h3>
            <p>
              Each actively coedited document is held by exactly one collaboration server, because a single owner can assign server_seq with no distributed coordination. The server keeps the document in memory for fast transforms and writes every operation to the log before acknowledging it. If the server dies, another one loads the latest snapshot and replays the log tail. Ownership is assigned by shard and not by document. We hash doc_id into 4,096 shards and ZooKeeper stores the shard-to-server map, with one ephemeral node per server, so the 10M open documents never become 10M ZooKeeper nodes. Gateways cache the map and route by hash. Each ownership change increments an epoch, which fences off a paused old owner.
            </p>
          </section>

          <section>
            <h3>Document Session Lifecycle</h3>
            <p>
              A session starts when a user opens the document and ends when the last editor leaves. The steps below follow one document from cold start to eviction.
            </p>
            <FlowList items={[
              { title: "Open the document.", children: <>Authenticate and authorize, then the gateway routes by <code>hash(doc_id)</code> to the shard&apos;s owner.</> },
              { title: "Cold-start if needed.", children: <>If the doc is not in memory, load the latest snapshot from PostgreSQL, replay ops from Cassandra since <code>snapshot_seq</code> (at most 1,000), then build in-memory state.</> },
              { title: "Edit locally and send.", children: "When the user types, the client applies locally and sends an op over WebSocket (one batch in flight)." },
              { title: "Order, persist and broadcast.", children: <>The server dedupes by <code>client_seq</code>, transforms against ops since <code>base_server_seq</code>, assigns <code>server_seq</code>, writes to Cassandra (<code>LOCAL_QUORUM</code>), acknowledges the sender, then broadcasts.</> },
              { title: "Checkpoint.", children: "Every 1,000 ops or 5 min, write a snapshot with per-client high-water marks." },
              { title: "Evict.", children: "After the last user leaves and 5 min idle, snapshot and evict from memory." },
            ]} />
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
            <h3>OT Worked Example</h3>
            <p>
              Operational Transformation shifts one operation so it still means the same thing after a concurrent operation has been applied. The server applies operations in arrival order, assigns server_seq, and transforms each incoming operation against the ones it has not seen. Each client also transforms incoming operations against its own unacknowledged ones. The example shows both sides converging.
            </p>
            <p>The document starts at revision 100 as <code>abcdefgh</code>. User A submits <code>insert(&quot;X&quot;, 5)</code> and User B submits <code>delete(3, len 1)</code>, both based on revision 100. The delete removes <code>d</code>.</p>
            <FlowList items={[
              { title: "Apply A on the server.", children: <>A arrives first and is applied as <code>server_seq 101</code>, producing <code>abcdeXfgh</code>.</> },
              { title: "Transform B on the server.", children: <>B arrives second, based on revision 100. Position 3 is before A&apos;s insert at 5, so <code>delete(3)</code> is unchanged. It is applied as <code>server_seq 102</code>, producing <code>abceXfgh</code>.</> },
              { title: "Apply B to A&apos;s client.", children: <>A&apos;s client has <code>abcdeXfgh</code> and receives <code>delete(3)</code>, producing <code>abceXfgh</code>.</> },
              { title: "Transform A on B&apos;s client.", children: <>B&apos;s client already deleted the character and has <code>abcefgh</code>. It transforms A&apos;s insert against its own delete: position 5 is after 3, so it becomes <code>insert(&quot;X&quot;, 4)</code>, producing <code>abceXfgh</code>.</> },
            ]} />
            <p>Both sides converge to <code>abceXfgh</code>. Two inserts at the same position need a tie-break such as user id.</p>
          </section>
          <section>
            <h3>CRDT Alternative (RGA)</h3>
            <p>
              A CRDT removes the ordering server by giving every character a stable identity. In the RGA (Replicated Growable Array) design, each character is <code>{"(uniqueID, value, isDeleted, parentID)"}</code>, where <code>uniqueID = (siteID, lamportClock)</code> is unique per replica and totally ordered. The cost is the metadata on every character and tombstones for deleted text.
            </p>
            <p>For two inserts after the same parent, the higher Lamport clock goes first and <code>siteID</code> breaks ties. The result is the same order on <strong>all</strong> replicas, with no ordering server.</p>
            <p>A deleted character stays as a tombstone until every replica has seen the delete. A client that stays offline holds back cleanup for everyone.</p>
          </section>
          <section>
            <h3>Collaboration Server Memory Model</h3>
            <p>Per-document memory and the eviction policy matter at scale. Take a snapshot before evicting so a cold start does not replay the whole history.</p>
            <ContentTable headers={["State or event", "Behavior"]} rows={[
              { "State or event": "In memory", Behavior: "Document tree + op log tail (last N ops) + highest client_seq per client_id" },
              { "State or event": "On cold start", Behavior: "PostgreSQL snapshot, then replay Cassandra ops since snapshot_seq" },
              { "State or event": "Hot doc (200 editors)", Behavior: "Batch ops every 50 ms, send presence batches every 100 ms" },
              { "State or event": "Eviction", Behavior: "LRU after 5 min idle, with a snapshot before the eviction" },
            ]} />
          </section>
          <section>
            <h3>Cursor and Presence Sync</h3>
            <p>
              Cursor positions are ephemeral presence updates rather than document operations, so they are never written to the op log. Each user is throttled to 10 updates per second, and the server batches all positions and broadcasts every 100 ms. Under OT a cursor offset is transformed along with concurrent operations, and under CRDT it anchors on a character ID, so in both cases it does not drift when someone else inserts text before it. Presence for a user that disconnects is dropped after a short timeout. The same idea is covered in the <Link prefetch={false} href="/system-design/problems/50-user-presence-system" className="content-internal-link">User Presence System</Link> problem.
            </p>
          </section>
          <section>
            <h3>Permissions on the Real-Time Channel</h3>
            <p>
              Authenticate the user before opening the WebSocket and authorize the requested document role. Permissions are cached in Redis with a 5 minute TTL, and a change to sharing invalidates the cache and tells the collaboration server to drop or downgrade affected connections, so a revoked user is cut off quickly instead of after 5 minutes. The server checks editor permission before accepting each mutation. Suggestion mode stores proposed changes separately until an authorized editor accepts or rejects them.
            </p>
          </section>
          <section>
            <h3>Offline to Reconnect Merge</h3>
            <p>
              The client buffers operations in IndexedDB while offline. On reconnect it sends its last seen server_seq with the buffered operations and their client_seq values. Under OT the server rebases those operations against everything that happened since that revision and returns the transformed operations along with the ones the client missed. Under CRDT the peers exchange missing operations using causal metadata and merge them. Ordinary text conflicts resolve automatically, so users never see a manual merge dialog.
            </p>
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
            <h3>WebSocket Protocol (bidirectional)</h3>
            <p>
              The wire example keeps operations compact and uses integer positions, which is the OT form. Operations in one batch apply in order, and each position is relative to the document after the previous operation in the batch. A CRDT implementation would carry stable position IDs instead. The server returns the acknowledgement only after the operation reaches the write quorum.
            </p>
            <CodeBlock language="typescript" code={`type DocId = string;
type ClientId = string;
type UserId = string;

type DocumentOperation =
  | { type: "insert"; pos: number; content: string; attrs?: Record<string, unknown> }
  | { type: "delete"; pos: number; len: number }
  | { type: "format"; pos: number; len: number; attrs: Record<string, unknown> };

interface OperationRequest {
  type: "operation";
  docId: DocId;
  clientId: ClientId;
  clientSeq: number;        // increases by 1 per batch, used for dedupe
  baseServerSeq?: number;   // required for OT, omitted for CRDT
  ops: DocumentOperation[];
}

interface OperationAck {
  type: "ack";
  clientSeq: number;
  serverSeq: number;
}

interface CursorUpdate {
  type: "cursor";
  userId: UserId;
  baseServerSeq?: number;          // OT: the revision the offsets refer to
  anchor: number | string;         // OT: offset. CRDT: element ID
  selectionLength?: number;
}`} />
            <CodeBlock language="json" code={`// Client to server: operation based on the last observed server sequence
{
  "type": "operation",
  "docId": "d_abc123",
  "clientId": "c_789",
  "clientSeq": 42,
  "baseServerSeq": 100,
  "ops": [
    { "type": "insert", "pos": 15, "content": "Hello", "attrs": { "bold": true } },
    { "type": "delete", "pos": 10, "len": 3 },
    { "type": "format", "pos": 5, "len": 10, "attrs": { "italic": true } }
  ]
}

// Server to client (acknowledgement, sent after the quorum write)
{ "type": "ack", "clientSeq": 42, "serverSeq": 105 }

// Presence update (separate channel, never persisted)
{ "type": "cursor", "userId": "u_xyz", "baseServerSeq": 105, "anchor": 42, "selectionLength": 8 }`} />
          </section>

          <section>
            <h3>REST APIs</h3>
            <CodeBlock language="http" code={`POST   /api/docs                         Create a new document
GET    /api/docs/{doc_id}                Get the document (latest snapshot plus tail)
DELETE /api/docs/{doc_id}                Delete the document (soft delete)
GET    /api/docs/{doc_id}/history        List versions
GET    /api/docs/{doc_id}/version/{v}    Get the document at a version
POST   /api/docs/{doc_id}/restore/{v}    Restore to a version (a new operation, not a rewrite)
POST   /api/docs/{doc_id}/share          Update sharing permissions
POST   /api/docs/{doc_id}/export?fmt=pdf Start an async export job`} />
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
            <h3>Operation Log (Cassandra / ScyllaDB)</h3>
            <p>
              The log is bucketed by document and sequence range so a heavily edited document never creates an unbounded partition. With 1M operations per bucket at about 100 B each, a partition is about 100 MB, which is a common guideline for the largest comfortable partition. A hot document at 1,000 ops per second starts a new bucket about every 1,000 seconds, and a typical document at 10 ops per second needs about 28 hours to fill one. Recovery starts at the snapshot sequence and reads only the buckets it needs. The log does not enforce deduplication, because its primary key is seq_num. Deduplication is done by the collaboration server, using the per-client high-water mark.
            </p>
            <CodeBlock language="sql" code={`CREATE TABLE operation_log (
  seq_bucket   BIGINT,    -- floor(seq_num / 1,000,000)
  doc_id       TEXT,
  seq_num      BIGINT,
  epoch        BIGINT,    -- shard ownership epoch of the writer
  user_id      TEXT,
  op_type      TEXT,      -- 'insert' | 'delete' | 'format'
  op_data      BLOB,      -- Serialized operation (protobuf)
  timestamp    TIMESTAMP,
  client_id    TEXT,
  client_seq   INT,
  PRIMARY KEY ((doc_id, seq_bucket), seq_num)
) WITH CLUSTERING ORDER BY (seq_num ASC);

-- Dedupe rule: apply only if client_seq > highest applied for (doc_id, client_id)`} />
          </section>

          <section>
            <h3>Document Snapshots (PostgreSQL)</h3>
            <p>
              PostgreSQL, sharded by doc_id, holds the latest snapshot and the document metadata. Older history checkpoints are stored as compressed deltas in object storage. The client_seq_marks column carries the dedupe state through a failover.
            </p>
            <CodeBlock language="sql" code={`CREATE TABLE documents (
    doc_id UUID PRIMARY KEY,
    title TEXT,
    owner_id UUID,
    home_region TEXT,
    content_snapshot JSONB,
    snapshot_seq BIGINT,
    client_seq_marks JSONB,   -- { client_id: highest client_seq applied }
    created_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ,
    is_deleted BOOLEAN DEFAULT FALSE
);`} />
          </section>

          <section>
            <h3>Redis: Sessions and Caches</h3>
            <CodeBlock language="redis" code={`# Active document sessions
HSET doc:session:{doc_id} client:{client_id} '{"user_id":"u_xyz","cursor":"p_42","connected_at":"..."}'

# Permission cache (TTL 5 min, invalidated when sharing changes)
HSET doc:perms:{doc_id} user:{user_id} "editor"

# Gateway cache of the shard-to-server map from ZooKeeper
SET shard:owner:{shard_id} "collab-server-17" EX 300`} />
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
          <ContentTable headers={["Concern", "Solution"]} rows={faultToleranceRows} />

          <section>
            <h3>Collaboration Server Failure</h3>
            <p>
              Failure is detected by ZooKeeper, not by the gateway, because only ZooKeeper can fence the old owner. The steps below run per shard, and each document in the shard loads lazily when its first client reconnects.
            </p>
            <FlowList items={[
              { title: "Detect the failure.", children: "The server's ZooKeeper session expires (about 3 s timeout)." },
              { title: "Reassign ownership.", children: "ZooKeeper bumps the epoch of each of its shards and assigns them to other servers." },
              { title: "Reconnect.", children: "Gateways refresh the shard map, and clients reconnect with exponential backoff and jitter." },
              { title: "Load the snapshot.", children: "The new owner loads the latest snapshot from PostgreSQL." },
              { title: "Replay the log.", children: <>It replays operations from Cassandra where <code>seq_num &gt; snapshot_seq</code> (at most about 1,000).</> },
              { title: "Fence stale writes.", children: <>It discards rows with an older epoch beyond what it read, then starts at the next <code>server_seq</code>.</> },
              { title: "Resend pending edits.", children: <>Clients resend pending operations, which are deduped by <code>client_seq</code> and transformed.</> },
            ]} />
            <p>The recovery target is about 5 seconds (3 s detection, then snapshot load and replay). A shorter timeout recovers faster but causes false failovers during long GC pauses.</p>
          </section>

          <section>
            <h3>Split Brain and Fencing</h3>
            <p>
              A server paused by a long garbage collection can wake up after its session expired and still believe it owns the shard. If it wrote operations, two servers could assign the same server_seq. The epoch prevents that from becoming silent corruption. The old server checks its session before each write batch and stops itself when it expired, and the new owner treats rows with an older epoch beyond its read point as invalid. Operations that were acknowledged before the pause stay valid.
            </p>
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
            <h3>Collaborative Undo/Redo</h3>
            <p>Maintain a per-user undo stack that records that user&apos;s intent rather than a copy of the document. Undo creates a new inverse operation against the current document state, so it does not erase edits made by other users. Permission checks still apply to the generated operation.</p>
            <FlowList items={[
              { title: "Record the intent.", children: "User A inserts \"X\", so append the operation to A's undo stack." },
              { title: "Advance the document.", children: "User B edits the same document, advancing its state." },
              { title: "Request undo.", children: "When user A presses Undo, create an inverse operation for A's insert." },
              { title: "Transform under OT.", children: "Transform the inverse against the intervening operations before applying." },
              { title: "Revert under CRDT.", children: "Emit a new operation that reverts A's mutation while preserving later edits from others." },
              { title: "Persist normally.", children: "Persist the undo operation in the normal op log so history stays durable." },
              { title: "Redo as a new edit.", children: "Redo emits another forward operation. Never restore an old snapshot wholesale." },
            ]} />
          </section>

          <section>
            <h3>Version History and Snapshotting</h3>
            <p>
              The op log is the history and snapshots are shortcuts into it, so viewing the document at time T means taking the latest snapshot before T and replaying operations up to T.
            </p>
            <ul>
              <li>Snapshot every 1,000 ops or every 5 minutes, whichever comes first</li>
              <li>Keep the op log and checkpoints for 30 days, which is the basis of the 390 TB estimate. Beyond that, keep only user-named versions and daily checkpoints (a product decision to confirm)</li>
              <li>Store older checkpoints as deltas against the previous one, since adjacent snapshots differ little</li>
              <li>Take an extra snapshot when a user names a version or shares the document</li>
            </ul>
          </section>

          <section>
            <h3>Real-Time Presence at Scale</h3>
            <p>
              Presence is the one place where fan-out can overwhelm a document of 200 editors, so it gets its own arithmetic and its own channel.
            </p>
            <p>For 200 users in a doc, each sending cursor updates at 10/sec:</p>
            <FormulaList items={[
              { label: "Raw inbound updates", formula: String.raw`200 \times 10 = 2\mathrm{K\ cursor\ updates/sec}` },
              { label: "Naive fanout", formula: String.raw`2\mathrm{K} \times 199\ \mathrm{other\ editors} \approx 398\mathrm{K\ outbound\ deliveries/sec}` },
              { label: "Batched fanout", formula: String.raw`10\ \mathrm{batches/sec} \times 199\ \mathrm{recipients} = 1{,}990\ \mathrm{outbound\ messages/sec}` },
            ]} />
            <ul>
              <li><strong>Cursor throttling (client side)</strong>: one update per 100 ms per user</li>
              <li><strong>Cursor batching (server side)</strong>: aggregate all 200 positions, broadcast every 100 ms</li>
            </ul>
            <p>Message count falls about 200x. Bytes fall less, since each batch carries every position.</p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>One collaboration server per active document, assigned by shard (6 min)</li>
                  <li>WebSocket for operations, with OT for merging (7 min)</li>
                  <li>Local keystroke instant, remote op under 200 ms (6 min)</li>
                  <li>Op log plus snapshots for recovery and version history (6 min)</li>
                </ul>
              </li>
              <li>Lead with the OT vs CRDT decision as the defining fork. Explain the trade-off using offline requirements, metadata cost and coordination.</li>
              <li>Explain convergence with a small example. OT transforms operations against the server order, and CRDT merges operations that carry unique IDs without coordination.</li>
              <li>Use WebSocket for real-time delivery and a separate throttled channel for cursors, which avoids about 398K deliveries per second in the worst document.</li>
              <li>Persist an append-only op log plus snapshots and replay from the latest snapshot for recovery and version history, using the patterns in <Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">Event Sourcing and CQRS</Link>.</li>
              <li>Address offline editing by buffering locally and rebasing on reconnect, with CRDT as the alternative.</li>
              <li>Frame consistency using <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">CAP Theorem and Consistency Models</Link>, and state that region loss has a nonzero recovery point.</li>
              <li>Mention tombstone growth for CRDT storage, and note that cleanup waits for every replica.</li>
              <li>Common pitfall: last-write-wins timestamps, where two users typing at once silently lose one user&apos;s edits.</li>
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
            <h3>OT vs CRDT: The Core Collaborative Editing Decision</h3>
            <p>Collaborative editing balances implementation risk against offline support. OT vs CRDT is the defining trade-off.</p>
            <ContentTable
              headers={["Approach", "Advantages", "Costs"]}
              rows={[
                { Approach: "Operational Transformation (OT)", Advantages: "Compact operations and no per-character metadata. Natural for text (insert and delete)", Costs: "A central server per document is required for canonical ordering. Correctness is notoriously hard to get right, especially for rich text. Offline edits need rebasing on reconnect" },
                { Approach: "CRDT", Advantages: "Merges without an ordering authority, which suits offline-first and peer-to-peer. Convergence follows from the data type and its merge rules", Costs: "Metadata per character, and tombstones that accumulate after heavy editing. Cleanup must wait until every replica has seen a delete" },
              ]}
            />
            <p>Pick OT when a central server is acceptable, and CRDT when offline-first or decentralized merge is a hard requirement.</p>
          </section>

          <section>
            <h3>Document Snapshot Strategy: Frequency vs Cost</h3>
            <p>
              Snapshot frequency trades write load against replay length. Since operations are already durable in the log, a snapshot is only a recovery shortcut, so it can be infrequent.
            </p>
            <FormulaList items={[
              { label: "Every 100 ops", formula: String.raw`500\mathrm{K\ ops/s} \div 100 = 5\mathrm{K\ snapshots/s} \times 50\ \mathrm{KB} = 250\ \mathrm{MB/s}`, note: "Snapshot writes at peak. Replay after a crash: at most 100 ops." },
              { label: "Every 1,000 ops or 5 minutes (chosen)", formula: String.raw`500\mathrm{K\ ops/s} \div 1{,}000 = 500\ \mathrm{snapshots/s} \times 50\ \mathrm{KB} = 25\ \mathrm{MB/s}`, note: "At peak. Replay after a crash: at most 1,000 ops, about 100 KB from one partition, well under a second." },
            ]} />
            <p>Take extra snapshots on a named version, on sharing, and before eviction. Older checkpoints are stored as deltas, since adjacent snapshots differ little.</p>
          </section>
        </div>
      ),
    },
  ],
};
