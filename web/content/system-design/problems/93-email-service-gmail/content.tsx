import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Users", calculation: "Given (assumption documented in value)", value: "1B" },
  { metric: "Emails sent / day", calculation: "300B ÷ 86400", value: "300B (50% spam)" },
  { metric: "Emails received per user / day", calculation: "50 ÷ 86400", value: "50 (after spam filtering)" },
  { metric: "Avg email size", calculation: "Given (typical workload assumption)", value: "50 KB (body) + 200 KB avg attachment" },
  { metric: "Storage per user", calculation: "Given (assumption documented in value)", value: "15 GB" },
  { metric: "Total storage", calculation: "1B x 15 GB", value: "15 EB" },
  { metric: "Emails / sec (inbound)", calculation: "From Emails / day ÷ 86400 (+ peak factor in value)", value: "3.5M" },
  { metric: "Search queries / sec", calculation: "From Search queries / day ÷ 86400 (+ peak factor in value)", value: "100K" },
];

const emailSendFlow = `1. User clicks "Send" -> POST /api/messages/send
2. Validate: recipients exist, attachment size < 25MB, rate limit check
3. Store email body and attachments to Blob Store (S3 or GCS)
4. Store email metadata to Bigtable or Cassandra
5. Enqueue to send queue (Kafka topic: outgoing-emails)
6. SMTP Sender Worker picks up message from queue:
   a. DNS MX lookup: resolve recipient domain to locate receiving mail server
   b. Open TLS connection to receiving server using STARTTLS
   c. Authenticate: sign message headers with DKIM private key for sender domain
   d. Transmit email via standard SMTP commands
   e. Receiving server acknowledges receipt -> mark message as delivered
   f. If rejected -> generate delivery status notification (DSN bounce) to sender
7. On transient failure: retry with exponential backoff (from 1 minute up to 72 hours)
   After 72 hours of unsuccessful retries -> mark permanent failure and bounce to sender

Optimization for internal delivery (sender@gmail to recipient@gmail):
   Bypass external SMTP entirely, writing directly into recipient mailbox with ~100ms latency.`;

const incomingFlow = `1. External sender MTA establishes connection to our SMTP gateway (advertised via MX records).
2. Execute standard SMTP handshake: EHLO, MAIL FROM, and RCPT TO.
3. Pre-data validation checks:
   a. SPF verification: confirm whether the sending IP is authorized for the sender domain.
   b. Ingress rate limiting: if connection limits are exceeded, return temporary 421 code.
   c. Recipient mailbox validation: return 550 User Unknown if address does not exist.
4. Accept DATA payload, streaming email MIME content directly.
5. Verify DKIM cryptographic signature using sender DNS public key.
6. Evaluate DMARC alignment combining SPF and DKIM validation outcomes.
7. Execute multi-tier spam and phishing classification models:
   Score > 0.7 routes to Spam folder; 0.3 to 0.7 displays security banner; < 0.3 routes to Inbox.
8. Scan attachments for malicious payloads and viruses using streaming antimalware engines.
9. Persist MIME body to distributed Blob Store and write metadata to Bigtable.
10. Index searchable tokens asynchronously into Elasticsearch cluster.
11. Dispatch real-time push notification to active recipient devices.
12. Return 250 OK acknowledgment to sending MTA.`;

const spamFilterLayers = `Layer 1: Connection-level filters (< 1ms per connection)
  - IP reputation: verify against established DNS-based blocklists (Spamhaus ZEN).
  - Volume anomaly detection: throttle connections exceeding 1,000 emails per hour from single IP.
  - Forward-confirmed reverse DNS: ensure sending IP reverses to a legitimate hostname.
  Catches: ~70% of inbound spam volume before payload inspection.

Layer 2: Content and cryptographic analysis (10 to 50ms per email)
  - SPF, DKIM, and DMARC verification: authenticate sender identity and domain ownership.
  - Heuristic rules: scan for known phishing text fragments, deceptive HTML, and obfuscated links.
  - URL intelligence: compare embedded links against real-time malicious domain registries.
  - Attachment analysis: scan binary attachments for malware signatures.
  Catches: additional ~20% of inbound spam.

Layer 3: Machine learning classification (100 to 300ms per email)
  - Deep learning NLP: fine-tuned transformer model evaluating subject and body semantics.
  - Behavioral features: sender domain age, historical user interaction graph, and click ratios.
  - Confidence scoring: score > 0.85 moves to spam, 0.50 to 0.85 flags warning, < 0.50 routes to inbox.
  Catches: additional ~9% of sophisticated spam.

Cumulative outcome: achieves a false positive rate below 0.01% on legitimate messages.`;

const storageArch = `Scale requirement: 100B+ emails stored across 1B+ active user accounts.

Option 1: Wide-Column Storage (Bigtable or Cassandra) [Preferred]
  Row key format: user_id:reverse_timestamp:email_id
  - Single-key prefix scans retrieve the user inbox in descending chronological order.
  - Linearly scales storage capacity across petabytes and exabytes.
  - Eliminates costly real-time sorting operations during inbox listing.
  - Limitation: requires auxiliary inverted search index (Elasticsearch) for text search.

Option 2: Sharded Relational Database (MySQL or PostgreSQL)
  - Strict ACID guarantees and expressive join capabilities for labels and folders.
  - Cross-shard rebalancing and schema migrations become operational liabilities at scale.
  - High write amplification under massive inbound email streams.

Design choice: Cassandra or Bigtable manages mailbox message rows, S3 stores MIME blobs, and Elasticsearch powers full-text queries.`;

const attachmentDedup = `Content-addressable storage (attachment deduplication):
  1. Compute cryptographic SHA-256 digest of attachment binary payload.
  2. Query metadata index: if digest exists, link email to existing blob_id.
  3. If digest does not exist, upload payload to Blob Store using the digest as the key.
  4. Write attachment reference pointer into the email metadata row.
  
  Impact: 50,000 corporate users receiving the same 10 MB PDF store only 1 object copy in S3.
  Typical deduplication savings across enterprise swarms: 60% to 80% of attachment storage.

Operational controls:
  - Reference counting: atomic counter increments and decrements track active references before deletion.
  - Privacy and multitenancy: payloads encrypted with envelope keys to maintain tenant isolation.
  - Integrity validation: verify SHA-256 hashes on read, repairing anomalies from secondary replicas.`;

const emailApi = `# Mailbox and message operations
GET    /api/messages?label=INBOX&page_token=...    -> List emails with cursor pagination
GET    /api/messages/{id}                          -> Retrieve email metadata and snippet
POST   /api/messages/send                          -> Submit new email for outbound delivery
PUT    /api/messages/{id}/labels                   -> Mutate labels (add or remove)
PUT    /api/messages/{id}/read                     -> Update read and unread status flags
DELETE /api/messages/{id}                          -> Soft-delete email by moving to Trash
POST   /api/messages/{id}/reply                    -> Create in-thread reply
POST   /api/messages/{id}/forward                  -> Forward email with attachment references
GET    /api/threads/{thread_id}                    -> Retrieve complete conversation thread
GET    /api/messages/search?q=from:alice+subject:meeting  -> Search messages via inverted index`;

const commonApiErrors = buildApiErrors(["queue"], []);
export const content: ProblemContent = {
  slug: "93-email-service-gmail",
  quickCard: {
    kind: "hld",
    archetype: "A store-and-forward mail pipeline where SMTP 250 OK means the message is durable. Bodies sit in blob storage, metadata in a user-sharded wide-column store.",
    decisions: [
      { choice: "Wide-column rows keyed `user_id:reverse_timestamp:email_id`", why: "One prefix scan returns a user's inbox newest first, and storage scales to exabytes with no real-time sorting." },
      { choice: "Bodies and attachments in blob storage, not the index", why: "Inbox loads never scan message text, and Elasticsearch can be rebuilt from blob pointers and metadata." },
      { choice: "Persist to Kafka with RF=3 before the 250 OK", why: "Once the gateway accepts a message it owns delivery or a bounce, so the acknowledgment must follow durable storage." },
      { choice: "Three-layer spam filter ordered by cost", why: "Connection checks under 1ms catch about 70% of spam, so the 100 to 300ms ML layer handles only what remains." },
      { choice: "SHA-256 content-addressed attachments", why: "Identical files map to one blob under reference counting, so 50,000 recipients of one 10 MB PDF cost a single copy." },
    ],
    numbers: [
      { label: "inbound emails per second", value: "3.5M" },
      { label: "search queries per second", value: "100K" },
      { label: "total mailbox storage", value: "15 EB" },
      { label: "email durability target", value: "99.999999999%" },
    ],
    failures: [
      { what: "Spam model regression floods inboxes", fix: "Roll back model weights, fall back to rule-based Bayesian filtering, and quarantine borderline messages for review." },
      { what: "Mailbox shard passes 95% disk and returns 452", fix: "Split shard ranges, rebalance users onto new nodes, and enforce storage quotas." },
      { what: "Kafka ingest consumer lag passes 5 minutes", fix: "Autoscale consumer workers, add partitions, and defer search indexing so inbox delivery goes first." },
    ],
    followUps: [
      "Sender and recipient are both on your service. How do you skip external SMTP and what latency do you expect?",
      "How do you thread replies when `In-Reply-To` and `References` headers are missing?",
      "How do you delete a deduplicated attachment without breaking other emails that point at it?",
    ],
  },
  category: "messaging",
  difficulty: "hard",
  companies: ["Google", "Microsoft", "Yahoo", "Fastmail"],
  apiErrorDomains: ["queue"],
  relatedConcepts: ["17-message-queues-fundamentals", "09-sharding-and-partitioning", "21-storage-types-block-file-object", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "93-email-service-gmail",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "SMTP ingest -> queue -> blob storage + metadata. Thread by References header.",
      "arch50": "1B users, 3.5M emails/sec inbound, 15 EB storage. Spam filter before inbox.",
      "arch75": "Sharding by user_id, Elasticsearch search, attachment blob store, SPF/DKIM/DMARC."
    },
    "preamble": {
      "prompt": "Design a Gmail-scale email service for 1B users handling 3.5M inbound emails/sec, 100K search queries/sec, and 15 EB of mailbox storage with spam filtering and threading.",
      "clarifyingQuestions": [
        { "question": "Strong consistency on send (email must not be lost) or eventual for reads?", "why": "The send path requires strict durability guarantees, whereas inbox reads tolerate seconds of replication lag." },
        { "question": "How is mailbox data sharded: by user_id or geographic region?", "why": "Storing 15 GB for 1B users totals 15 EB, making single-cluster sharding impossible." },
        { "question": "Spam filtering inline (delay delivery) or async (deliver then move to spam)?", "why": "More than 50% of inbound volume is spam; inline scoring protects inbox integrity but adds processing latency." },
        { "question": "Search over full email body or metadata only?", "why": "Sustaining 100K search QPS across 15 EB of text requires dedicated inverted indexes partitioned by user." }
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
        "Standard reliability target 99.9% to 99.99% unless problem implies higher (payments, booking)",
        "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
      ]
    },
    "probes": [
      { "question": "How would you design SMTP relay?", "answer": "The core invariant is that every inbound email must be acknowledged only after durable persistence to prevent data loss. Edge SMTP gateways receive connections on port 25, validate sender IP via SPF, and immediately enqueue the raw message payload to a Kafka topic partitioned by recipient domain. Processing workers consume from Kafka asynchronously to perform spam filtering, write message bodies to object storage, index metadata, and notify client applications. For outbound mail, workers sign payloads with DKIM, perform DNS MX lookups, and execute STARTTLS connections to recipient servers with exponential backoff up to 72 hours.", "level": "senior" },
      { "question": "How would you design mailbox storage?", "answer": "The invariant is that user mailbox data remains durable and retrievable in under 100ms. Storage shards by user_id across a distributed cluster. Message metadata resides in a wide-column store like Cassandra or Bigtable using composite keys (user_id, reverse_timestamp, email_id) to support fast reverse-chronological pagination. Full email bodies and attachments live in distributed object storage like S3 or GCS, accumulating 15 EB total across 1B accounts. Redis caches the top 100 inbox summaries per user to handle high-frequency reads.", "level": "senior" },
      { "question": "How would you design search indexing?", "answer": "The invariant is returning relevant full-text results within 200ms without scanning object storage. An asynchronous ingestion pipeline tokenizes subject lines, sender headers, and message bodies into Elasticsearch indexes partitioned by user_id shard. When a user submits a search query, the gateway routes directly to the specific shard hosting that user's index, completely eliminating distributed fan-out queries across unrelated users. The inverted index updates within 5 seconds of message arrival.", "level": "senior" },
      { "question": "How would you design spam filtering (Bayesian + ML)?", "answer": "The invariant is eliminating spam without false-positively misclassifying critical business correspondence. Ingestion applies a three-layer scoring pipeline: first, connection-level IP reputation and DNSBL checks reject 70% of bot traffic in under 1ms; second, cryptographic SPF, DKIM, and DMARC checks validate sender domains; third, deep learning NLP models classify text semantics and link destinations in 100ms. Out of 3.5M inbound emails per second, over 50% are discarded or routed to spam folders with a false-positive rate under 0.01%.", "level": "staff" },
      { "question": "How would you design threading?", "answer": "The invariant is grouping causally linked messages into a single conversational view. When an email arrives, the parser inspects RFC 5322 In-Reply-To and References headers to extract ancestor message IDs. If headers are absent, a fallback heuristic matches normalized subject strings after stripping Re: and Fwd: prefixes with identical participant sets within a 7-day rolling window. All messages in a thread share a stable thread_id, compressing 50 daily emails into approximately 15 navigable conversations.", "level": "staff" },
      { "question": "What is the first thing that breaks as traffic grows 10x?", "answer": "Attachment blob storage throughput exhaustion. Scaling to 3.5M emails/sec with an average 200 KB attachment requires 700 GB/sec of continuous write throughput. Remediation requires content-addressable deduplication based on SHA-256 payload hashes, storage tiering moving objects older than 30 days to cold archive pools, and isolating attachment transfer endpoints from transactional metadata pipelines, with alerts triggering if blob write p99 latencies exceed 100ms.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1: Basic Email", "description": "SMTP server + PostgreSQL mailbox + web UI. Single region. No search.", "components": ["SMTP gateway", "PostgreSQL mailbox", "Web UI", "Basic spam filter (RBL)"], "trigger": "Users need search or storage exceeds single DB" },
      { "phase": "Phase 2: Gmail Scale", "description": "Kafka ingest pipeline, sharded storage, Elasticsearch search, ML spam filter. 1B users.", "components": ["Kafka ingest", "Sharded blob store", "Elasticsearch per shard", "ML spam classifier"], "trigger": "Search latency > 500ms or spam false positive rate spikes" },
      { "phase": "Phase 3: Global Email", "description": "Multi-region mail routing, attachment dedup, threading, 15 EB storage with tiering.", "components": ["Multi-region SMTP", "Attachment dedup service", "Threading engine", "Storage tiering (hot/cold)"], "trigger": "Compliance requires data residency or storage cost unsustainable" }
    ],
    "operational": {
      "slos": [
        { "metric": "Email delivery latency (send to inbox)", "target": "< 5 seconds p99", "rationale": "At 3.5M inbound emails/sec, users expect near-instantaneous delivery for clean mail." },
        { "metric": "Search latency p99", "target": "< 200ms", "rationale": "Sustains 100K full-text search queries per second across exabytes of indexed text." },
        { "metric": "Spam false positive rate", "target": "< 0.01%", "rationale": "Misclassifying legitimate mail into the spam folder causes severe user trust erosion." },
        { "metric": "Email durability", "target": "99.999999999% (11 nines)", "rationale": "Dropping user email is unacceptable, requiring triple-replicated message queues and blob storage." }
      ],
      "incidents": [
        { "scenario": "Spam filter model regression", "detection": "Inbox spam reports spike 3x or legitimate user 'not spam' submissions surge.", "mitigation": "Instantly rollback machine learning model weights, fall back to rule-based Bayesian filtering, and quarantine borderline messages for review." },
        { "scenario": "Mailbox shard full", "detection": "Users assigned to a specific shard receive 452 storage full errors as disk utilization clears 95%.", "mitigation": "Split shard ranges, rebalance user partitions to newly provisioned nodes, and enforce storage quota limits." },
        { "scenario": "Kafka ingest consumer lag", "detection": "Email delivery lag exceeds 30 seconds as consumer group lag climbs past 5 minutes.", "mitigation": "Autoscale Kafka consumer workers, add partitions to ingest topics, and temporarily defer search indexing to prioritize inbox delivery." }
      ],
      "costDrivers": ["Blob storage (15 EB at ~15 GB/user)", "Elasticsearch index storage and compute", "Kafka cluster (3.5M messages/sec)", "ML spam classification GPU inference"],
      "multiRegion": "Mail is routed to the user's registered home region to satisfy data residency regulations. Regional SMTP gateways accept incoming mail and transfer it across internal backbones if the recipient resides elsewhere. Blob storage replicates cross-region for disaster recovery."
    }
  },
  title: "Design an Email Service (like Gmail)",
  order: 93,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Ask your interviewer which Gmail features are in scope, because while send/receive and inbox are table stakes, search, threading, and spam filtering each introduce major subsystems. Confirm attachment size limits and whether external SMTP interoperability is required.</p>
          <ul>
            <li><strong>Send and receive emails</strong> via standard SMTP protocol with attachments up to 25 MB</li>
            <li><strong>Folder and label organization</strong>: Inbox, Sent, Drafts, Spam, Trash, and user-defined labels</li>
            <li><strong>Full-text search</strong> across subjects, message bodies, sender identities, and attachment contents</li>
            <li><strong>Conversation threading</strong>: Group related replies into a cohesive chronological thread</li>
            <li><strong>Spam and phishing defense</strong> combining heuristic rules and deep learning models</li>
            <li><strong>Real-time push notifications</strong> alerting mobile and web clients of incoming messages</li>
            <li><strong>Rich text composition</strong> supporting HTML formatting and embedded inline media</li>
            <li><strong>Contact management</strong> with predictive recipient autocomplete</li>
            <li><strong>Mailbox automation rules</strong>: Auto-label, archive, forward, and discard incoming traffic</li>
            <li><strong>Calendar synchronization</strong>: Parse meeting invites and handle RSVP responses</li>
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
          <p>Durability is the headline non-functional requirement: once you accept an email for delivery, it must never disappear. Call out the read-heavy ratio (inbox loads vs sends) early, justifying why metadata indexes are kept separate from object storage.</p>
          <ul>
            <li><strong>High Availability</strong>: 99.99% uptime because email is mission-critical infrastructure</li>
            <li><strong>Zero Data Loss</strong>: 11 nines durability once a message is acknowledged at the SMTP gateway</li>
            <li><strong>Low Delivery Latency</strong>: End-to-end delivery within 5 seconds for internal transfers</li>
            <li><strong>Fast Search Queries</strong>: Sub-500ms p99 full-text search across millions of personal messages</li>
            <li><strong>Massive Scalability</strong>: Support 1B+ active users and over 100B stored email records</li>
            <li><strong>Strict Security</strong>: Enforce TLS in transit, encryption at rest, and automated phishing protection</li>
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
          <p>Work through storage and ingest rate before picking a database, because at 1B users and 100B+ emails, metadata sharding and blob tiering matter far more than micro-optimizing an isolated query.</p>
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
            <p className="text-sm text-muted">In the interview room, emphasize that message bodies live in object storage while metadata lives in a sharded index, ensuring inbox loads never scan full message text across billions of rows.</p>
          </div>

          <p>The system decouples into an outbound transmission pipeline and an inbound ingest pipeline connected by <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">message queues</Link>. Outbound messages stream from client APIs into Kafka queues before SMTP workers execute DNS MX resolution and DKIM signing. Inbound messages pass through an MX gateway, undergo multi-layer spam filtering, and split into metadata in wide-column storage and payloads in <Link prefetch={false} href="/system-design/core-concepts/21-storage-types-block-file-object" className="content-internal-link">object storage</Link>.</p>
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
          <p>This section explores the complete mail lifecycle across the send path, receive path, spam classification, and push notifications.</p>
          <section>
            <h3>Email Send Flow</h3>
            <p>Outbound delivery validates recipient domains, writes attachments to object storage, signs cryptographically via DKIM, and coordinates SMTP handshakes with exponential backoff.</p>
            <CodeBlock language="text" code={emailSendFlow} />
          </section>

          <section>
            <h3>Incoming Email Flow (SMTP Receive)</h3>
            <p>The inbound path applies connection-level filtering, evaluates cryptographic authentication headers, scores spam probability, and archives payloads.</p>
            <CodeBlock language="text" code={incomingFlow} />
          </section>

          <section>
            <h3>Spam Filtering Architecture</h3>
            <p>A three-layer filtering pipeline balances execution latency against classification accuracy, filtering 70% of malicious traffic at the TCP connection boundary.</p>
            <CodeBlock language="text" code={spamFilterLayers} />
          </section>

          <section>
            <h3>Push vs Pull Synchronization</h3>
            <p>Mobile and web clients leverage specialized push channels rather than periodic polling: IMAP IDLE maintains long-lived TCP connections for legacy desktop clients, Firebase Cloud Messaging and Apple Push Notification service deliver battery-efficient mobile wakeups, and WebSockets drive live browser inbox updates.</p>
          </section>

          <section>
            <h3>SPF, DKIM, and DMARC Authentication</h3>
            <p>Sender Policy Framework (SPF) publishes authorized IP ranges in DNS, DomainKeys Identified Mail (DKIM) attaches asymmetric cryptographic signatures to headers, and DMARC specifies recipient enforcement policies when authentication checks fail.</p>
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
            <h3>Mailbox and Message API Endpoints</h3>
            <p>Gmail-style client applications communicate over RESTful HTTPS endpoints, while standard SMTP and IMAP protocols serve external mail transfer agents. Outbound submissions enforce idempotency keys, and list operations rely on cursor pagination.</p>
            <CodeBlock language="http" code={emailApi} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="json" code={commonApiErrors} />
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
            <h3>Email Metadata Storage (Bigtable or Cassandra)</h3>
            <p>Applying <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">sharding and partitioning</Link> by user ID isolates mailbox reads while wide-column clustering keys support descending chronological retrieval.</p>
            <CodeBlock language="text" code={`Row key: user_id:reverse_timestamp:email_id
  (reverse timestamp enables sequential scans of newest emails first)
Columns:
  metadata:subject, metadata:from, metadata:to, metadata:cc, metadata:bcc,
  metadata:snippet, metadata:thread_id, metadata:labels, metadata:is_read,
  metadata:is_starred, metadata:has_attachment,
  refs:body_blob_id, refs:attachment_ids`} />
          </section>
          <section>
            <h3>Conversation Threading Architecture</h3>
            <p>Threads link related messages into continuous dialogues using RFC 5322 In-Reply-To and References headers. When headers are missing, the system groups messages sharing normalized subjects and participant sets within 7 days under a shared thread ID.</p>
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
            <p>Per RFC 5321, once an SMTP gateway returns a 250 OK code, it assumes legal responsibility to either deliver the message or generate a bounce notification. Once accepted, the message is persisted to a durable queue (Kafka, RF=3) before sending an acknowledgment. If downstream workers encounter temporary failures, they retry with exponential backoff for up to 72 hours without silently dropping data.</p>
          </section>
          <section>
            <h3>Data Loss Prevention</h3>
            <p>The storage architecture guarantees 11 nines of durability through triple-replicated object storage across availability zones, quorum writes in Cassandra metadata clusters, and decoupled search indexes that can be rebuilt idempotently from source blobs.</p>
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
            <h3>Attachment Content Deduplication</h3>
            <p>Content-addressable storage hashes attachment payloads via SHA-256, mapping duplicate attachments to a single underlying object and reclaiming up to 80% of storage in enterprise domains.</p>
            <CodeBlock language="text" code={attachmentDedup} />
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Focus on the federated SMTP model, tiered storage separation, and spam filtering.</p>
                <ul className="minute-cut-list">
                  <li>Federated SMTP model: anyone can run an MTA (5 min)</li>
                  <li>Ingest: MTA through spam filter into blob storage pipeline (6 min)</li>
                  <li>Bodies in blob storage with metadata in sharded index (5 min)</li>
                  <li>Spam filtering as critical infrastructure (5 min)</li>
                  <li>Attachment deduplication via content hash (4 min)</li>
                </ul>
              </li>
              <li>Explain the federated SMTP model: anyone can run an MTA, meaning your system functions as one node in a global store-and-forward network rather than a closed proprietary silo.</li>
              <li>Separate ingest where the MTA receives, filters spam, and stores blobs and metadata from delivery where the MDA pushes to user mailboxes, acknowledging their fundamentally different scaling profiles.</li>
              <li>Store email bodies in blob storage; metadata (headers, labels, thread ID) in a wide-column store optimized for user-scoped queries.</li>
              <li>Highlight that spam filtering is critical infrastructure because more than 50% of all global email is spam, requiring multi-layer scoring (DNSBL, Bayesian, and ML models) before inbox delivery.</li>
              <li>Detail attachment dedup via content hash: identical files across millions of emails are stored once, saving 30% to 50% of blob storage.</li>
              <li>Explain that search indexes are rebuilt from metadata and blob pointers, maintaining the blob store as the single source of truth rather than the search index.</li>
              <li>Warn against storing full MIME bodies in the search database, which bloats indexes and degrades query latencies when message bodies belong in object storage.</li>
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
          <p>Email systems trade storage cost against search speed, balancing cold object storage against hot metadata indexes.</p>
          <section>
            <h3>Storage Architecture: Bigtable vs Cassandra vs Sharded Relational</h3>
            <CodeBlock language="text" code={storageArch} />
            <p>
              <strong>Interview alignment:</strong> While simplified architectures use PostgreSQL for relational queries, at Gmail scale the mailbox hot path uses wide-column storage (Cassandra or Bigtable) for write-heavy per-user partitions, where PostgreSQL handles account metadata while Cassandra or Bigtable manages high-volume message rows.
            </p>
          </section>

          <section>
            <h3>Why Email Architecture Is Unique</h3>
            <ul>
              <li>Federated protocol: anyone can run an SMTP server on the open internet without vendor lock-in.</li>
              <li>Store-and-forward routing: emails can relay asynchronously across intermediate MTAs with variable delays.</li>
              <li>Severe spam volume: over 50% of all traffic is adversarial, making multi-tier filtering mandatory.</li>
              <li>Four decades of RFC standards: strict backward compatibility constraints dictate MIME and header handling.</li>
              <li>Asynchronous delivery model: unlike instant messaging, email gracefully tolerates delivery delays from seconds to days.</li>
              <li>Mandatory delivery accounting: RFC regulations require explicit bounce generation whenever delivery fails permanently.</li>
            </ul>
          </section>
        </div>
      ),
    },
  ],
};

