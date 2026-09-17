import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Total documents", calculation: "Given (assumption documented in value)", value: "500M" },
  { metric: "DAU", calculation: "Given (product assumption)", value: "50M users" },
  { metric: "Concurrently active docs", calculation: "Given (peak load assumption)", value: "10M" },
  { metric: "Avg editors per active doc", calculation: "Given (typical workload assumption)", value: "2-5 (up to 200 max)" },
  { metric: "Operations/sec (global)", calculation: "From Operations/day ÷ 86400 (+ peak factor in value)", value: "500K" },
  { metric: "Avg document size", calculation: "Given (typical workload assumption)", value: "50 KB (text) + 500 KB (images/embeds)" },
  { metric: "Storage (docs)", calculation: "500M x 550 KB", value: "~275 TB" },
  { metric: "Version history (30 days)", calculation: "Given", value: "~500 TB (with delta compression)" },
  { metric: "WebSocket connections", calculation: "Given (assumption documented in value)", value: "20M concurrent" },
];

const faultToleranceRows = [
  { concern: "Collaboration server failure", solution: "Failover via ZooKeeper; new server loads latest snapshot + replays op log; clients reconnect with exponential backoff" },
  { concern: "Conflict resolution", solution: "OT/CRDT ensures all clients converge; no lost updates" },
  { concern: "Offline edits", solution: "Buffered in IndexedDB; merged via CRDT on reconnect" },
  { concern: "Data durability", solution: "Cassandra RF=3 for op log; periodic snapshots to PostgreSQL" },
  { concern: "Hot document overload", solution: "Batched presence updates; op batching; view-only mode above 200 editors" },
  { concern: "Exactly-once application", solution: "Client seq + server seq dedup prevents double-apply" },
];



const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "82-google-docs-collaborative-editing",
  category: "realtime-systems",
  difficulty: "hard",
  companies: ["Google", "Microsoft", "Atlassian", "Figma"],
  relatedConcepts: ["31-system-design-interview-patterns", "07-cap-theorem-and-consistency-models", "03-network-protocols-http-grpc-websocket-dns", "19-event-sourcing-and-cqrs"],
  seniorDepth: {
    "slug": "82-google-docs-collaborative-editing",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "One collaboration server per active document. WebSocket for ops; OT or CRDT for merge. Local keystroke instant, remote op < 200ms.",
      "arch50": "Op log in Cassandra, periodic snapshots to PostgreSQL. Cursor sync on separate presence channel. Client_seq dedup for exactly-once apply.",
      "arch75": "Staff: 20M concurrent WebSocket connections, 500K ops/sec global, hot doc with 200 editors, offline merge on reconnect."
    },
    "preamble": {
      "prompt": "Design Google Docs: real-time collaborative document editing where multiple users type simultaneously, see each other's cursors, and converge to the same document state. 50M DAU, 500K operations/sec globally.",
      "clarifyingQuestions": [
        {
          "question": "OT or CRDT, and does offline editing matter?",
          "why": "OT needs central server ordering; CRDT merges peer-to-peer on reconnect. Google Docs used OT; Figma and Yjs use CRDT."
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
        "50M DAU, 10M concurrently active docs, 500K ops/sec global",
        "Local keystroke reflected instantly; remote changes visible within 100 to 200ms",
        "20M concurrent WebSocket connections"
      ]
    },
    "probes": [
      {
        "question": "How would you design OT (Operational Transformation) vs CRDT?",
        "answer": "OT: central collaboration server assigns canonical op order, transforms concurrent ops against each other. Needs server; harder offline. CRDT: each op has unique ID (Lamport clock); merge is commutative, meaning it works offline despite higher metadata per character. Google Docs used OT originally; new systems (Figma, Yjs) prefer CRDT for offline. Choose CRDT if offline editing is a requirement.",
        "level": "senior"
      },
      {
        "question": "How would you design cursor position sync?",
        "answer": "Cursors are ephemeral, so they are not persisted to the op log. Separate presence channel on WebSocket: {type: 'cursor', pos, selection}. Throttle to 10 updates/sec per user. Use CRDT-style position identifiers (not raw byte offsets) so cursors stay valid after concurrent inserts. Batched presence broadcast: server aggregates cursor updates every 100ms before fan-out to other editors.",
        "level": "senior"
      },
      {
        "question": "How would you design version vectors?",
        "answer": "Per-document version vector tracks logical clock per replica/client. On op apply: increment own counter, compare against vector to detect concurrent edits. Server uses vector to determine transform order in OT, or causal ordering in CRDT. Stored in collaboration server memory; persisted in snapshot metadata. Enables 'who edited since version N' for incremental sync.",
        "level": "senior"
      },
      {
        "question": "How would you design WebSocket session management?",
        "answer": "WebSocket gateway routes by doc_id to assigned collaboration server (consistent hash). 20M concurrent connections across gateway pool (~100K per instance = 200 instances). Session state in Redis: {doc_id, server_id, client_seq}. On disconnect: exponential backoff reconnect to same server via sticky routing. ZooKeeper assigns one collaboration server per active doc.",
        "level": "staff"
      },
      {
        "question": "How would you design conflict-free merges?",
        "answer": "Invariant: all clients converge to identical document state. OT path: server receives ops, assigns server_seq, transforms against pending ops, broadcasts transformed op. CRDT path: ops carry unique IDs; apply is idempotent, so duplicate delivery is harmless. Client_seq + server_seq dedup prevents double-apply. Offline buffer in IndexedDB merges on reconnect via CRDT compose. Alert when convergence check fails on snapshot comparison.",
        "level": "staff"
      },
      {
        "question": "What is the first thing that breaks as traffic grows 10x?",
        "answer": "Hot document with 200 concurrent editors, causing collaboration server CPU saturation while transforming ops. Each keystroke generates an op; 200 editors x 5 keys/sec = 1000 ops/sec on one server. Fix: batch presence updates, op batching (merge adjacent inserts), view-only mode above 200 editors. For 10x global ops (5M/sec), shard collaboration servers and add more gateway instances.",
        "level": "senior"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: MVP (single server per doc)",
        "description": "One collaboration server holds doc state in memory. WebSocket for op relay. PostgreSQL snapshot on save. Works for 2 to 5 editors per doc.",
        "components": [
          "Collaboration Server (in-memory doc)",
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
        "trigger": "500K ops/sec global; need durability beyond in-memory state"
      },
      {
        "phase": "Phase 3: Global scale (20M WebSocket connections)",
        "description": "WebSocket gateway pool with consistent-hash routing. Hot doc protection (view-only above 200 editors). 500 TB version history with compaction. Multi-region with doc-home-region routing.",
        "components": [
          "200+ WebSocket gateway instances",
          "Hot doc op batching",
          "Version history compaction",
          "Regional collaboration servers"
        ],
        "trigger": "Company-wide doc edited by 200 people simultaneously; 20M concurrent connections"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Local keystroke latency",
          "target": "< 50ms (client-side apply)",
          "rationale": "Optimistic local apply before server ACK; user must never feel lag on own typing"
        },
        {
          "metric": "Remote op delivery p99",
          "target": "< 200ms",
          "rationale": "WebSocket round-trip + server transform + broadcast to other editors"
        },
        {
          "metric": "Collaboration server availability",
          "target": "99.99%",
          "rationale": "Failover via ZooKeeper; new server loads snapshot + replays op log"
        },
        {
          "metric": "Op log durability",
          "target": "RF=3 Cassandra, zero committed op loss",
          "rationale": "500K ops/sec global; async snapshot every 30s for recovery"
        }
      ],
      "incidents": [
        {
          "scenario": "Collaboration server crash mid-edit",
          "detection": "WebSocket disconnect for all editors on doc; server heartbeat missing in ZooKeeper",
          "mitigation": "ZooKeeper assigns new server; loads latest snapshot + replays op log; clients reconnect with exponential backoff"
        },
        {
          "scenario": "Hot document with 200+ editors",
          "detection": "Op transform p99 exceeds 200ms; server CPU at 100%",
          "mitigation": "Enable op batching; throttle presence updates; switch excess editors to view-only mode"
        },
        {
          "scenario": "Convergence failure after offline merge",
          "detection": "Automated snapshot comparison finds doc state mismatch between clients",
          "mitigation": "Force server-authoritative state; replay op log; alert engineering because this indicates a CRDT bug"
        }
      ],
      "costDrivers": [
        "WebSocket gateway compute: 200 instances for 20M connections",
        "Cassandra op log: 500K ops/sec x ~100B per op = 50 MB/s write throughput",
        "Version history storage: 500 TB with delta compression over 30 days",
        "Collaboration server memory: one in-memory doc per active document (10M concurrent)"
      ],
      "multiRegion": "Document has a home region (creator's region). Collaboration server runs in home region; global users connect via nearest WebSocket gateway with relay to home. Cross-region adds ~50ms, which is acceptable for async editing but not for sub-100ms cursor sync."
    }
  } as any,
  title: "Design Google Docs (Real-Time Collaborative Editing)",
  order: 82,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer which conflict-resolution approach is expected, specifically OT or CRDT. Confirm offline editing, presence cursors, and version history scope for this round, drawing from the real-time patterns in <Link prefetch={false} href="/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns" className="content-internal-link">Network Protocols: HTTP, gRPC, WebSocket & DNS</Link>.</p>
          <ul>
            <li>Multiple users can simultaneously edit the same document in real time</li>
            <li>Each user sees a live cursor and selections of other collaborators</li>
            <li>Changes appear on all clients within ~100ms of being made</li>
            <li>Full version history with ability to view/restore any past version</li>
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
          <p>Your interviewer will care most about convergence guarantees and sub-200 ms remote edit latency. Call out OT vs CRDT early, because it drives whether you need a central ordering server.</p>
          <ul>
            <li><strong>Low Latency</strong>: Local keystroke reflected instantly; remote changes visible within 100 to 200ms</li>
            <li><strong>Consistency</strong>: All clients must eventually converge to the same document state (strong eventual consistency)</li>
            <li><strong>Availability</strong>: 99.99%: editing must work even if some servers are down</li>
            <li><strong>Scalability</strong>: Support 100M+ documents, up to 200 concurrent editors per document</li>
            <li><strong>Durability</strong>: Zero data loss: every accepted edit persisted</li>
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
          <p>Run this math before you assign document servers. Concurrent editors per document and operations per second tell you WebSocket fan-out; snapshot frequency drives storage growth.</p>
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
            <p className="text-sm text-muted">In the room: ask OT vs CRDT before drawing; it is the architectural fork that determines your entire conflict-resolution story.</p>
          </div>

          <p>
            Walk your interviewer through the per-document server model first. Collaborative editing assigns one server per active document to own operation ordering. Clients send ops over
            WebSocket; the server transforms or merges concurrent edits, persists snapshots, and broadcasts the canonical
            state to all connected peers. In this section, I draw the document server as the single ordering authority for OT-based designs.
          </p>
          <AsciiDiagram diagram={architectureAscii} />

          <section>
            <h3>Core Design Decision: OT vs CRDT</h3>
            <ContentTable
              headers={["Aspect", "OT (Operational Transformation)", "CRDT (Conflict-free Replicated Data Type)"]}
              rows={[
                { aspect: "How it works", ot: "Transform concurrent ops relative to shared server sequence", crdt: "Each op carries unique IDs; merge is commutative, associative, idempotent" },
                { aspect: "Server required?", ot: "Yes: central server assigns canonical order", crdt: "No: can merge peer-to-peer" },
                { aspect: "Offline support", ot: "Harder (ops must be rebased)", crdt: "Natural (merge on reconnect)" },
                { aspect: "Used by", ot: "Google Docs (original), SharePoint", crdt: "Figma, Yjs, Automerge, Apple Notes" },
                { aspect: "Recommendation", ot: "Legacy", crdt: "Use CRDT for new systems, offering better offline support and simpler reasoning" },
              ]}
            />
          </section>

          <section>
            <h3>Collaboration Server: Why One Per Document</h3>
            <ul>
              <li>Each active document is assigned to exactly ONE collaboration server</li>
              <li>Avoids distributed coordination for op ordering</li>
              <li>Server holds document state in memory for fast op processing</li>
              <li>If server dies, another server loads latest snapshot and replays the op log</li>
              <li>Consistent hashing or ZooKeeper assigns doc to server</li>
            </ul>
          </section>

          <section>
            <h3>Document Session Lifecycle</h3>
            <CodeBlock language="text" code={`1. User opens doc → WebSocket Gateway routes to assigned Collaboration Server
2. If doc not in memory → Load latest snapshot from PostgreSQL
                        → Replay ops from Cassandra since snapshot
                        → Build in-memory state
3. User types → Client generates op → Sends via WebSocket
4. Server transforms → Assigns seq_num → Persists to op log → Broadcasts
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
          <p>Next we walk through each box on the diagram. I start with OT vs CRDT because your interviewer will ask which you pick and why, as it determines the entire server architecture.</p>
          <section>
            <h3>OT vs CRDT: Merge Semantics</h3>
            <p>This is the core fork for collaborative editing; state your choice for rich text and defend offline support implications.</p>
            <p><strong>OT</strong> transforms concurrent ops against a canonical server order: requires central server, harder offline. <strong>CRDT</strong> ops carry unique IDs (lamport/vector clocks); merge is commutative: natural offline support. New systems (Figma, Yjs) prefer CRDT; Google Docs originally used OT.</p>
          </section>
          <section>
            <h3>Collaboration Server Memory Model</h3>
            <p>Per-document server memory and eviction policy matter at scale; explain snapshot-before-evict before your interviewer asks about cold starts.</p>
            <CodeBlock language="text" code={`In-memory: document tree + op log tail (last N ops for fast catch-up)
On cold start: PostgreSQL snapshot + replay Cassandra ops since snapshot_index
Hot doc (200 editors): batch ops every 50ms; presence updates every 500ms
Eviction: LRU after 5 min idle, taking a snapshot before evict`} />
          </section>
          <section>
            <h3>Cursor &amp; Presence Sync</h3>
            <p>Cursor positions sent as ephemeral ops (not persisted to op log). Throttle to 10 updates/sec per user. Use CRDT-style position identifiers (not raw offsets) so cursors stay valid after concurrent inserts.</p>
          </section>
          <section>
            <h3>Offline to Reconnect Merge</h3>
            <p>Client buffers ops in IndexedDB while offline. On reconnect: send buffered ops with client_seq; server rebases against current doc version, returns transformed ops. Conflicts resolved automatically: user never sees a merge dialog for text edits.</p>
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
            <CodeBlock language="json" code={`// Client → Server: operation
{
  "type": "operation",
  "doc_id": "d_abc123",
  "client_seq": 42,
  "server_seq": 100,
  "ops": [
    { "type": "insert", "pos": 15, "content": "Hello", "attrs": {"bold": true} },
    { "type": "delete", "pos": 10, "len": 3 },
    { "type": "format", "pos": 5, "len": 10, "attrs": {"italic": true} }
  ]
}

// Server → Client (acknowledgement)
{ "type": "ack", "client_seq": 42, "server_seq": 105 }

// Presence updates
{ "type": "cursor", "user_id": "u_xyz", "cursor": { "pos": 42, "selection": { "start": 42, "end": 50 } } }`} />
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
  Partition Key: doc_id
  Clustering Key: seq_num (ASC)

  doc_id       TEXT
  seq_num      BIGINT
  user_id      TEXT
  op_type      TEXT  -- 'insert' | 'delete' | 'format'
  op_data      BLOB  -- Serialized operation (protobuf)
  timestamp    TIMESTAMP
  client_seq   INT`} />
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
HSET doc:session:{doc_id} user:{user_id} '{"cursor":42,"color":"#FF5733","connected_at":"..."}'

# Permission cache (TTL 5 min)
HSET doc:perms:{doc_id} user:{user_id} "editor"

# Document-to-server mapping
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
4. Replays all ops from Cassandra where seq_num > snapshot_seq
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
            <h3>CRDT Deep Dive (Recommended Approach)</h3>
            <CodeBlock language="text" code={`Using RGA (Replicated Growable Array):
  Each character = (uniqueID, value, isDeleted, parentID)
  UniqueID = (siteID, lamportClock), which is globally unique and totally ordered

Two inserts same parent: order by uniqueID (siteID tiebreak)
Result: deterministic on ALL replicas with no server needed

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
            <h3>Offline Editing & Sync</h3>
            <CodeBlock language="text" code={`1. User goes offline → all edits stored in IndexedDB/SQLite
2. Local CRDT state diverges from server
3. User comes back online:
   a. Client sends all buffered ops to server
   b. Server sends all ops since client's last_seen_seq
   c. CRDT merge: both sides apply all ops, ensuring convergence is guaranteed
   d. No manual conflict resolution needed (unlike Git)`} />
          </section>

          <section>
            <h3>Version History & Snapshotting</h3>
            <ul>
              <li>Snapshot every 100 ops or every 30 seconds</li>
              <li>Op log kept for 90 days (compliance)</li>
              <li>To view version at time T: find latest snapshot before T, replay ops to T</li>
              <li>Delta compression between adjacent snapshots (~90% reduction)</li>
            </ul>
          </section>

          <section>
            <h3>Real-Time Presence at Scale</h3>
            <CodeBlock language="text" code={`Problem: 200 users in a doc, each moving cursor → 40K msgs/sec
Solution:
- Cursor debouncing (client-side): throttle to 100ms intervals
- Cursor batching (server-side): aggregate all 200 positions, broadcast every 100ms
- 200 individual msgs/100ms → 1 batch msg/100ms → 200x reduction`} />
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>One collaboration server per active document (6 min)</li>
                  <li>WebSocket for ops; OT or CRDT for merge (7 min)</li>
                  <li>Local keystroke instant; remote op &lt; 200ms (6 min)</li>
                  <li>Version history via operation log compaction (6 min)</li>
                </ul>
              </li>
              <li>Lead with the OT vs CRDT decision as the defining architectural fork; state your recommendation and explain why, such as preferring CRDT for new systems.</li>
              <li>Explain how concurrent edits converge: OT transforms ops against each other on a central server, CRDT merges ops commutatively without coordination.</li>
              <li>Use WebSocket for real-time op delivery; batch cursor and presence updates to avoid 40K msgs/sec from 200 users moving cursors.</li>
              <li>Persist an append-only op log plus periodic snapshots, replaying ops from the latest snapshot for version history and crash recovery, integrating patterns from <Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">Event Sourcing and CQRS</Link>.</li>
              <li>Address offline editing: buffer ops locally, sync on reconnect, and rely on CRDT convergence (or OT replay) for conflict-free merge.</li>
              <li>Frame consistency using <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">CAP Theorem and Consistency Models</Link>, favoring availability and partition tolerance because brief edit conflicts are acceptable.</li>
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
            <p>Collaborative editing trades convergence guarantees against offline support; OT vs CRDT is the defining trade-off.</p>
            <CodeBlock language="text" code={`Operational Transformation (OT) in Google Docs:
  ✓ Compact representation (small operations)
  ✓ Works well for text (insert/delete are natural)
  ✗ Server is required as central coordinator
  ✗ Correctness is notoriously difficult to prove
  ✗ Complex to implement correctly for rich text

CRDT in Figma and Notion:
  ✓ Provably correct (mathematical guarantee of convergence)
  ✓ Works P2P (no central server required)
  ✓ Easier to reason about correctness
  ✗ Higher storage overhead (each character has metadata)
  ✗ Tombstones accumulate: ~30% of storage after heavy editing

Industry trend: CRDTs are winning for new systems.
For interviews: Mention both, recommend CRDT for new systems.`} />
          </section>

          <section>
            <h3>Document Snapshot Strategy: Frequency vs Storage Cost</h3>
            <CodeBlock language="text" code={`Snapshot every 1000 ops:
  Recovery: at most 999 ops to replay → acceptable (< 1 sec)
  Storage: manageable

Google Docs approach:
  - Every 1000 ops (automated)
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
