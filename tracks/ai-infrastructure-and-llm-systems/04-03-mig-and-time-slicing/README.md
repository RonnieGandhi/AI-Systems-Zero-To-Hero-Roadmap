# GPU partitioning and sharing: MIG, time-slicing and trade-offs

> Study notes · AI Infrastructure & LLM Systems · Chapter 4: GPU Orchestration & Scheduling. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Many workloads need a fraction of a GPU: a small embedding model, a notebook, a low-traffic replica. Giving each one a whole device wastes most of it, but packing them together means one tenant's memory spike or crash can take down the others. The sharing mechanisms differ mainly in which of those failures they prevent.

## Mental model

Ask three isolation questions of any sharing scheme. Can one client use up **memory** another needs? Can one client slow another's **compute**? Can one client's **fault** reset another? "Shared GPU" means very different things depending on the answers.

Hardware partitioning carves the GPU into smaller GPUs. Time-slicing lets processes take turns on the whole GPU. Concurrent sharing lets their kernels run side by side on it.

## How it works

```mermaid
flowchart TB
    subgraph mig["MIG (hardware partitions)"]
        M1["Instance 1<br/>own memory and compute"]
        M2["Instance 2<br/>own memory and compute"]
    end
    subgraph ts["Time-slicing (one GPU, turns)"]
        T1["Process A"] --> TG["Whole GPU,<br/>one context at a time"]
        T2["Process B"] --> TG
    end
    subgraph mps["MPS (one GPU, concurrent)"]
        P1["Client A"] -->|"kernels"| PG["Kernels run side by side,<br/>shared memory"]
        P2["Client B"] -->|"kernels"| PG
        PS["MPS server"] -.->|"sets up sharing"| PG
    end
```

### Multi-Instance GPU (MIG)

MIG, available on certain NVIDIA data centre GPUs from the Ampere generation onwards, splits one device into as many as seven instances. Each has dedicated compute slices and its own share of the memory system, so capacity and faults are isolated in hardware.

Instances come in a **fixed menu of profiles** with names such as `1g.5gb` or `3g.20gb`, which encode the compute and memory share. You cannot ask for an arbitrary size. A process sees an instance as a separate device and cannot span two, and instances cannot use NVLink or peer-to-peer transfers between each other. Switching MIG mode on or off needs an idle GPU, and an instance can only be destroyed when nothing is using it. In practice, many clusters drain a node before applying a new layout.

### Time-slicing

The default behaviour when several processes use one GPU is to switch between their contexts. In Kubernetes the NVIDIA device plugin can be configured to advertise each physical GPU as several **replicas**:

```yaml
version: v1
sharing:
  timeSlicing:
    resources:
      - name: nvidia.com/gpu
        replicas: 4
```

This changes only what the scheduler counts. There is no memory limit per replica and no fault isolation. Four pods each believe they have a GPU, and whichever asks for memory after it has run out gets the out-of-memory error. A request for two replicas does not give twice the compute.

### Multi-Process Service (MPS)

MPS runs a server that lets kernels from several processes execute on the GPU at the same time, not strictly in turn. That raises utilisation when each client is too small to fill the device. It can cap each client's share of compute, and recent versions can cap device memory per client. Fault isolation remains weak: a fatal fault in one client can affect others using the same server.

### Sharing inside one process

A serving process can host several models or LoRA adapters and schedule them itself. It gets the finest control over memory and batching, and offers no isolation between the things it hosts. See [multi-model serving](../05-05-multi-model-serving/README.md).

### Isolation summary

| Mechanism | Memory | Compute | Fault | Granularity |
|---|---|---|---|---|
| Whole GPU | Full | Full | Full | One workload |
| MIG | Hardware | Hardware | Hardware | Fixed profiles |
| MPS | Optional software cap | Optional software cap | Weak | Fine |
| Time-slicing | None | Turn taking only | None | Arbitrary replica count |

Even hardware partitions share a host, driver, power and thermal budget and physical device. A failure of the whole card affects every instance. Hostile tenants need more than any of these, see [multi-tenant GPU](../07-01-multi-tenant-gpu/README.md).

## Worked example

[SIMULATED] Assume a GPU that can be cut into 7 slices of 10 GB each, profiles that take 1, 2, 3, 4 or 7 slices, and a model with 8 billion parameters in 16 bits (16 GB of weights).

```text
needs            = 16 GB weights + runtime overhead + KV cache
1 slice (10 GB)    does not fit the weights
2 slices (20 GB)   leaves about 4 GB for everything else
                   3 such instances per GPU use 6 slices, 1 slice is stranded
3 slices (30 GB)   leaves about 14 GB for KV cache and overhead
                   2 such instances per GPU use 6 slices, 1 slice is stranded
```

Profile granularity, not total memory, decides how many fit. Do this arithmetic with KV cache included before choosing a layout, because an instance that barely holds the weights can serve only a few concurrent sequences. The sizing method is in [cache lifecycle and capacity](../03-05-kv-cache-lifecycle/README.md).

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Whole GPU per workload | Simplicity and predictable latency | Idle capacity for small workloads |
| MIG | Predictable, isolated slices | Rigid sizes, drain to reconfigure, no cross-instance links |
| MPS | Higher utilisation for small concurrent work | Shared fate on faults, tuning effort |
| Time-slicing | Works widely and is trivial to enable | No limits, latency jitter, noisy neighbours |
| One server, many models | Best memory and batching control | No isolation and one blast radius |

Use MIG when tenants or latency targets must not interfere. Use time-slicing for trusted development work where the goal is access, not performance. Consider MPS for cooperating jobs from one owner.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Pod fails to allocate memory on a "free" GPU | Another time-sliced client holds the memory | Per-process memory on the device | Per-process memory limits in the framework, or MIG |
| Latency varies widely with no change in load | Another client's kernels share the GPU | Co-located workloads at the time | Dedicated or partitioned capacity |
| All clients on a GPU fail together | Shared fault domain | Kernel log for device errors | Separate critical work, restart together |
| Instances missing after a node reboot | Partition layout not reapplied | MIG mode and instance list | Manage the layout declaratively and verify at node join |
| Stranded slices, pods Pending | Requested profiles do not tile the device | Free profiles per GPU | Standardise a few layouts per node pool |
| Utilisation missing or odd in dashboards | Basic tools do not report every metric per instance | Exporter support for MIG | Use DCGM-based metrics, see [GPU telemetry](../06-01-gpu-telemetry/README.md) |

## Build it yourself

With a spare GPU, or a small simulator without one:

1. Run two inference processes on one device and record latency for each, alone and together.
2. Inject failures: make one process allocate until it fails, then kill one mid-request, then start a third greedy client.
3. Repeat with per-process memory fractions set in your framework.
4. Note which failures reached the neighbour and how its tail latency changed.

A simulator only needs a memory budget and a scheduler that alternates between clients. Label its output as simulated.

## Check your understanding

1. **What does time-slicing isolate?** Essentially nothing. It shares execution time and leaves memory and faults common.
2. **Why can MIG strand capacity?** Only certain profile combinations fit a device, and workloads rarely match them exactly.
3. **How does MPS differ from time-slicing?** It lets kernels from different processes run concurrently.
4. **Why does a time-sliced replica request not guarantee performance?** It is a scheduling count, not a reserved share.
5. **Can a model span two MIG instances?** Not as a single process using both as one device with fast links between them.
6. **What should drive the choice between these?** Which of memory, compute and fault isolation the workloads actually need.

## Related topics

- [GPU allocation, placement and bin-packing strategies](../04-01-gpu-allocation-bin-packing/README.md)
- [Kubernetes GPU scheduling, device plugins and resource discovery](../04-02-kubernetes-gpu-scheduling/README.md)
- [Multi-model serving, GPU sharing and consolidation](../05-05-multi-model-serving/README.md)
- [Multi-tenant GPU architecture and noisy-neighbour controls](../07-01-multi-tenant-gpu/README.md)
- [Workload isolation and container/runtime security](../07-03-workload-isolation/README.md)

## Further reading

- NVIDIA Multi-Instance GPU User Guide.
- NVIDIA Multi-Process Service documentation.
- NVIDIA device plugin for Kubernetes documentation, shared access to GPUs.
