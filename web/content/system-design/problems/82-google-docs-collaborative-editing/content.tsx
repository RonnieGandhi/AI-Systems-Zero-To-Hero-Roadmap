import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";

const capacityRows = [
  { metric: "Total documents", value: "500M" },
  { metric: "DAU", value: "50M users" },
  { metric: "Concurrently active docs", value: "10M" },
  { metric: "Avg editors per active doc", value: "2-5 (up to 200 max)" },
  { metric: "Operations/sec (global)", value: "500K" },
  { metric: "Avg document size", value: "50 KB (text) + 500 KB (images/embeds)" },
  { metric: "Storage (docs)", value: "500M Ã— 550 KB = ~275 TB" },
  { metric: "Version history (30 days)", value: "~500 TB (with delta compression)" },
  { metric: "WebSocket connections", value: "20M concurrent" },
];

const faultToleranceRows = [
  { concern: "Collaboration server failure", solution: "Failover via ZooKeeper; new server loads latest snapshot + replays op log; clients reconnect with exponential backoff" },
  { concern: "Conflict resolution", solution: "OT/CRDT ensures all clients converge; no lost updates" },
  { concern: "Offline edits", solution: "Buffered in IndexedDB; merged via CRDT on reconnect" },
  { concern: "Data durability", solution: "Cassandra RF=3 for op log; periodic snapshots to PostgreSQL" },
  { concern: "Hot document overload", solution: "Batched presence updates; op batching; view-only mode above 200 editors" },
  { concern: "Exactly-once application", solution: "Client seq + server seq dedup prevents double-apply" },
];

export const content: ProblemContent = {
  slug: "82-google-docs-collaborative-editing",
  title: "Design Google Docs (Real-Time Collaborative Editing)",
  order: 82,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "â—ˆ",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Local keystroke reflected instantly; remote changes visible within 100â€“200ms</li>
          <li><strong>Consistency</strong>: All clients must eventually converge to the same document state (strong eventual consistency)</li>
          <li><strong>Availability</strong>: 99.99% â€” editing must work even if some servers are down</li>
          <li><strong>Scalability</strong>: Support 100M+ documents, up to 200 concurrent editors per document</li>
          <li><strong>Durability</strong>: Zero data loss â€” every accepted edit persisted</li>
          <li><strong>Conflict Resolution</strong>: Concurrent edits must merge automatically without user intervention</li>
          <li><strong>Offline Support</strong>: Edits queued locally and synced on reconnect</li>
          <li><strong>Security</strong>: End-to-end encryption in transit, RBAC, audit logs</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "âŠž",
      content: (
        <ContentTable headers={["Metric", "Value"]} rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "â¬¡",
      content: (
        <div className="stack-md">
          <AsciiDiagram diagram={architectureAscii} />

          <section>
            <h3>Core Design Decision: OT vs CRDT</h3>
            <ContentTable
              headers={["Aspect", "OT (Operational Transformation)", "CRDT (Conflict-free Replicated Data Type)"]}
              rows={[
                { aspect: "How it works", ot: "Transform concurrent ops relative to shared server sequence", crdt: "Each op carries unique IDs; merge is commutative, associative, idempotent" },
                { aspect: "Server required?", ot: "Yes â€” central server assigns canonical order", crdt: "No â€” can merge peer-to-peer" },
                { aspect: "Offline support", ot: "Harder (ops must be rebased)", crdt: "Natural (merge on reconnect)" },
                { aspect: "Used by", ot: "Google Docs (original), SharePoint", crdt: "Figma, Yjs, Automerge, Apple Notes" },
                { aspect: "Recommendation", ot: "Legacy", crdt: "Use CRDT for new systems â€” better offline, simpler reasoning" },
              ]}
            />
          </section>

          <section>
            <h3>Collaboration Server: Why One Per Document</h3>
            <ul>
              <li>Each active document is assigned to exactly ONE collaboration server</li>
              <li>Avoids distributed coordination for op ordering</li>
              <li>Server holds document state in memory for fast op processing</li>
              <li>If server dies â†’ another server loads latest snapshot + replays op log</li>
              <li>Consistent hashing or ZooKeeper assigns doc â†’ server</li>
            </ul>
          </section>

          <section>
            <h3>Document Session Lifecycle</h3>
            <CodeBlock language="text" code={`1. User opens doc â†’ WebSocket Gateway routes to assigned Collaboration Server
2. If doc not in memory â†’ Load latest snapshot from PostgreSQL
                        â†’ Replay ops from Cassandra since snapshot
                        â†’ Build in-memory state
3. User types â†’ Client generates op â†’ Sends via WebSocket
4. Server transforms â†’ Assigns seq_num â†’ Persists to op log â†’ Broadcasts
5. Periodically (every 100 ops or 30 sec) â†’ Write snapshot to PostgreSQL
6. Last user leaves â†’ After 5 min idle, evict doc from memory`} />
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "APIs",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>WebSocket Protocol (bidirectional)</h3>
            <CodeBlock language="json" code={`// Client â†’ Server: operation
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

// Server â†’ Client (acknowledgement)
{ "type": "ack", "client_seq": 42, "server_seq": 105 }

// Presence updates
{ "type": "cursor", "user_id": "u_xyz", "cursor": { "pos": 42, "selection": { "start": 42, "end": 50 } } }`} />
          </section>

          <section>
            <h3>REST APIs</h3>
            <CodeBlock language="text" code={`POST   /api/docs                         â†’ Create new document
GET    /api/docs/{doc_id}                â†’ Get document
DELETE /api/docs/{doc_id}                â†’ Delete document (soft delete)
GET    /api/docs/{doc_id}/history        â†’ Get version history
GET    /api/docs/{doc_id}/version/{v}    â†’ Get doc at specific version
POST   /api/docs/{doc_id}/restore/{v}   â†’ Restore to version v
POST   /api/docs/{doc_id}/share         â†’ Update sharing permissions
POST   /api/docs/{doc_id}/export?fmt=pdf â†’ Export document`} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Models",
      icon: "â—«",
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
            <h3>Redis â€” Active Sessions</h3>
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
      title: "Fault Tolerance & Deep Dives",
      icon: "â›¨",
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
  Server receives A's op first â†’ applies insert("X", 5) â†’ seq 101
  Server receives B's op (based on seq 100) â†’ must transform:
    B's delete(3) is transformed against A's insert(5)
    Since 3 < 5: delete(3) stays at 3
    BUT A's insert(5) vs B's delete(3): since 5 > 3, adjust to insert(4)
  
  Both clients converge to same state âœ“`} />
          </section>

          <section>
            <h3>CRDT Deep Dive (Recommended Approach)</h3>
            <CodeBlock language="text" code={`Using RGA (Replicated Growable Array):
  Each character = (uniqueID, value, isDeleted, parentID)
  UniqueID = (siteID, lamportClock) â€” globally unique, totally ordered

Two inserts same parent: order by uniqueID (siteID tiebreak)
Result: deterministic on ALL replicas â€” no server needed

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
      icon: "â—Ž",
      content: (
        <div className="stack-md">
          <section>
            <h3>Offline Editing & Sync</h3>
            <CodeBlock language="text" code={`1. User goes offline â†’ all edits stored in IndexedDB/SQLite
2. Local CRDT state diverges from server
3. User comes back online:
   a. Client sends all buffered ops to server
   b. Server sends all ops since client's last_seen_seq
   c. CRDT merge: both sides apply all ops â€” convergence guaranteed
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
            <CodeBlock language="text" code={`Problem: 200 users in a doc, each moving cursor â†’ 40K msgs/sec
Solution:
- Cursor debouncing (client-side): throttle to 100ms intervals
- Cursor batching (server-side): aggregate all 200 positions, broadcast every 100ms
- 200 individual msgs/100ms â†’ 1 batch msg/100ms â†’ 200Ã— reduction`} />
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Deep Dive: Engineering Trade-offs",
      icon: "â‡†",
      content: (
        <div className="stack-md">
          <section>
            <h3>OT vs CRDT â€” The Core Collaborative Editing Decision</h3>
            <CodeBlock language="text" code={`Operational Transformation (OT) â€” Google Docs:
  âœ“ Compact representation (small operations)
  âœ“ Works well for text (insert/delete are natural)
  âœ— Server is required as central coordinator
  âœ— Correctness is notoriously difficult to prove
  âœ— Complex to implement correctly for rich text

CRDT â€” Figma, Notion:
  âœ“ Provably correct (mathematical guarantee of convergence)
  âœ“ Works P2P (no central server required)
  âœ“ Easier to reason about correctness
  âœ— Higher storage overhead (each character has metadata)
  âœ— Tombstones accumulate: ~30% of storage after heavy editing

Industry trend: CRDTs are winning for new systems.
For interviews: Mention both, recommend CRDT for new systems.`} />
          </section>

          <section>
            <h3>Document Snapshot Strategy: Frequency vs Storage Cost</h3>
            <CodeBlock language="text" code={`Snapshot every 1000 ops:
  Recovery: at most 999 ops to replay â†’ acceptable (< 1 sec)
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
