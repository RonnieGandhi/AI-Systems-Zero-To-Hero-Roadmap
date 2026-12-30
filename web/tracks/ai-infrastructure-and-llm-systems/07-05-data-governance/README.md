# Data governance, retention and residency for inference workloads

> Study notes · AI Infrastructure & LLM Systems · Chapter 7: AI Platform Security & Multi-Tenancy. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

One prompt is copied into many places before its response finishes: gateway logs, traces, a queue, GPU memory, a prefix cache and perhaps host swap. Weeks later a sample of it may sit in an evaluation dataset. A deletion request or a residency rule fails on whichever copy was forgotten.

## Mental model

Governance starts with a data map. For every copy, record what it contains, which region holds it, when it expires, who can read it and how it is removed.

Three invariants follow from the map:

1. No copy leaves a region that the tenant has not allowed.
2. Every persisted copy has an owner and an expiry.
3. Content is not persisted unless something explicitly asks for it.

## How it works

### Find the copies

| Location | What it holds | What bounds its lifetime | How it is removed |
|---|---|---|---|
| Application and gateway logs | Prompts, if logged carelessly | Log retention | Expiry, since rewriting is hard |
| Traces | Text attached to spans | Trace backend retention | Expiry |
| Queues and brokers | Whole requests | Retention in log-based brokers, acknowledgement in work queues | Expiry, compaction or purge |
| KV and prefix cache | Token IDs and derived tensors | Free or eviction | Eviction or restart, not erasure |
| Offloaded cache on host or disk | The same | Engine policy | Delete and encrypt |
| Crash dumps | Anything in memory | Dump settings | Disable or restrict |
| Batch inputs and outputs | Full content in object storage | Lifecycle rules | Expiry or delete |
| Evaluation and training sets | Sampled content | Nothing, unless managed | Lineage-driven delete |
| External model providers | Full content | Their terms | Contract and settings |

Two rows surprise people. A consumed message usually stays in a log-based broker until retention expires. Freeing a KV block does not overwrite it, so treat cache memory and its offload tiers as sensitive. The [KV cache lifecycle notes](../03-05-kv-cache-lifecycle/README.md) explain when blocks are reused.

### Label at the edge and carry the label

Attach policy to the request when it enters: tenant, allowed region, retention class, whether content capture is permitted and whether training use is permitted. Every component that persists data reads the label. A retention class is configuration, not a comment in a wiki:

```yaml
retention_classes:
  metadata_only:
    capture_content: false
    metadata_days: 400
  debug_sampled:
    capture_content: true
    sample_rate: 0.01
    content_days: 7
    redact: [email, phone, api_key]
```

The day counts are placeholders. Your contracts and legal obligations set the real values. A label binds only the code that reads it. Crash dumps, swap and third-party agents ignore it, so restrict those in their own configuration.

### Log metadata, not content

The default record is request ID, tenant, model version, token counts, timings and outcome. When debugging needs content, make capture opt-in, sampled, redacted, stored separately, short-lived and access-logged. Redaction detectors miss things, so they lower risk without removing it. Never put prompt text in metric labels, span names or exception messages.

### Residency is a property of the whole path

```mermaid
flowchart TB
    E["Router: pick region by hostname,<br/>without decrypting"]
    subgraph ra["Region A (residency boundary)"]
        G["Gateway and queue: authenticate,<br/>check tenant region"]
        M["Model servers and caches"]
        L["Logs and traces"]
        S["Object storage and backups"]
    end
    subgraph global["Global control plane"]
        C["Config and model metadata,<br/>no tenant content"]
    end
    F["Reject: region unavailable"]
    E -->|"hostname for region A"| G
    G --> M
    G --> L
    M --> L
    G --> S
    C -->|"policy and versions"| G
    E -->|"region A is down"| F
```

Model servers are the obvious part. Logs, traces, backups, WAF and CDN records, security tooling and support access move data too. A central log sink in another region breaks residency as surely as a misrouted request. So does an edge outside the allowed region that decrypts or logs the request before routing it. Regional endpoints avoid this.

Failover is where the promise is tested. Sending traffic to a healthy region moves data. Fail closed by default, and fail over only to a region the tenant has agreed to in advance.

### Deletion

Short TTLs do most of the work. For targeted deletion you need an index from tenant or data subject to records. **Crypto-shredding** encrypts each tenant's persisted data under its own key and destroys the key, which also reaches backups. It only works if no plaintext copy exists and every copy of the key, including cached and backed-up ones, is destroyed.

For training use, keep source IDs on dataset records so deletion can follow them. Removing a record's influence from already trained weights is not practical with ordinary training. The honest commitment is to exclude it from future runs and state what happens to existing models.

## Worked example

### What content capture costs in exposure

[SIMULATED] Assume 50 requests per second, 3,000 tokens of prompt plus completion each and about 4 bytes of text per token.

```text
rate     = 50 x 3,000 x 4 bytes   = 600 KB per second
per day  = 600 KB x 86,400        = 51.8 GB
30 days  = 51.8 GB x 30           = 1.56 TB of user content
1% sample, kept 7 days            = 51.8 GB x 7 x 0.01 = 3.6 GB
```

Storage cost is rarely the argument. The difference is how much content an access mistake or a subpoena reaches.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| No content capture | Smallest exposure and simplest deletion | Harder debugging and no production eval data |
| Sampled, redacted capture | Real examples for quality work | Redaction misses and another store to govern |
| Full capture | Complete replay | A large sensitive dataset |
| Regional stacks | Clear residency | Duplicated capacity and weaker failover |
| Per-tenant keys | Deletion reaches backups | Key management and performance overhead |

Start with metadata only. Add capture per tenant when there is a named use for it and an expiry that enforces itself.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Prompt text in error logs | Exceptions include the request body | Search logs for a canary string | Structured errors, scrubbing at source |
| Deleted text resurfaces in an eval set | No lineage from dataset to source | Provenance fields | Source IDs and deletion propagation |
| Regional data found elsewhere | Global telemetry or backup target | Every export destination | Regional sinks, deny cross-region writes |
| Traffic leaves region during an outage | Generic failover policy | Routing rules under failure | Residency-aware failover |
| Data outlives its retention | Broker, snapshot or backup retention | All retention settings together | Align them or shred keys |

## Build it yourself

Assemble a gateway, a queue, a stub model server, structured logging and a trace exporter on your machine.

1. Send a request containing a unique canary string.
2. Search every store, log and dump for it and draw the data map from what you find.
3. Inject a failure: make the model server throw while processing the request, then search again.
4. Delete the tenant's data and measure which copies remain and for how long.

## Check your understanding

1. **Why is the KV cache part of the data map?** It holds token IDs and state derived from the prompt until reused or cleared.
2. **Why can a consumed message still exist?** Log-based brokers keep records until their retention policy expires, whether or not they were read.
3. **What makes crypto-shredding fail?** A plaintext copy, a shared key or a cached or backed-up key that survives.
4. **Why is cross-region failover a governance decision?** It moves tenant data to a place the tenant may not have allowed.
5. **Why not rely on redaction alone?** Detectors have false negatives, so retention and access limits are still needed.
6. **What can you promise about training data deletion?** Exclusion from future runs, tracked by lineage, with a stated position on existing weights.

## Related topics

- [Audit logging and usage attribution across tenants](../07-08-audit-and-attribution/README.md)
- [Inference tracing from API request to GPU execution](../06-03-inference-tracing/README.md)
- [KV cache lifecycle, eviction, offloading and capacity planning](../03-05-kv-cache-lifecycle/README.md)
- [Network boundaries, private connectivity and egress controls](../07-07-network-boundaries-egress/README.md)
- [Model access control, identity and authorisation](../07-04-model-access-control/README.md)

## Further reading

- NIST Special Publication 800-88, "Guidelines for Media Sanitization".
- NIST, "Privacy Framework".
