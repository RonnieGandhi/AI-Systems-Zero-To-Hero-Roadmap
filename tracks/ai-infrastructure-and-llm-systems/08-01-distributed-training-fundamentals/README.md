# Distributed training fundamentals and execution lifecycle

> Study notes · AI Infrastructure & LLM Systems · Chapter 8: LLM Training & Adaptation Infrastructure. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A training job spread over many GPUs behaves like a single program: every process has to reach the same communication call in the same order. One process that takes a different branch, runs out of data early or dies leaves all the others waiting. The usual symptom is not an error message but a job that stops making progress while still holding every GPU.

## Mental model

The job is N processes, called **ranks**, usually one per GPU. They run the same code on different data and keep a shared model consistent through **collectives** such as AllReduce.

Two invariants explain most failures. All ranks issue the same collectives, in the same order, with compatible shapes. After each optimiser step, replicas that are meant to be identical still are.

## How it works

### Launch and rendezvous

A launcher such as `torchrun` starts the processes on every node and tells each one who it is through `RANK`, `LOCAL_RANK`, `WORLD_SIZE`, `MASTER_ADDR` and `MASTER_PORT`. The processes meet at the rendezvous address and form a process group. Nothing can start until all of them arrive, which is why training needs [gang scheduling](../04-04-gang-scheduling/README.md).

### A minimal data-parallel loop

`build_model`, `dataset` and `epochs` stand for your own objects.

```python
import os
import torch
import torch.distributed as dist
from torch.nn.parallel import DistributedDataParallel as DDP
from torch.utils.data import DataLoader, DistributedSampler

dist.init_process_group("nccl")
local_rank = int(os.environ["LOCAL_RANK"])
torch.cuda.set_device(local_rank)

model = DDP(build_model().cuda(), device_ids=[local_rank])
optimiser = torch.optim.AdamW(model.parameters(), lr=3e-4)
sampler = DistributedSampler(dataset)
loader = DataLoader(dataset, batch_size=4, sampler=sampler, drop_last=True)

for epoch in range(epochs):
    sampler.set_epoch(epoch)  # without this every epoch uses one order
    for batch in loader:
        batch = {k: v.cuda(non_blocking=True) for k, v in batch.items()}
        with torch.autocast("cuda", dtype=torch.bfloat16):
            loss = model(**batch).loss
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        optimiser.step()
        optimiser.zero_grad(set_to_none=True)

dist.destroy_process_group()
```

Three details are easy to miss. DDP broadcasts the initial state from rank 0, so replicas start equal. It averages gradients in buckets while backward is still running, which hides part of the communication cost. By default the sampler repeats a few examples so that every rank gets the same count, which keeps ranks in step at the price of a slightly uneven epoch.

To resume, have every rank load the checkpoint before training. DDP broadcasts model parameters and buffers, but not optimiser state, so a rank that skips loading it will apply different updates and quietly diverge.

### What one step looks like

```mermaid
sequenceDiagram
    participant A as Rank 0
    participant B as Rank 1
    participant N as Interconnect
    Note over A,B: each loads a different micro-batch
    A->>A: forward
    B->>B: forward
    loop for each bucket, while backward runs
        A->>N: gradient bucket
        B->>N: gradient bucket
        N-->>A: averaged bucket
        N-->>B: averaged bucket
    end
    A->>A: clip and optimiser step
    B->>B: clip and optimiser step
    Note over A,B: parameters identical again
```

The batch that one optimiser step learns from is:

```text
global batch = micro-batch per GPU x accumulation steps x data-parallel replicas
```

Most large language model training is synchronous like this. Asynchronous schemes avoid waiting for the slowest worker but apply stale gradients, and their runs are harder to reproduce.

### The lifecycle of a job

```mermaid
stateDiagram-v2
    [*] --> Queued
    Queued --> Rendezvous: all workers placed
    Rendezvous --> Initialising: group formed
    Initialising --> Restoring: checkpoint found
    Initialising --> Training: fresh start
    Restoring --> Training
    Training --> Saving: interval reached
    Saving --> Training
    Training --> Evaluating: interval reached
    Evaluating --> Training
    Training --> Failed: rank lost or timeout
    Saving --> Failed: write error
    Failed --> Rendezvous: launcher restarts, budget left
    Failed --> Queued: job rescheduled
    Failed --> [*]: budget exhausted
    Training --> Completed
    Completed --> [*]
```

A lost rank does not report itself to the others. They block inside a collective until a timeout fires, set through the `timeout` argument of `init_process_group`. The launcher then tears the group down and, if allowed by `--max-restarts`, restarts the workers, and your script must load the latest checkpoint. Elastic launch can continue with fewer nodes, but your code must then cope with a new world size: a different global batch, data position and shard layout.

### Telling a crash from a hang

A crashed process is the easy case, because the launcher sees it exit. A hang has no exit. It may be a network fault, a GPU stuck in a kernel or ranks that disagree about which collective comes next. Two signals are needed. Collective timeouts catch ranks waiting for each other. An external progress check, such as no completed step for several step times, catches the rest, including a data loader that never returns.

Choose the timeout with care. It must exceed the longest legitimate wait, and that is rarely an ordinary step. The first step may compile kernels and fill caches, and a long evaluation on rank 0 alone leaves every other rank waiting in the next collective.

### Work that only some ranks do

Logging, evaluation and parts of saving are often restricted to rank 0. Every such branch is a chance to break the collective order. Keep collectives out of rank-conditional code, and move long single-rank work off the critical path, for example into a separate evaluation job. A barrier does not help, since it waits under the same timeout.

Decisions that change control flow, such as skipping a bad step or stopping early, must be identical everywhere. A check on the local loss can differ between ranks. Compute the flag, reduce it across all ranks and act on the reduced value.

## Worked example

### Steps, time and traffic

[SIMULATED] Assume 64 GPUs, micro-batches of 4 sequences of 4,096 tokens, 4 accumulation steps, 200 billion training tokens and 6 seconds per optimiser step.

```text
global batch = 64 x 4 x 4 x 4,096       = 4,194,304 tokens
steps        = 200e9 / 4,194,304        = 47,684
wall time    = 47,684 x 6 s             = 286,104 s, about 79.5 hours

gradients for 7e9 parameters in BF16    = 14 GB
ring AllReduce sent per GPU             = 2 x 14 x 63/64 = 27.6 GB
at an assumed 20 GB per second          = 1.4 s per step if nothing overlaps
```

Communication would be close to a quarter of the step without overlap. It also shows why you reduce once per optimiser step and not once per micro-batch, using `no_sync()` for the earlier ones.

The figure assumes that gradients travel in BF16. The loop above keeps FP32 parameters under autocast, so plain DDP would reduce FP32 gradients and send twice as much unless you add a compression hook.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Synchronous data parallelism | Clear semantics, matches one large batch when loss is normalised by global token count | The slowest rank sets the step time |
| Asynchronous updates | Stragglers do not block | Stale gradients and poor reproducibility |
| Fixed membership | Stable batch and data layout | A lost node stops the job |
| Elastic membership | Training continues on fewer nodes | More complex state and changing batch size |
| Larger global batch | Fewer steps and less frequent reduction | Learning-rate retuning and diminishing returns |

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Hang before the first step | A worker not placed, or rendezvous unreachable | Which ranks joined, ports between nodes | Gang admission and a rendezvous timeout |
| Hang mid-run | Ranks issued different collectives | Stack dump of every rank, `NCCL_DEBUG=INFO` | Remove rank-dependent control flow |
| Hang at end of epoch | Ranks had different batch counts | Batches per rank | Equal shards, a fixed step count or the DDP `join` context |
| Loss becomes NaN | Overflow, bad sample or learning rate | Gradient norm per step | BF16 or loss scaling, log the batch ID |
| All ranks slower than usual | One slow node | Per-rank time before the collective | Cordon the node and resume |

## Build it yourself

You can learn the lifecycle without a GPU. Use the `gloo` backend with two or four CPU processes and a tiny model.

1. Run the loop, saving a checkpoint every few steps.
2. Inject a failure: kill one process mid-epoch and time how long the others take to notice.
3. Make one rank skip a batch and observe the hang, then shorten the timeout.
4. Restart with a different world size and confirm that no example is skipped or repeated.

Record detection time, lost steps and restart time separately.

## Check your understanding

1. **Why does one dead rank stall the whole job?** The others are blocked in a collective that needs its contribution.
2. **What does `set_epoch` change?** The shuffle seed, so that each epoch has a different order while ranks still get disjoint parts.
3. **Why reduce gradients once per optimiser step under accumulation?** Intermediate reductions move data that would only be added together anyway.
4. **What keeps data-parallel replicas identical?** The same initial state and the same averaged gradient applied by the same optimiser.
5. **Why is elastic restart more than restarting fewer processes?** Batch size, data position and state sharding all depend on world size.

## Related topics

- [Data, tensor and pipeline parallelism for training](../08-02-training-parallelism/README.md)
- [Checkpoint creation, storage, sharding and restore](../08-07-training-checkpoints/README.md)
- [Training data pipelines and input throughput](../08-06-training-data-pipelines/README.md)
- [NCCL collectives: AllReduce, AllGather, ReduceScatter and All-to-All](../02-07-nccl-collectives/README.md)
- [Checkpointing, restart and workload recovery](../06-07-checkpoint-and-recovery/README.md)

## Further reading

- Li et al., "PyTorch Distributed: Experiences on Accelerating Data Parallel Training", VLDB 2020.
- PyTorch documentation, "torchrun (Elastic Launch)".
