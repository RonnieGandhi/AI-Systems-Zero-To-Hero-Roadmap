Email looks like a message queue with a nice screen. The catch is that other people's servers talk to yours using a decades-old protocol, and once you say "accepted", the message is your problem. Lose it and nobody will send it again.

> **The answer in 30 seconds.** Run cheap checks while the sender is connected, save the raw message durably, queue a pointer to it, and only then say `250 OK`. Spam scoring, parsing and indexing happen afterwards. Keep bytes in a blob store, mailbox rows partitioned by user, and search as a rebuildable copy.

## Functional requirements

1. Send mail with attachments to any address.
2. Receive mail from any mail server, filtering spam and malware.
3. List, read, label and delete mail, grouped into threads.
4. Search by sender, subject, body and attachment name.
5. Tell web and mobile clients that new mail arrived.

**Out of scope:** calendar, chat, end-to-end encryption and legal holds.

**Ask before designing:** must it interoperate with the open mail network, is search over message bodies, and how large can an attachment be? Without the first, this is a chat system with folders.

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Durability | No message lost after `250 OK` | Replicated storage before replying |
| Delivery time | In the inbox within 5 s of acceptance, p99 | A short asynchronous pipeline |
| Search | p99 under 200 ms, new mail searchable within 5 s | A per-user index |
| Availability | 99.99% for receiving and reading | Indexing and scoring may lag without blocking receipt |
| Spam accuracy | Under 0.01% of good mail marked as spam | Layered filtering with feedback |

## Capacity estimates

Take 1 billion users, 300 billion delivery attempts a day, 75 billion of them accepted and 50 billion of those reaching inboxes, at an average of 250 KB per inbox message including attachments.

| Estimate | Working | So what |
|---|---|---|
| Attempts | 300 billion ÷ 86,400 = 3.5 million per second | Reject junk at the door, cheaply |
| Accepted | 75 billion ÷ 86,400 = 870,000 per second | What the queue and spam model carry |
| Inbox mail | 50 billion ÷ 86,400 = 580,000 per second | What you keep long term |
| New bytes | 50 billion × 250 KB = 12.5 PB per day | Object storage, not database rows |
| Full quotas | 1 billion × 15 GB = 15 EB | Tiering and deduplication matter |
| Searches | 100,000 per second at peak | Route each to one user's index shard |

Assume spam-folder mail is small and expires after 30 days. The sentence to say: **bytes dominate, so keep them out of the metadata database**.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Message | Headers, snippet, flags, pointers to blobs | User and time, newest first |
| Label entry | One row per message per label | User, label, time |
| Thread | Message ids in one conversation | User and thread id |
| Blob | Body or attachment bytes | Tenant and content hash |
| Outbound job | Recipient, attempts, next retry time | Recipient domain |
| Search document | Words from one message | User id, derived and rebuildable |

The mailbox rows and blobs are the truth. Search and unread counts are derived.

```
messages      partition (user_id, month)         sort (reverse_time, message_id)
label_index   partition (user_id, label, month)  sort (reverse_time, message_id)
threads       partition (user_id, thread_id)     sort (reverse_time, message_id)
msgid_index   key (user_id, rfc_message_id)      -> thread_id, message_id
delivery      key (user_id, rfc_message_id, content_hash)  -> message_id, done
blob_refs     key (tenant_id, sha256)            -> blob, ref_count
submissions   key (user_id, idempotency_key)     -> state, published
```

## API design

```
GET  /v1/messages?label=INBOX&cursor=...
GET  /v1/threads/{id}
POST /v1/messages/send          Idempotency-Key      -> 202, or 413 over 25 MB
PUT  /v1/messages/{id}/labels
GET  /v1/messages/search?q=from:alice+invoice
GET  /v1/changes?since={history_number}
PUSH {history_number}          new mail hint to web and mobile

Inbound SMTP replies
  250  accepted, now my responsibility
  451  temporary failure, send it again later
  550  rejected for good
```

If you cannot store the message safely, answer `451`. The sending server keeps its copy and retries, which is free durability. Page with a cursor, because an offset shifts whenever new mail arrives.

## High-level design

### When do you say 250 OK?

| | Process everything, then accept | Store, accept, then process |
|---|---|---|
| Sender waits for | Spam model, parsing, mailbox writes | A durable write and a queue append |
| A slow model | Stalls incoming connections | Grows a queue |
| Bad mail | Can still be rejected | Can only be filed as spam |
| Choose it for | A tiny service | Anything large |

**My advice:** store, accept, then process. Do the fast checks that justify a rejection first (sender reputation, unknown recipient, authentication, malware), and leave the expensive model until after. Rejecting later means sending a bounce to an address that is often forged.

> The queue in the middle is what absorbs spikes. See [Message Queues](/system-design/core-concepts/17-message-queues-fundamentals).

### Draw this

```board
group green Inbound path: sender mx staging queue mda blobs
group blue Send path: client api outq smtpout

staging [1,0] yellow: Raw staging | full message bytes
blobs [3,0] yellow: Blob store | bodies, attachments | deduped per tenant
sender [0,1] white: Sending server | SMTP | retries on 4xx
mx [1,1] white: MX gateways | rate, SPF, DKIM, DMARC | 250 only after queueing
queue [2,1] purple: Inbound queue | pointer to raw bytes | replicated
mda [3,1] blue: Delivery workers | spam model, parse | filters, threading
client [1,2] white: Web and mobile
api [2,2] blue: Mail API | list, read, label, send
mailbox [3,2] green: Mailbox store | partitioned by user | message and label rows
smtpout [1,3] blue: SMTP senders | DKIM sign | retry or bounce
outq [2,3] purple: Outbound queue | grouped by domain
search [3,3] yellow: Search index | derived, per user

sender -> mx
mx -> staging: save first
mx -> queue
queue -> mda
mda -> blobs
mda -> mailbox: rows
client -> api
api -> mailbox
api -> outq: via outbox
outq -> smtpout
mailbox ..> search: index
```

1. **Receive:** gateway, staging, queue, then `250 OK`.
2. **Deliver:** workers score, parse and write the mailbox.
3. **Read:** list from user-partitioned rows, never scan bodies.
4. **Search and notify:** both hang off delivery and may lag.
5. **Send:** a separate queue, because other people's servers are slow.

### One message, end to end

1. The sending server looks up your MX record and connects.
2. The gateway checks its reputation, then each recipient. Unknown users get `550`.
3. It receives the message, checks authentication and scans for malware.
4. It writes the raw bytes to staging, then appends a pointer to the queue, then says `250 OK`.
5. A delivery worker scores it, splits out body and attachments, and finds the thread.
6. It writes the mailbox rows, records the change under a new history number, then marks delivery complete.
7. A change event updates the search index and sends a push.
8. The client asks for changes since its last number and shows the mail.

## Deep dives

### Can you lose an accepted message?

**The obvious approach** puts the message on a queue and replies. Queues reject large messages (Kafka defaults to about 1 MB), and a broker that acknowledges from one machine's memory can lose it.

**Instead**, write the bytes to blob storage and put only a pointer on the queue:

```diagram
sender             MX gateway             staging              queue
  │                     │                    │                    │
  ├─────DATA───────────►│                    │                    │
  │                     ├─────write bytes───►│                    │
  │                     │◄────stored─────────┤                    │
  │                     ├─────append pointer─┼───────────────────►│
  │                     │◄────replicated─────┼────────────────────┤
  │◄────250 OK──────────┤                    │                    │
  ▼                     ▼                    ▼                    ▼
```

The two writes are not one transaction, so order them. Write the bytes completely, then the pointer. A pointer can therefore never refer to a half-written message.

- **Failure between the two:** reply `451`. A sweeper deletes staged bytes that are old and have no delivery record, with an age limit far longer than any queue backlog.
- **Queue reply times out:** you do not know if the pointer landed. Reply `451` anyway. The retry may create a second copy, which delivery removes by `Message-ID` and a hash of the message as the sender sent it, leaving out the headers your gateway added.
- **Cleanup:** delete staged bytes only after every recipient is marked done.

"Replicated" means several in-sync copies have it: replication factor 3, `acks=all` and at least 2 in-sync replicas. See [Kafka Internals](/system-design/core-concepts/18-kafka-architecture-and-guarantees).

### How do you store a billion mailboxes without duplicates?

**The obvious approach** is one SQL table with bodies in it. At 580,000 messages a second and 250 KB each, the database spends itself on bytes it never queries.

**Instead**, every screen is "this user, newest first", so partition by `user_id` in a wide-column store such as Bigtable or Cassandra, with a month in the key so a heavy user has no endless partition. A label is just another index row. Listing the inbox is one range read, and the price is that one message with three labels is four or more writes.

Those writes can land on different partitions, so they are not atomic, and the queue will redeliver. Make the worker repeatable:

```
claim = insert delivery(user, msgid, hash) if not exists
        -> fixes message_id and timestamp once
write blobs          (content-addressed, so repeats are harmless)
write message row, label rows, thread row   (same keys every time)
record the change in the mailbox history    (a repeat is harmless)
mark delivery done
```

A crash leaves a claim that is not done, and the next attempt writes the same keys again. A repair job picks up old unfinished claims. Unread counts are derived, so recount rather than trust increments that may repeat.

**Why not sharded MySQL?** It works and gives you transactions. You then manage the resharding of a billion users yourself. See [SQL versus NoSQL](/system-design/core-concepts/06-sql-vs-nosql).

### How does spam filtering fit in?

**The obvious approach** runs the best model on everything while the sender waits. It takes 100 to 300 ms, so a spam wave stalls your front door.

**Instead**, order the layers by cost:

| Layer | When | Checks | Stops (assumed) |
|---|---|---|---|
| Connection | Before the message body | IP reputation, rate limits, recipient exists | 150 billion a day |
| Authentication and content | Before `250 OK` | SPF, DKIM, DMARC, malware, rules | 75 billion a day |
| Model | After `250 OK` | Score, then inbox, warning or spam folder | Files about 25 billion |

**SPF** says which servers may send for a domain. **DKIM** is a domain's signature over the message, so tampering shows. **DMARC** requires that one of them passes for the domain in the visible sender address, and says what to do when neither does.

Reject only what you are sure about. A wrong rejection loses real mail, while a wrong spam folder can be undone. The model sees 870,000 messages a second at about 0.2 s each, roughly 170,000 running at once, so it is the fleet to size. If it is down, let the queue grow or deliver with rules only. Do not stop accepting.

**What fails next** is a label change. Moving a message out of the inbox deletes one index row and adds another. If only the first happens, the mail seems to vanish. So record the intended labels on the message row first, with a version, then make the index rows match it. A repair job compares the two, and a list request can drop any index row that the message row no longer supports.

### How is search kept fast?

**The obvious approach** scans message text with `LIKE`. One user with 60,000 messages makes that gigabytes per query.

**Instead**, build an inverted index, from each word to the messages containing it. A user only searches their own mail, so route documents and queries by `user_id`. One query touches one shard instead of all of them. Many users share a shard, with a mandatory user filter on every query. Forgetting that filter is a data leak, so add it in the query service and not in each caller.

Indexing runs after delivery from the change stream, keyed by message id so repeats overwrite. Deletes and label changes flow through the same stream. If it falls behind, mail still arrives and search is briefly incomplete. A corrupted index is rebuilt from mailbox rows and blobs. The method is in [search and inverted indexes](/system-design/core-concepts/40-search-and-inverted-index-fundamentals).

### What if the other server is down?

**The obvious approach** sends during the user's request. The user then waits on a server you do not control, and a failure has nowhere to go.

**Instead**, save one submission record, return `202`, and let a relay publish from that record to the queue. This [outbox](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox) closes the gap where mail is saved but never queued. Group the queue by recipient domain, so one slow domain cannot block the rest and connections are reused.

- A `4xx` reply or timeout: retry after 1 minute, then at growing intervals, for up to about five days.
- A `5xx` reply: stop and put a bounce message in the sender's inbox.

The retry time lives on the job, not in a sleeping worker. A scheduler moves due jobs back to the queue, and a cap on connections per domain stops a recovered server being flooded with five days of backlog.

Keep the state per recipient, or one failure resends to everyone. A connection that drops after you sent the body is ambiguous. Retrying can deliver twice, and SMTP gives you no way to prevent it. Say so.

Mail between your own users skips SMTP and joins the inbound queue, but still passes the spam and malware checks.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Staging or queue down | Senders get `451`, mail is delayed | Senders retry for days |
| Delivery worker dies | A short delay | Redelivery repeats the same writes |
| Spam model down | Delay, or weaker filtering | Queue, or fall back to rules |
| Search lagging | New mail missing from results | Replay the change stream |
| Mailbox partition hot | One user is slow | Month buckets, throttle that sender |
| Push lost | Mail appears late | The next changes call catches up |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Accept then classify | A fast, stable front door | Cannot reject what the model catches |
| Staging copy before the queue | A clear durability point | One extra write of every message |
| Row per label | Cheap inbox reads | Write amplification |
| Blob dedup per tenant | Less storage | Reference counting and careful deletion |
| Asynchronous search | Delivery never waits | New mail is searchable a few seconds late |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Put the email in Kafka" | Put the bytes in blob storage and a small pointer in the queue |
| "Return 250 and process later" | Return 250 only after a replicated write |
| "Store everything in one SQL table" | Partition by user and keep bytes outside |
| "Search with a LIKE query" | Keep an inverted index routed by user |
| "Delivery is exactly once" | Retries can duplicate, so deduplicate on arrival |

**How deep to go:** with one to two years of experience, separating receive, send, storage and search with a queue is strong. Senior candidates are expected to define the `250 OK` boundary and the dual writes.

## 60-second recall

- **Boundary:** bytes stored, pointer replicated, then `250 OK`.
- **Failure reply:** `451` means try again, and the sender keeps the message.
- **Storage:** blobs for bytes, user-partitioned rows for mailboxes.
- **Repeats:** claim the delivery, write the same keys, mark done.
- **Spam:** reject before acceptance, only file after.
- **Search and send:** per-user derived index, outbox per domain, retry `4xx`, bounce `5xx`.
- **Line to remember:** accepting a message means you own it.

:::depth Senior | One attachment, 5,000 recipients | Deduplication is easy to write and hard to delete.
Store each attachment once under its content hash, **inside one tenant**. Sharing across tenants leaks information (an attacker can learn that a file already exists) and breaks per-tenant encryption keys. A 10 MB file sent to 5,000 colleagues is then 10 MB instead of 50 GB.

Keep references as rows of `(tenant, hash, user, message_id)` where you can, since adding the same row twice is harmless and a bare counter is not. When none remain, do not delete. Mark the blob, wait a grace period and recount. A new message may be adding a reference at that very moment, so a new reference must also clear the mark.

Leaking some storage is far cheaper than losing an attachment that someone can still see.

Also verify the hash when you read. A mismatch means a damaged copy, and because one object now serves thousands of mailboxes, repair it from a replica at once.
:::

:::depth Senior | What makes two emails one conversation | Subject lines alone get it wrong.
Each message carries a `Message-ID`, and a reply names its parent in `In-Reply-To` and its ancestors in `References`. Look those up in the per-user `msgid_index`, newest ancestor first, to find the `thread_id`.

Some clients drop the headers. A fallback that matches the cleaned subject plus overlapping participants within a few days helps, but keep it conservative. Merging two unrelated "Hello" messages is worse than splitting one thread.

Replies can also arrive before the message they answer, which creates two threads. When a later message references both, merge them by moving the thread rows.

Threads are per user, because each person has a different subset of the conversation.

For example, message C names B in `In-Reply-To` and lists A and B in `References`. If B never reached this user, because they were not copied, the lookup still finds A and C joins the right thread. Cap how far you walk a long `References` list, since some mailing lists grow it without limit.
:::

:::depth Senior | How clients stay in sync | A push is a hint, not the data.
Keep an increasing history number per mailbox and record every change under it: arrived, read, labelled, deleted. A push notification says only "you are now at 4812". The client at 4805 asks for changes since 4805 and applies them.

A lost or duplicated push does no harm, because the next request catches up. If the client is too far behind for the retained history, it does a full resync of the newest pages.

The number must be assigned in order per mailbox, which one owner or a conditional increment can do. If two writers could publish 4813 before 4812 is visible, a client would skip a change forever. This one log serves mobile, web and IMAP clients.

The change response also carries the newest number, so a client that receives 200 changes at a time keeps asking until its number matches. Keep the history for weeks, not forever.
:::

:::depth Staff | Your sending reputation is a shared resource | One spammer can get everyone's mail rejected.
Other providers judge your outbound IP addresses. Rate limit per account, scan outbound mail, and separate new or risky senders onto different IP pools. Warm new addresses slowly.

Watch deferral and bounce rates per destination domain. When a domain starts deferring, slow down for that domain instead of retrying harder, which is [backpressure](/system-design/core-concepts/37-backpressure-and-load-shedding) applied to someone else's system. Retrying harder only makes your reputation worse.

Publish SPF for your sending addresses and sign every message with DKIM, or other providers will file your users' mail as spam.

Watch complaint reports too. Many providers send a feedback message when a user marks your mail as spam. Feed those back to the account that sent it, and suspend accounts that cross a threshold before the whole pool suffers. An account that suddenly mails thousands of new addresses should be held for review before the mail leaves.
:::

:::depth Staff | A bad spam model ships | Acceptance stays safe, filing does not.
Because the model only files messages, a bad release loses nothing. Mail lands in the wrong folder.

Roll back the model, then find messages scored by the bad version (store the version on each row) and score them again. Move only those the user has not touched. A person's own "not spam" action must always win over a rescore.

Prevent the next one. Run a new model in shadow on live traffic and compare its labels, then give it 1% of mail while watching the false positive rate and "not spam" clicks. Spam folders expire after 30 days, so detect problems well inside that window.

Rescoring is a batch job over potentially billions of rows, so run it newest first and at a limited rate. Each move goes through the normal label write, which raises the history number and lets clients update without a special path. Keep the previous model loaded so the rollback is a switch, not a deploy.
:::
