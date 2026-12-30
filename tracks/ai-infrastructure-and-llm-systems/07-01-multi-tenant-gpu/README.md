# Multi-tenant GPU architecture and noisy-neighbour controls

> Study notes · AI Infrastructure & LLM Systems · Chapter 7: AI Platform Security & Multi-Tenancy. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Two tenants share one GPU pool. One of them sends a burst of very long prompts, and the other sees its streams stall although neither broke a rule. Sharing a GPU is only safe when you can state, for each boundary, whether one tenant can read another's data, crash another's work or slow it down.

## Mental model

Isolation is not one property. Ask four separate questions of any sharing mechanism:

1. **Memory protection.** Can tenant A read or write tenant B's data?
2. **Capacity limit.** Can A take memory that B was counting on?
3. **Fault containment.** If A's kernel or request crashes, does B's work survive?
4. **Performance isolation.** Can A's load change B's latency?

A mechanism can answer well on the first question and badly on the other three. Most surprises in multi-tenant GPU platforms come from assuming that a good answer to one implies good answers to the rest.

## How it works

### Where sharing happens

There are two layers. Inside one serving engine, requests from many tenants share a process, one copy of the weights and one KV cache. Below the engine, several processes, containers or virtual machines can share a physical device. The first layer gives the best utilisation and the weakest boundary.

```mermaid
flowchart TB
    subgraph tenants["Tenants (mutually untrusted)"]
        A["Tenant A"]
        B["Tenant B"]
    end
    subgraph platform["Platform trust boundary"]
        G["Gateway: authenticate,<br/>attach tenant id"]
        Q["Per-tenant queues<br/>and budgets"]
        subgraph shared["Shared device"]
            E["One engine process:<br/>shared weights and KV pool"]
        end
        subgraph split["Partitioned device"]
            M1["MIG instance for A"]
            M2["MIG instance for B"]
        end
        T["Per-tenant telemetry"]
    end
    A --> G
    B --> G
    G --> Q
    Q -->|"standard tier"| E
    Q -->|"isolated tier for A"| M1
    Q -->|"isolated tier for B"| M2
    Q -->|"over budget, reject with retry hint"| G
    E --> T
    M1 --> T
    M2 --> T
    T -->|"tune budgets"| Q
```

### What each mechanism gives you

| Mechanism | Separate GPU address space | Memory cap per tenant | Fault containment | Performance isolation |
|---|---|---|---|---|
| Shared engine, one process | No, engine code only | Only if the scheduler enforces one | None, an engine crash ends every stream | Only what the scheduler enforces |
| Processes, time-sliced | Yes | No | Not guaranteed | No |
| Processes under MPS | Yes on Volta and later | Optional per-client limit | Weak, a fatal fault can affect all clients | Partial, compute share only |
| MIG instances | Yes | Yes, in hardware | Yes for faults local to an instance | Compute, cache and memory bandwidth |
| Whole GPU per tenant | Yes | Whole device | Yes at device level | Yes at device level |

**Time-slicing** lets processes take turns on the device. The Kubernetes device plugin can advertise one physical GPU as several replicas this way, but the replicas have no memory or fault isolation. One process can allocate memory until another's allocation fails.

**CUDA Multi-Process Service (MPS)** lets kernels from different processes run on the device at the same time. It can cap a client's share of compute with `CUDA_MPS_ACTIVE_THREAD_PERCENTAGE` and its device memory with `CUDA_MPS_PINNED_DEVICE_MEM_LIMIT`. Set defaults from the MPS control daemon, because a value that only the tenant's own process sets is voluntary. The caps apply to each client process, not to a tenant, and the compute cap does not reserve capacity. MPS does not partition memory bandwidth or L2 cache, and a fatal fault can still reach other clients. Treat it as sharing between cooperating workloads, not as a security boundary.

**Multi-Instance GPU (MIG)**, available on some data-centre GPUs, splits the hardware into instances with their own compute units, memory, L2 slices and memory controllers. It does not isolate what instances still share: power and thermal limits, the host kernel and GPU driver, PCIe bandwidth and whole-device events such as a reset.

A whole GPU per tenant still shares the host kernel and driver, any PCIe switches or NVLink fabric, and the node's power and cooling.

**Virtual machines** add a boundary on a different axis. A VM with a passed-through GPU gets its own guest kernel and driver, and the IOMMU restricts the device's access to host memory to that VM. Vendor virtual GPU products divide one device between VMs, either by time-slicing or on top of MIG. The hypervisor, the device firmware and, for virtual GPUs, the host-side GPU driver remain trusted. Physical hardware is still shared, and time-sliced virtual GPUs can still affect each other's latency.

### Residue and side channels

Do not assume device memory is cleared when a workload exits or when a GPU is reassigned. Reset or scrub the device between tenants unless the platform documents that it does so. Inside a shared engine, residue is a software question: a block indexing bug or a wrongly scoped cache entry can put one tenant's tokens into another's context.

Timing also leaks. With a shared prefix cache, a fast time to first token can reveal that someone else recently sent the same prefix. Scope cache keys by tenant, either by namespacing the key or by mixing a tenant salt into the block hash. This stops cross-tenant hits. It does not stop tenants evicting each other's entries or inferring shared load from their own latency. The [prefix caching notes](../03-06-prefix-caching/README.md) cover the mechanics.

### Noisy neighbours inside one engine

The contended resources are KV cache blocks, the token budget of each iteration, queue slots, prefix cache capacity, adapter slots and host CPU for tokenisation. Each needs its own control:

- **Admission limits per tenant** on concurrent sequences, context length, `max_tokens` and KV tokens held.
- **A guaranteed floor plus a borrowable pool**, so idle capacity is used and can still be reclaimed.
- **Chunked prefill**, so one long prompt cannot stretch a step for everyone else.
- **Fair queueing by cost, not by request count.** The [quota and fairness notes](../07-02-tenant-quotas-fairness/README.md) cover the algorithms.
- **Separate pools** for tenants whose latency or data requirements cannot tolerate sharing.

The limits and queueing rules shape performance only. None of them adds memory protection or fault containment inside the shared process.

## Worked example

### Splitting a KV budget

[SIMULATED] Assume 20 GiB of KV space and 128 KiB of KV data per token, the model shape used in the [continuous batching notes](../03-03-continuous-batching/README.md). Four tenants each get a floor of 3 GiB and share the rest.

```text
total       = 20 GiB / 128 KiB  = 163,840 tokens
floor each  = 3 GiB / 128 KiB   =  24,576 tokens
all floors  = 4 x 24,576        =  98,304 tokens
shared pool = 163,840 - 98,304  =  65,536 tokens

one request = 8,000 prompt + 512 output reserve = 8,512 tokens
guaranteed  = floor(24,576 / 8,512)             = 2 concurrent requests
with borrow = floor((24,576 + 65,536) / 8,512)  = 10 concurrent requests
```

A tenant that borrows the pool reduces nobody's floor. It does block others who want to burst, so borrowed sequences should be the first preemption victims. Without that rule, the pool is only returned when long requests happen to finish.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| One shared engine | Best batching and one weight copy | Weakest boundaries and one failure domain |
| Processes with MPS | Small workloads use a device concurrently | Clients must trust each other and share bandwidth |
| MIG | Predictable slices with hardware separation | Fixed shapes, stranded capacity, reshaping interrupts work |
| Dedicated GPUs | The simplest security argument | Idle capacity that someone pays for |

Choose by trust level first and utilisation second. Teams of one organisation calling the same model can usually share an engine with quotas. External tenants running their own code should not share a process or a host kernel. Give them a VM boundary that your threat model accepts, or dedicated nodes. MIG separates GPU resources but not the host driver, so it does not meet that bar on its own.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| One tenant's latency rises when another bursts | Shared token budget or KV pressure | KV blocks and tokens per step by tenant | Per-tenant budgets, chunked prefill |
| Out-of-memory in a service that did not change | A co-located process grew | Per-process GPU memory on that device | Memory limits, MIG or separate devices |
| Unrelated pods fail together | Shared device or MPS server fault | Driver Xid messages and the client list | Smaller blast radius, drain the device |
| One tenant's cache hit rate drops | Another tenant's prefixes evict theirs | Evictions by tenant | Per-tenant cache quotas |
| All slices slow down at once | Device power or thermal throttling | Clock speeds and throttle reasons | Fix cooling, move hot workloads |

## Build it yourself

Extend a scheduler simulator with two tenants, a shared KV budget and a cost per iteration. Give tenant A short requests and tenant B long ones.

1. Run with no limits and record tenant A's queue time and inter-token latency.
2. Inject a failure: B sends a burst with prompts ten times its normal length.
3. Add floors and a borrowable pool, then replay the same trace.
4. Make one request raise an exception inside a step, and record which tenants lose work.

Report per-tenant distributions. A platform-wide average hides the exact problem you are studying.

## Check your understanding

1. **Does a separate GPU address space give performance isolation?** No. It stops direct reads and writes, but processes still compete for compute, bandwidth and memory capacity.
2. **What does MIG not isolate?** Power and thermal limits, the host kernel and driver, PCIe bandwidth and whole-device resets.
3. **Why is a shared engine the weakest boundary?** All tenants depend on one process and its indexing logic, so a bug or crash crosses tenants.
4. **Why scope a prefix cache by tenant when the cached bytes would be identical?** Hit latency reveals that another tenant sent that prefix.
5. **What makes borrowing safe?** A floor that no other tenant can consume, and borrowed work that can be preempted.
6. **When is MPS reasonable?** For cooperating workloads in one trust domain that each underuse a device.

## Related topics

- [GPU partitioning and sharing: MIG, time-slicing and trade-offs](../04-03-mig-and-time-slicing/README.md)
- [Tenant quotas, scheduling fairness and resource governance](../07-02-tenant-quotas-fairness/README.md)
- [Workload isolation and container/runtime security](../07-03-workload-isolation/README.md)
- [Prefix caching and shared-context reuse](../03-06-prefix-caching/README.md)
- [Multi-model serving, GPU sharing and consolidation](../05-05-multi-model-serving/README.md)

## Further reading

- NVIDIA, "Multi-Instance GPU User Guide", official documentation.
- NVIDIA, "Multi-Process Service", official documentation.
