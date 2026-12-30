# Gang scheduling and coordinated multi-GPU placement

> Study notes · AI Infrastructure & LLM Systems · Chapter 4: GPU Orchestration & Scheduling. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A distributed job makes no progress until every one of its workers is running, because the first collective operation blocks until all ranks join. A scheduler that places workers one at a time can give two such jobs half of what each needs, and both will hold their GPUs while waiting for the other half. The invariant worth enforcing is all or nothing.

## Mental model

A gang is a unit of allocation, much like a transaction. Either every member gets its resources or none does, and partial holds do not survive. Once running, the gang also tends to live and die together, since the loss of one rank stalls the rest.

## How it works

### The deadlock

```text
cluster: 6 GPUs      job A needs 4      job B needs 4

pod by pod:          A gets 3, B gets 3
                     A waits for 1 more, B waits for 1 more
                     nobody computes, nobody releases

all or nothing:      A gets 4 and runs, B waits and holds nothing
                     A finishes, B gets 4 and runs
```

### Deciding all at once

The scheduler simulates placement for the whole group against a scratch copy of free capacity and commits only if every member fits.

```python
def try_admit(gang, free):
    scratch = dict(free)
    plan = {}
    for worker in gang.workers:
        node = pick_node(scratch, worker)   # filter and score
        if node is None:
            return None                     # commit nothing
        scratch[node] -= worker.gpus
        plan[worker.name] = node
    free.update(scratch)
    return plan
```

Real clusters are concurrent, so reservations need expiry, and binding the members can still partly fail. The release path matters as much as the admit path.

### Where it is implemented

The stock Kubernetes scheduler has traditionally placed pods one by one. Recent releases have started adding native gang support, so check what your version offers and how mature it is. Other common options are:

- **Volcano** and the **coscheduling plugin** from the Kubernetes scheduler-plugins project, which group pods into a `PodGroup` with a minimum member count.
- **Kueue**, which admits a whole job against a quota before its pods are allowed to start, and can give up and requeue if the pods do not all become ready in time.
- **Slurm**, where a job's allocation is granted as a unit by design.

Admission against quota and placement on nodes are separate steps. A job can pass quota and still not fit, so a ready timeout is needed either way.

For multi-node inference, a group abstraction such as the Kubernetes LeaderWorkerSet project treats a leader and its workers as one replica that is created together and can be restarted together. Grouping alone does not guarantee all-or-nothing placement.

### Two traps around the gang

A node autoscaler that reacts to individual pending pods can add some of the nodes a gang needs and then fail to get the rest. Those nodes bill while the gang waits. Prefer a provisioning request for the whole group where your platform offers one, and otherwise give the gang a deadline after which the partial capacity is released.

Mixed controllers cause the second trap. A gang-aware scheduler cannot protect its reservation from a different scheduler that places ordinary pods on the same nodes. Either route all GPU pods on those nodes through one scheduler or give gang workloads a dedicated pool.

### Lifecycle

```mermaid
stateDiagram-v2
    state "Queued" as queued
    state "Reserving" as reserving
    state "Starting workers" as starting
    state "Running" as running
    state "Tearing down" as teardown
    state "Done" as done
    [*] --> queued
    queued --> reserving : quota and capacity available
    reserving --> queued : not every worker fits
    reserving --> starting : all reserved
    starting --> running : all ranks joined
    starting --> teardown : ready timeout
    running --> teardown : any rank fails or hangs
    running --> done : completes
    teardown --> queued : retries left, backoff
    teardown --> done : retries exhausted
    done --> [*]
```

Note that starting the workers is a state of its own, because reservation is not readiness. An image pull failure on one node, or a rank that never reaches the rendezvous, leaves the others holding GPUs until a timeout releases them.

### Failure after start

When one rank dies, the others block inside a collective until a timeout fires. Restart the whole gang from the last [checkpoint](../06-07-checkpoint-and-recovery/README.md). Elastic training frameworks can continue with a different number of workers, but only if the training code handles re-sharding. Set collective timeouts long enough for legitimate slow steps and short enough that a hang does not waste hours.

### Large gangs and starvation

All or nothing favours small jobs, which can slip into any hole. A large gang may wait for ever. Remedies are a **reservation** that drains nodes for the job at the head of the queue, **backfill** of short jobs into that reservation, or **preemption** of lower-priority work, applied to whole gangs so that no victim is left half alive.

## Worked example

[SIMULATED] Assume 16 GPUs, a job needing 16 and a steady stream of single-GPU jobs lasting 10 minutes, with completions spread evenly.

```text
no reservation:   a freed GPU is taken by the next small job at once
                  free GPUs never exceed 1, the big job never starts

reservation:      stop granting freed GPUs to new small jobs
                  all 16 are free after at most 10 minutes
                  GPUs sit idle meanwhile: on average about half of them over the drain

backfill:         give freed GPUs only to jobs shorter than the time left to drain
                  the 10 minute jobs never qualify, so this needs shorter jobs in the queue
                  and runtime limits that are enforced
```

The cost of a reservation is the idle time during the drain, roughly `GPUs x drain time / 2` when completions are spread evenly: here about 80 GPU minutes.

## Trade-offs

| Policy | You gain | You pay |
|---|---|---|
| Pod by pod | Simple, and any free device is used at once | Partial holds and deadlock between distributed jobs |
| Strict head-of-queue gang | Fair to large jobs | Capacity idles while the head waits |
| Gang with backfill | Higher utilisation | Depends on enforced time limits |
| Preempt whole gangs | Urgent large jobs start fast | Lost work since checkpoint |
| Elastic workers | Survives losing a node | Application support and variable speed |

Use all-or-nothing admission for anything that communicates between workers. Independent replicas do not need it, and forcing them into a gang delays the first replica for no gain.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Allocated GPUs idle and jobs stuck at start | Partial allocation or a missing member | Pod states per group, pending reasons | Gang admission with a ready timeout |
| Workers running but no first step | Rendezvous or network setup incomplete | Which ranks joined, communication library logs | Startup deadline, preflight connectivity test |
| Whole job frozen mid-run | One rank dead or stalled inside a collective | Last step per rank, per-rank stacks | Watchdog, restart the gang |
| Large job waits for days | Starved by small jobs | Queue age by requested size | Reservation or priority ageing |
| Crash loop consumes capacity | Deterministic failure retried for ever | Restart count and first error | Bounded retries with backoff |
| Orphan workers after failure | Controller did not tear down every member | Processes still holding devices | Delete by group, verify devices are free |

## Build it yourself

1. Simulate a small cluster and several jobs of different gang sizes with pod-by-pod placement, and reproduce the deadlock.
2. Implement `try_admit`, reservations with expiry and a ready timeout.
3. Inject failures: one worker that never becomes ready, a node lost mid-run and a binding that fails after two members succeeded.
4. Record held but idle GPU time, queue wait by gang size and whether any reservation leaked.

## Check your understanding

1. **How can two jobs deadlock with no locks in the code?** Each holds some GPUs and waits for GPUs the other holds.
2. **Why is reservation not enough?** Members can still fail to start, so readiness needs its own deadline.
3. **Why restart the whole gang for one failure?** The survivors cannot complete collectives without the missing rank.
4. **Who suffers without reservations?** Large gangs, because small jobs take every freed device.
5. **Why should preemption target whole gangs?** Evicting part of one frees little and leaves the rest holding devices uselessly.
6. **Do stateless inference replicas need gang scheduling?** Only when a single replica spans several pods or nodes, and then only within that replica.

## Related topics

- [GPU allocation, placement and bin-packing strategies](../04-01-gpu-allocation-bin-packing/README.md)
- [Multi-node workload placement and topology awareness](../04-05-topology-aware-placement/README.md)
- [Tensor parallelism: sharding weights and coordinating layer execution](../02-02-tensor-parallelism/README.md)
- [Distributed training fundamentals and execution lifecycle](../08-01-distributed-training-fundamentals/README.md)
- [Checkpointing, restart and workload recovery](../06-07-checkpoint-and-recovery/README.md)

## Further reading

- Ousterhout, "Scheduling Techniques for Concurrent Systems", International Conference on Distributed Computing Systems, 1982.
- Kueue documentation.
- Volcano documentation.
