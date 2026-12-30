# Distributed model loading, placement and checkpoint handling

> Study notes · AI Infrastructure & LLM Systems · Chapter 2: Distributed LLM Inference. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A multi-GPU engine can serve nothing until every rank holds the right piece of the same model. Loading naively, with each process reading the whole checkpoint into host memory, turns a restart into many minutes or an out-of-memory kill. One corrupt or mismatched shard leaves every other rank waiting.

## Mental model

Loading is a distributed join. There is an immutable artefact, a placement map saying which rank owns what, and a barrier that opens only when every rank has fetched, verified and initialised its share.

Three invariants:

1. **A model version is a set of files**, and all ranks must use the same set.
2. **A rank needs only its own shard.**
3. **The engine is not ready until every rank is loaded and warmed up.**

## How it works

### Checkpoint formats

A `safetensors` file has a header listing each tensor's name, data type, shape and byte offsets, followed by raw data. A loader can read one tensor, or one slice, without parsing the rest, and loading cannot execute code. Large models are split across several files with an index, `model.safetensors.index.json`, whose `weight_map` says which file holds each tensor.

Formats based on Python pickle can run arbitrary code while loading. Load them only from trusted sources. A restricted mode such as `torch.load(..., weights_only=True)` narrows what can be unpickled, but it has had vulnerabilities, so keep the library patched and do not treat the mode as a sandbox.

### From stored layout to runtime layout

Checkpoints usually store whole tensors. The runtime wants them split by tensor-parallel rank, pipeline stage or expert. PyTorch stores a linear weight as `[out, in]`, so a column-parallel layer in the Megatron sense splits dimension 0 and a row-parallel layer splits dimension 1. A wrong dimension often fails a shape check, though not on a square matrix. Wrong head grouping or rank order also keeps the shapes and loads silently.

```python
from safetensors import safe_open

def load_slice(path, name, dim, rank, world):
    with safe_open(path, framework="pt", device="cpu") as f:
        tensor = f.get_slice(name)
        size = tensor.get_shape()[dim]
        assert size % world == 0, f"{name}: {size} does not divide by {world}"
        low, high = size // world * rank, size // world * (rank + 1)
        return tensor[low:high] if dim == 0 else tensor[:, low:high]
```

Building the module on PyTorch's `meta` device first avoids allocating full-size weights that would be replaced immediately.

The alternative is to publish pre-sharded artefacts for each layout. They load faster and tie you to that parallelism degree.

### The load sequence

```mermaid
sequenceDiagram
    participant O as Orchestrator
    participant S as Artefact store
    participant D as Node disk cache
    participant R as Each rank
    O->>R: placement, shard plan and model digest
    R->>D: is this digest present and verified?
    D->>S: fetch missing files in parallel
    S-->>D: file data
    D->>D: verify checksums, then publish atomically
    R->>D: read own tensor slices
    R->>R: copy to GPU, join communicator, build cache pool
    R->>O: loaded
    O->>R: all loaded, run warm-up requests
    R->>O: warm-up output matches expectation
    O->>O: mark engine ready
```

Publishing atomically, for example by downloading to a temporary directory and renaming it, stops a second process from reading a half-written file. Warm-up compiles kernels or captures graphs, exercises every collective and compares a fixed prompt's output with a stored reference.

### Placement

Ranks that reduce with each other belong on GPUs joined by the fastest links, so tensor-parallel groups stay inside a node and pipeline or expert groups may span nodes. Map each rank to the CPU cores and network card near its GPU, and log the mapping. See [GPU interconnects](../02-08-gpu-interconnects/README.md).

### Precision conversion and compiled state

A checkpoint stored in one precision is often served in another. Casting at load costs CPU or GPU time and temporary memory, and quantising at load repeats that work, including any calibration, on every start. Publish the quantised artefact once and load it directly. Some engines also build kernels, graphs or optimised engine files for a specific GPU type and shape. Cache those alongside the weights, keyed by model digest, software version and hardware, and discard them when any of the three changes. A stale compiled artefact can fail to load or, worse, silently run a different path.

### Restart after failure

When one rank dies, the engine restarts as a whole, because collectives cannot continue with a missing member. Restart time is therefore part of your availability: a warm local cache and a fast verification step matter more than the first cold load. Avoid re-hashing hundreds of gigabytes on every restart by verifying once and recording the result, on a cache that only the loader can write to.

### Versioning

Treat weights, configuration, tokeniser and chat template as one artefact identified by a content digest. A tokeniser from a different version produces poor answers with no error. Engines should report the digest they serve. Release mechanics are in [model registry and rollouts](../05-03-model-registry-rollouts/README.md).

## Worked example

[SIMULATED] A 141 GB checkpoint loaded by 8 ranks on one node. Assume 2 GB/s from the artefact store, 6 GB/s from local NVMe and 20 GB/s from host to each GPU.

```text
download to a cold node        141 / 2          = 70 s
read from local disk           141 / 6          = 24 s
copy to GPUs, in parallel      17.6 / 20        = 0.9 s
warm cache restart             about 24 + 0.9 s, plus initialisation and warm-up

naive loader: every rank materialises the full model in host memory
  host memory                  8 x 141 GB       = 1.1 TB
```

The stages may overlap in a streaming loader, so treat the sum as an upper bound for transfer. The lesson is which stage to attack. On a cold node it is the download, and a node-local cache removes it.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Slice a full checkpoint at load | Any parallelism degree | More reading and slicing at each start |
| Pre-sharded artefacts | Fast, simple loading | An artefact per layout and more storage |
| Weights inside the container image | One thing to deploy | Huge images and slow pulls |
| Node-local cache | Fast restarts | Disk space and cache invalidation |
| Warm standby engines | Near-immediate failover | GPUs that sit idle |

Start with slicing plus a verified node-local cache. Pre-shard only when load time is measured to matter and the layout is stable.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| All ranks hang during start-up | One rank failed to load and others wait at a collective | Per-rank logs, which rank never reported | Load timeouts, fail the whole engine fast |
| Process killed for host memory | Every rank loads the full state | Peak host memory per process | Read slices, build on the meta device |
| Loads cleanly, answers are nonsense | Wrong split dimension, order or tokeniser | Reference prompt logits and artefact digest | Golden-output test before ready |
| Checksum or parse error | Partial or corrupted download | File sizes and hashes | Verify, publish atomically, refetch |
| Cold start much slower than expected | Single-stream download or many small reads | Throughput of each stage | Parallel range reads and local cache |
| First requests time out | Marked ready before warm-up | Readiness condition | Gate readiness on warm-up |

Restart and recovery policy is covered in [checkpointing, restart and workload recovery](../06-07-checkpoint-and-recovery/README.md).

## Build it yourself

1. Save a small two-layer network with `safetensors`, then start two CPU processes that each load only their slices.
2. Run a tensor-parallel forward pass and compare it with the single-process result.
3. Record peak host memory for slicing and for loading everything.
4. Inject failures: flip one byte in a file, then kill one rank before the barrier. Your loader should reject the first and time out clearly on the second.

## Check your understanding

1. **Why is safetensors preferred to pickle-based checkpoints for serving?** It allows partial reads and cannot run code while loading.
2. **Which dimension does a column-parallel PyTorch linear layer split?** Dimension 0, the output dimension of its stored weight.
3. **Why should readiness wait for warm-up?** Compilation and first use of collectives happen then, and failures should surface before real traffic.
4. **Why include the tokeniser in the model digest?** A mismatch changes token ids and degrades output without raising an error.
5. **What happens if one rank of eight fails to load?** The others block at the next collective until a timeout ends the engine.
6. **When is pre-sharding worth it?** When load time matters and the parallelism layout rarely changes.

## Related topics

- [Tensor parallelism: sharding weights and coordinating layer execution](../02-02-tensor-parallelism/README.md)
- [GPU interconnects: PCIe, NVLink, InfiniBand and RDMA](../02-08-gpu-interconnects/README.md)
- [Model registry, artefact management, versioning and rollout strategies](../05-03-model-registry-rollouts/README.md)
- [GPU autoscaling, warm pools and scale-to-zero trade-offs](../04-06-gpu-autoscaling/README.md)
- [Checkpointing, restart and workload recovery](../06-07-checkpoint-and-recovery/README.md)

## Further reading

- Hugging Face, safetensors documentation.
