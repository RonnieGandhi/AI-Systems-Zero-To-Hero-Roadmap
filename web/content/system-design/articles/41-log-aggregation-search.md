Hundreds of thousands of machines write all the time, a few engineers search now and then, and those searches matter most during an outage, when log volume jumps. The design is mostly about stopping those two sides from hurting each other.

> **The answer in 30 seconds.** An agent tails each log file and sends batches to a gateway, which confirms only after Kafka has them. An indexer builds one search index per hour of logs, and an archiver keeps compressed raw files in object storage. At a peak, search falls behind instead of data being dropped.

## Functional requirements

1. Collect logs from many services, through a host agent or an API.
2. Search by time range, keyword and fields, and count results over time.
3. Alert on log conditions, such as a burst of errors.
4. Keep logs searchable for a month and archived for a year.

**Out of scope:** tracing, metrics storage, and machine-learned anomaly detection. Offer live tail as a follow-up.

**Ask before designing:** how much is written at average and peak, do people search for any word or only within a known service, and what may be dropped when everything is on fire?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| No loss at peaks | Buffer and lag, within stated limits | A durable queue, and files that wait |
| Durability | A confirmed event survives losing a node or zone | Replicated writes before the reply |
| Freshness | Searchable within 30 seconds at normal load | Streaming indexing |
| Search latency | Under 2 seconds at p95 for the last 24 hours | An index, pruned by time |
| Alert delay | Under 60 seconds | Alerts must not depend on search |
| Retention | 7 days hot, 30 days searchable, 1 year archived | Storage tiers |

## Capacity estimates

Take 500,000 hosts writing 2 lines a second each, 500 bytes a line, and a 3 times peak.

| Estimate | Working | So what |
|---|---|---|
| Event rate | 500K × 2 = 1M per second, 3M peak | Put a buffer before the index |
| Volume | 500 MB per second = 43 TB a day | Storage cost is the real problem |
| Kafka, 24 hours | 43 TB × 3 copies = 130 TB before compression | A day of safety is affordable, a month is not |
| Hot index | 43 TB × 2 copies × 7 days = about 605 TB of SSD, if the index is as large as the raw text | Only recent data stays on SSD |
| Indexing fleet | 90 nodes × 40K writes per second, halved by the replica = 1.8M events per second | Above average, below peak, on purpose |

Say this aloud: **at a peak I let search lag, because sizing for 3M per second means about 60 more nodes that mostly sit idle.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Log event | `event_id`, time, service, host, level, message, attributes | `event_id` inside an hourly index |
| Checkpoint | How far the agent has safely sent each file | File identity, on the host |
| Hourly index | Searchable copy of events that happened in that hour | Time range |
| Archive file | Compressed raw events, the long-term copy | Tenant, date, hour |
| Alert rule and incident | Condition, current state, version | `(rule_id, group)` |

Who holds the truth changes: the file until confirmed, then Kafka for 24 hours, then the archive. The search index is **always rebuildable**.

```
Agent disk      file_uuid -> acknowledged offset
Kafka           logs topic, 300 partitions, key = agent_id, kept 24 h
Search index    logs-2026.03.14.04           document id = event_id
                  ts: date | event_id, service, host, level: keyword
                  message: text | attributes: flattened
Object storage  archive/{tenant}/{date}/{hour}/{partition}-{from}-{to}.zst
PostgreSQL      rules, incidents (rule_id, group, state, since), outbox
```

`keyword` fields match exactly and can be grouped. A `text` field is split into words for the inverted index.

## API design

```
POST /v1/logs                 { events: [{eventId, ts, service, level, message, attributes}] }
GET  /v1/logs/search?from=&to=&q=&filter=&limit=&cursor=
POST /v1/logs/aggregate       { from, to, filter, groupBy, interval }
POST /v1/alerts/rules         { match, condition, window, channels }
```

`202` means stored in Kafka, not yet searchable. `429` (over quota) and `503` (cannot store) mean back off and keep the data. A timeout means unknown, so resend the same batch with the same IDs. The tenant comes from the API key. Every search needs a time range. The cursor holds the last result's time and `event_id`, so page 50 costs no more than page 1.

## High-level design

### Index every word, or only the labels?

| | Inverted index (Elasticsearch) | Labels only (Grafana Loki) |
|---|---|---|
| Finds a word by | Looking it up | Scanning the chunks that match the labels |
| 30 days here | 605 TB SSD plus about 1 PB of objects | About 162 TB of objects |
| Rare word across all services | Fast | Reads everything |
| Choose it for | Broad, frequent investigation | Searches that name a service and a recent range |

**My advice:** draw the inverted index, because the usual question asks for keyword search. Then say that if cost matters most and people know which service they want, you would index labels only.

> New to the idea? Read [Inverted Index](/system-design/core-concepts/40-search-and-inverted-index-fundamentals).

### Draw this

![Log ingestion and search: agents write through a gateway into Kafka, which feeds an indexer, an archiver and an alerting stream processor, with a query service in front of the search index](/diagrams/hld/41-log-aggregation-search/architecture-1-log-search.962c88cb.svg "/diagrams/hld/41-log-aggregation-search/board-1-log-search.5e6f8230.svg")

Build it in this order:

1. **Collect:** app writes a file, agent ships it, gateway puts it in Kafka.
2. **Search:** indexer and archiver as separate consumers, query service in front.
3. **Alert:** a third consumer counts matches into time series.
4. **Cost:** move old indexes to cheaper tiers.

### One log line, end to end

1. The checkout service writes "payment timeout" to a local file and carries on.
2. The agent reads it, joins any stack trace lines, redacts secrets and gives it an `event_id`.
3. Within 5 seconds, or at 1 MB, it sends a batch.
4. The gateway checks the key and quota and produces to Kafka. After Kafka acknowledges, it replies 202 and the agent advances its checkpoint.
5. Three consumer groups read it independently. The indexer writes it to that hour's index, the archiver adds it to a compressed file and the stream processor counts it against the rules.
6. An engineer searches the last hour for "timeout". The query service adds the tenant filter, picks two indexes, asks their shards and merges the newest first.

## Deep dives

### How do you avoid dropping logs?

**The obvious approach** has applications send logs straight to the search cluster. When the cluster slows, either the application blocks on logging or the lines are thrown away, and both happen during an outage.

**Instead**, nobody forgets an event until the next holder has it.

![Each holder keeps a log line until the next one confirms it, and a lost reply causes a resend](/diagrams/hld/41-log-aggregation-search/ack-chain.237ffd10.svg)

1. The app writes to a local file, so logging never waits on the network.
2. The agent moves its checkpoint only after a `202`.
3. The gateway replies `202` only after Kafka confirms every record with `acks=all`, replication 3 and at least 2 in-sync replicas.
4. Each consumer commits its offset only after its own write succeeds.

During an outage the file is the buffer, and that has a limit. Keeping 1 GB of rotated files lasts 11 days at 1 KB per second but 33 minutes at 500 KB per second. A destroyed host takes unsent lines with it. Say both before you are asked.

**What breaks** is file identity. Rotation renames `app.log` and starts a new one. An agent tracking by name skips the tail of the old file or rereads the new one. Track each file by its inode plus a fingerprint of its first bytes, finish the old file before dropping it, and avoid rotation that truncates in place, which can destroy lines not yet read.

> The buffer in detail: [Kafka](/system-design/technologies/kafka-as-replayable-log).

### What if the same batch arrives twice?

A lost reply makes the agent resend, so delivery is at least once. Kafka's idempotent producer does not help, because this is a new request. **The obvious approach** lets the index assign document IDs, and every resend then becomes a second copy that inflates error counts.

**Instead**, the agent derives `event_id = hash(agent_id, file_uuid, offset)`, which is the same however many times the line is read. Use it as the document ID with create-only writes:

```
resp = bulk_create(index = logs-{event hour}, id = event_id, docs)
for each item:
    201 created or 409 exists  -> done
    429 or 503                 -> retry with backoff
    400 bad mapping            -> publish to the dead-letter topic
commit offsets only when every item is done
```

A bulk request can half succeed, so the overall status is not enough. An ID is only unique within one index, which is why indexes are named by the **event's** hour: a retry cannot change it. A line with no timestamp of its own needs the agent to stamp it once and reuse that stamp on resend.

The price is real. With supplied IDs the engine must check for an existing document on every write, which lowers indexing throughput. Measure it, since it feeds your node count. See [idempotent effects](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### How do you search petabytes without going broke?

![An inverted index lists the documents for each word, while a labels-only index picks chunks and scans them](/diagrams/hld/41-log-aggregation-search/inverted-index-vs-labels.8043846f.svg)

**The obvious approach** keeps everything in one big index on SSD. A year is 15.7 PB raw before copies, and deleting old rows one by one rewrites index files all day.

**Instead**, one index per hour, and skip as much as possible. The query service picks only the hourly indexes in the time range, filters on service and level, then matches text. A keyword search matches whole words, not arbitrary substrings.

| Age | Where | Search speed |
|---|---|---|
| 0 to 7 days | SSD, two copies | Seconds or less |
| 8 to 30 days | Index files in object storage, cached | Slower |
| Up to 1 year | Compressed raw files, about 2 PB at 8 times | A batch job |

Expire data by dropping whole indexes. When one moves to object storage after 7 days, its replica can go, because object storage already keeps it redundantly.

**What breaks** is one query, such as a leading wildcard over 30 days, tying up every node. Require a time range, put a timeout on every query, cap concurrency per tenant and flag partial results. A count that silently skipped three shards is worse than an error.

> Shards, segments and mappings: [the Elasticsearch guide](/system-design/technologies/elasticsearch-for-retrieval).

### What happens during an error storm?

A database fails, 500 services retry and log every attempt. **The obvious response** is to add indexer processes. That does nothing if the search cluster is the limit, and can make it worse with rejected writes and more retries.

![During a one hour peak at three times average, the backlog grows in Kafka and drains afterwards](/diagrams/hld/41-log-aggregation-search/peak-backlog.43fac119.svg)

At 3M per second for an hour against 1.8M of capacity, indexing falls 4.3 billion events behind. Search is **24 minutes** stale at the end and needs 1.5 hours to catch up. Nothing is lost while the lag stays inside Kafka's 24 hours.

Stale search during an incident hurts, so decide what goes first:

- Put errors on their own topic and index them ahead of the rest.
- Cap each tenant and container. Count what is over the cap and emit a summary line, so the gap is visible.
- If something must go, sample `DEBUG` in the indexer and record how much.

Dropping is a policy people agreed to in advance, never an accident of full buffers. More in [backpressure](/system-design/core-concepts/37-backpressure-and-load-shedding).

### How do alerts work when search is behind?

**The obvious approach** runs each rule as a search every few seconds. A thousand rules is a constant query load, and during a storm those searches read stale data and report that all is well.

**Instead**, a separate consumer matches events against rules and writes counts per 10 seconds, and an evaluator checks those.

![Log events are counted into time series, which an evaluator checks before recording an incident and notifying](/diagrams/hld/41-log-aggregation-search/alert-path.fba42dfe.svg)

Alerts stay current while indexing lags. Write each window's **total**, not an increment, so a replay after a crash overwrites instead of adding. An agent resend is a new record and still counts twice, unless the processor also remembers recent event IDs. The catch is that a new rule cannot count the past.

The incident state change and the notification request are saved in one transaction, with `UPDATE ... WHERE state = old` so two evaluators cannot open two incidents. A retried send can page twice, which beats not paging.

**The trap:** silence is not health. If a service's logs stop arriving, its error count reads zero. Mark the incident stale instead of resolving it. See [event time and aggregation](/system-design/playbooks/event-time-and-aggregation).

### What breaks, and what happens next?

| Failure | What the engineer sees | How you recover |
|---|---|---|
| Gateway or Kafka down | No new logs in search | Agents back off and files buffer until rotation |
| Indexer crashes | Search lags | Replay from the committed offset. Same IDs, no copies |
| Search node dies | Slower for a while | The replica takes over and a new copy is built |
| Search cluster lost | No search | Restore snapshots, replay Kafka, alerts keep working |
| Bad field type | Some lines missing | Read the dead-letter topic, fix, replay |
| One noisy tenant | That tenant gets 429 | Quota at the gateway |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Kafka before indexing | Search outages do not lose data | Another cluster, and delay when behind |
| Full-text index | Fast broad search | Large SSD fleet and indexing CPU |
| Index by event hour | Cheap expiry, safe retries | Late events need a backfill index |
| Indexing sized below peak | About 60 fewer nodes | Stale search during storms |
| Alerts from the stream | Current and cheap | A new rule cannot count the past |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Services write straight to Elasticsearch" | Buffer in files and Kafka |
| "Kafka means we never lose logs" | Name the file limit, host loss and retention |
| "Exactly-once delivery" | At least once, with a stable document ID |
| "Keep 30 days on SSD" | Do the multiplication, then tier |
| "Put request ID as a label" | Fine as indexed text, fatal as a stream label |

**How deep to go:** with one to two years of experience, agent, queue, indexer, search and a basic alert are enough, if you can say why the queue is there. Senior candidates raise duplicates, tiers and lag unprompted.

## 60-second recall

- **Chain:** file, agent, gateway, Kafka, consumers. Confirm before forgetting.
- **Index:** one per event hour, rebuildable.
- **Tiers:** 7 days SSD, 30 days searchable, 1 year archive.
- **Peak:** lag, do not drop.
- **Alerts:** separate consumer, stale is not resolved.
- **Numbers:** 1M lines per second, 43 TB a day.

:::depth Senior | Messy logs from real teams | One service's odd JSON can reject documents or bloat the cluster.
Define the core fields strictly. Put all other attributes into one `flattened` field, or thousands of unique keys will bloat the cluster's metadata. The price is that those values behave as strings, so promote a field you need numeric ranges on.

A type clash such as `status: "ok"` against a numeric field gets the document rejected. Read every item in a bulk response: retry the throttled ones, send the bad ones to a dead-letter topic with the reason, then commit. Alert on the dead-letter rate by service, so the team that broke its format hears about it the same day.

Cap line size, and join stack traces in the agent, flushing after a short quiet period so the last exception is not held back.

Redact secrets and personal data in the agent, **before** storage, since deleting them later from hourly indexes, snapshots and archives is painful. Pattern matching misses things, so treat access to logs as access to sensitive data: the query service adds the tenant and environment filter from the caller's identity and audits searches.
:::

:::depth Senior | The archiver is the consumer to watch | It writes the only long-term copy.
The indexer can always be replayed from the archive. The archive cannot be rebuilt from anything once Kafka has deleted the data. So page on archiver lag long before it nears 24 hours, say at 2 hours, which leaves time to fix it.

Make its retries safe by cutting files at fixed offset ranges, so a crash after upload and before commit rewrites the same file under the same name. A range that depends on the clock produces overlapping files and duplicate lines on restore.

Store a count per file and compare it with the offsets it claims to cover. A silent gap in an archive is usually discovered a year later, during an audit.

For a search outage longer than Kafka retention, replay the missing window from the archive into a separate backfill topic that the alert consumer ignores, or old errors page people again. Rehearse that restore. It runs at your spare indexing capacity, here 0.8M events a second, so one lost day takes about 30 hours.
:::

:::depth Staff | Shards and hot spots | Even spreading and narrow queries pull in opposite directions.
An hour is about 1.8 TB, so roughly 36 shards of 50 GB. Spreading documents by ID is even, but every query touches all of them: a week is over 6,000 shard searches.

Routing each service to 4 of the 36 shards cuts a one-service week to 672. A very large service then overloads its 4, so give it its own index. In Kafka, key by agent rather than by service, because logs need no ordering across a service and service keys create hot partitions. Results are ordered by timestamp at query time.

Also check where writes land. With 36 primaries and 36 replicas, the current hour writes to at most 72 of the 90 nodes. Use about 45 primaries if you want every node indexing.

Too many small shards is the other failure, for example one index per service per day. Each shard costs memory and cluster metadata, so small services share an index and are filtered by the `service` field.
:::

:::depth Staff | When they also ask for metrics | Share the pipeline, not the store.
![Logs and metrics share agents, gateway, Kafka and alerting, but use separate topics and stores](/diagrams/hld/41-log-aggregation-search/architecture-2-logs-and-metrics.78df89dc.svg "/diagrams/hld/41-log-aggregation-search/board-2-logs-and-metrics.aecf0221.svg")

The agent, gateway, Kafka cluster, alert evaluator and notifications serve both. Metrics get their own topic, consumers and time series database, so a log flood cannot delay metric alerts.

The data differs more than the plumbing. A log line is about 500 bytes of text with any fields. A metric point is a number on a named series, a couple of bytes stored. Metrics can be downsampled into coarser history, while text can only be kept or deleted. Logs tolerate values such as a request ID, but each new label value in a metrics store is a new series.

Link the two through a trace or request ID in the log line, so someone can go from a spike on a chart to the lines behind it. See [metrics aggregation](/system-design/problems/39-distributed-metrics-aggregation). Decide that policy before the cluster fills with tiny indexes.
:::

:::depth Senior | Who watches the logging system? | Its failure looks like a quiet, healthy day.
Watch agent lag, gateway rejections, consumer lag, indexing rejections, dead-letter rate and the time from event to searchable. Send these to a small, separate monitoring stack, ideally in another account or region. If the logging platform logs its own errors only into itself, an outage erases the evidence.

Measure completeness, not just health. Have agents report how many lines they read each minute, and compare that with what was indexed. A gap between the two finds lost data that no component reported.

Add synthetic lines: write a known event on a few hosts every minute and check that search returns it within 30 seconds. That tests the whole chain, including the query path.

Finally, add a heartbeat rule that should always be firing, and page when it **stops**. That catches a dead evaluator or notification path, which no ordinary rule can report. Page someone for that, and keep the check simple.
:::
