# Multi-node workload placement and topology awareness

> Study notes · AI Infrastructure & LLM Systems · Chapter 4: GPU Orchestration & Scheduling. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Two placements can use the same number of the same GPUs and run at very different speeds, because their workers talk across different links. A job split over two nodes pays network cost for every collective that crosses them, on every step. A scheduler that counts devices without knowing how they are wired will produce this difference at random.

## Mental model

Think of the cluster as a tree of **locality domains**. Inside a domain links are fast, and each level up is slower, more shared or both. Placement means mapping the job's communication pattern onto that tree, so that the traffic which happens most often stays lowest.

## How it works

### The hierarchy

```mermaid
flowchart TB
    SP["Spine switches"]
    L1["Leaf or rail switches A"]
    L2["Leaf or rail switches B"]
    subgraph n1["Node 1"]
        G1["GPUs on a fast local fabric<br/>(NVLink)"]
        H1["CPU sockets, PCIe, NICs"]
    end
    subgraph n2["Node 2"]
        G2["GPUs on a fast local fabric"]
        H2["CPU sockets, PCIe, NICs"]
    end
    SP --- L1
    SP --- L2
    G1 --- H1
    G2 --- H2
    H1 --- L1
    H2 --- L1
    L2 --- N3["More nodes<br/>(one switch layer further away)"]
```

In order, usually from fastest to slowest: within a GPU, between GPUs on a direct fabric such as NVLink (which in rack-scale systems spans several nodes), between GPUs over PCIe or across CPU sockets, between nodes under one switch and between nodes through further switch layers. The links are described in [GPU interconnects](../02-08-gpu-interconnects/README.md).

In a **rail-optimised** network, GPU `i` of every node connects to the same switch through its own network interface. Traffic between GPUs with the same local index is then one hop, which collective libraries can exploit.

### Match the parallelism to the level

| Traffic | Frequency and size | Place it |
|---|---|---|
| [Tensor parallel](../02-02-tensor-parallelism/README.md) collectives | Several per layer, latency sensitive | Inside one fast fabric domain |
| [Expert parallel](../02-05-expert-parallelism-moe/README.md) all-to-all | Per layer, can be large | As close as capacity allows |
| [Pipeline parallel](../02-03-pipeline-parallelism/README.md) activations | Once per stage boundary | Can cross nodes |
| Data parallel gradients | Once per training step, very large | Across nodes, needs bandwidth |
| Independent inference replicas | None between replicas | Anywhere |

So a multi-node job is usually tensor parallel within a node and pipeline or data parallel across nodes.

### Finding out what you have

`nvidia-smi topo -m` prints a matrix showing how each pair of GPUs and network interfaces is connected, from `NV` links through `PIX`, `PXB` and `PHB` PCIe paths to `NODE` and `SYS` for paths across the host. NCCL detects topology itself and logs its choices when `NCCL_DEBUG=INFO` is set. Schedulers need the same facts as data: node labels for rack, block and switch, or a topology description such as the Slurm topology plugin consumes. Kueue and other batch schedulers can use such labels to require or prefer that a job lands within one domain.

### Rank order and host affinity

Two placement details sit below the scheduler. **Rank order** decides which GPUs end up in the same group, such as a tensor-parallel group, so assign ranks to follow physical adjacency. A collective library can optimise the path inside a group but cannot change who is in it. **NUMA affinity** matters because a process should run on the socket nearest its GPU and use the closest network interface. A remote interface can turn a direct GPU to network transfer into one that bounces through host memory.

### Required or preferred

A required constraint ("all workers under one switch") gives predictable speed and longer queues. A preferred constraint starts sooner and runs at whatever speed it gets. Record the placement chosen with every job, so that slow runs can be explained. Spreading replicas of a service across domains is the opposite goal, for availability, and both rules often apply to one deployment: pack each replica, spread the replicas.

### Verify, then survive failure

Labels describe how the cluster was meant to be cabled. Measure it: run pairwise and group bandwidth tests when nodes join, and compare the results with the labels, because a miscabled node silently turns a local path into a remote one.

Topology constraints also make recovery harder. When one node of a constrained job fails, the replacement must come from the same domain, and there may be none free. Decide in advance whether the job waits, restarts in another domain as a whole or accepts a slower placement. For services that cannot wait, keep spare capacity inside each domain, not only across the cluster.

## Worked example

### Large messages are about bandwidth

[SIMULATED] A ring AllReduce of `S` bytes over `N` GPUs takes about `2 x (N - 1) / N x S / B`, where `B` is per-GPU link bandwidth. Assume `S` = 1 GB, `N` = 8, a local fabric of 200 GB/s and a network of 25 GB/s per GPU.

```text
inside one node     2 x 7/8 x 1 GB / 200 GB/s = 8.75 ms
across the network  2 x 7/8 x 1 GB / 25 GB/s  = 70 ms
```

### Small messages are about latency

[SIMULATED] Assume tensor-parallel decode with 32 layers, two collectives per layer, a 10 ms step, and 5 µs of latency per collective on the local fabric against 30 µs across nodes.

```text
collectives per step   = 32 x 2 = 64
local                  = 64 x 5 µs  = 0.32 ms   (about 3% of the step)
across nodes           = 64 x 30 µs = 1.9 ms    (about 19% of the step)
```

The first case penalises a split training job through bandwidth. The second penalises split inference even though the messages are tiny, and the cost is paid on every generated token.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Require one locality domain | Best and repeatable performance | Longer queue waits and more fragmentation |
| Prefer it, allow fallback | Jobs start sooner | Variable speed that is harder to debug |
| Larger tensor parallel degree | Fits bigger models and lowers per-GPU memory | More communication, may cross a domain |
| Rail-optimised network | Low-hop traffic between matching ranks | Cabling and placement rules to maintain |
| Spread across domains | Survives a switch failure | Cross-domain cost for tightly coupled work |

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Same job much slower on another run | Different placement | Node list and switch labels for both runs | Topology constraint, record placement |
| Collective bandwidth far below expectation | Fallback from RDMA to TCP sockets | NCCL log for the transport selected | Fix drivers and device access, fail fast on fallback |
| One job slow, all its ranks waiting | A degraded link or slow node | Pairwise bandwidth tests, link error counters | Quarantine the node, see [node lifecycle](../04-07-cluster-node-lifecycle/README.md) |
| Lower throughput than expected on some GPUs | Process or interface on the far socket | CPU binding and NIC selection | Bind to the local NUMA node |
| Performance drops when neighbours are busy | Shared uplinks congested | Switch utilisation, co-located jobs | Place within fewer domains, isolate traffic |

## Build it yourself

1. Describe a cluster as a tree with a bandwidth and latency per level.
2. Write a function that costs a job's collectives for a given assignment of ranks to GPUs.
3. Compare random, packed and rank-ordered placements.
4. Inject failures: degrade one link tenfold and force two ranks across sockets. Check that your cost report identifies which link dominates.

## Check your understanding

1. **Why keep tensor parallelism inside a fast domain?** It communicates several times per layer, so both latency and bandwidth sit on the critical path.
2. **Why can pipeline stages cross nodes more cheaply?** Activations move only at stage boundaries.
3. **What does a rail-optimised network improve?** Communication between GPUs with the same local index on different nodes.
4. **Why does one slow link slow the whole job?** Collectives finish when the last participant does.
5. **Why record placement with each run?** Without it, performance differences from topology look like software regressions.
6. **When should replicas be spread instead of packed?** When they are independent and the aim is to survive failure of a node or switch.

## Related topics

- [NCCL collectives: AllReduce, AllGather, ReduceScatter and All-to-All](../02-07-nccl-collectives/README.md)
- [GPU interconnects: PCIe, NVLink, InfiniBand and RDMA](../02-08-gpu-interconnects/README.md)
- [Distributed attention and communication overheads](../02-06-distributed-attention-communication/README.md)
- [Gang scheduling and coordinated multi-GPU placement](../04-04-gang-scheduling/README.md)
- [Training performance: MFU, GPU utilisation and scaling efficiency](../08-08-training-performance-mfu/README.md)

## Further reading

- NVIDIA NCCL documentation.
- Slurm documentation, topology guide.
