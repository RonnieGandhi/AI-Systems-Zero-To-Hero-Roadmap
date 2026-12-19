import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { CodeBlock, CapacityTable, FlowList } from "@/content/components";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Users", calculation: "Given", value: "1B" },
  { metric: "Inbound attempts per day", calculation: "Assumption: spam-heavy open internet", value: "300B" },
  { metric: "Inbound attempts per second", calculation: "300B ÷ 86,400", value: "about 3.5M/s" },
  { metric: "Stopped by layers 1 and 2", calculation: "Assumed split: 150B + 75B", value: "225B/day" },
  { metric: "Accepted into the queue", calculation: "300B − 225B = 75B per day, ÷ 86,400", value: "about 870K/s" },
  { metric: "Delivered to inboxes", calculation: "50 per user per day × 1B = 50B, ÷ 86,400", value: "about 580K/s (1.2M/s at 2x peak)" },
  { metric: "Average size per message", calculation: "50 KB body + 200 KB attachment bytes averaged over all messages", value: "250 KB" },
  { metric: "Blob write bandwidth", calculation: "580K/s × 250 KB", value: "145 GB/s (about 220 GB/s with staging copies)" },
  { metric: "New data per day", calculation: "50B × 250 KB", value: "12.5 PB/day" },
  { metric: "Storage per user", calculation: "Given", value: "15 GB" },
  { metric: "Total storage", calculation: "1B × 15 GB", value: "15 EB" },
  { metric: "Messages stored", calculation: "15 GB ÷ 250 KB = 60K per user × 1B", value: "60 trillion" },
  { metric: "Metadata", calculation: "60 trillion × 1 KB per message", value: "60 PB (about 0.4% of 15 EB)" },
  { metric: "Search queries", calculation: "Assumed 5 per user per day = 5B, ÷ 86,400", value: "58K/s average, 100K/s peak" },
];

const emailApi = `# Mailbox and message operations
GET    /api/messages?label=INBOX&page_token=...    -> List emails with cursor pagination
GET    /api/messages/{id}                          -> Retrieve email metadata and snippet
POST   /api/messages/send                          -> Queue a new email (needs Idempotency-Key)
PUT    /api/messages/{id}/labels                   -> Add or remove labels
PUT    /api/messages/{id}/read                     -> Update read and unread status
DELETE /api/messages/{id}                          -> Soft-delete by moving to Trash (kept 30 days)
POST   /api/messages/{id}/reply                    -> Create an in-thread reply
POST   /api/messages/{id}/forward                  -> Forward with attachment references
GET    /api/threads/{thread_id}                    -> Retrieve a complete conversation
GET    /api/messages/search?q=from:alice+subject:meeting  -> Search through the inverted index`;

export const content: ProblemContent = {
  slug: "93-email-service-gmail",
  quickCard: {
    kind: "hld",
    archetype: "A store-and-forward mail pipeline where 250 OK means the message is durable. Bodies sit in blob storage, metadata in a user-sharded wide-column store.",
    decisions: [
      { choice: "Wide-column rows keyed `user_id:reverse_timestamp:email_id`", why: "One prefix scan returns the newest mail first, and label, thread and Message-ID index rows cover the other views." },
      { choice: "Bodies and attachments in blob storage, not the index", why: "Inbox loads never scan message text, and the search index can be rebuilt from blob pointers and metadata." },
      { choice: "Stage the blob and enqueue a Kafka pointer before 250 OK", why: "Once we accept a message we own delivery or a bounce, and a pointer avoids Kafka's 1 MB message limit." },
      { choice: "Three-layer spam funnel ordered by cost", why: "Cheap layers stop about 225B of 300B daily attempts, so the 100 to 300ms ML layer sees about 870K per second." },
      { choice: "Tenant-scoped SHA-256 attachment dedup", why: "50,000 recipients of one 10 MB PDF cost one copy, and per-tenant keys avoid cross-user leaks." },
    ],
    numbers: [
      { label: "inbound attempts per second", value: "3.5M" },
      { label: "blob write bandwidth", value: "145 GB/s" },
      { label: "total mailbox storage", value: "15 EB" },
      { label: "search queries per second", value: "100K" },
    ],
    failures: [
      { what: "Spam model regression floods inboxes", fix: "Roll back model weights, fall back to the rule layers, and rescore the affected window with the previous model." },
      { what: "Mailbox shard passes 95% disk and returns 452", fix: "Split shard ranges, rebalance users onto new nodes, and enforce storage quotas." },
      { what: "Kafka ingest consumer lag passes 5 minutes", fix: "Autoscale consumer workers, add partitions, and pause search indexing so inbox delivery goes first." },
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
  relatedConcepts: ["17-message-queues-fundamentals", "09-sharding-and-partitioning", "21-storage-types-block-file-object", "40-search-and-inverted-index-fundamentals", "38-multi-region-and-disaster-recovery", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "93-email-service-gmail",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "Say what the 250 OK promises. Stage the raw message in blob storage, put a pointer in Kafka, then answer 250 OK. Metadata goes in a user-sharded wide-column store and bodies in blob storage.",
      "arch50": "Add the numbers: 300B inbound attempts per day (3.5M per second), 50 delivered per user per day (580K per second), 145 GB per second of blob writes, 15 EB total. Run a three-layer spam funnel ordered by cost and rebuild search from the source stores.",
      "arch75": "Go to staff depth with the label, thread and Message-ID index rows, threading with a merge job, tenant-scoped attachment dedup with safe reference counting, shadow-mode spam model rollouts, and a precise answer to what breaks first at 10x."
    },
    "preamble": {
      "prompt": "Design a Gmail-scale email service for 1B users. It receives about 3.5M inbound SMTP attempts per second (300B per day), delivers about 50 messages per user per day after spam filtering, serves 100K search queries per second at peak, and stores 15 GB per user (15 EB in total).",
      "clarifyingQuestions": [
        { "question": "When we answer 250 OK to another server, what exactly are we promising?", "why": "Under RFC 5321 we then own the message and must deliver it or bounce it. That forces durable storage before the acknowledgment, and it also means that anything slow, such as the ML spam model, must run after the 250 OK." },
        { "question": "Do we reject spam during the SMTP session or accept it and file it in the Spam folder?", "why": "Rejecting in session avoids backscatter, which is a bounce sent to a forged sender, but it needs a decision in milliseconds. A reasonable answer is to reject only what the cheap layers are sure about and to file the rest after the ML score." },
        { "question": "Is search over message bodies and attachment names, or headers only?", "why": "Body search at 100K queries per second needs an inverted index sharded by user_id. Header-only search could be served from the metadata store with no extra system." },
        { "question": "Is attachment dedup across all users, or inside one tenant?", "why": "Cross-user dedup conflicts with per-tenant encryption keys and can leak whether someone else holds a file. Tenant scope keeps most of the saving for companies and avoids both problems." }
      ],
      "inScope": [
        "SMTP receive and send with SPF, DKIM and DMARC",
        "Durable acknowledgment, queueing, retry and bounce handling",
        "Mailbox storage with label, thread and Message-ID indexes",
        "Three-layer spam filtering",
        "Full-text search indexing and push notifications",
        "Conversation threading",
        "Attachment storage with tenant-scoped deduplication"
      ],
      "outOfScope": [
        "Calendar invites, contacts sync and the web UI",
        "Training the spam model itself",
        "Organization structure, staffing and hiring plan"
      ],
      "assumptions": [
        "1B users, 300B inbound attempts per day (about 3.5M per second), and 50 messages per user per day reach a mailbox (about 580K per second, 1.2M per second at a 2x peak)",
        "About 250 KB per delivered message on average (50 KB body plus 200 KB of attachment bytes averaged over all messages), so about 145 GB per second of blob writes and 12.5 PB per day",
        "15 GB per user, which is 15 EB in total and about 60 trillion messages, with about 1 KB of metadata per message (60 PB)",
        "Planning split of the 300B attempts: 150B stopped by layer 1, 75B stopped by layer 2, and 75B accepted (50B legitimate plus 25B spam for the ML layer to file)",
        "99.99% availability, delivery p99 under 5 seconds after the 250 OK, search p99 under 200 ms, and 11 nines durability for stored mail"
      ]
    },
    "probes": [
      { "question": "When exactly do you return 250 OK, and what happens if a dependency is down at that moment?", "answer": "After the cheap checks pass and the DATA is received, the gateway writes the raw MIME to a staging blob and a small pointer message to Kafka (replication factor 3, acks=all, min.insync.replicas=2), and only then answers 250 OK. The pointer keeps Kafka messages small, because a 25 MB body would exceed the default 1 MB message limit. If the blob write or the Kafka write fails, we return a temporary 451 and the sender retries, so we never acknowledge a message we could lose. The cost is one extra blob write per accepted message, which adds about 50% to blob write bandwidth. The failure mode to name is a Kafka outage, which turns every inbound attempt into a 451 and relies on senders retrying for days.", "level": "senior" },
      { "question": "3.5M attempts per second arrive and most are spam. How do you keep the filtering affordable?", "answer": "Order the layers by cost so the expensive model sees little traffic. Layer 1 (IP reputation, DNS blocklists, rate limits, reverse DNS) costs under 1 ms and in our planning split stops 150B of 300B attempts per day. Layer 2 (SPF, DKIM, DMARC, content rules, URL reputation, signature antivirus) costs 10 to 50 ms and stops 75B more. Only about 870K messages per second reach the ML layer, which takes 100 to 300 ms and so needs roughly 170K concurrent inferences (870K per second times 0.2 s). Layers 1 and 2 run before the 250 OK so they can reject in session. The risk is a false positive from a hard reject, which loses mail silently, so layer 1 and 2 rules must be conservative and everything uncertain goes to the Spam folder after the ML score.", "level": "senior" },
      { "question": "How do you store mailboxes so that listing the inbox is one read?", "answer": "Metadata rows live in a wide-column store keyed by user_id:reverse_timestamp:email_id, so a prefix scan returns a user's newest mail first with no sorting. Because a label view cannot use that single order, each message also writes a label index row keyed user_id:label:reverse_timestamp:email_id, so INBOX is one prefix scan. A thread index and a Message-ID index follow the same pattern. Bodies and attachments stay in blob storage, and metadata is about 1 KB per message, or 60 PB against 15 EB of blobs. The trade-off is write amplification, since each message writes a few index rows, and a label change becomes a delete plus an insert. In Cassandra the partition key must be (user_id, month) so that a heavy user never creates one unbounded partition.", "level": "senior" },
      { "question": "How does search work at 100K queries per second without scanning blobs?", "answer": "An indexer consumes a change event after the MDA commits a message and writes subject, sender, recipients, labels, date and body text into an inverted index, targeting under 5 seconds of lag. Documents are routed by user_id, so a query hits one shard with a user_id filter and never fans out, and a query's p99 target is under 200 ms. We cannot have one index per user at 1B users, so many users share a shard. The index is derived data, because the blob store and metadata store remain the source of truth, so a lost shard is rebuilt by replaying that user's rows. During an incident we can pause indexing to protect delivery, and the cost is that new mail is temporarily unsearchable.", "level": "senior" },
      { "question": "How does outbound delivery handle temporary failures, permanent failures and our own users?", "answer": "The submission service stores the message once and enqueues it to Kafka keyed by recipient domain, so a worker can reuse connections and apply per-domain rate limits. The sender does a DNS MX lookup, connects with STARTTLS and delivers with a DKIM signature. A 4xx reply means retry with exponential backoff starting at 1 minute, and after about 5 days (RFC 5321 suggests giving up no sooner than 4 to 5 days) we bounce a delivery status notification. A 5xx reply bounces immediately. If the recipient is also on our service, we skip DNS and SMTP and hand the message to the inbound queue, but it still passes spam and malware checks, so typical delivery is a second or two and the p99 target stays under 5 seconds. The failure mode is a hot destination domain that slows down, so keep its retries on a separate queue.", "level": "senior" },
      { "question": "A reply arrives with no In-Reply-To or References headers. How do you thread it, and what races exist?", "answer": "Look up In-Reply-To in a Message-ID index, then each References entry from newest to oldest, and reuse the first matching thread_id. When headers are missing, fall back to a normalized subject (stripping Re: and Fwd:) plus an overlapping participant set within 7 days, otherwise start a new thread. The fallback is heuristic, so it can wrongly join two unrelated conversations with a generic subject like 'Hello', which is why it requires participant overlap. The race is two replies arriving together for a parent we have not stored, which creates two threads. A background merge job joins them once a later message references both, and it rewrites the thread index rows.", "level": "staff" },
      { "question": "How do you deduplicate attachments, and how do you delete one safely?", "answer": "Hash the attachment with SHA-256 and store one blob keyed tenant_id plus hash, with a reference count in the metadata store. The scope is the tenant because each tenant has its own encryption key, so identical bytes under two keys would not match, and global dedup could reveal that another user holds a file. One company's 50,000 recipients of a 10 MB PDF then cost one copy, but two companies cost two. Increments and decrements are atomic conditional updates. We never delete when the count reaches 0, because a new message may be adding a reference at that moment. Instead the blob gets a grace period of 24 hours and a sweeper recounts references before deleting it. Hashes are re-verified on read, and a mismatch is repaired from a replica.", "level": "staff" },
      { "question": "A new spam model ships and users report real mail in the Spam folder. How do you prevent and handle it?", "answer": "Prevent it with a staged rollout. Run the new model in shadow mode on live traffic first and compare its labels with the current model's, then send 1% of mail through it while watching the false positive rate (target under 0.01%) and the not-spam report rate. Detect a regression from a 3x jump in not-spam reports or a drop in the inbox rate for known senders. Mitigate by rolling back the model weights, which is a config change, and falling back to the rule layers. Mail the bad model filed as spam is still in the Spam folder, so a replay job rescored with the old model can move it back. Because the ML layer runs after the 250 OK, a bad model can only misfile mail, never lose it.", "level": "staff" },
      { "question": "What breaks first at 10x traffic, and in what order?", "answer": "Blob write bandwidth breaks first. At 10x the 145 GB per second of mailbox writes become 1.45 TB per second, and staging copies push it past 2 TB per second. The fixes are cutting staging writes by writing the final body and content-addressed attachments directly when the message is already parsed in the gateway, tiering mail older than about a year to colder storage, and separating the attachment write path from the metadata path. Next comes the ML fleet, since 870K per second becomes 8.7M per second, so we tighten layers 1 and 2 and add more reputation signals. Then the metadata store's index rows grow with it, so we add shards by splitting user_id ranges. The earliest warning is blob write p99 above 100 ms.", "level": "senior" },
      { "question": "A message goes to 1 million recipients, such as a newsletter, and some mailboxes are full. What happens?", "answer": "The gateway receives one copy and stores one staging blob, then fans out one pointer per recipient in Kafka keyed by recipient user_id. The MDA writes per-recipient metadata rows that all point to the same body blob and, through the reference count, to the same attachment blobs, so storage grows with rows rather than with bytes. A recipient over quota returns a temporary 452 during the session, or an asynchronous bounce if the quota is only discovered after the 250 OK. The fan-out can create a hot partition, which is why the key is the recipient and not the sender, and we throttle fan-out per message so that one newsletter cannot delay everyone else's delivery.", "level": "staff" }
    ],
    "evolution": [
      { "phase": "Phase 1: One database and one SMTP server", "description": "A single MX server, a PostgreSQL mailbox table with bodies in it, a basic DNS blocklist, and a web UI in one region. Search is a SQL LIKE or a database full-text index.", "components": ["SMTP gateway", "PostgreSQL mailbox", "Web UI", "DNS blocklist"], "trigger": "Mailbox tables pass what one database holds, or search p99 exceeds 500 ms." },
      { "phase": "Phase 2: Gmail scale pipeline", "description": "Staged blobs plus a Kafka pointer before the 250 OK, a sharded wide-column metadata store with label and thread indexes, a search index routed by user_id, and the three-layer spam funnel. The ML layer runs asynchronously.", "components": ["Kafka ingest", "Blob store", "Wide-column metadata store", "Search index per shard", "ML spam classifier"], "trigger": "Spam false positive rate rises, or Kafka consumer lag passes 5 minutes during peaks." },
      { "phase": "Phase 3: Global mail", "description": "Home-region routing for data residency, cross-region replication of blobs and metadata, tenant-scoped attachment dedup, storage tiering, and staged model rollouts.", "components": ["Regional MX gateways", "Cross-region replication", "Attachment dedup service", "Storage tiering", "Shadow-mode model rollout"], "trigger": "Compliance requires data residency, or storage cost per user stops falling." }
    ],
    "operational": {
      "slos": [
        { "metric": "Delivery latency (250 OK to visible in inbox)", "target": "p99 < 5 seconds", "rationale": "Users expect new mail to appear almost immediately, and the pipeline after the 250 OK is a queue, an ML score and a few writes." },
        { "metric": "Search latency", "target": "p99 < 200 ms", "rationale": "Queries hit one user-routed shard, so a slow query points to a hot shard or a stale index." },
        { "metric": "Spam false positive rate", "target": "< 0.01% of legitimate mail", "rationale": "Legitimate mail in the Spam folder is invisible loss, which is worse for trust than a spam message in the inbox." },
        { "metric": "Durability after 250 OK", "target": "No acknowledged message lost, 11 nines for stored mail", "rationale": "The 250 OK transfers responsibility to us, so it must follow the durable blob and Kafka writes." }
      ],
      "incidents": [
        { "scenario": "Spam model regression", "detection": "Not-spam reports jump 3x or the inbox rate for known senders drops after a model rollout.", "mitigation": "Roll back the model weights, fall back to the rule layers, and rescore the affected window with the previous model to restore misfiled mail." },
        { "scenario": "Mailbox shard nearly full", "detection": "Disk use on one metadata shard passes 95% and recipients see temporary 452 replies.", "mitigation": "Split the shard's key range onto new nodes, rebalance users, and enforce per-user storage quotas." },
        { "scenario": "Kafka consumer lag", "detection": "Delivery latency passes 30 seconds as consumer lag on incoming-emails passes 5 minutes.", "mitigation": "Autoscale consumers, add partitions, and pause search indexing so that inbox delivery goes first." },
        { "scenario": "Kafka or staging blob store unavailable", "detection": "The gateway's 451 rate climbs and accepted messages per second fall.", "mitigation": "Senders retry for days, so keep returning 451 rather than accepting without durability, fail over the Kafka cluster, and alert when 451 rate exceeds 5% of attempts." }
      ],
      "costDrivers": ["Blob storage (15 EB at 15 GB per user)", "Blob write bandwidth (145 GB per second plus staging copies)", "ML spam inference (about 870K messages per second)", "Search index storage and compute", "Kafka (about 870K pointer messages per second)"],
      "multiRegion": "Each user has a home region that holds the mailbox, which satisfies data residency rules. Regional MX gateways accept mail for any user and forward it over the internal backbone to the home region. Blobs and metadata replicate asynchronously to a second region for disaster recovery, so the recovery point after a regional loss equals the replication lag, which we monitor and alert on."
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
          <p>Ask which Gmail features are in scope, because send, receive and inbox are table stakes while search, threading and spam filtering each add a whole subsystem. Also confirm the attachment limit and that the service must interoperate with the open SMTP network, because that is what makes email different from a chat product.</p>
          <ul>
            <li><strong>Send and receive email</strong> over SMTP between our users and any other mail provider, with attachments up to 25 MB when sending</li>
            <li><strong>Folders and labels</strong> such as Inbox, Sent, Drafts, Spam, Trash and user-defined labels</li>
            <li><strong>Full-text search</strong> across subject, body, sender and attachment names</li>
            <li><strong>Conversation threading</strong> that groups replies into one thread</li>
            <li><strong>Spam and phishing defense</strong> that combines cheap rules with a machine learning model</li>
            <li><strong>Real-time notifications</strong> to mobile and web clients when mail arrives</li>
            <li><strong>Rich text composition</strong> with HTML and inline images</li>
            <li><strong>Contact autocomplete</strong> and <strong>mailbox rules</strong> that auto-label, archive or forward incoming mail</li>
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
          <p>Durability is the headline requirement. Once we answer 250 OK to another server we own the message, so it must never disappear. Call out the read-heavy shape early, because inbox loads vastly outnumber sends, and that is why metadata, bodies and the search index live in three separate stores.</p>
          <ul>
            <li><strong>Availability</strong>: 99.99% for receiving and reading mail, because senders retry for days but users notice an inbox outage within minutes</li>
            <li><strong>Durability</strong>: 11 nines for stored mail, and no loss at all after the 250 OK</li>
            <li><strong>Delivery latency</strong>: p99 under 5 seconds from the 250 OK until the message is visible in the inbox</li>
            <li><strong>Search latency</strong>: p99 under 200 ms for a user&apos;s own mailbox</li>
            <li><strong>Scale</strong>: 1B users, about 3.5M inbound attempts per second, and about 60 trillion stored messages</li>
            <li><strong>Security</strong>: TLS in transit, encryption at rest, and phishing and malware protection</li>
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
          <p>Work the numbers before choosing a database. The table starts from 1B users and 300B inbound attempts per day, and it assumes that only 50 messages per user per day survive spam filtering. Most of the volume is therefore spam that must be rejected cheaply, while the stored data is dominated by attachment bytes.</p>
          <CapacityTable rows={capacityRows} />
          <p>Three conclusions follow. The gateway fleet sees about 3.5M messages per second but only about 870K per second reach the queue, so the cheap layers decide the cost of the whole system. Blob write bandwidth of 145 GB per second dwarfs everything else, so attachments are the first thing to break when traffic grows. Metadata is only about 0.4% of the data (60 PB against 15 EB), which is why we can afford a fast wide-column store for it and an object store for the rest.</p>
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
            <p className="text-sm text-muted">In the interview room, say what the 250 OK means before anything else. Then show that bodies live in object storage while metadata lives in a sharded wide-column store, so an inbox load never scans message text.</p>
          </div>

          <p>The system has an inbound path and an outbound path joined by <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">message queues</Link>. On the inbound path the MX gateway runs the cheap spam layers and the authentication checks. It then stores the raw message in <Link prefetch={false} href="/system-design/core-concepts/21-storage-types-block-file-object" className="content-internal-link">object storage</Link>, enqueues a small pointer in Kafka, and only then answers 250 OK. Asynchronous workers run the ML spam layer, write the final bodies, attachments and metadata rows, update the search index, and push a notification. On the outbound path the submission service validates the request and queues it, and SMTP sender workers resolve MX records, sign with DKIM and deliver or bounce.</p>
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
          <p>This section walks the mail lifecycle in order: the send path, the receive path, spam classification, search and push, and sender authentication.</p>
          <section>
            <h3>Email Send Flow</h3>
            <p>The submission service validates the request, stores the message once, and queues it for delivery. Sender workers then do the SMTP work, and a retry policy separates temporary failures from permanent ones.</p>
            <FlowList items={[
              { title: "Submit the message.", children: <>The user clicks &quot;Send&quot;, issuing <code>POST /api/messages/send</code> with an <code>Idempotency-Key</code> header.</> },
              { title: "Validate the request.", children: "Check that recipients are well formed, attachments total under 25 MB (else 413), and the rate limit permits the send." },
              { title: "Store the message.", children: "Write the body and attachments to the Blob Store and the metadata row to the wide-column store." },
              { title: "Queue delivery.", children: <>Enqueue a pointer to the Kafka topic <code>outgoing-emails</code>, keyed by recipient domain.</> },
              { title: "Acknowledge submission.", children: "Return 202 Accepted to the client. The message now shows in Sent." },
            ]} />
            <p>An SMTP sender worker consumes from the queue, per recipient domain:</p>
            <ol>
              <li>If the recipient is on our service, skip DNS and SMTP and enqueue to the inbound queue. It still passes spam and malware checks.</li>
              <li>Perform a DNS MX lookup to find the receiving mail server.</li>
              <li>Open a connection and upgrade with STARTTLS.</li>
              <li>Sign the headers and body with the DKIM private key for the sender domain.</li>
              <li>Transmit with MAIL FROM, RCPT TO, DATA.</li>
              <li>For a 2xx reply, mark delivered.</li>
              <li>For a 5xx reply, treat it as a permanent failure and send a delivery status notification (bounce) to the sender.</li>
              <li>For a 4xx reply or timeout, retry with exponential backoff, starting at 1 minute.</li>
            </ol>
            <p>After about 5 days of retries (RFC 5321 suggests at least 4 to 5 days), mark the failure permanent and send a bounce.</p>
          </section>

          <section>
            <h3>Incoming Email Flow (SMTP Receive)</h3>
            <p>The inbound path is split at the 250 OK. Everything before it is cheap and synchronous and can still reject the message. Everything after it is asynchronous, because after 250 OK we can no longer refuse the message, only file it.</p>
            <h4>BEFORE the 250 OK (synchronous, can reject)</h4>
            <FlowList items={[
              { title: "Accept the connection.", children: "An external MTA connects to our gateway (found through MX records), using TLS if offered." },
              { title: "Apply layer 1 on connect.", children: "Check IP reputation and DNS blocklists, enforce the per-IP rate limit (421 if exceeded), and verify forward-confirmed reverse DNS." },
              { title: "Process the SMTP envelope.", children: "Handle EHLO and MAIL FROM (SPF check on the sender domain), then RCPT TO (550 if the user does not exist)." },
              { title: "Receive and authenticate DATA.", children: "Stream the MIME message, verify the DKIM signature, and evaluate DMARC." },
              { title: "Apply layer 2.", children: "Run content rules, URL reputation and signature antivirus. Clear attacks get a 550." },
              { title: "Make the message durable.", children: <>Write the raw MIME to a staging blob and the pointer to Kafka <code>incoming-emails</code> (key = recipient <code>user_id</code>, replication factor 3, <code>acks=all</code>, <code>min.insync.replicas=2</code>).</> },
              { title: "Acknowledge only after durability.", children: "Return 250 OK. If step 6 failed or timed out, return 451 and the sender retries." },
            ]} />
            <h4>AFTER the 250 OK (asynchronous, can only file the message)</h4>
            <FlowList items={[
              { title: "Apply layer 3.", children: "Compute the ML score. Above 0.85 goes to Spam, 0.5 to 0.85 goes to the inbox with a warning banner, and below 0.5 goes to the inbox." },
              { title: "Write the mailbox state.", children: <>The MDA parses the MIME, writes the body and attachments (content-addressed) to the Blob Store, writes the mail row and the label, thread and Message-ID index rows, applies user filters, assigns the <code>thread_id</code>, then deletes the staging blob.</> },
              { title: "Notify downstream consumers.", children: "Emit a change event for the search indexer and send a push signal to the user's devices." },
            ]} />
            <p>Rejecting during the SMTP session matters for a practical reason. If we accepted a forged message and bounced it later, the bounce would go to the innocent person whose address was forged. That unwanted bounce traffic is called backscatter. So layers 1 and 2 run before the 250 OK, and only the slower ML layer runs after it.</p>
          </section>

          <section>
            <h3>Spam Filtering Architecture</h3>
            <p>Three layers are ordered by cost, so that the expensive model sees as little traffic as possible. The catch rates below are planning assumptions that fit the capacity table, not measured values.</p>
            <h4>Layer 1: Connection level (under 1 ms per connection)</h4>
            <ul>
              <li>IP reputation against DNS blocklists such as Spamhaus ZEN.</li>
              <li>Rate limits, for example at most 1,000 messages per hour per unknown IP.</li>
              <li>Forward-confirmed reverse DNS: the sending IP must resolve to a hostname that resolves back to it.</li>
            </ul>
            <p>Planning assumption: stops 150B of the 300B daily attempts (60% of the spam).</p>
            <h4>Layer 2: Authentication and content (10 to 50 ms per message)</h4>
            <ul>
              <li>SPF, DKIM and DMARC results.</li>
              <li>Heuristic rules for known phishing text, deceptive HTML and obfuscated links.</li>
              <li>URL reputation lookups and signature-based antivirus on attachments.</li>
            </ul>
            <p>Planning assumption: stops another 75B per day (30% of the spam).</p>
            <h4>Layer 3: Machine learning (100 to 300 ms per message, after the 250 OK)</h4>
            <ul>
              <li>Transformer model over subject and body text.</li>
              <li>Behavioral features: sender domain age, history with this recipient, user reports.</li>
              <li>Score above 0.85 goes to Spam, 0.5 to 0.85 shows a banner, below 0.5 goes to the inbox.</li>
            </ul>
            <p>This layer sees the remaining 75B per day, which is about 870K per second. The target is for under 0.01% of legitimate messages to end up in Spam.</p>
          </section>

          <section>
            <h3>Search Indexing</h3>
            <p>Search is a separate system fed from the mailbox. After the MDA commits a message, an indexer consumes a change event and writes the subject, sender, recipients, labels, date and body text into <Link prefetch={false} href="/system-design/core-concepts/40-search-and-inverted-index-fundamentals" className="content-internal-link">an inverted index</Link>. Documents are routed by user_id, so a search touches one shard and never fans out across users. With 1B users we cannot afford one index per user, so many users share each shard and every query carries a user_id filter. The target is index lag under 5 seconds and query p99 under 200 ms. Because the blob store and metadata store are the source of truth, a lost shard is rebuilt by replaying that user&apos;s metadata rows and blobs, and we can defer indexing during an incident without losing mail.</p>
          </section>

          <section>
            <h3>Push vs Pull Synchronization</h3>
            <p>Clients should not poll. IMAP IDLE keeps a long-lived connection open for desktop clients, Firebase Cloud Messaging and Apple Push Notification service wake mobile apps, and a WebSocket updates the open browser tab. The push carries only a signal such as a new history id, and the client then fetches the changes through the normal API, so a lost push only delays the update and never loses mail.</p>
          </section>

          <section>
            <h3>SPF, DKIM, and DMARC Authentication</h3>
            <p>These three checks answer who really sent a message. Sender Policy Framework (SPF) publishes in DNS which IP addresses may send for a domain, and we check the connecting IP against the MAIL FROM domain. DomainKeys Identified Mail (DKIM) adds a signature over selected headers and the body, and we verify it with the public key published in the sender&apos;s DNS. DMARC then requires that the domain in the visible From header aligns with the domain that passed SPF or DKIM, and it tells us whether to reject, quarantine or accept a failure. We apply the same trio to outbound mail by signing every message with DKIM and publishing SPF for our sending IPs, because receivers will otherwise spam-folder our users&apos; mail.</p>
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
            <p>Our own clients use REST over HTTPS, while other mail servers use SMTP and desktop clients may use IMAP. Sending requires an <code>Idempotency-Key</code> header, so a retried request after a timeout cannot send the same message twice. List endpoints use cursor pagination, because an offset would shift as new mail arrives at the top.</p>
            <CodeBlock language="http" code={emailApi} />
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
            <p>Applying <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">sharding and partitioning</Link> by user_id keeps one user&apos;s mailbox together, and the reverse timestamp in the key makes the newest mail come first in a scan. A single ordering cannot also serve per-label listings, so each message also writes small index rows for its labels, its thread and its Message-ID.</p>
            <CodeBlock language="yaml" code={`# Mail row (one per message)
mail_row:
  row_key: "user_id:reverse_timestamp:email_id"
  columns: [
    "metadata:subject", "metadata:from", "metadata:to", "metadata:cc", "metadata:bcc",
    "metadata:snippet", "metadata:thread_id", "metadata:is_read",
    "metadata:is_starred", "metadata:has_attachment",
    "refs:body_blob_id", "refs:attachment_ids"
  ]

# Label index (one row per message per label, so INBOX listing is one prefix scan)
label_index:
  row_key: "user_id:label:reverse_timestamp:email_id"

# Thread index (GET /threads/{id} is one prefix scan)
thread_index:
  row_key: "user_id:thread_id:reverse_timestamp:email_id"

# Message-ID index (threading lookup)
message_id_index:
  row_key: "user_id:rfc822_message_id"
  values: ["thread_id", "email_id"]

# Attachment reference
attachment_reference:
  row_key: "tenant_id:sha256"
  values: ["blob_id", "ref_count", "created_at"]

# Cassandra variant: a heavy user never builds one unbounded partition.
cassandra_variant:
  partition_key: ["user_id", "month"]
  clustering_key: ["reverse_timestamp", "email_id"]`} />
            <p>Changing a label is a delete and an insert in the label index plus one update of the mail row, so label changes are cheap and the inbox list never filters in memory.</p>
          </section>
          <section>
            <h3>Conversation Threading Architecture</h3>
            <p>Threading runs when the MDA stores a message. It looks up the RFC 5322 In-Reply-To header in the Message-ID index, then each Message-ID in References from newest to oldest, and reuses the thread_id of the first match. If the headers are missing, it falls back to a heuristic. The heuristic matches the same normalized subject (with Re: and Fwd: prefixes stripped) and an overlapping participant set within the last 7 days. If nothing matches, it creates a new thread. Two replies can arrive at the same time for a parent we have not stored yet and create two threads. A background merge job joins threads when a later message references both, and it rewrites the thread index rows.</p>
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
            <p>Under RFC 5321, once a server answers 250 OK to the end of DATA, it takes responsibility for either delivering the message or telling the sender it failed. So we answer 250 OK only after the raw message sits in the blob store with its replicas and the pointer is in Kafka with replication factor 3, acks=all and min.insync.replicas=2. If either write fails or times out, we return a temporary 451 and the sending server retries, so no message is ever acknowledged and then lost. Downstream workers that hit a temporary failure retry with backoff and park poison messages in a dead letter queue for inspection. Delivery into the mailbox is idempotent on email_id, so a redelivered queue message does not create a duplicate row.</p>
          </section>
          <section>
            <h3>Data Loss Prevention</h3>
            <p>The 11 nines target rests on replicated or erasure-coded object storage across availability zones, quorum writes (replication factor 3) in the metadata store, and a rebuildable search index. Accidental deletion is a separate risk, so deleted mail stays in Trash for 30 days, and the blob store keeps versioned backups. For the cross-region copy and recovery targets, see <Link prefetch={false} href="/system-design/core-concepts/38-multi-region-and-disaster-recovery" className="content-internal-link">Multi-Region Architecture and Disaster Recovery</Link>.</p>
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
            <p>Content-addressable storage hashes each attachment with SHA-256 and stores one object per hash. Dedup is scoped to a tenant, because each tenant has its own encryption key and the same bytes encrypted under two keys cannot match. A single company that receives the same file thousands of times keeps one copy, but two companies still keep two. Deleting is the hard part, so the controls below matter.</p>
            <h4>Content-addressable storage (per tenant)</h4>
            <FlowList items={[
              { title: "Hash the attachment.", children: "Compute the SHA-256 digest of the attachment." },
              { title: "Look for an existing blob.", children: <>Look up <code>tenant_id:sha256</code>. If present, link the email to that blob and increment <code>ref_count</code>.</> },
              { title: "Upload a new blob if needed.", children: <>If absent, upload the payload keyed by <code>tenant_id</code> and digest, then create the row with <code>ref_count</code> 1.</> },
              { title: "Reference the blob.", children: "Store the blob reference in the message's metadata row." },
            ]} />
            <p>For example, 50,000 recipients in one company of the same 10 MB PDF store one object.</p>
            <h4>Operational controls</h4>
            <ul>
              <li>Reference counts use atomic conditional updates. When a count reaches 0 we do not delete at once. The blob gets a 24 hour grace period, then a sweeper recounts references and deletes only if the count is still 0.</li>
              <li>Each tenant has its own envelope encryption key, which is why dedup stops at the tenant.</li>
              <li>Verify the SHA-256 on read and repair a mismatch from a replica.</li>
            </ul>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Focus on what the 250 OK promises, the three-store split, and the spam funnel.</p>
                <ul className="minute-cut-list">
                  <li>Federated SMTP and what the 250 OK promises (5 min)</li>
                  <li>Ingest: gateway, staged blob, Kafka pointer, then async delivery (6 min)</li>
                  <li>Bodies in blob storage with metadata in a sharded wide-column store (5 min)</li>
                  <li>Spam funnel ordered by cost (5 min)</li>
                  <li>Attachment deduplication via content hash (4 min)</li>
                </ul>
              </li>
              <li>Explain the federated SMTP model. Anyone can run a mail server, so our system is one node in a global store-and-forward network and must tolerate senders that retry for days.</li>
              <li>Separate ingest from delivery. The gateway receives and stages mail, and the mail delivery agent (MDA) later writes it into mailboxes. The two have different scaling profiles and failure modes.</li>
              <li>Store bodies in blob storage and metadata, labels and thread ids in a wide-column store that is optimized for user-scoped scans.</li>
              <li>Explain that the funnel exists because about 5 of every 6 inbound attempts are spam in our assumptions, so the cost per rejected message decides the bill.</li>
              <li>Explain that the search index can be rebuilt from metadata and blob pointers, so the blob store stays the source of truth and the index never becomes a dependency for durability.</li>
              <li>Warn against storing full MIME bodies in the search database, because it bloats the index and slows queries when the bodies belong in object storage.</li>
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
          <p>Email trades storage cost against search speed, and acceptance speed against filtering accuracy. The first comparison below is the main one to defend at the whiteboard.</p>
          <section>
            <h3>Storage Architecture: Wide-Column vs Sharded Relational</h3>
            <p>The mailbox is a per-user, write-heavy, scan-by-time workload, which suits wide-column stores. The comparison below lists what each option gives and costs.</p>
            <p>The scale is 60 trillion messages across 1B users.</p>
            <h4>Option 1: Wide-column store (Bigtable or Cassandra) [chosen]</h4>
            <p>The mail row key is <code>user_id:reverse_timestamp:email_id</code>.</p>
            <ul>
              <li>A prefix scan returns a user&apos;s inbox newest first with no sorting.</li>
              <li>Capacity scales out by adding nodes, into the petabytes of metadata.</li>
              <li>Label, thread and Message-ID views are extra index rows written with the message.</li>
              <li>Limitation: no joins and no text search, so full-text needs a separate index.</li>
            </ul>
            <h4>Option 2: Sharded relational database (MySQL or PostgreSQL)</h4>
            <ul>
              <li>ACID transactions and flexible queries for labels and folders.</li>
              <li>Rebalancing shards and migrating schemas becomes an operational burden at this size.</li>
              <li>Heavy write amplification with large secondary indexes under constant inserts.</li>
            </ul>
            <p><strong>Decision:</strong> wide-column for message rows, blob storage for bodies and attachments, a search index for text, and a relational database only for small account data.</p>
            <p>
              <strong>Interview alignment:</strong> A simpler design would use PostgreSQL for everything, and that is fine below a few hundred million messages. At this scale the message rows go to a wide-column store, while PostgreSQL or a similar relational database still holds account settings, filters and billing.
            </p>
          </section>

          <section>
            <h3>Accept First, Classify Later</h3>
            <p>Running the ML layer before the 250 OK would give the best inbox quality, but it puts a 100 to 300 ms model call on the sender&apos;s connection for 870K messages per second and ties our availability to the model fleet. Running it after the 250 OK keeps acceptance fast and lets us absorb a model outage by queueing. The price is that after 250 OK we can only file a message as spam, never reject it. We accept that, and we make layers 1 and 2 strict enough to reject the obvious attacks inside the session.</p>
          </section>

          <section>
            <h3>Why Email Architecture Is Unique</h3>
            <ul>
              <li>Federated protocol: anyone can run an SMTP server on the open internet without vendor lock-in.</li>
              <li>Store-and-forward routing: messages can relay across intermediate servers with variable delays.</li>
              <li>Severe spam volume: most inbound attempts are adversarial, so multi-tier filtering is mandatory.</li>
              <li>Decades of RFC standards: backward compatibility dictates MIME and header handling.</li>
              <li>Asynchronous delivery: unlike instant messaging, email tolerates delays from seconds to days.</li>
              <li>Mandatory delivery accounting: a permanent failure must produce an explicit bounce.</li>
            </ul>
          </section>
        </div>
      ),
    },
  ],
};
