import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Users", calculation: "Given (assumption documented in value)", value: "1B" },
  { metric: "Emails sent / day", calculation: "300B ÷ 86400", value: "300B (50% spam)" },
  { metric: "Emails received per user / day", calculation: "50 ÷ 86400", value: "50 (after spam filtering)" },
  { metric: "Avg email size", calculation: "Given (typical workload assumption)", value: "50 KB (body) + 200 KB avg attachment" },
  { metric: "Storage per user", calculation: "Given (assumption documented in value)", value: "15 GB" },
  { metric: "Total storage", calculation: "1B × 15 GB", value: "15 EB" },
  { metric: "Emails / sec (inbound)", calculation: "From Emails / day ÷ 86400 (+ peak factor in value)", value: "3.5M" },
  { metric: "Search queries / sec", calculation: "From Search queries / day ÷ 86400 (+ peak factor in value)", value: "100K" },
];

const emailSendFlow = `1. User clicks "Send" → POST /api/messages/send
2. Validate: recipients exist, attachment size < 25MB, rate limit check
3. Store email body + attachments to Blob Store (S3)
4. Store email metadata to Bigtable/Cassandra
5. Enqueue to send queue (Kafka topic: outgoing-emails)
6. SMTP Sender Worker picks up from queue:
   a. DNS MX lookup: recipient domain → find receiving mail server
   b. Open TLS connection to receiving server (STARTTLS)
   c. Authenticate: sign with DKIM key for sender's domain
   d. Transmit email via SMTP protocol
   e. Receiving server ACKs → mark as delivered
   f. If rejected → generate bounce (DSN) → deliver to sender's inbox
7. If temporary failure: retry with exponential backoff (1min → 72h)
   After 72h of retries → permanent failure → bounce to sender

Optimization for internal emails (sender@gmail → recipient@gmail):
   Skip SMTP entirely → directly store in recipient's mailbox → 100ms delivery`;

const incomingFlow = `1. External sender's MTA connects to our SMTP gateway (MX record)
2. SMTP handshake: EHLO, MAIL FROM, RCPT TO
3. Before accepting DATA:
   a. SPF check: is sender's IP authorized for their domain?
   b. Rate limiting: too many emails from this IP? → 421 temporary reject
   c. Recipient exists? → 550 user unknown if not
4. Accept DATA → email content streamed
5. DKIM verification: check cryptographic signature
6. DMARC evaluation: combine SPF + DKIM → pass/fail policy
7. Spam classification: ML model scores email (0-1)
   Score > 0.7 → spam folder; 0.3-0.7 → show warning; < 0.3 → inbox
8. Virus scan: check attachments for malware (ClamAV)
9. Store body to Blob Store, metadata to Bigtable
10. Index in Elasticsearch for search
11. Push notification to recipient (if enabled)
12. Return 250 OK to sender's MTA`;

const spamFilterLayers = `Layer 1: Connection-level filters (< 1ms per connection)
  - IP reputation: is this IP in known spammer lists? (Spamhaus ZEN)
  - Volume limits: > 1000 emails from this IP in last hour → rate limit
  - DNS checks: does IP reverse-resolve to a legitimate hostname?
  Catches: ~70% of spam before content inspection

Layer 2: Content analysis (10-50ms per email)
  - SPF/DKIM/DMARC: cryptographic proof of sender legitimacy
  - Spam rules: regex patterns, known spam phrases, HTML structure
  - URL analysis: links in email → check against phishing databases
  - Attachment scanning: ClamAV for malware
  Catches: additional ~20% of spam

Layer 3: ML classification (100-300ms per email)
  - NLP model: BERT fine-tuned on spam/ham corpus
  - Features: text, sender reputation, social graph, historical interaction
  - Score > 0.85 → spam folder; 0.5-0.85 → warning; < 0.5 → inbox
  Catches: additional ~9% of spam

Result: < 0.1% false positive rate (legitimate email marked as spam)`;

const storageArch = `Gmail stores 100B+ emails for 1B+ users.

Option 1: Bigtable (Google's actual choice) ⭐
  Row key: {user_id}#{reverse_timestamp}#{email_id}
  ✓ Single-key prefix scan gives inbox in order
  ✓ Horizontally scalable to exabytes
  ✓ No sorting needed
  ✗ No secondary indexes → search requires Elasticsearch sidecar

Option 2: Cassandra
  Partition key: user_id, Clustering: received_at DESC, email_id
  ✓ Handles mailbox queries well
  ✗ 2GB partition limit → need bucket partitioning by (user_id, year_month)

Option 3: Sharded MySQL (Hotmail/Outlook approach)
  ✓ Familiar, ACID
  ✗ Cross-shard queries expensive
  ✗ Schema migrations painful

Decision: Cassandra for mailbox + Elasticsearch for search`;

const attachmentDedup = `Content-addressable storage (dedup):
  1. Compute SHA-256 of attachment
  2. Check blob store: exists(sha256) → return existing blob_id
  3. If not exists → upload new blob, store with sha256 as key
  4. Email metadata references blob_id
  
  Result: 50K emails referencing same PDF → 1 S3 object (10 MB)
  Dedup ratio for corporate email: typically 60-80%

Challenges:
  - Reference counting: INCR/DECR blob_refs:{sha256}
  - Cross-tenant privacy: encrypt each blob with tenant-specific key
  - Corruption: verify SHA-256 on read, auto-heal from replica`;

const emailApi = `# Email operations
GET    /api/messages?label=INBOX&page_token=...    → List emails
GET    /api/messages/{id}                          → Get email
POST   /api/messages/send                          → Send email
PUT    /api/messages/{id}/labels                   → Add/remove labels
PUT    /api/messages/{id}/read                     → Mark read/unread
DELETE /api/messages/{id}                          → Move to trash
POST   /api/messages/{id}/reply                    → Reply
POST   /api/messages/{id}/forward                  → Forward
GET    /api/threads/{thread_id}                    → Get thread
GET    /api/messages/search?q=from:alice+subject:meeting  → Full-text search`;



const commonApiErrors = buildApiErrors(["queue"], []);
export const content: ProblemContent = {
  slug: "93-email-service-gmail",
  category: "messaging",
  difficulty: "hard",
  companies: ["Google", "Microsoft", "Yahoo", "Fastmail"],
  apiErrorDomains: ["queue"],
  relatedConcepts: ["17-message-queues-fundamentals", "09-sharding-and-partitioning", "21-storage-types-block-file-object", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "93-email-service-gmail",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "SMTP ingest → queue → blob storage + metadata. Thread by References header.",
      "arch50": "1B users, 3.5M emails/sec inbound, 15 EB storage. Spam filter before inbox.",
      "arch75": "Sharding by user_id, Elasticsearch search, attachment blob store, SPF/DKIM/DMARC."
    },
    "preamble": {
      "prompt": "Design a Gmail-scale email service for 1B users handling 3.5M inbound emails/sec, 100K search queries/sec, and 15 EB of mailbox storage with spam filtering and threading.",
      "clarifyingQuestions": [
        { "question": "Strong consistency on send (email must not be lost) or eventual for reads?", "why": "Send path needs durability guarantee; inbox read can tolerate seconds of lag." },
        { "question": "How is mailbox data sharded — by user_id or geographic region?", "why": "1B users × 15 GB = 15 EB; single shard impossible." },
        { "question": "Spam filtering inline (delay delivery) or async (deliver then move to spam)?", "why": "50% of 3.5M emails/sec are spam; inline adds latency to clean mail." },
        { "question": "Search over full email body or metadata only?", "why": "100K search queries/sec needs inverted index; full-text at 15 EB is expensive." }
      ],
      "inScope": [
        "SMTP relay",
        "Mailbox storage",
        "Search indexing",
        "Spam filtering (Bayesian + ML)",
        "Threading",
        "Attachment storage"
      ],
      "outOfScope": [
        "Detailed frontend/UI pixel implementation",
        "Org structure, staffing, and hiring plan"
      ],
      "assumptions": [
        "Clarify scale (DAU, QPS, data volume) for email service gmail in the first 5 minutes",
        "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
        "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
      ]
    },
    "probes": [
      { "question": "How would you design SMTP relay?", "answer": "Invariant: every inbound email is accepted and queued without loss. SMTP gateway receives on port 25/587, validates sender (SPF/DKIM), enqueues to Kafka topic incoming-emails (partition by recipient domain). 3.5M emails/sec inbound. Async workers process queue: spam check → store → index → notify. Outbound: enqueue to outgoing-emails, SPF/DKIM/DMARC signing, rate limit per sender. Alternative (sync processing) blocks SMTP connection for seconds per email.", "level": "senior" },
      { "question": "How would you design mailbox storage?", "answer": "Invariant: user's emails are durable and retrievable instantly. Shard by user_id (1B users across 10K shards). Metadata in PostgreSQL (subject, from, date, labels, thread_id). Body + attachments in blob store (S3-style, 15 EB total). 15 GB/user average. Hot cache (Redis) for recent 100 emails. Alert on shard storage > 80% capacity.", "level": "senior" },
      { "question": "How would you design search indexing?", "answer": "Invariant: search returns relevant results in < 200ms. Elasticsearch per-shard inverted index on subject + body + sender. Index on ingest (async, < 5s lag). 100K search queries/sec. User-scoped index (no cross-user search). Query: shard by user_id → local ES query → merge. Alternative (scan all emails) breaks at 15 GB/user.", "level": "senior" },
      { "question": "How would you design spam filtering (Bayesian + ML)?", "answer": "Invariant: spam never reaches inbox; legitimate mail never goes to spam. Layer 1: RBL (real-time blocklist) < 1ms. Layer 2: Bayesian classifier on headers + content < 10ms. Layer 3: ML model (TensorFlow) for borderline < 50ms. 50% of 3.5M/sec filtered. False positive rate < 0.01% (legitimate mail in spam = user churn). User 'not spam' feedback retrains model.", "level": "staff" },
      { "question": "How would you design threading?", "answer": "Invariant: related emails appear as one conversation. Thread ID from References/In-Reply-To headers (RFC 5322). Fallback: subject match (strip Re:/Fwd:) + same participants within 7 days. Thread metadata: message count, participants, last message date. Display as collapsed conversation in inbox. 50 emails/user/day × threading reduces inbox clutter to ~15 conversations.", "level": "staff" },
      { "question": "What is the first thing that breaks as traffic grows 10×?", "answer": "Blob storage for attachments — 3.5M emails/sec × 200 KB avg attachment = 700 GB/sec write throughput. Fix: attachment dedup by content hash (many forwards share same attachment), tiered storage (hot SSD for 30 days, cold for older), separate attachment service from email metadata. Alert on blob write latency p99 > 100ms.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1 — Basic email", "description": "SMTP server + PostgreSQL mailbox + web UI. Single region. No search.", "components": ["SMTP gateway", "PostgreSQL mailbox", "Web UI", "Basic spam filter (RBL)"], "trigger": "Users need search or storage exceeds single DB" },
      { "phase": "Phase 2 — Gmail-scale", "description": "Kafka ingest pipeline, sharded storage, Elasticsearch search, ML spam filter. 1B users.", "components": ["Kafka ingest", "Sharded blob store", "Elasticsearch per shard", "ML spam classifier"], "trigger": "Search latency > 500ms or spam false positive rate spikes" },
      { "phase": "Phase 3 — Global email", "description": "Multi-region mail routing, attachment dedup, threading, 15 EB storage with tiering.", "components": ["Multi-region SMTP", "Attachment dedup service", "Threading engine", "Storage tiering (hot/cold)"], "trigger": "Compliance requires data residency or storage cost unsustainable" }
    ],
    "operational": {
      "slos": [
        { "metric": "Email delivery latency (send to inbox)", "target": "< 5 seconds p99", "rationale": "3.5M inbound/sec; users expect near-instant delivery for clean mail" },
        { "metric": "Search latency p99", "target": "< 200ms", "rationale": "100K search queries/sec" },
        { "metric": "Spam false positive rate", "target": "< 0.01%", "rationale": "Legitimate mail in spam folder causes user churn" },
        { "metric": "Email durability", "target": "99.999999999% (11 nines)", "rationale": "Lost email is unacceptable; Kafka + blob replication" }
      ],
      "incidents": [
        { "scenario": "Spam filter model regression", "detection": "Inbox spam rate spikes 3× or user 'not spam' reports increase", "mitigation": "Auto-rollback ML model; switch to Bayesian-only; quarantine borderline to review queue" },
        { "scenario": "Mailbox shard full", "detection": "User cannot receive mail; shard storage > 95%", "mitigation": "Migrate users to new shard; enforce storage quota; compress old emails" },
        { "scenario": "Kafka ingest consumer lag", "detection": "Email delivery latency > 30s; consumer lag > 5 min", "mitigation": "Scale Kafka consumers; increase partitions; temporarily defer search indexing to prioritize delivery" }
      ],
      "costDrivers": ["Blob storage (15 EB at ~15 GB/user)", "Elasticsearch index storage and compute", "Kafka cluster (3.5M messages/sec)", "ML spam classification GPU inference"],
      "multiRegion": "Mail routed to user's home region (data residency). SMTP gateway in each region. Cross-region delivery via internal relay. Blob storage regional with cross-region replication for DR. Search index co-located with mailbox shard."
    }
  } as any,
  title: "Design an Email Service (like Gmail)",
  order: 93,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Ask your interviewer which Gmail features are in scope — send/receive and inbox are table stakes, but search, threading, and spam filtering each add a major subsystem. Confirm attachment size limits and whether external SMTP interoperability is required.</p>
          <ul>
            <li><strong>Send and receive emails</strong> (SMTP) with attachments (up to 25 MB)</li>
            <li><strong>Inbox, Sent, Drafts, Spam, Trash</strong> folders + custom labels/folders</li>
            <li><strong>Full-text search</strong> across all emails (subject, body, sender, attachments)</li>
            <li><strong>Conversation threading</strong>: group related emails into threads</li>
            <li><strong>Spam filtering</strong> using ML + rule-based system</li>
            <li><strong>Push notifications</strong> for new emails</li>
            <li><strong>Rich text compose</strong> (HTML email) with inline images</li>
            <li><strong>Contact management</strong> and autocomplete</li>
            <li><strong>Filters and rules</strong>: auto-label, auto-archive, auto-forward</li>
            <li><strong>Calendar integration</strong> (event invitations, RSVP)</li>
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
          <p>Durability is the headline NFR — once you accept an email for delivery, it must never disappear. Call out the read-heavy ratio (inbox loads vs sends) early; it justifies separating metadata index from blob storage.</p>
          <ul>
            <li><strong>High Availability</strong>: 99.99%: email is mission-critical</li>
            <li><strong>Durability</strong>: Zero email loss (once accepted for delivery)</li>
            <li><strong>Low Latency</strong>: Email delivery &lt; 5 seconds (within same system)</li>
            <li><strong>Search Performance</strong>: Full-text search &lt; 500ms across millions of emails</li>
            <li><strong>Scalability</strong>: 1B+ users, 100B+ stored emails</li>
            <li><strong>Security</strong>: TLS in transit, encryption at rest, phishing detection</li>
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
          <p>Work through storage and ingest rate before picking a database — at 1B users and 100B+ emails, metadata sharding and blob tiering matter more than micro-optimizing a single query.</p>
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
            <p className="text-sm text-muted">In the room: bodies in object storage, metadata in a sharded index — inbox loads never scan full message text across billions of rows.</p>
          </div>

          <p>Walk the diagram as two pipelines: outbound send (compose → queue → SMTP relay) and inbound receive (MX gateway → Kafka → spam filter → storage). We keep bodies in object storage and metadata in a sharded index so inbox loads never scan full message text.</p>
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
          <p>Deep dives here follow the mail lifecycle — send path, receive path, then spam and push. Interviewers often pivot to threading or search; have Elasticsearch per-user sharding ready as a follow-up.</p>
          <section>
            <h3>Email Send Flow</h3>
            <CodeBlock language="text" code={emailSendFlow} />
          </section>

          <section>
            <h3>Incoming Email Flow (SMTP Receive)</h3>
            <CodeBlock language="text" code={incomingFlow} />
          </section>

          <section>
            <h3>Spam Filtering Architecture</h3>
            <CodeBlock language="text" code={spamFilterLayers} />
          </section>

          <section>
            <h3>Push vs Pull (IMAP IDLE vs Polling)</h3>
            <p>IMAP IDLE: server holds connection open, pushes EXISTS notification. Google Sync: FCM (Android) / APNs (iOS) for battery-efficient push. Web client: WebSocket for real-time inbox updates.</p>
          </section>

          <section>
            <h3>SPF, DKIM, DMARC</h3>
            <p>SPF: DNS record listing authorized IPs for a domain. DKIM: Cryptographic signature in email header. DMARC: Policy telling receivers what to do if SPF/DKIM fails (reject/quarantine).</p>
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
          <p>Gmail-style APIs are REST for the client; SMTP/IMAP are separate ingress paths. Mention idempotency on send and cursor-based pagination on list — interviewers probe duplicate-send and inbox-sync edge cases.</p>
          <section>
            <CodeBlock language="http" code={emailApi} />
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
            <h3>Email Metadata (Bigtable / Cassandra)</h3>
            <CodeBlock language="text" code={`Row key: user_id#reverse_timestamp#email_id
  (reverse timestamp: newest emails first)
Columns: subject, from, to[], cc[], bcc[], snippet,
  thread_id, labels[], is_read, is_starred,
  has_attachment, body_blob_ref, attachment_refs[]`} />
          </section>
          <section>
            <h3>Conversation Threading</h3>
            <p>Thread ID = hash of normalized subject + participants. OR use In-Reply-To and References headers (RFC 2822). Thread view: fetch all emails with same thread_id, sort by date.</p>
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
            <h3>Email Delivery Guarantees</h3>
            <p>SMTP RFC 5321: once a server ACKs receipt, it MUST deliver or bounce. Accepted ? persisted to durable queue (Kafka, RF=3) before ACK. If downstream fails ? retry with exponential backoff (up to 72h). Never silently drop an email.</p>
          </section>
          <section>
            <h3>Data Loss Prevention</h3>
            <ul>
              <li>Blob Store: 3× replication across AZs (11-nines durability)</li>
              <li>Metadata: Bigtable/Cassandra RF=3, quorum writes</li>
              <li>Search index: rebuilt from metadata + blob store (source of truth)</li>
              <li>Backup: incremental snapshots to cold storage (weekly)</li>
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
          <section>
            <h3>Email Deduplication</h3>
            <CodeBlock language="text" code={attachmentDedup} />
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Federated SMTP model: anyone can run an MTA (5 min)</li>
                  <li>Ingest: MTA → spam filter → blob storage pipeline (6 min)</li>
                  <li>Bodies in blob storage; metadata in sharded index (5 min)</li>
                  <li>Spam filtering as critical infrastructure (5 min)</li>
                  <li>Attachment dedup via content hash (4 min)</li>
                </ul>
              </li>
              <li>Explain the federated SMTP model: anyone can run an MTA — your system is one node in a global store-and-forward network, not a closed platform.</li>
              <li>Separate ingest (MTA receives → spam filter → blob store + metadata) from delivery (MDA pushes to user mailbox) — different scaling profiles.</li>
              <li>Store email bodies in blob storage; metadata (headers, labels, thread ID) in a wide-column store optimized for user-scoped queries.</li>
              <li>Spam filtering is critical infrastructure — 50%+ of all email is spam; multi-layer scoring (DNSBL, Bayesian, ML) runs before inbox delivery.</li>
              <li>Attachment dedup via content hash — identical files across millions of emails stored once, saving 30–50% blob storage.</li>
              <li>Search index rebuilt from metadata + blob pointers — the blob store is source of truth, not the index.</li>
              <li>Common pitfall: storing full MIME bodies in the search database — bloated indexes and slow queries; bodies belong in object storage.</li>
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
          <p>Email systems trade storage cost against search speed — cold object storage vs hot metadata indexes.</p>
          <section>
            <h3>Storage Architecture: Bigtable vs Cassandra vs Sharded MySQL</h3>
            <CodeBlock language="text" code={storageArch} />
            <p>
              <strong>Interview alignment:</strong> metadata probes reference PostgreSQL for relational queries (labels, threads);
              at Gmail scale the mailbox hot path uses wide-column storage (Cassandra/Bigtable) for write-heavy per-user partitions — PostgreSQL handles account metadata, Cassandra/Bigtable handles message rows.
            </p>
          </section>

          <section>
            <h3>Why Email Architecture Is Unique</h3>
            <ul>
              <li>Federated protocol: anyone can run an SMTP server (unlike WhatsApp)</li>
              <li>Store-and-forward: emails may bounce through multiple MTAs</li>
              <li>Spam: 50%+ of all email is spam → filtering is critical infrastructure</li>
              <li>Standards: 40+ years of RFCs → backward compatibility constraints</li>
              <li>No real-time: unlike chat, email is async (seconds to hours delivery)</li>
              <li>Delivery guarantee: RFC mandates no silent drops → bounce on failure</li>
            </ul>
          </section>
        </div>
      ),
    },
  ],
};
