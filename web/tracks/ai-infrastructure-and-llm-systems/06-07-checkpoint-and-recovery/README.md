# Checkpointing, restart and workload recovery

> Study notes · AI Infrastructure & LLM Systems · Chapter 6: AI Infrastructure Reliability & Observability. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

When a node dies, a serving replica loses its cache and then needs minutes to reload. A training run or a large batch job can lose hours of work, or worse, resume from a half-written state and quietly produce different results. Recovery design decides how much is lost and whether what resumes is consistent.

## Mental model

Sort every piece of state into three groups. **Reconstructible** state can be rebuilt from durable inputs, such as loaded weights and KV cache. **Replayable** work can be run again safely, such as a request with an idempotency key. **Precious** state exists nowhere else and must be persisted, such as optimiser state or the record of which batch items are done.

Then set two targets per workload: how much work may be lost, and how long resumption may take. They play the roles that recovery point and recovery time play for databases.

## How it works

### Serving replicas

Almost nothing is precious. Weights reload from [the registry](../05-03-model-registry-rollouts/README.md) or a node cache, KV and prefix caches refill, and in-flight requests are [retried or failed](../06-06-replica-health-failover/README.md) by the router. The work is shortening the reload: cached artefacts, parallel shard loading, a pre-warmed spare.

### Batch inference jobs

Keep a durable work queue and make each item's output idempotent. Workers lease items, write results under a deterministic key and acknowledge afterwards.

```python
def run_worker(queue, store, model):
    while item := queue.lease(ttl_s=600):      # renew while working
        if not store.exists(item.key):
            result = model.generate(item.prompt, **item.params)
            store.put_if_absent(item.key, result)
        queue.ack(item)
```

Delivery is at least once. A crash between write and acknowledgement causes a replay, and the existence check absorbs it. Two workers can still process one item if a lease expires early, which the conditional write resolves. A replayed generation may not match the first, so the first write wins. Move items that repeatedly crash workers to a dead-letter list.

### Training jobs

A resumable checkpoint needs model parameters, optimiser and learning-rate scheduler state, the step counter, random number generator states and the data loader's position. Leave out any one and the run resumes, but not as the same run. Sharded states, formats and storage throughput are covered in [training checkpoints](../08-07-training-checkpoints/README.md).

Publication must be atomic. A reader must see a complete checkpoint or none.

```python
def publish(root, step, shards):
    tmp = root / f".tmp-{step}"
    shutil.rmtree(tmp, ignore_errors=True)      # left over from a crashed attempt
    tmp.mkdir()
    digests = {name: write_and_fsync(tmp / name, data) for name, data in shards.items()}
    write_and_fsync(tmp / "manifest.json", json.dumps(digests).encode())
    fsync_dir(tmp)
    os.rename(tmp, root / f"step-{step:08d}")   # atomic on one POSIX filesystem
    fsync_dir(root)
```

Most object stores have no atomic directory rename, so upload every shard first and write the manifest last as the commit marker. With many ranks, one coordinator writes it only after all ranks report success.

### The recovery path

```mermaid
flowchart TB
    F["Failure detected"] --> H{"Hardware suspect?"}
    H -->|"yes"| X["Cordon the node"]
    H -->|"no"| S["Reschedule all ranks together"]
    X --> S
    S --> L["Pick newest complete checkpoint"]
    L --> V{"Digests and shapes<br/>valid?"}
    V -->|"no"| O["Fall back to an older one"]
    O --> V
    V -->|"yes"| R["Restore and resume"]
    R -.->|"fails again at the same step"| Q["Stop and page a human"]
```

A distributed job restarts as a group, so it needs [gang scheduling](../04-04-gang-scheduling/README.md) again. Restarting on a different number of ranks requires checkpoints that can be resharded. Use backoff between attempts. A deterministic failure, such as a poisoned batch, will recur however often you restart, so something has to change before the next attempt. Retain more than one checkpoint, because the newest may be corrupt or may already carry the damage from a numerical blow-up.

Recovery time is much more than the restore. It includes detection, waiting until all the replacement GPUs are free at once, pulling images, loading state, any compilation and the first slow steps. On a busy cluster the scheduling wait can be the largest and least predictable part, so measure each stage before optimising checkpoint reads. And a checkpoint that has never been restored is an untested assumption. Restore the latest one on a schedule, verify it and run a few steps.

### How often to checkpoint

Frequent checkpoints waste time writing. Rare ones waste time redoing lost steps. For random failures with mean time between them `M`, and a checkpoint cost `C` much smaller than `M`, Young's approximation gives the interval:

```text
T = sqrt(2 x C x M)
overhead fraction = C / T  +  T / (2 x M)
```

Daly's later work refines it for larger costs. `M` is for the **whole job**, which shrinks as the job uses more nodes.

## Worked example

[SIMULATED] Assume 64 nodes, each failing on average once in 200 days, and a checkpoint that stalls training for 5 minutes.

```text
M = 200 days / 64 = 75 hours
T = sqrt(2 x (5/60) x 75) = about 3.5 hours

interval    write cost C/T    lost work T/2M    total overhead
1 h             8.3%              0.7%               9.0%
3.5 h           2.4%              2.3%               4.7%
12 h            0.7%              8.0%               8.7%
```

The curve is flat near the optimum, so precision matters less than being in the right range. Making the write asynchronous lowers `C`, which shortens the best interval and reduces the total.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Frequent checkpoints | Less lost work | Write time and storage |
| Asynchronous writes | Shorter stalls | Host memory for a snapshot and more complex commit |
| Node-local copy first | Fast write and restore | Useless if that node is lost, until replicated |
| Weights-only checkpoints | Small and quick | Cannot resume training exactly |
| Hot spare nodes | Faster restart | Idle capacity |
| Elastic restart | Continue with fewer nodes | Resharding and changed batch arithmetic |

Set the interval from the failure rate you observe, and revisit it when the job size changes.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Restore fails on the newest checkpoint | Partial or corrupted write | Manifest and digests | Atomic commit and fall back to the previous one |
| Loss jumps after resuming | Optimiser, scheduler or data position missing | Restored state against saved list | Save all state and test resume equivalence |
| Crash loop at the same step | Deterministic data or numeric fault | Batch and values at that step | Stop retrying, skip or fix the input |
| Duplicate batch outputs | Non-idempotent writes | Output keys and lease timing | Deterministic keys and conditional writes |
| Throughput dips periodically | Synchronous checkpoint stalls | Step time against checkpoint times | Write asynchronously and stagger shards |
| All checkpoints lost together | One storage system or one bucket policy | Retention and replication | Separate copies and protect against deletion |

## Build it yourself

Train a tiny model on a CPU with a fixed seed, single process.

1. Run it to completion and keep the final parameters.
2. Add checkpointing, kill the process at random points and resume.
3. Require the final parameters to match the uninterrupted run. Fix whatever state is missing until they do.
4. Inject failures: kill during the write, truncate a shard and reorder the data on restart. Record lost steps and whether each corruption is detected.

## Check your understanding

1. **What does a serving replica need to persist?** Very little, because weights and caches are reconstructible and requests can be retried.
2. **Why acknowledge a batch item after writing its result?** Acknowledging first loses the item if the worker crashes before the write.
3. **Why write the manifest last?** Its presence certifies that everything it lists was written.
4. **Why does a larger job need more frequent checkpoints?** Any node failure stops it, so the job's mean time between failures falls.
5. **What if the job always fails at one step?** The fault is deterministic. Restarting cannot fix it.

## Related topics

- [Checkpoint creation, storage, sharding and restore](../08-07-training-checkpoints/README.md)
- [Distributed training fundamentals and execution lifecycle](../08-01-distributed-training-fundamentals/README.md)
- [Gang scheduling and coordinated multi-GPU placement](../04-04-gang-scheduling/README.md)
- [GPU faults, node failures and fault isolation](../06-05-gpu-faults-isolation/README.md)
- [Long-running tasks: checkpoints, resume and durable state](../../applied-ai-and-agent-engineering/03-05-checkpoints-durable-state/README.md)

## Further reading

- Young, "A First Order Approximation to the Optimum Checkpoint Interval", Communications of the ACM, 1974.
- Daly, "A Higher Order Estimate of the Optimum Checkpoint Interval for Restart Dumps", Future Generation Computer Systems, 2006.
- PyTorch documentation on distributed checkpointing.
