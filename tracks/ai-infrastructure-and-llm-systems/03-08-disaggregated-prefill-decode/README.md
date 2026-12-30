# Disaggregated prefill and decode architectures

> Study notes · AI Infrastructure & LLM Systems · Chapter 3: LLM Serving & Inference Optimisation. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

On a shared GPU, every long prompt competes with the tokens that other users are watching stream. Chunked prefill limits the damage but the two phases still share one batch size, one parallelism layout and one autoscaling signal. Splitting them into separate worker pools removes the interference and replaces it with a new problem: the KV cache now has to travel.

## Mental model

It is a two-stage pipeline with a large piece of state handed between the stages. The prefill stage turns a prompt into KV cache and a first token. The decode stage takes both and generates the rest. The design succeeds or fails on the handoff, which means on reserving space, moving bytes and deciding who frees what when something dies.

## How it works

### Request path

```mermaid
sequenceDiagram
    participant R as Router
    participant P as Prefill worker
    participant D as Decode worker
    participant C as Client
    R->>D: reserve KV blocks for the prompt
    D-->>R: reservation id, or refusal when full
    R->>P: prompt plus decode target
    P->>P: prefill
    P-->>D: transfer KV blocks and first token
    alt transfer acknowledged in time
        D->>P: release your blocks
        D-->>R: stream token ids
        R-->>C: forward output and record token ids
    else timeout or decode worker lost
        P->>R: handoff failed
        R->>R: pick another decode worker or fail the request
        Note over P,D: unacknowledged blocks and reservations expire
    end
```

Reserving on the decode side first is what provides backpressure. Without it, prefill keeps producing cache that has nowhere to go, its own blocks fill with finished work and both pools stall. Some systems let the decode worker pull the KV instead of having it pushed, which keeps admission control where the memory is. Either way, the reservation and the blocks on both sides need expiry times, so a lost message cannot hold memory for ever.

### Moving the cache

The transfer size is prompt tokens times KV bytes per token. It can go directly between GPU memories over NVLink or RDMA, or be staged through host memory, which adds copies. Transfer libraries such as NIXL exist to hide the difference. Hardware paths are covered in [GPU interconnects](../02-08-gpu-interconnects/README.md).

Two timing strategies matter. Sending after prefill completes is simple and adds the full transfer to time to first token. Sending layer by layer while later layers are still computing hides much of that cost, at the price of a more complicated protocol and partial state to clean up on failure.

Both sides must agree on block size, data type, layout and model revision. If the two pools use different parallelism degrees, which is often the point, each KV shard has to be split or merged between ranks during transfer. A rolling upgrade that changes any of this needs pools paired by version.

### Sizing the pools

The ratio of prefill to decode capacity follows the workload. Prefill demand is arrival rate times uncached prompt tokens. Decode demand is arrival rate times output tokens, limited by step time and KV memory. Long prompts with short answers want more prefill. Chat with long answers wants more decode. The mix shifts through a day, so a fixed ratio drifts, and some systems can change a worker's role at run time.

[Prefix caching](../03-06-prefix-caching/README.md) changes the sums. Cached blocks on the prefill side cut computation, and blocks already present on the decode side do not need to be sent again.

### Failure and recovery

The KV cache can be rebuilt, so recovery is a retry with a known token history. If a prefill worker dies, send the prompt to another. If a decode worker dies mid-stream, prefill the prompt plus the generated tokens elsewhere and continue the same stream, without emitting tokens twice. The router therefore needs to hold the generated token ids or be able to get them back.

## Worked example

[SIMULATED] Assume 8 requests/s, 4,000 prompt tokens, 300 output tokens, 128 KiB of KV per token, a prefill rate of 30,000 tokens/s per prefill GPU and a decode step of 25 ms. Assume all transfers cross one shared link.

```text
prefill demand    = 8 x 4,000 = 32,000 tokens/s
prefill GPUs      = 32,000 / 30,000 = 1.07      provision 2 (about 53% busy)

decode residence  = 300 x 25 ms = 7.5 s
concurrent        = 8 x 7.5 = 60 sequences
decode KV         = 60 x 4,300 x 128 KiB = about 34 GB (upper bound)

transfer size     = 4,000 x 128 KiB = 524 MB per request
link demand       = 8 x 524 MB = 4.2 GB/s
over 25 GB/s      = about 21 ms added per request
over 1.25 GB/s    = 420 ms per request, and demand exceeds the link
```

The fast link makes the handoff a small part of first-token latency next to a prefill of about 133 ms. The slow link cannot carry the load at all, so queues grow without bound. Check aggregate bandwidth before looking at per-request latency.

## Trade-offs

| Design | You gain | You pay |
|---|---|---|
| Unified pool | One fleet, no transfer, simple failure handling | Phases interfere |
| Unified with chunked prefill | Much less interference at little operational cost | Slower first token for long prompts, one tuning for both |
| Disaggregated | Separate hardware, parallelism and scaling per phase, steadier streaming | KV transfer, two pools to balance, more failure states |

Stay unified until the targets cannot be met with chunking and priorities. Disaggregation pays when prompts are long, inter-token targets are strict, the interconnect is fast and the fleet is large enough that two pools do not each sit half idle.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| First-token latency high while both pools look idle | Slow or misrouted transfer path | Transfer time and bytes per request, interface actually used | Topology-aware pairing, verify RDMA is not falling back to TCP |
| Prefill pool full of completed requests | Decode pool has no room and no backpressure | Age of blocks awaiting transfer | Reserve before prefill, bound the handoff queue |
| Memory leaks on both sides after incidents | Reservation or blocks without expiry | Orphaned reservations after killing a worker | Leases with timeouts and a reconciliation sweep |
| One pool saturated, the other idle | Workload mix changed | Queue time per pool, prompt and output length mix | Rebalance roles, autoscale pools independently |
| Corrupt output after upgrade | Mismatched layout or revision between pools | Versions of each paired worker | Gate pairing on a compatibility hash |
| Duplicate tokens after failover | Restart from a stale token history | Token offsets in the client stream | Track the last delivered index and resume from it |

## Build it yourself

Model two pools as processes connected by a throttled channel that sleeps for `bytes / bandwidth`.

1. Implement reserve, prefill, transfer, acknowledge and release with leases.
2. Compare against a single pool on the same arrival trace.
3. Inject failures: shrink the link tenfold, fill the decode pool, kill the decode process mid-stream and drop one acknowledgement.
4. Measure time to first token, inter-token gaps, orphaned blocks and duplicated or missing tokens.

## Check your understanding

1. **What interference does disaggregation remove?** Long prefills delaying decode steps, along with the need to share one configuration.
2. **Why reserve decode memory before prefill starts?** It stops finished KV cache piling up with nowhere to go.
3. **Why is transfer bandwidth a capacity limit and not only a latency cost?** Every request moves its cache, so aggregate demand must fit the link.
4. **Why can a lost decode worker be recovered?** The cache is a function of the token history, which can be prefilled again.
5. **What must match between the pools?** Model revision, data type, block size and layout, with resharding when parallelism differs.
6. **When is a unified pool the better choice?** When the fleet is small or chunked prefill already meets the targets.

## Related topics

- [Prefill and decode: compute, memory and latency characteristics](../03-02-prefill-and-decode/README.md)
- [KV cache lifecycle, eviction, offloading and capacity planning](../03-05-kv-cache-lifecycle/README.md)
- [Prefix caching and shared-context reuse](../03-06-prefix-caching/README.md)
- [GPU interconnects: PCIe, NVLink, InfiniBand and RDMA](../02-08-gpu-interconnects/README.md)
- [Request routing, model selection and workload-aware dispatch](../05-04-request-routing/README.md)

## Further reading

- Zhong et al., "DistServe: Disaggregating Prefill and Decoding for Goodput-optimized Large Language Model Serving", OSDI 2024.
- Patel et al., "Splitwise: Efficient Generative LLM Inference Using Phase Splitting", ISCA 2024.
