# Gradient accumulation, activation checkpointing and memory trade-offs

> Study notes · AI Infrastructure & LLM Systems · Chapter 8: LLM Training & Adaptation Infrastructure. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Training runs out of memory for a reason inference never meets. The backward pass needs intermediate values from the forward pass, and they grow with batch size, sequence length and depth. Two common techniques trade time for that memory, and each shrinks a different factor.

## Mental model

Split peak training memory into two groups. Weights, gradients and optimiser state depend on the model, not on the batch. **Activations** depend on the batch: roughly linearly on the number of examples and on the number of tokens in each.

**Gradient accumulation** reduces how many examples are in flight at once. **Activation checkpointing** reduces how much is remembered per example. Neither touches the first group, so if weights and optimiser state alone do not fit, you need [sharded state or parallelism](../08-03-zero-and-fsdp/README.md).

## How it works

### Gradient accumulation

Run several micro-batches, let their gradients add up in place and step the optimiser once. The subtle part is normalisation. Averaging each micro-batch's mean loss gives the wrong result when micro-batches contain different numbers of target tokens, which is normal with variable-length text. Sum the loss and divide by the total token count of the whole window.

```python
import contextlib

import torch
import torch.distributed as dist
import torch.nn.functional as F

# labels are already aligned with logits, -100 marks ignored positions
tokens = torch.tensor(sum((mb["labels"] != -100).sum().item() for mb in window)).cuda()
dist.all_reduce(tokens)  # total target tokens on all ranks
scale = dist.get_world_size() / tokens.item()  # DDP will divide by world size

optimiser.zero_grad(set_to_none=True)
for i, mb in enumerate(window):
    last = i == len(window) - 1
    with contextlib.nullcontext() if last else model.no_sync():
        logits = model(mb["input_ids"]).logits
        loss = F.cross_entropy(
            logits.flatten(0, 1), mb["labels"].flatten(), reduction="sum"
        )
        (loss * scale).backward()
optimiser.step()
```

With DDP, `no_sync()` must cover the forward pass as well as the backward pass, or gradients are still synchronised.

### Activation checkpointing

Instead of storing every intermediate value, store only the input of each segment. During backward, run the segment forward again to rebuild what is needed, then differentiate it.

```mermaid
flowchart TB
    subgraph fwd["Forward: keep only segment inputs"]
        I["Input"] --> A["Block 1"]
        A --> B["Block 2"]
        B --> C["Block 3"]
        C --> L["Loss"]
    end
    subgraph bwd["Backward: last segment first"]
        R3["Recompute block 3,<br/>then differentiate"]
        R2["Recompute block 2,<br/>then differentiate"]
        R1["Recompute block 1,<br/>then differentiate"]
        R3 --> R2
        R2 --> R1
    end
    L --> R3
    B -.->|"saved input"| R3
    A -.->|"saved input"| R2
    I -.->|"saved input"| R1
```

```python
from torch.utils.checkpoint import checkpoint


def forward(self, x):
    for block in self.blocks:
        x = checkpoint(block, x, use_reentrant=False)
    return x
```

Hugging Face models expose the same idea through `gradient_checkpointing_enable()`. The recomputation must produce the same values as the first pass, so the utility restores random number state by default to keep dropout masks identical.

### Choosing what to recompute

Checkpointing everything is the blunt option. **Selective recomputation** recomputes tensors that are large and cheap to rebuild, and keeps the outputs of expensive matrix multiplications. Memory-efficient attention kernels help in a related way, since they never materialise the full attention matrix. A classic alternative is to checkpoint segments of several layers. The extra compute stays about the same. It stores fewer inputs but holds more layers' activations during backward, which rarely helps with transformer blocks, whose activations are far larger than their input.

### Spikes that checkpointing does not remove

Peak memory is often set by a short-lived allocation:

- **Output logits.** A loss over a large vocabulary builds a tensor of batch by sequence by vocabulary. A smaller micro-batch shrinks it. Also compute the loss in chunks or with a fused implementation, and do not keep logits you no longer need.
- **Optimiser step.** Multi-tensor implementations are faster but allocate temporaries of roughly parameter size. In PyTorch, `foreach=False` trades that speed back for memory.
- **Gradient buckets.** DDP can hold a second copy of the gradients for communication. `gradient_as_bucket_view=True` avoids much of it.
- **Evaluation.** A validation pass without `torch.no_grad()` builds a graph and can fail although training fits.
- **Fragmentation.** Changing shapes can leave free memory that no single block satisfies. Padding to a few fixed lengths helps, as can the allocator setting `expandable_segments:True`.

Record the memory peak by phase so that you know which of these you are looking at before changing the batch.

## Worked example

### Where the memory goes

[SIMULATED] Assume 32 layers, hidden size 4,096, sequences of 4,096 tokens, BF16 and stored activations per layer worth 20 tensors of shape batch by sequence by hidden. The multiplier is an assumption. Measure yours.

```text
one such tensor at batch 4 = 4 x 4,096 x 4,096 x 2 bytes = 128 MiB
stored per layer           = 20 x 128 MiB                = 2.5 GiB

batch 4, nothing special   = 32 x 2.5 GiB                = 80 GiB
micro-batch 1, 4 times     = 80 / 4                      = 20 GiB
batch 4, full recompute    = 32 x 128 MiB + 2.5 GiB      = 6.5 GiB
micro-batch 1 + recompute  = 6.5 / 4                     = 1.6 GiB

logits, vocabulary 128,000, FP32, batch 4
                           = 4 x 4,096 x 128,000 x 4 bytes = 7.8 GiB
```

With full recomputation at batch 4, the logits are larger than all the activations together.

For compute, count one unit for forward and about two for backward. Full checkpointing adds another forward, so work rises from 3 units to 4, about 33% more. Real step time differs, because memory movement and communication do not scale with arithmetic, and a larger micro-batch may then fit.

Verify with `torch.cuda.max_memory_allocated()` after one step on your longest sequence, not on an average one.

## Trade-offs

| Technique | Reduces | Costs | Does not help when |
|---|---|---|---|
| Accumulation | Activations per pass | More passes per update, less work in parallel | One example already fails to fit |
| Full checkpointing | Stored activations per example | About one extra forward pass | Weights and optimiser state dominate |
| Selective recomputation | Part of the activations | Less extra compute, more tuning | The kept tensors are still too large |
| Shorter sequences | Activations and attention cost | Changes what the model learns from | The task needs long context |

Find the largest micro-batch that fits first, then accumulate up to the batch size your optimiser needs. Turn on checkpointing when a single useful micro-batch does not fit, or when the larger micro-batch it enables makes the whole step faster. Under full parameter sharding, each extra micro-batch repeats the parameter gathers, which tilts the balance towards checkpointing.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Results differ from a true large batch | Mean of per-micro-batch means | Loss scaling against token counts | Sum, then divide by window total |
| Communication grows with accumulation steps under DDP | Synchronising every micro-batch | Collective count per step | Wrap forward and backward in `no_sync` |
| Warning about inputs without gradients, frozen layers | Reentrant checkpointing with a frozen input | Which parameters have gradients | `use_reentrant=False` or enable input gradients |
| Out of memory only sometimes | One unusually long micro-batch | Token count per micro-batch at failure | Cap or bucket by total tokens |
| Recomputed values differ | Non-deterministic or stateful forward | Compare gradients with checkpointing off | Keep segments free of side effects |

## Build it yourself

On CPU or one GPU, train a small transformer on random token data.

1. Compare gradients from one batch of 8 with 4 micro-batches of 2, using equal and unequal lengths.
2. Inject a failure: average the micro-batch means and measure the gradient difference.
3. Add checkpointing and record peak memory and step time.
4. Put a call counter at the start of a checkpointed block and confirm that one training step enters it twice.

## Check your understanding

1. **Which memory term does accumulation reduce?** Activations, because fewer examples are in flight.
2. **Why is mean of means wrong?** It gives tokens in short micro-batches more weight than tokens in long ones.
3. **What does checkpointing store?** The inputs of each segment, from which the rest is recomputed.
4. **Why preserve random number state?** Dropout must make the same choices during recomputation.
5. **Why does the extra compute come to about a third?** One added forward pass against a forward plus a backward worth about three.
6. **What helps when optimiser state does not fit?** Sharding or offloading it, not either technique here.

## Related topics

- [ZeRO and FSDP: sharding parameters, gradients and optimiser states](../08-03-zero-and-fsdp/README.md)
- [LoRA, QLoRA and parameter-efficient fine-tuning](../08-05-lora-qlora-peft/README.md)
- [Data, tensor and pipeline parallelism for training](../08-02-training-parallelism/README.md)
- [GPU memory accounting: weights, activations, temporary buffers and KV cache](../01-06-gpu-memory-accounting/README.md)
- [Training performance: MFU, GPU utilisation and scaling efficiency](../08-08-training-performance-mfu/README.md)

## Further reading

- Chen et al., "Training Deep Nets with Sublinear Memory Cost", 2016.
- Korthikanti et al., "Reducing Activation Recomputation in Large Transformer Models", 2022.
