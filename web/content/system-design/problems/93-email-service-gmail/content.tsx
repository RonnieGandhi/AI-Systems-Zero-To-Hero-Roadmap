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
  companies: ["Google","Microsoft","Yahoo","Fastmail"],
  apiErrorDomains: ["queue"],
  relatedConcepts: ["17-message-queues-fundamentals","09-sharding-and-partitioning","21-storage-types-block-file-object","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "93-email-service-gmail",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch75": "Staff level: multi-region, cost at scale, migration path, and production metrics."
  },
  "preamble": {
    "prompt": "Design Email Service (like Gmail).",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: SMTP relay, Mailbox storage, Search indexing?",
        "why": "Forces scope negotiation — senior candidates trim before drawing boxes."
      },
      {
        "question": "What scale should we design for — DAU, QPS, data volume?",
        "why": "Drives every capacity decision; shows structured thinking."
      },
      {
        "question": "What are the read vs write patterns on the critical path?",
        "why": "Determines caching, DB choice, and replication topology."
      },
      {
        "question": "What consistency and durability guarantees are required?",
        "why": "Separates strong-consistency paths from eventual ones — a senior differentiator."
      }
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
    {
      "question": "How would you design SMTP relay?",
      "answer": "SMTP relay: SMTP ingest → queue → blob storage + SQL metadata. Thread by References headers + subject match. Search via inverted index. SPF/DKIM/DMARC on outbound.",
      "level": "senior"
    },
    {
      "question": "How would you design mailbox storage?",
      "answer": "mailbox storage: SMTP ingest → queue → blob storage + SQL metadata. Thread by References headers + subject match. Search via inverted index. SPF/DKIM/DMARC on outbound.",
      "level": "senior"
    },
    {
      "question": "How would you design search indexing?",
      "answer": "search indexing: When designing search indexing in email service gmail, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare search indexing to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design spam filtering (Bayesian + ML)?",
      "answer": "spam filtering (Bayesian + ML): When designing spam filtering (bayesian + ml) in email service gmail, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare spam filtering (bayesian + ml) to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "How would you design threading?",
      "answer": "threading: SMTP ingest → queue → blob storage + SQL metadata. Thread by References headers + subject match. Search via inverted index. SPF/DKIM/DMARC on outbound.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core email service gmail flows. Optimize for shipping speed and correctness over scale.",
      "components": [
        "Single region",
        "Primary DB + Redis cache",
        "Synchronous core path",
        "Basic monitoring"
      ],
      "trigger": "p99 latency exceeds SLO or DB CPU sustained above 70%"
    },
    {
      "phase": "Phase 2: Growth (100K to 10M users)",
      "description": "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      "components": [
        "Read replicas or CQRS",
        "Message queue for async work",
        "CDN / edge caching",
        "Service-level SLOs"
      ],
      "trigger": "Hot keys, fan-out bottlenecks, or ops toil from manual scaling"
    },
    {
      "phase": "Phase 3: Scale (10M+ users)",
      "description": "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      "components": [
        "Database sharding / partitioning",
        "Multi-region replication",
        "Auto-scaling + chaos testing",
        "Dedicated platform/SRE ownership"
      ],
      "trigger": "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Core user-facing availability",
        "target": "99.95%",
        "rationale": "Budget for planned maintenance + unplanned failures without user-visible outage."
      },
      {
        "metric": "p99 latency (critical path)",
        "target": "Problem-specific — state target early and tie to capacity math",
        "rationale": "Interview credibility comes from connecting SLO to architecture choices."
      },
      {
        "metric": "Error rate (5xx)",
        "target": "< 0.1%",
        "rationale": "Distinguishes transient blips from systemic failure requiring rollback."
      },
      {
        "metric": "Data durability",
        "target": "99.999999999% (11 nines) for committed writes",
        "rationale": "Define which operations require fsync/quorum vs async replication."
      }
    ],
    "incidents": [
      {
        "scenario": "Primary database unavailable",
        "detection": "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        "mitigation": "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists"
      },
      {
        "scenario": "Traffic spike (10× normal)",
        "detection": "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        "mitigation": "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations"
      },
      {
        "scenario": "Bad deploy causing elevated errors",
        "detection": "Canary metric regression, error budget burn, deployment correlation",
        "mitigation": "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility"
      }
    ],
    "costDrivers": [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off"
    ],
    "multiRegion": "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly."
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>High Availability</strong>: 99.99%: email is mission-critical</li>
          <li><strong>Durability</strong>: Zero email loss (once accepted for delivery)</li>
          <li><strong>Low Latency</strong>: Email delivery &lt; 5 seconds (within same system)</li>
          <li><strong>Search Performance</strong>: Full-text search &lt; 500ms across millions of emails</li>
          <li><strong>Scalability</strong>: 1B+ users, 100B+ stored emails</li>
          <li><strong>Security</strong>: TLS in transit, encryption at rest, phishing detection</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <CapacityTable rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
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
          <section>
            <h3>Storage Architecture: Bigtable vs Cassandra vs Sharded MySQL</h3>
            <CodeBlock language="text" code={storageArch} />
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
