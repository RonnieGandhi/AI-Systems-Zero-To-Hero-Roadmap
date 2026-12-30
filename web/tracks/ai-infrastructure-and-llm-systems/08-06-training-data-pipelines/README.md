# Training data pipelines and input throughput

> Study notes · AI Infrastructure & LLM Systems · Chapter 8: LLM Training & Adaptation Infrastructure. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A GPU waiting for its next batch is the most expensive idle hardware in the cluster. The worse failure is silent. A pipeline that repeats or drops data after a restart changes what the model learns without raising any error.

## Mental model

Input is a chain of stages: storage, read, decode, shuffle, pack, collate and copy to the device. Sustained throughput is set by the slowest stage. A prefetch queue absorbs variation between stages but cannot cover a lasting shortfall.

Two invariants matter as much as speed. Each example goes to exactly the ranks the sharding plan says, once per epoch. The position in the data is part of training state, just like the weights.

## How it works

```mermaid
flowchart LR
    S["Object storage:<br/>token shards and index"] --> C["Local disk cache"]
    C --> W["Loader workers:<br/>read, shuffle, pack"]
    W -->|"prefetch queue"| Q["Pinned host batches"]
    Q -->|"copy to device"| G["Training step"]
    G -->|"step count"| K["Checkpoint:<br/>data position"]
    K -.->|"resume"| W
    W -->|"checksum mismatch"| X["Fetch again, then stop<br/>and alert if still bad"]
```

### Do expensive work offline

Filter, deduplicate and tokenise once, then write large shards of token IDs with an index. Record the tokenizer version in the shard metadata and refuse to train on a mismatch. A vocabulary of up to 65,536 entries fits in 16 bits per token. Large shards turn many small reads into a few sequential ones, which object storage handles far better.

### Split the work without duplicating it

Every rank has several loader workers, and each worker holds its own copy of the dataset object. With a PyTorch `IterableDataset`, each copy yields the whole stream unless you divide it yourself.

```python
import random

from torch.utils.data import IterableDataset, get_worker_info


class ShardedTokens(IterableDataset):
    def __init__(self, shards, rank, world_size, seed, epoch):
        self.shards, self.rank, self.world_size = shards, rank, world_size
        self.seed, self.epoch = seed, epoch

    def __iter__(self):
        info = get_worker_info()
        worker, workers = (info.id, info.num_workers) if info else (0, 1)
        rng = random.Random(self.seed + self.epoch)  # same order on every rank
        order = rng.sample(self.shards, len(self.shards))
        for shard in order[self.rank * workers + worker :: self.world_size * workers]:
            yield from read_windows(shard)  # your shard reader
```

This sketch still has a trap. If shards differ in size, ranks produce different numbers of batches, and a data-parallel job hangs at the end of the epoch. Use equal-sized shards, make the shard count divisible by ranks times workers and train for a fixed number of steps. With persistent workers, also remember that changing `epoch` in the main process does not reach their copies.

### Shuffle in two levels

Permute the order of shards each epoch, then mix examples in a shuffle buffer inside each worker. A full global shuffle of a large corpus belongs in the offline step. The buffer size trades randomness against memory and time to the first batch.

### Pack sequences

Padding short documents to a fixed length spends compute on nothing. Packing concatenates documents into full windows, separated by an end-of-sequence token. If documents must not attend to each other, reset position indices and mask attention across boundaries.

### Make the position recoverable

The cleanest design defines one global order of examples that does not depend on the number of GPUs. Rank `r` takes its slice of each global batch, and resuming means skipping to step times global batch size. Saving per-worker offsets also works, but it breaks when the worker or rank count changes. The sketch above has no global order of this kind, because its assignment depends on both counts.

### Measure before tuning

Record how long the training loop waits for each batch:

```python
import time

batches = iter(loader)
for step in range(steps):
    start = time.perf_counter()
    batch = next(batches)
    wait_s = time.perf_counter() - start
    train_step(batch)
    log(step=step, wait_s=wait_s)
```

GPU kernels run asynchronously, so a short wait can be hidden behind work still queued on the device, while a longer one leaves it idle. A useful control is to train on one cached batch. If throughput rises, input is the limit and the difference shows how much there is to gain. Time startup separately too. Listing a very large number of objects or building an index on every rank can delay the first step after each restart, which per-step metrics never show.

### Treat prepared data as a versioned artefact

Give each prepared dataset an immutable version with a manifest of shards, checksums, token counts, tokenizer version and the filtering code that produced it. Each run records the version it used. Without that record you cannot reproduce a result, remove a withdrawn document or explain why two runs differ.

## Worked example

### Is it really a bandwidth problem?

[SIMULATED] Assume 64 GPUs, 8 sequences of 4,096 tokens per GPU per step, 2 seconds per step and 2 bytes per token.

```text
tokens per second  = 64 x 8 x 4,096 / 2        = 1,048,576
pretokenised bytes = 1,048,576 x 2             = 2.1 MB per second, whole cluster

with 4 images of 300 KB per sequence instead
images per second  = 64 x 8 x 4 / 2            = 1,024
bytes              = 1,024 x 300 KB            = 307 MB per second
decode at 10 ms    = 1,024 x 0.010             = about 10 CPU cores

padding, 1,000-token documents in 4,096 windows = 1 - 1,000/4,096 = 76% wasted
a 5 second storage stall at 2 second steps      = 3 batches of prefetch per GPU
```

Pretokenised text needs very little bandwidth. When a text job starves, suspect per-file metadata requests, tokenisation or Python object handling on the CPU, or a cold cache at startup. Images, audio and video are where byte rate and decode cores become real limits.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Tokenise offline | Cheap, predictable loading | Rebuild when the tokenizer changes |
| Tokenise on the fly | Flexible experiments | CPU load that scales with GPU speed |
| Map-style random access | Easy resume and global order | Many random reads |
| Sequential streaming | Efficient large reads | Weaker shuffling and harder resume |
| Packing | Little wasted compute | Boundary handling and masking |
| Local cache | Survives storage variation | Disk capacity and cache warm-up |

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Utilisation dips between steps | Loader cannot keep up | Time spent waiting for a batch | More workers, larger reads, offline tokenising |
| Examples appear several times | Workers not splitting the stream | Log example IDs per worker | Divide by rank and worker |
| Hang at epoch end | Unequal batch counts across ranks | Batches per rank | Fixed steps per epoch |
| Host memory grows during training | Large Python object lists copied into forked workers | Worker memory over time | Store indices in arrays or memory maps |
| Loss changes after resume | Data replayed or skipped | Example IDs before and after | Persist position and verify on restore |

## Build it yourself

Write a small corpus into shards and train a tiny model on two CPU processes with several workers each.

1. Log every example ID and assert that the union per epoch has no duplicates or gaps.
2. Inject a failure: remove the worker split and watch your assertion fire.
3. Add an artificial delay to reads and measure batch wait time against prefetch depth.
4. Kill the job mid-epoch, resume with a different process count and compare the IDs seen.

## Check your understanding

1. **Why can more workers duplicate data?** Each gets a copy of an iterable dataset and reads all of it unless split.
2. **When does prefetching not help?** When the loader is slower than the GPU on average.
3. **Why define a global order independent of GPU count?** Resume stays exact when the cluster size changes.
4. **What does packing save?** Compute on padding tokens.
5. **How do you prove the pipeline is the bottleneck?** Measure time waiting for data, or train on a fixed synthetic batch and compare step times.
6. **Why check the tokenizer version?** Token IDs from another tokenizer load without error and mean different things.

## Related topics

- [Distributed training fundamentals and execution lifecycle](../08-01-distributed-training-fundamentals/README.md)
- [Checkpoint creation, storage, sharding and restore](../08-07-training-checkpoints/README.md)
- [Training performance: MFU, GPU utilisation and scaling efficiency](../08-08-training-performance-mfu/README.md)
- [Data governance, retention and residency for inference workloads](../07-05-data-governance/README.md)

## Further reading

- Mohan et al., "Analyzing and Mitigating Data Stalls in DNN Training", VLDB 2021.
- Murray et al., "tf.data: A Machine Learning Data Processing Framework", VLDB 2021.
- PyTorch documentation, "torch.utils.data".
