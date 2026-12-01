import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Total documents", calculation: "Given (assumption documented in value)", value: "500M" },
  { metric: "DAU", calculation: "Given (product assumption)", value: "50M users" },
  { metric: "Concurrently active docs", calculation: "Given. Peak load assumption for open or viewed documents", value: "10M" },
  { metric: "Editors per actively coedited doc", calculation: "Given. Typical collaboration assumption", value: "2-5 (up to 200 max)" },
  { metric: "Operations/sec (global)", calculation: "From Operations/day ÷ 86400 (+ peak factor in value)", value: "500K" },
  { metric: "Avg document size", calculation: "Given. Typical workload assumption", value: "50 KB (text) + 500 KB (images/embeds)" },
  { metric: "Storage (docs)", calculation: "500M x 550 KB", value: "~275 TB" },
  { metric: "Version history (30 days)", calculation: "Given", value: "~500 TB (with delta compression)" },
  { metric: "WebSocket connections", calculation: "Given. Concurrent editor connections are separate from the 10M active or viewed documents", value: "20M concurrent" },
];

const faultToleranceRows = [
  { concern: "Collaboration server failure", solution: "Failover uses ZooKeeper. The new server loads the latest snapshot, replays the operation log, and clients reconnect with exponential backoff" },
  { concern: "Conflict resolution", solution: "Correctly implemented OT or CRDT provides convergence, while the durable operation log prevents loss of acknowledged operations" },
  { concern: "Offline edits", solution: "Edits are buffered in IndexedDB and merged through the selected OT or CRDT algorithm on reconnect" },
  { concern: "Data durability", solution: "Cassandra with RF=3 stores acknowledged operations with quorum durability, and periodic snapshots are written to PostgreSQL for faster recovery" },
  { concern: "Hot document overload", solution: "Batch presence updates and operations, then switch to view-only mode above 200 editors" },
  { concern: "Duplicate operation delivery", solution: "The idempotency key combines doc_id, client_id, and client_seq. Server-side deduplication prevents a retried operation from being applied twice" },
];

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "82-google-docs-collaborative-editing",
  quickCard: {
    kind: "hld",
    archetype: "A convergence problem. One collaboration server per active document orders operations, and a durable op log plus snapshots makes a crash recoverable.",
    decisions: [
      { choice: "One collaboration server per actively coedited document", why: "It owns operation ordering on the OT path, so no distributed coordination is needed. ZooKeeper holds the assignment lease." },
      { choice: "OT for server-ordered text, CRDT when offline merge matters", why: "OT rebases offline ops against a canonical order. CRDT ops carry unique IDs and merge with no authority, at the cost of metadata and tombstones." },
      { choice: "Acknowledge an op only after a Cassandra quorum write", why: "RF=3 gives zero acknowledged op loss. PostgreSQL snapshots every 100 ops or 30 sec are recovery checkpoints, not the durability boundary." },
      { choice: "Cursors on a separate throttled presence channel", why: "Cursors are not persisted. Throttling to 10 updates/sec and batching every 100ms avoids about 398K naive deliveries per second." },
      { choice: "Idempotency key of doc_id, client_id and client_seq", why: "A retry after a reconnect is deduplicated on the server, so an operation is never applied twice." },
    ],
    numbers: [
      { label: "operations per second globally", value: "500K" },
      { label: "concurrent WebSocket connections", value: "20M concurrent" },
      { label: "remote op delivery p99", value: "< 200ms" },
      { label: "editors per doc before view-only mode", value: "200" },
    ],
    failures: [
      { what: "Collaboration server crashes mid-edit", fix: "ZooKeeper assigns a new server, which loads the latest snapshot and replays Cassandra ops after it. Clients reconnect with exponential backoff." },
      { what: "Hot document with 200+ editors", fix: "Batch ops every 50ms, throttle presence updates, and switch the excess editors to view-only mode." },
      { what: "Clients diverge after an offline merge", fix: "Snapshot comparison detects it. OT restores server state and replays the log, CRDT recovers the last consistent snapshot. Alert engineering." },
    ],
    followUps: [
      "Two users edit at once. Why does last-write-wins lose data, and how does OT fix it?",
      "How does per-user undo work without erasing other people's edits?",
      "A user far from the document's home region edits. How do you keep delivery near 200ms?",
    ],
  },
  category: "realtime-systems",
  difficulty: "hard",
  companies: ["Google", "Microsoft", "Atlassian", "Figma"],
  relatedConcepts: ["31-system-design-interview-patterns", "07-cap-theorem-and-consistency-models", "03-network-protocols-http-grpc-websocket-dns", "19-event-sourcing-and-cqrs"],
  seniorDepth: {
    "slug": "82-google-docs-collaborative-editing",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "Use one collaboration server per active document. WebSocket carries operations, while OT or CRDT handles merging. Local keystrokes apply instantly, and remote operations arrive within 200ms.",
      "arch50": "Op log in Cassandra, periodic snapshots to PostgreSQL. Cursor synchronization uses a separate presence channel. Client sequence numbers plus client ID and server sequence numbers support idempotent application and deduplication.",
      "arch75": "Staff: 20M concurrent WebSocket connections, 500K ops/sec global, hot doc with 200 editors, offline merge on reconnect."
    },
    "preamble": {
      "prompt": "Design Google Docs: real-time collaborative document editing where multiple users type simultaneously, see each other's cursors, and converge to the same document state. 50M DAU, 500K operations/sec globally.",
      "clarifyingQuestions": [
        {
          "question": "OT or CRDT, and does offline editing matter?",
          "why": "OT needs central server ordering. CRDT can merge peer-to-peer on reconnect. Google Docs used OT, while Figma and Yjs use CRDT."
        },
        {
          "question": "How many simultaneous editors per document is typical vs max?",
          "why": "2 to 5 typical, 200 max. Above 200, switch to view-only mode or batch presence updates."
        },
        {
          "question": "Must undo/redo work across collaborative edits?",
          "why": "Per-user undo stack is isolated from others' ops. Requires operational transform on the undo stack too."
        },
        {
          "question": "What's the document size limit and how does it affect op log storage?",
          "why": "50 KB text + 500 KB embeds average. 500 TB version history with delta compression over 30 days."
        }
      ],
      "inScope": [
        "OT (Operational Transformation) vs CRDT",
        "Cursor position sync",
        "Version vectors",
        "WebSocket session management",
        "Conflict-free merges",
        "Undo/redo in collaborative context"
      ],
      "outOfScope": [
        "Client desktop/mobile app implementation",
        "End-user file preview rendering for every format",
        "Building raw block storage hardware"
      ],
      "assumptions": [
        "50M DAU, 10M concurrently active or open docs, 500K ops/sec global",
        "Local keystrokes are reflected instantly. Remote changes become visible within 100 to 200ms",
        "20M concurrent WebSocket connections across connected users"
      ]
    },
    "probes": [
      {
        "question": "How would you design OT (Operational Transformation) vs CRDT?",
        "answer": "OT: a central collaboration server assigns canonical operation order and transforms concurrent operations against that order. It is harder to support offline work because operations must be rebased. CRDT gives each operation a unique identifier, commonly combining a replica ID with a Lamport clock. Its merge rules are designed to be commutative, associative, and idempotent, which supports offline editing at the cost of additional metadata. Google Docs used OT originally, while Figma and Yjs use CRDT approaches. CRDT is a natural fit when offline editing is a requirement, while OT can also support offline workflows through rebasing.",
        "level": "senior"
      },
      {
        "question": "How would you design cursor position sync?",
        "answer": "Cursors are ephemeral, so they are not persisted to the op log. Separate presence channel on WebSocket: {type: 'cursor', pos, selection}. Throttle to 10 updates/sec per user. Use CRDT-style position identifiers rather than raw byte offsets so cursors stay valid after concurrent inserts. Batched presence broadcast: server aggregates cursor updates every 100ms before fan-out to other editors.",
        "level": "senior"
      },
      {
        "question": "How would you design version vectors?",
        "answer": "A per-document version vector tracks a logical clock for each replica or client. On operation apply, increment the local counter and compare the resulting vector with the observed vector to detect concurrent edits. OT implementations may use revision numbers or vectors to identify the operation base version, while CRDTs use causal metadata to determine which operations are missing. Store the vector in collaboration server memory and persist it in snapshot metadata. It supports incremental sync by identifying missing operations. User attribution comes from the operation log.",
        "level": "senior"
      },
      {
        "question": "How would you design WebSocket session management?",
        "answer": "WebSocket gateway routes by doc_id to the assigned collaboration server. ZooKeeper owns the document assignment lease, while the gateway can use a cached mapping or consistent-hash routing to locate the assigned server. 20M concurrent connections across the gateway pool means ~100K connections per instance, or 200 instances. Session state in Redis includes {doc_id, server_id, client_id, client_seq}. On disconnect, the client reconnects with exponential backoff and sticky routing while the assignment lease remains valid.",
        "level": "staff"
      },
      {
        "question": "How would you design conflict-free merges?",
        "answer": "Invariant: all clients converge to identical document state. OT path: the server receives operations, assigns server_seq, transforms them against pending operations, persists the canonical operation, and broadcasts the transformed operation. CRDT path: operations carry unique IDs, and application is idempotent, so duplicate delivery is harmless. The deduplication key combines doc_id, client_id, and client_seq, while server_seq provides the canonical log position for the OT path. Offline buffers in IndexedDB merge on reconnect through the selected algorithm. Alert when a convergence check fails on snapshot comparison.",
        "level": "staff"
      },
      {
        "question": "What is the first thing that breaks as traffic grows 10x?",
        "answer": "A hot document with 200 concurrent editors can saturate the collaboration server while it transforms operations. Each keystroke generates an operation, so 200 editors x 5 keys/sec = 1000 ops/sec on one server. Fix this with presence batching, operation batching such as merging adjacent inserts, and view-only mode above 200 editors. For 10x global load at 5M ops/sec, shard collaboration servers and add more gateway instances.",
        "level": "senior"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: MVP (single server per actively coedited doc)",
        "description": "One collaboration server holds actively coedited document state in memory. WebSocket provides operation relay. PostgreSQL stores snapshots on save. Works for 2 to 5 editors per document.",
        "components": [
          "Collaboration Server (in-memory actively coedited doc)",
          "WebSocket gateway",
          "PostgreSQL snapshots"
        ],
        "trigger": "Doc with 50 editors causes op transform latency > 200ms"
      },
      {
        "phase": "Phase 2: Op log + CRDT (production scale)",
        "description": "Cassandra op log (RF=3) for durability. Periodic snapshots with delta compression. CRDT merge for offline support. Cursor on separate presence channel.",
        "components": [
          "Cassandra op log",
          "CRDT merge engine",
          "Snapshot service (delta compression)",
          "ZooKeeper server assignment"
        ],
        "trigger": "500K ops/sec globally requires durability beyond in-memory state"
      },
      {
        "phase": "Phase 3: Global scale (20M WebSocket connections)",
        "description": "WebSocket gateway pool with consistent-hash routing. Hot document protection uses view-only mode above 200 editors. The design keeps 500 TB of version history with compaction and uses home-region routing for each document.",
        "components": [
          "200+ WebSocket gateway instances",
          "Hot doc op batching",
          "Version history compaction",
          "Regional collaboration servers"
        ],
        "trigger": "A company-wide document is edited by 200 people simultaneously, while the system maintains 20M concurrent connections"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Local keystroke latency",
          "target": "< 50ms (client-side apply)",
          "rationale": "Apply edits optimistically before the server ACK. Users must not feel lag while typing"
        },
        {
          "metric": "Remote op delivery p99",
          "target": "< 200ms",
          "rationale": "WebSocket round-trip + server transform + broadcast to other editors"
        },
        {
          "metric": "Collaboration server availability",
          "target": "99.99%",
          "rationale": "Failover uses ZooKeeper. The new server loads a snapshot and replays the operation log"
        },
        {
          "metric": "Op log durability",
          "target": "RF=3 Cassandra, zero acknowledged op loss under the stated failure model",
          "rationale": "At 500K ops/sec globally, acknowledge an operation only after durable Cassandra quorum storage. The asynchronous snapshot every 30 seconds is a recovery checkpoint, not the durability boundary"
        }
      ],
      "incidents": [
        {
          "scenario": "Collaboration server crash mid-edit",
          "detection": "All editors on the document lose their WebSocket connection, and the server heartbeat is missing in ZooKeeper",
          "mitigation": "ZooKeeper assigns a new server. It loads the latest snapshot and replays the operation log. Clients reconnect with exponential backoff"
        },
        {
          "scenario": "Hot document with 200+ editors",
          "detection": "Operation transform p99 exceeds 200ms, or server CPU reaches 100%",
          "mitigation": "Enable operation batching, throttle presence updates, and switch excess editors to view-only mode"
        },
        {
          "scenario": "Convergence failure after offline merge",
          "detection": "Automated snapshot comparison finds doc state mismatch between clients",
          "mitigation": "For OT, restore the server-authoritative state and replay the operation log. For CRDT, recover the latest consistent snapshot and reconcile missing operations. Alert engineering because a convergence failure indicates a merge or delivery defect"
        }
      ],
      "costDrivers": [
        "WebSocket gateway compute: 200 instances for 20M connections",
        "Cassandra op log: 500K ops/sec x ~100B per op = 50 MB/s logical write throughput. With RF=3, replicated storage traffic is roughly 150 MB/s before protocol overhead",
        "Logical operation volume: ~50 MB/s x 86400 = ~4.32 TB/day before replication and compaction",
        "Version history storage: 500 TB with delta compression over 30 days",
        "Collaboration server memory: 10M active or viewed docs x ~50 KB text state = ~500 GB before structural metadata and operation tails. Binary embeds remain in blob storage"
      ],
      "multiRegion": "Document has a home region, typically the creator's region. The collaboration server runs in that region. Global users connect through the nearest WebSocket gateway, which relays to the home region. Cross-region adds about 50ms, which is acceptable for asynchronous editing but not for a sub-100ms cursor budget."
    }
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
          <p>Start by asking your interviewer which conflict resolution approach is expected, specifically OT or CRDT. Confirm offline editing, presence cursors, and version history scope for this round. The real-time transport patterns are covered in <Link prefetch={false} href="/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns" className="content-internal-link">Network Protocols: HTTP, gRPC, WebSocket & DNS</Link>.</p>
          <ul>
            <li>Multiple users can simultaneously edit the same document in real time</li>
            <li>Each user sees a live cursor and selections of other collaborators</li>
            <li>Changes appear on all clients within 100 to 200ms of being made</li>
            <li>Full version history with the ability to view and restore any retained past version</li>
            <li>Commenting and suggestion mode (track changes)</li>
            <li>Offline editing with automatic conflict resolution on reconnect</li>
            <li>Rich text formatting: bold, italic, headings, lists, tables, images</li>
            <li>Permissions: owner, editor, commenter, viewer</li>
            <li>Document sharing via link with configurable access levels</li>
            <li>Export to PDF, DOCX, plain text</li>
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
          <p>Your interviewer will care most about convergence guarantees and sub-200 ms remote edit latency. Call out OT vs CRDT early because it determines whether the design needs a single ordering authority.</p>
          <ul>
            <li><strong>Low Latency</strong>: Local keystrokes are reflected instantly. Remote changes become visible within 100 to 200ms</li>
            <li><strong>Consistency</strong>: All clients must eventually converge to the same document state. A CRDT can provide strong eventual consistency when its merge and delivery assumptions hold</li>
            <li><strong>Availability</strong>: 99.99%. Editing must continue even if some servers are down</li>
            <li><strong>Scalability</strong>: Support 500M documents and up to 200 concurrent editors per actively coedited document</li>
            <li><strong>Durability</strong>: Zero acknowledged edit loss under the stated failure model. An edit is accepted only after the operation log confirms durable quorum storage</li>
            <li><strong>Conflict Resolution</strong>: Concurrent edits must merge automatically without user intervention</li>
            <li><strong>Offline Support</strong>: Edits queued locally and synced on reconnect</li>
            <li><strong>Security</strong>: Encryption in transit (TLS) and at rest, RBAC, audit logs</li>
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
          <p>Run this math before assigning document servers. Concurrent editors per actively coedited document and operations per second determine WebSocket fan-out, while snapshot frequency drives storage growth. Treat the 10M active-document assumption as open or viewed documents, because not every active document is simultaneously coedited. The separate 20M WebSocket assumption captures concurrently connected users.</p>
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
            <p className="text-sm text-muted">In the room, ask about OT vs CRDT before drawing. This is the architectural fork that determines the conflict resolution design.</p>
          </div>

          <p>
            Walk your interviewer through the per-document server model first. For the OT path shown here, one collaboration server per active document owns operation ordering. Clients send operations over WebSocket. The server transforms concurrent edits, persists durable operations and snapshots, and broadcasts the resulting document state to connected peers.
          </p>
          <AsciiDiagram diagram={architectureAscii} />

          <section>
            <h3>Core Design Decision: OT vs CRDT</h3>
            <ContentTable
              headers={["Aspect", "OT (Operational Transformation)", "CRDT (Conflict-free Replicated Data Type)"]}
              rows={[
                { aspect: "How it works", ot: "Transform concurrent ops relative to shared server sequence", crdt: "Each op carries unique IDs. Merge is commutative, associative, and idempotent" },
                { aspect: "Single ordering server required?", ot: "Yes: central server assigns canonical order", crdt: "No. Replicas can merge without one ordering authority. Servers can still provide relay and persistence" },
                { aspect: "Offline support", ot: "Harder (ops must be rebased)", crdt: "Natural (merge on reconnect)" },
                { aspect: "Used by", ot: "Google Docs (original), SharePoint", crdt: "Figma, Yjs, Automerge, Apple Notes" },
                { aspect: "Design choice", ot: "Useful when a central ordering server is acceptable", crdt: "Useful when offline editing and decentralized merging are priorities" },
              ]}
            />
          </section>

          <section>
            <h3>Collaboration Server: Why One Per Document</h3>
            <ul>
              <li>Each actively coedited document is assigned to exactly ONE collaboration server</li>
              <li>Avoids distributed coordination for operation ordering on the OT path</li>
              <li>The collaboration server holds actively coedited document state in memory for fast operation processing</li>
              <li>If the server dies, another server loads the latest snapshot and replays the durable operation log</li>
              <li>ZooKeeper owns the document assignment lease. Gateways use the cached assignment or consistent-hash lookup to route to that server</li>
            </ul>
          </section>

          <section>
            <h3>Document Session Lifecycle</h3>
            <CodeBlock language="text" code={`1. User opens doc → authenticate and authorize → WebSocket Gateway routes to assigned Collaboration Server
2. If doc not in memory → Load latest snapshot from PostgreSQL
                        → Replay ops from Cassandra since snapshot
                        → Build in-memory state
3. User types → Client generates op → Sends via WebSocket
4. Server transforms or merges → assigns seq_num → durably persists to the operation log → acknowledges → broadcasts
5. Periodically (every 100 ops or 30 sec) → Write snapshot to PostgreSQL
6. Last user leaves → After 5 min idle, evict doc from memory`} />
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
            <h3>OT vs CRDT: Merge Semantics</h3>
            <p>Start with this architectural fork because it determines how concurrent operations are ordered, merged, and synchronized offline. State the choice for rich text and explain the implications for offline support.</p>
            <p><strong>OT</strong> transforms concurrent operations against a canonical server order. It usually relies on a central collaboration server and requires rebasing for offline edits. <strong>CRDT</strong> operations carry identifiers scoped to a replica and causal metadata. Its merge rules support offline work without requiring a single ordering authority, although metadata and garbage collection add storage complexity.</p>
          </section>
          <section>
            <h3>Collaboration Server Memory Model</h3>
            <p>Per-document server memory and eviction policy matter at scale. Explain snapshot before eviction so a cold start can rebuild the document without replaying the full operation history.</p>
            <CodeBlock language="text" code={`In-memory: document tree + op log tail (last N ops for fast catch-up)
On cold start: PostgreSQL snapshot + replay Cassandra ops since snapshot_index
Hot doc (200 editors): batch ops every 50ms, and send presence updates every 100ms
Eviction: LRU after 5 min idle, taking a snapshot before evict`} />
          </section>
          <section>
            <h3>Cursor &amp; Presence Sync</h3>
            <p>Cursor positions are ephemeral presence updates rather than document operations, so they are not persisted to the operation log. Throttle to 10 updates/sec per user. Use CRDT-style position identifiers rather than raw offsets so cursors stay valid after concurrent inserts.</p>
          </section>
          <section>
            <h3>Permissions on the Real-Time Channel</h3>
            <p>Authenticate the user before opening the WebSocket and authorize the requested document role. Cache permissions in Redis for the stated 5 minute TTL, but invalidate the cache when sharing permissions change. The collaboration server checks editor permission before accepting a mutation. Suggestion mode stores proposed changes separately until an authorized editor accepts or rejects them.</p>
          </section>
          <section>
            <h3>Offline to Reconnect Merge</h3>
            <p>The client buffers operations in IndexedDB while offline. On reconnect, it sends buffered operations with client_seq and client_id. For OT, the server rebases those operations against the current document version and returns transformed operations. For CRDT, the peers exchange missing operations using causal metadata and merge them deterministically. The selected merge algorithm resolves ordinary text conflicts automatically, so users do not need a manual merge dialog.</p>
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
            <p>Use stable domain identifiers in the application model. The wire example below keeps the operation payload compact and uses integer positions as an OT-style illustration. A CRDT implementation should carry stable position identifiers rather than byte offsets. The server returns the acknowledgement only after the accepted operation reaches the configured durable write quorum.</p>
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
  clientSeq: number;
  baseServerSeq?: number; // required for OT, omitted for CRDT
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
  positionId: string;
  selectionStartId?: string;
  selectionEndId?: string;
}`} />
            <CodeBlock language="json" code={`// Client → Server: operation based on the last observed server sequence
{
  "type": "operation",
  "doc_id": "d_abc123",
  "client_id": "c_789",
  "client_seq": 42,
  "base_server_seq": 100,
  "ops": [
    { "type": "insert", "pos": 15, "content": "Hello", "attrs": {"bold": true} },
    { "type": "delete", "pos": 10, "len": 3 },
    { "type": "format", "pos": 5, "len": 10, "attrs": {"italic": true} }
  ]
}

// Server → Client (acknowledgement)
{ "type": "ack", "client_seq": 42, "server_seq": 105 }

// Presence updates
{ "type": "cursor", "user_id": "u_xyz", "cursor": { "position_id": "p_42", "selection": { "start_id": "p_42", "end_id": "p_50" } } }`} />
          </section>

          <section>
            <h3>REST APIs</h3>
            <CodeBlock language="text" code={`POST   /api/docs                         → Create new document
GET    /api/docs/{doc_id}                → Get document
DELETE /api/docs/{doc_id}                → Delete document (soft delete)
GET    /api/docs/{doc_id}/history        → Get version history
GET    /api/docs/{doc_id}/version/{v}    → Get doc at specific version
POST   /api/docs/{doc_id}/restore/{v}   → Restore to version v
POST   /api/docs/{doc_id}/share         → Update sharing permissions
POST   /api/docs/{doc_id}/export?fmt=pdf → Export document`} />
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
            <h3>Operation Log (Cassandra / ScyllaDB)</h3>
            <CodeBlock language="text" code={`Table: operation_log
  Partition Key: (doc_id, seq_bucket)
  Clustering Key: seq_num (ASC)

  seq_bucket   BIGINT   -- floor(seq_num / 1,000,000)
  doc_id       TEXT
  seq_num      BIGINT
  user_id      TEXT
  op_type      TEXT  -- 'insert' | 'delete' | 'format'
  op_data      BLOB  -- Serialized operation (protobuf)
  timestamp    TIMESTAMP
  client_id    TEXT
  client_seq   INT

  # Idempotency key: (doc_id, client_id, client_seq)`} />
            <p>Bucket the operation log by document and sequence range so a heavily edited document does not create an unbounded Cassandra partition. With 1M operations per bucket, a 1000 ops/sec hot document creates a new bucket roughly every 1000 seconds. Recovery starts at the snapshot sequence and reads only the required buckets.</p>
          </section>

          <section>
            <h3>Document Snapshots (PostgreSQL)</h3>
            <CodeBlock language="sql" code={`CREATE TABLE documents (
    doc_id UUID PRIMARY KEY,
    title TEXT,
    owner_id UUID,
    content_snapshot JSONB,
    snapshot_seq BIGINT,
    created_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ,
    is_deleted BOOLEAN DEFAULT FALSE
);`} />
          </section>

          <section>
            <h3>Redis: Active Sessions</h3>
            <CodeBlock language="text" code={`# Active document sessions
HSET doc:session:{doc_id} client:{client_id} '{"user_id":"u_xyz","cursor":"p_42","connected_at":"..."}'

# Permission cache (TTL 5 min)
HSET doc:perms:{doc_id} user:{user_id} "editor"

# Cached copy of the ZooKeeper document assignment lease
# Gateway refreshes this TTL while the document remains active
SET doc:server:{doc_id} "collab-server-17" EX 300`} />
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
            <CodeBlock language="text" code={`1. WebSocket Gateway detects broken connection (heartbeat)
2. Gateway triggers failover: assigns doc to another collab server via ZooKeeper
3. New server loads latest snapshot from PostgreSQL
4. Replays all durable operations from Cassandra where seq_num > snapshot_seq
5. Clients reconnect (WebSocket auto-reconnect with exponential backoff)
6. Clients send their pending ops (buffered locally)
7. New server transforms and applies pending client ops

Recovery time: < 5 seconds`} />
          </section>

          <section>
            <h3>Conflict Resolution (OT Deep Dive)</h3>
            <CodeBlock language="text" code={`Scenario: User A inserts "X" at position 5, User B deletes at position 3.

With OT:
  Server receives A's op first → applies insert("X", 5) → seq 101
  Server receives B's op (based on seq 100) → must transform:
    B's delete(3) is transformed against A's insert(5)
    Since 3 < 5: delete(3) stays at 3
    BUT A's insert(5) vs B's delete(3): since 5 > 3, adjust to insert(4)
  
  Both clients converge to same state ✓`} />
          </section>

          <section>
            <h3>CRDT Deep Dive</h3>
            <CodeBlock language="text" code={`Using RGA (Replicated Growable Array):
  Each character = (uniqueID, value, isDeleted, parentID)
  UniqueID = (siteID, lamportClock), which is unique per replica and can be deterministically ordered

Two inserts same parent: order by uniqueID (siteID tiebreak)
Result: deterministic on ALL replicas with no single ordering server needed

Tombstone GC:
  Deleted chars kept as tombstones
  Periodic compaction: if all replicas have seen delete, remove tombstone`} />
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
            <p>Maintain a per-user undo stack that records that user's intent rather than a copy of the entire document. Undo creates a new inverse operation against the current document state, so it does not erase edits made by other users. Permission checks still apply to the generated operation.</p>
            <CodeBlock language="text" code={`1. User A inserts "X" → append operation to A's undo stack
2. User B edits the same document → document state advances
3. User A presses Undo → create an inverse operation for A's insert
4. OT: transform the inverse against intervening operations before applying
5. CRDT: emit a new operation that reverts A's prior mutation while preserving later edits from others
6. Persist the undo operation in the normal operation log so version history remains durable
7. Redo emits another forward operation. Never restore an old snapshot wholesale`} />
          </section>

          <section>
            <h3>Offline Editing & Sync</h3>
            <CodeBlock language="text" code={`1. User goes offline → all edits stored in IndexedDB/SQLite
2. Local CRDT state diverges from the server
3. User comes back online:
   a. Client sends all buffered ops to the server
   b. Server sends missing operations using the client's last seen sequence or causal state
   c. CRDT merge: both sides apply all missing operations, ensuring convergence under the CRDT's merge assumptions
   d. No manual conflict resolution is needed for ordinary text edits`} />
          </section>

          <section>
            <h3>Version History & Snapshotting</h3>
            <ul>
              <li>Snapshot every 100 ops or every 30 seconds</li>
              <li>Operation log kept for 90 days for the stated compliance requirement. The 500 TB capacity estimate covers 30 days of version history</li>
              <li>To view version at time T: find latest snapshot before T, replay ops to T</li>
              <li>Delta compression between adjacent snapshots (~90% reduction)</li>
            </ul>
          </section>

          <section>
            <h3>Real-Time Presence at Scale</h3>
            <CodeBlock language="text" code={`Problem: 200 users in a doc, each sending cursor updates at 10/sec
Raw inbound updates: 200 × 10 = 2K cursor updates/sec
Naive fanout: 2K × 199 other editors ≈ 398K outbound deliveries/sec
Solution:
- Cursor throttling (client-side): limit each user to one update per 100ms
- Cursor batching (server-side): aggregate all 200 positions, broadcast every 100ms
- Batched fanout: 10 batches/sec × 199 recipients = 1,990 outbound batch messages/sec
- Message count reduction: roughly 200x compared with naive per-update fanout`} />
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>One collaboration server per active document (6 min)</li>
                  <li>WebSocket for operations, with OT or CRDT for merging (7 min)</li>
                  <li>Local keystroke instant. Remote op &lt; 200ms (6 min)</li>
                  <li>Version history via operation log compaction (6 min)</li>
                </ul>
              </li>
              <li>Lead with the OT vs CRDT decision as the defining architectural fork. Explain the trade-off using offline requirements, metadata cost, and coordination complexity.</li>
              <li>Explain how concurrent edits converge: OT transforms ops against each other on a central server, CRDT merges ops commutatively without coordination.</li>
              <li>Use WebSocket for real-time operation delivery. Batch cursor and presence updates to avoid roughly 398K outbound cursor deliveries per second when 200 users each send updates at 10/sec.</li>
              <li>Persist an append-only op log plus periodic snapshots, replaying ops from the latest snapshot for version history and crash recovery, integrating patterns from <Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">Event Sourcing and CQRS</Link>.</li>
              <li>Address offline editing by buffering operations locally and synchronizing on reconnect. Use CRDT causal merge when CRDT is selected, or OT rebasing when OT is selected.</li>
              <li>Frame consistency using <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">CAP Theorem and Consistency Models</Link>. Explain that the design remains available during partial failures while convergence and durable writes are preserved under the stated failure model.</li>
              <li>Mention tombstone compaction for CRDT storage growth (~30% overhead after heavy editing).</li>
              <li>Common pitfall: last-write-wins timestamps, where two users typing simultaneously will silently lose one user's edits.</li>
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
            <p>Collaborative editing balances convergence guarantees and offline support. OT vs CRDT is the defining trade-off.</p>
            <CodeBlock language="text" code={`Operational Transformation (OT):
  ✓ Compact representation (small operations)
  ✓ Works well for text (insert/delete are natural)
  ✗ A central server is required for canonical ordering
  ✗ Correctness is notoriously difficult to prove
  ✗ Complex to implement correctly for rich text

CRDT:
  ✓ Convergence follows from the CRDT data type and its merge assumptions
  ✓ Can merge without a single central ordering server. Production systems may still use servers for relay and persistence
  ✓ Easier to reason about correctness
  ✗ Higher storage overhead (each character has metadata)
  ✗ Tombstones accumulate: ~30% of storage after heavy editing

Design choice: explain both approaches, then choose based on offline requirements, metadata cost, and operational complexity.`} />
          </section>

          <section>
            <h3>Document Snapshot Strategy: Frequency vs Storage Cost</h3>
            <CodeBlock language="text" code={`Alternative policy example:
Snapshot every 1000 ops:
  Recovery: at most 999 ops to replay → acceptable (< 1 sec)
  Storage: manageable

Version history checkpoints:
  - Every 1000 ops
  - On explicit "Version History" save (user-triggered)
  - On document sharing (ensure shareable state is snapshotted)

Delta compression between snapshots:
  60-90% storage reduction for documents with small incremental changes`} />
          </section>
        </div>
      ),
    },
  ],
};
