# GPU allocation, placement and bin-packing strategies

> Study notes · AI Infrastructure & LLM Systems · Chapter 4: GPU Orchestration & Scheduling. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A cluster can report plenty of free GPUs and still be unable to start a job, because the free devices are scattered one or two at a time across many nodes. GPUs are usually handed out whole, jobs ask for them in large and awkward shapes, and nobody knows exactly when running work will finish. Placement decisions made for small jobs today decide whether large ones can run tomorrow.

## Mental model

Placement is **online bin packing** with extra constraints. Nodes are bins, jobs are items, and items arrive and leave unpredictably. You cannot reorder the past, so the policy should keep the remaining free space useful for the shapes you expect next.

Separate two questions. **Admission** decides which job goes next, based on quota and priority. **Placement** decides where it goes. A good answer to one does not fix a bad answer to the other.

## How it works

### Filter, score, bind

Most schedulers follow the same pipeline. Filtering removes nodes that cannot run the workload at all: not enough free GPUs, wrong model, too little host memory, missing taint toleration. Scoring ranks the survivors. Binding commits the choice, and must be atomic against concurrent decisions.

```mermaid
flowchart TB
    Q["Pending queue<br/>(priority and quota)"] --> F["Filter nodes<br/>by hard constraints"]
    F --> N{"Any node<br/>fits?"}
    N -->|"yes"| S["Score: pack, topology,<br/>failure domain"]
    S --> B["Reserve and bind"]
    B --> R["Running"]
    N -->|"no"| P{"Higher priority than<br/>preemptible work?"}
    P -->|"yes"| E["Checkpoint and evict<br/>chosen victims"]
    E --> F
    P -->|"no"| Q
    R -->|"finishes or fails"| Q2["Free capacity"]
    Q2 --> Q
```

### Dimensions

A GPU job consumes more than GPUs. CPU cores for data loading and tokenisation, host memory for weights and pinned buffers, local disk and network bandwidth all matter. A node with two free GPUs and no free CPU is full, and those GPUs are **stranded**. Cap CPU and memory requests in proportion to GPU requests, or one job strands several devices.

Device memory is a further dimension when GPUs are shared, covered in [MIG and time-slicing](../04-03-mig-and-time-slicing/README.md).

### Scoring policies

- **Bin-pack (most allocated).** Prefer the fullest node that still fits. It keeps whole nodes free for large jobs and lets idle nodes be removed.
- **Spread (least allocated).** Prefer the emptiest node. It limits blast radius and reduces contention for CPU and network, and it fragments quickly.
- **Best fit.** Prefer the node where the leftover is smallest or most useful for common shapes. A leftover of 4 GPUs may be worth more than two leftovers of 2.
- **Spread across failure domains.** For replicas of one service, keep copies apart even while packing everything else.

These combine. A common setup packs training and batch jobs while spreading the replicas of each serving deployment.

### Measuring fragmentation

Utilisation alone hides the problem. For a given job shape, measure how much of the free capacity it could actually use.

```text
usable(shape) = sum over nodes of floor(free_gpus / shape) x shape
fragmentation(shape) = 1 - usable(shape) / total_free_gpus
```

Track it for the shapes your large jobs use.

### Fighting fragmentation

- **Separate pools** for small interactive work and large jobs. This is predictable and wastes capacity when demand shifts.
- **Reservations with backfill.** Hold capacity for the next large job and fill the hole with short jobs that will finish before it is needed. It depends on runtime estimates, and users guess badly, so enforce time limits.
- **Preemption and migration.** Move or stop low-priority jobs to open a whole node. Only safe when work checkpoints, as described in [checkpointing and recovery](../06-07-checkpoint-and-recovery/README.md).
- **Power-of-two shapes.** Encouraging requests of 1, 2, 4 and 8 makes leftovers far easier to fill than 3 or 5.

Within a node, which GPUs you pick also matters, since they are not all equally close. See [topology-aware placement](../04-05-topology-aware-placement/README.md).

## Worked example

[SIMULATED] Four nodes with 8 GPUs each. Eight single-GPU jobs arrive, then one job needing 8 GPUs on one node.

```text
spread:    2 small jobs per node      free = [6, 6, 6, 6] = 24 GPUs
           usable(8) = 0              fragmentation = 100%, the big job waits

bin-pack:  8 small jobs on one node   free = [0, 8, 8, 8] = 24 GPUs
           usable(8) = 24             fragmentation = 0%, the big job starts
```

Both layouts place all eight small jobs and show the same utilisation. A short function reproduces it.

```python
def place(free, need, policy):
    fits = [i for i, f in enumerate(free) if f >= need]
    if not fits:
        return None
    pick = min if policy == "binpack" else max
    node = pick(fits, key=lambda i: free[i])
    free[node] -= need
    return node
```

## Trade-offs

| Policy | You gain | You pay |
|---|---|---|
| Bin-pack | Large shapes keep fitting, idle nodes can be released | Noisy neighbours, larger blast radius per node |
| Spread | Resilience and less contention | Fragmentation |
| Static pools | Predictable access for each class | Idle capacity in one pool while another queues |
| Backfill | Higher utilisation behind a reservation | Needs enforced runtime limits |
| Preemption | Urgent work starts quickly | Lost progress since the last checkpoint |

Default to packing, then add failure-domain spreading where availability needs it. Introduce pools only when queues show one class repeatedly starving another.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Job pending while many GPUs are free | Fragmentation or a hidden constraint | Free GPUs per node, the scheduler's filter reasons | Pack small jobs, reserve or preempt |
| Free GPUs that nothing can use | CPU or host memory exhausted first | All resource dimensions per node | Proportional limits per GPU |
| Large jobs never start | Small jobs keep taking freed slots | Queue age by shape | Reservations with backfill |
| One node failure takes out a whole service | Replicas packed together | Replica placement by node and rack | Anti-affinity across failure domains |
| Repeated preemption with no progress | Victims restart and are evicted again | Time run between preemptions | Minimum run time, priority ageing |
| Utilisation high but throughput poor | Allocated GPUs idle inside jobs | Device activity per allocation, not allocation count | Reclaim idle allocations, see [GPU telemetry](../06-01-gpu-telemetry/README.md) |

Allocation and utilisation are different numbers. Report both, because an allocated idle GPU looks full to the scheduler.

## Build it yourself

1. Extend the script to read a trace of jobs with arrival time, shape and duration.
2. Implement bin-pack, spread and backfill with time limits.
3. Inject failures: remove a node mid-trace, make runtime estimates wrong by a factor of three and add a burst of 1-GPU jobs before an 8-GPU job.
4. Report queue wait by shape, fragmentation over time and jobs lost to the node failure.

## Check your understanding

1. **Why can a cluster with 24 free GPUs refuse an 8-GPU job?** The job needs them on one node and no node has 8 free.
2. **What does bin-packing protect?** Large contiguous capacity for future jobs.
3. **What is a stranded GPU?** A free device that cannot be used because another resource on its node is exhausted.
4. **Why does backfill need time limits?** A backfilled job that overruns delays the reservation it was meant to respect.
5. **Why keep admission and placement separate?** Fairness between users and efficient use of nodes are different goals with different inputs.
6. **Why is spreading still used?** It limits how much one failure or one noisy node can affect.

## Related topics

- [Kubernetes GPU scheduling, device plugins and resource discovery](../04-02-kubernetes-gpu-scheduling/README.md)
- [Gang scheduling and coordinated multi-GPU placement](../04-04-gang-scheduling/README.md)
- [Multi-node workload placement and topology awareness](../04-05-topology-aware-placement/README.md)
- [Multi-model serving, GPU sharing and consolidation](../05-05-multi-model-serving/README.md)
- [Tenant quotas, scheduling fairness and resource governance](../07-02-tenant-quotas-fairness/README.md)

## Further reading

- Verma et al., "Large-scale cluster management at Google with Borg", EuroSys 2015.
- Weng et al., "Beware of Fragmentation: Scheduling GPU-Sharing Datacenter Workloads with Fragmentation Gradient Descent", USENIX ATC 2023.
