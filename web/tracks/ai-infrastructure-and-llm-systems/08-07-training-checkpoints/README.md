# Checkpoint creation, storage, sharding and restore

> Study notes · AI Infrastructure & LLM Systems · Chapter 8: LLM Training & Adaptation Infrastructure. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A job that runs on many GPUs for days will fail at some point. The checkpoint decides how much work is lost, but only if it is complete, consistent and loadable. A broken checkpoint is usually discovered at the worst possible moment, when the job that wrote it is already gone.

## Mental model

A checkpoint is the entire training state at one step boundary, split across however many writers you have. One invariant governs the design: **a checkpoint becomes visible to restore only after every piece is durable and verified.**

Two costs pull against each other. **Stall** is the time training pauses to save. **Lost work** is everything done since the last good checkpoint.

## How it works

### What has to be saved

| State | What goes wrong without it |
|---|---|
| Model parameters | Nothing to resume |
| Optimiser state | Loss jumps as moments rebuild from zero |
| Learning-rate scheduler and step | Wrong learning rate after resume |
| Loss scaler, if using FP16 | Overflows or wasted steps |
| Random number state per rank | Different dropout and sampling |
| Data position | Examples repeated or skipped |
| Config, code version and shard layout | No way to interpret the files |

Some of this state is partitioned across ranks, some is replicated and some, such as random number state, differs on every rank. Record which is which. A restore that guesses can load one rank's copy everywhere without any error.

### Layout

A **consolidated** checkpoint gathers everything to one rank and writes one file. It is easy to use and limited by that rank's memory and write bandwidth. A **sharded** checkpoint has each rank write its own pieces plus metadata describing how they form global tensors. With that metadata, a loader can reshard for a different GPU count. PyTorch's `torch.distributed.checkpoint` and DeepSpeed both provide sharded saving.

### Publish atomically

```mermaid
sequenceDiagram
    participant R as Ranks
    participant C as Coordinator
    participant S as Storage
    Note over R: pause at a step boundary and snapshot
    R->>S: write shards under a new step directory
    S-->>R: durable
    R->>C: file sizes and checksums
    alt every rank reported in time
        C->>S: write manifest
        C->>S: write commit marker last
        C->>S: prune, keeping the last restore-tested one
    else a rank failed or timed out
        C->>C: abandon and keep the previous checkpoint
    end
```

Never overwrite the previous checkpoint in place. Many object stores have no atomic directory rename, so a marker written last is what makes a checkpoint real.

```python
import hashlib
import json


def commit(directory, expected_files):
    """directory is a pathlib.Path. Stream large files in real code."""
    manifest = {}
    for name in expected_files:
        data = (directory / name).read_bytes()  # raises if a shard is missing
        manifest[name] = {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}
    (directory / "manifest.json").write_text(json.dumps(manifest))
    (directory / "COMMIT").touch()
```

This shows the order only. On a POSIX file system, you also need to flush files and directories before trusting the marker.

### Asynchronous saving

Copy state to host memory, resume training and write in the background. The pause shrinks to the copy. The copy is essential: handing live tensors to a writer while the optimiser updates them produces a torn checkpoint that passes a size check. You also need host memory for the snapshot, a rule for a save that starts before the last one finished and an alarm when background writes fail.

### Restore

Choose the latest committed checkpoint and verify it against its manifest. Map tensors by name, and check that the optimiser's parameter order matches, because PyTorch optimiser state is indexed by position in the parameter groups. Restore random state and data position, then compare the loss with the pre-failure curve.

`torch.save` uses pickle, so a checkpoint from an untrusted source can execute code. Load with `weights_only=True` where possible, and export weights for serving as safetensors.

### Prove that it restores

Checksums show that bytes arrived, not that they mean anything. A restore test loads the checkpoint in a fresh job, runs a fixed batch and compares the loss with the value recorded at save time. It then takes one optimiser step and compares again. The second comparison catches missing optimiser state, which the first cannot.

### Storage tiers and retention

Writing straight to shared storage couples the pause to the network. Staging to local NVMe and uploading afterwards shortens it, but a checkpoint that exists only on a failed node is gone, so it counts only after upload. Delete an old checkpoint only after a newer one has passed verification. Evaluation jobs often read checkpoints while training continues, so pruning must respect their readers.

How the platform detects failure and restarts the job is covered in [checkpointing, restart and workload recovery](../06-07-checkpoint-and-recovery/README.md).

## Worked example

### Size, stall and interval

[SIMULATED] Assume 13 billion parameters saved as FP32 weights plus two FP32 Adam moments, 12 bytes each.

```text
size                 = 13e9 x 12 bytes        = 156 GB
one writer, 2 GB/s   = 156 / 2                = 78 s, plus the gather
32 writers, 1 GB/s each, if storage sustains it
                     = 156 / 32 / 1           = 4.9 s
```

A first-order estimate of the best interval, due to Young, is `sqrt(2 x C x M)`, where `C` is the stall per checkpoint and `M` is the mean time between failures of the whole job.

```text
C = 60 s, M = 12 h = 43,200 s   interval = sqrt(2 x 60 x 43,200) = 2,277 s, about 38 min
C =  5 s                        interval = sqrt(2 x 5 x 43,200)  =   657 s, about 11 min

overhead, roughly C / interval + interval / (2 x M)
C = 60 s    2.6% + 2.6% = 5.3%
C =  5 s    0.8% + 0.8% = 1.5%
```

`M` shrinks as you add nodes, so larger jobs need cheaper checkpoints. The formula ignores restart time and assumes independent failures.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Consolidated file | Simple to inspect and reuse | Gather memory and a single writer |
| Sharded files | Parallel writes and reads | Metadata and resharding logic |
| Asynchronous write | Short stall | Host memory and failure handling |
| Frequent saves | Less lost work | More stall and storage traffic |
| Keeping many versions | Roll back past a bad state | Storage that grows quickly |

Use sharded, committed checkpoints for resume. Produce consolidated weights as a separate export step. Keep the last few plus periodic milestones, and restore one on a schedule to prove it works.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Restore reports missing tensors | Committed before all ranks finished | Manifest against files | Barrier before commit |
| Loss jumps after resume | Optimiser or scheduler state not restored | Keys loaded and learning rate | Fail on missing state |
| Cannot resume on fewer GPUs | Layout-bound shards | Saved metadata | Reshardable format |
| Coordinator out of memory while saving | Gathering the full state | Save path | Sharded writes |
| Throughput dips on a schedule | Synchronous writes to slow storage | Stall per save | Asynchronous save or local staging |
| Loss diverges only after resume | Torn snapshot or stale data position | Snapshot copy and example IDs | Copy before writing, persist position |

## Build it yourself

Train a small model on four CPU processes with sharded saves.

1. Implement the manifest and commit marker.
2. Inject a failure: kill one rank halfway through writing, then confirm restore picks the previous step.
3. Resume on two processes and compare losses with an uninterrupted run.
4. Make the save asynchronous without copying first and try to detect the inconsistency.

## Check your understanding

1. **Why write the commit marker last?** Its presence then implies everything it covers was already written.
2. **Why are weights alone not enough to resume?** Optimiser, scheduler, data position and random state shape the next steps.
3. **What makes a sharded checkpoint reshardable?** Metadata that maps each piece into a global tensor.
4. **What must asynchronous saving copy first?** Every tensor that training will modify.
5. **Why does the optimal interval shrink for larger jobs?** Failures become more frequent across more hardware.
6. **Why test restores regularly?** An unreadable checkpoint looks fine until the day you need it.

## Related topics

- [Checkpointing, restart and workload recovery](../06-07-checkpoint-and-recovery/README.md)
- [Distributed training fundamentals and execution lifecycle](../08-01-distributed-training-fundamentals/README.md)
- [ZeRO and FSDP: sharding parameters, gradients and optimiser states](../08-03-zero-and-fsdp/README.md)
- [Training data pipelines and input throughput](../08-06-training-data-pipelines/README.md)
- [Model registry, artefact management, versioning and rollout strategies](../05-03-model-registry-rollouts/README.md)

## Further reading

- Young, "A First Order Approximation to the Optimum Checkpoint Interval", Communications of the ACM, 1974.
- Daly, "A Higher Order Estimate of the Optimum Checkpoint Interval for Restart Dumps", Future Generation Computer Systems, 2006.
- PyTorch documentation, "Distributed Checkpoint".
