# ZeRO and FSDP: sharding parameters, gradients and optimiser states

> Study notes · AI Infrastructure & LLM Systems · Chapter 8: LLM Training & Adaptation Infrastructure. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

In plain data parallelism, every GPU stores a complete copy of the weights, the gradients and the optimiser state. Adding GPUs then buys throughput but no model capacity. ZeRO, and PyTorch's Fully Sharded Data Parallel (FSDP), split that state across the data-parallel ranks and move it only when a layer needs it.

## Mental model

Training semantics stay the same as data parallelism: each rank runs the whole model on its own examples. What changes is ownership. Each rank permanently holds one slice of the state, borrows the other slices just before using them and throws the copies away afterwards. Memory is traded for communication.

## How it works

### Three stages

| Configuration | Sharded across ranks | Still replicated |
|---|---|---|
| DDP | Nothing | Parameters, gradients, optimiser state |
| ZeRO stage 1 | Optimiser state | Parameters and gradients |
| ZeRO stage 2 | Optimiser state and gradients | Parameters |
| ZeRO stage 3 | All three | Only what is gathered for the current block |

The ZeRO paper accounts for memory like this, with `P` parameters and `N` ranks, 16-bit weights and gradients, and an FP32 master copy plus two FP32 Adam moments:

```text
DDP       2P + 2P + 12P  = 16P bytes per GPU
stage 1   4P + 12P / N
stage 2   2P + 14P / N
stage 3   16P / N
```

Activations and communication buffers are not in these expressions, and they do not shrink with `N`.

### Where the communication comes from

Stages 1 and 2 replace the gradient AllReduce with a ReduceScatter, so each rank receives only the summed gradient for its slice, and an AllGather of the updated parameters. The total volume matches DDP. Stage 3 gathers parameters for the forward pass, gathers them again for the backward pass and then scatters gradients, which is about 1.5 times the DDP volume when there is one micro-batch per step.

```mermaid
sequenceDiagram
    participant R as This rank
    participant O as Other ranks
    Note over R,O: each holds one slice of every block
    R->>O: AllGather parameters of block k
    O-->>R: remaining slices
    R->>R: forward, then free the gathered copy
    Note over R,O: later, in backward
    R->>O: AllGather parameters of block k again
    O-->>R: remaining slices
    R->>R: backward, full gradient for block k
    R->>O: ReduceScatter gradients
    O-->>R: summed gradient for the local slice
    R->>R: clip by global norm, update local slice
```

Implementations hide part of this cost by gathering the next block while computing the current one. Prefetching shortens the step and means that two blocks are resident at once, so it spends some of the memory you just saved. Gradients can also be reduced block by block as backward proceeds, not all at the end.

### FSDP in practice

FSDP treats each wrapped module as one unit that is gathered and freed together. A transformer block is the usual unit. Units that are too large create a big temporary allocation, and units that are too small create many small collectives.

```python
import functools

import torch
from torch.distributed.fsdp import FullyShardedDataParallel as FSDP
from torch.distributed.fsdp import MixedPrecision, ShardingStrategy
from torch.distributed.fsdp.wrap import transformer_auto_wrap_policy

model = FSDP(
    model,
    device_id=torch.cuda.current_device(),
    sharding_strategy=ShardingStrategy.FULL_SHARD,
    mixed_precision=MixedPrecision(
        param_dtype=torch.bfloat16, reduce_dtype=torch.bfloat16
    ),
    auto_wrap_policy=functools.partial(
        transformer_auto_wrap_policy, transformer_layer_cls={DecoderLayer}
    ),
    use_orig_params=True,
)
optimiser = torch.optim.AdamW(model.parameters(), lr=3e-4)
```

`DecoderLayer` is your block class. `FULL_SHARD` corresponds roughly to stage 3 and `SHARD_GRAD_OP` to stage 2. Newer releases also offer a `fully_shard` function that shards parameter tensors individually.

Two behaviours differ from single-GPU code. Gradient clipping needs a norm over all shards, so call the wrapper's `clip_grad_norm_`, not the plain utility. Under gradient accumulation, `no_sync()` skips the intermediate gradient reductions, but it then holds full unsharded gradients, which raises memory use.

### DeepSpeed configuration and offload

DeepSpeed exposes the stages through configuration:

```json
{
  "train_micro_batch_size_per_gpu": 2,
  "gradient_accumulation_steps": 8,
  "gradient_clipping": 1.0,
  "bf16": { "enabled": true },
  "zero_optimization": { "stage": 3 }
}
```

ZeRO-Offload and ZeRO-Infinity push optimiser state or parameters to host memory or NVMe. That buys capacity and adds a much slower link into the step.

### Starting and saving a sharded model

A model too large for one GPU cannot be built on one GPU and then wrapped. Construct it on the `meta` device, which records shapes without allocating data, and materialise real weights as each unit is sharded. Loading a pretrained checkpoint follows the same rule, so that no single device ever holds the full model.

Saving has two forms. A sharded state dict keeps each rank's slice. It is fast and memory-safe, but the files now depend on metadata about the layout. A full state dict gathers everything, which evaluation and serving usually want. FSDP exposes the choice through `StateDictType`, and `FullStateDictConfig` can gather to host memory on rank 0 only. Optimiser state is sharded as well and has its own save and load path, so a restore test that checks only weights misses the larger part of the state.

## Worked example

### Memory and traffic for a mid-sized model

[SIMULATED] Assume 7 billion parameters, 8 GPUs, 32 similar blocks and the byte counts above.

```text
memory per GPU
  DDP       16 x 7e9                    = 112 GB
  stage 1   28 GB + 84 GB / 8           =  38.5 GB
  stage 2   14 GB + 98 GB / 8           =  26.25 GB
  stage 3   112 GB / 8                  =  14 GB
temporary block copy  7e9 / 32 x 2 bytes = 0.44 GB

received per GPU per optimiser step, 8 micro-batches, reduce once
  one gather of 14 GB of weights        = 14 x 7/8 = 12.25 GB
  DDP with no_sync                      = about 24.5 GB
  stage 3: 8 x 2 gathers + 1 scatter    = 17 x 12.25 = 208 GB
```

The 1.5 times rule does not survive accumulation, because by default the parameter gathers repeat for every micro-batch. Reducing only once also has a price: each rank must keep full gradients between micro-batches, as FSDP does under `no_sync()`, which adds at least 14 GB here. Reducing after every micro-batch avoids that memory and brings the traffic to `8 x 3 x 12.25 = 294 GB`. Under full sharding, prefer the largest micro-batch that fits over many small ones.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| DDP | Least communication | Full state on every GPU |
| Stage 1 or 2 | Large savings at DDP-like traffic | Parameters still replicated |
| Stage 3 or full sharding | Model capacity grows with rank count | More traffic, repeated per micro-batch |
| Offload to CPU or NVMe | Trains on fewer GPUs | Slow transfers inside the step |
| Tensor parallelism | Also splits activations | Latency-sensitive collectives in every layer |

Take the lowest stage that fits with your activations included. Full sharding does nothing for activation memory, so pair it with [activation checkpointing](../08-04-accumulation-and-activation-checkpointing/README.md) when sequences are long.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Out of memory only when saving | Full state gathered on one device | Which save path runs | Sharded checkpoints, or gather to host memory |
| Far slower than DDP | Many micro-batches or tiny wrapped units | Collective count per step | Larger micro-batches, coarser units |
| Memory spike mid-step | One wrapped unit is huge | Parameter count per unit | Wrap at block level |
| Diverges from a reference run | Clipping by the local shard norm | Which clipping call is used | Global norm clipping |
| Cannot resume on fewer GPUs | Checkpoint tied to the shard layout | Checkpoint format | Save a layout-independent or reshardable format |

## Build it yourself

Emulate full sharding for a small multilayer perceptron on four CPU processes with the `gloo` backend. Store a slice of each layer per rank, gather before use and keep only your slice of the summed gradient.

1. Compare parameters after several steps with a single-process run.
2. Inject a failure: clip using only the local gradient norm and measure the divergence.
3. Add accumulation and count bytes communicated per optimiser step.
4. Record peak memory as you vary the number of layers per unit.

## Check your understanding

1. **What does stage 1 shard?** Only the optimiser state.
2. **Why is stage 2 traffic the same as DDP?** ReduceScatter plus AllGather moves about what one AllReduce does.
3. **Why does stage 3 communicate more?** Parameters must be gathered for both forward and backward.
4. **What memory does full sharding not reduce?** Activations, and the temporary copy of the current block.
5. **Why can accumulation be expensive here?** Parameter gathers happen for every micro-batch.
6. **Why does clipping need care?** Each rank sees only its slice of the gradient.

## Related topics

- [Data, tensor and pipeline parallelism for training](../08-02-training-parallelism/README.md)
- [Gradient accumulation, activation checkpointing and memory trade-offs](../08-04-accumulation-and-activation-checkpointing/README.md)
- [Checkpoint creation, storage, sharding and restore](../08-07-training-checkpoints/README.md)
- [NCCL collectives: AllReduce, AllGather, ReduceScatter and All-to-All](../02-07-nccl-collectives/README.md)
- [GPU memory accounting: weights, activations, temporary buffers and KV cache](../01-06-gpu-memory-accounting/README.md)

## Further reading

- Rajbhandari et al., "ZeRO: Memory Optimizations Toward Training Trillion Parameter Models", SC 2020.
- Ren et al., "ZeRO-Offload: Democratizing Billion-Scale Model Training", USENIX ATC 2021.
- Zhao et al., "PyTorch FSDP: Experiences on Scaling Fully Sharded Data Parallel", VLDB 2023.
