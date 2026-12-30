# LoRA, QLoRA and parameter-efficient fine-tuning

> Study notes · AI Infrastructure & LLM Systems · Chapter 8: LLM Training & Adaptation Infrastructure. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Full fine-tuning needs gradients and optimiser state for every weight, and it produces a complete model copy for every customisation. With many tasks or tenants, that multiplies training memory, storage and serving capacity. Parameter-efficient methods train a small set of new parameters and leave the base model untouched.

## Mental model

A LoRA adapter is a small correction added to a frozen weight matrix:

```text
output = W x + (alpha / r) x B (A x)
```

`W` is frozen. `A` and `B` are trained, and their shared inner size `r` is the rank. The adapter has no meaning on its own. It is a difference from one exact base model, and it must be stored, versioned and served with that dependency explicit.

## How it works

### The update

For a matrix that maps `d_in` to `d_out`, `A` is `r` by `d_in` and `B` is `d_out` by `r`, so the trainable count is `r x (d_in + d_out)` instead of `d_in x d_out`. `B` starts at zero, which means the model initially behaves exactly like the base. The `alpha / r` factor keeps the size of the update comparable when you change the rank.

```python
import math

import torch


class LoRALinear(torch.nn.Module):
    def __init__(self, base: torch.nn.Linear, r: int = 16, alpha: int = 32):
        super().__init__()
        self.base = base.requires_grad_(False)
        self.a = torch.nn.Parameter(torch.empty(r, base.in_features))
        self.b = torch.nn.Parameter(torch.zeros(base.out_features, r))
        torch.nn.init.kaiming_uniform_(self.a, a=math.sqrt(5))
        self.scale = alpha / r

    def forward(self, x):
        return self.base(x) + (x @ self.a.T @ self.b.T) * self.scale
```

### What gets cheaper and what does not

Gradients and optimiser state exist only for the adapter, so that part of memory nearly disappears, and checkpoints become small. The forward and backward passes still run through the whole base model. Gradients must flow back through frozen layers to reach the earliest adapter, so activation memory remains, and [activation checkpointing](../08-04-accumulation-and-activation-checkpointing/README.md) is still useful.

### QLoRA

QLoRA stores the frozen base in 4-bit NF4 form, with the quantisation constants themselves quantised, and dequantises to BF16 for each matrix multiplication. Adapters stay in higher precision. The base is never updated, so low precision storage does not accumulate training error in it. You save weight memory and pay some compute for dequantisation.

```python
import torch
from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training
from transformers import AutoModelForCausalLM, BitsAndBytesConfig

quant = BitsAndBytesConfig(
    load_in_4bit=True,
    bnb_4bit_quant_type="nf4",
    bnb_4bit_use_double_quant=True,
    bnb_4bit_compute_dtype=torch.bfloat16,
)
model = AutoModelForCausalLM.from_pretrained(BASE_MODEL, quantization_config=quant)
model = prepare_model_for_kbit_training(model)
config = LoraConfig(
    r=16,
    lora_alpha=32,
    lora_dropout=0.05,
    target_modules=["q_proj", "k_proj", "v_proj", "o_proj"],
    task_type="CAUSAL_LM",
)
model = get_peft_model(model, config)
model.print_trainable_parameters()
```

Module names depend on the architecture. Always check the printed trainable count.

### Other parameter-efficient methods

**Prompt tuning** learns virtual token embeddings at the input, and **prefix tuning** learns extra key and value entries at each layer. **Adapter layers** insert small networks between existing ones. They share the idea of a frozen base and differ in how much they can change behaviour and what they add to inference.

### Preparing data and settings

The examples decide most of the outcome. Render them with the exact chat template used in serving. Compute loss on response tokens only, by marking prompt tokens as ignored, or the model spends capacity learning to reproduce instructions. Deduplicate, remove contradictions and hold out a test set split by user or source, so that near-copies do not leak across the split. Score the untouched base on that set first, because the adapter has to beat it by enough to justify a new artefact.

Rank and target modules are the settings that matter most for size. Start with a modest rank on the attention projections and widen only while held-out quality improves. Trainable parameters grow linearly with rank.

### Shipping an adapter

```mermaid
flowchart LR
    subgraph train["Training job"]
        D["Curated examples"]
        B["Frozen base<br/>(pinned digest)"]
        A["Trainable A and B"]
    end
    E{"Evaluation gate<br/>against the base"}
    R["Registry: adapter,<br/>base digest, owner"]
    subgraph serve["Serving"]
        M["Merged model"]
        L["Shared base with<br/>per-request adapter"]
    end
    X["Reject"]
    D --> A
    B --> A
    A --> E
    E -->|"pass"| R
    E -->|"regression"| X
    R -->|"one heavy workload"| M
    R -->|"many tenants or tasks"| L
```

Record the base digest, rank, alpha, target modules, tokenizer and chat template with the weights. **Merging** adds `(alpha / r) B A` into `W`, which removes inference overhead but dedicates the replica to one adapter. **Dynamic loading** keeps one base and applies adapters per request, which many serving engines support. If the base will be served quantised, merge in higher precision, quantise afterwards and evaluate again.

Dynamic loading is not free. Every resident adapter holds its matrices in GPU memory, and every sequence needs extra multiplications for its own adapter at each target layer. The engine must load an adapter before the first request that uses it and evict one when the slots are full. Limit how many are resident per replica, route a tenant's traffic to replicas that already hold its adapter and measure the delay of a cold load.

An adapter can memorise its training examples, so treat it as tenant data under [access control](../07-04-model-access-control/README.md).

## Worked example

### Counting an adapter

[SIMULATED] Assume a 7 billion parameter base with 32 layers, query and output projections of 4,096 by 4,096, key and value projections from 4,096 to 1,024 and rank 16.

```text
query, output : 16 x (4,096 + 4,096) = 131,072 each
key, value    : 16 x (4,096 + 1,024) =  81,920 each
per layer     = 2 x 131,072 + 2 x 81,920 = 425,984
all layers    = 32 x 425,984             = 13.6 million, 0.19% of the base

adapter file in FP32          = 13.6e6 x 4 bytes = 55 MB
Adam moments, full training   = 7e9 x 8 bytes    = 56 GB
Adam moments, adapter only    = 13.6e6 x 8 bytes = 109 MB
base weights BF16 vs 4-bit    = 14 GB vs about 3.5 GB plus overhead
```

## Trade-offs

| Method | You gain | You pay |
|---|---|---|
| Full fine-tuning | Every weight can change | Most memory, a full model per variant |
| LoRA | Small state and small artefacts | Limited by rank and target modules |
| QLoRA | Fits a larger base on the same GPU | Slower steps and quantisation effects |
| Prompt or prefix tuning | Tiny number of parameters | Weaker control over behaviour, extra context |

Start with LoRA when the task is a change of format, style or a narrow skill. Use QLoRA when the base does not fit otherwise. Consider full fine-tuning when adapters plateau on a held-out set and you can afford a separate model. Before any of them, check whether better prompting or retrieval solves the problem.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Output nonsense or unchanged | Wrong base revision or module names | Base digest and loaded key list | Refuse to load on mismatch |
| Loss does not move | No target matched, or gradients cut off | Trainable count and gradient norms | Fix names, enable input gradients with checkpointing |
| Quality drops after merging | Merged into quantised weights | Evaluate merged against dynamic | Merge in higher precision |
| Good in evaluation, poor in production | Different chat template or tokenizer | Exact rendered prompts in both | Version templates with the adapter |
| Better on the task, worse elsewhere | Overfitting or forgetting | A broad regression set | Lower rank or steps, more diverse data |

## Build it yourself

Apply `LoRALinear` to a small model on a toy task.

1. Check that an untrained adapter gives the same output as the base.
2. Train, merge and confirm that merged and unmerged outputs agree within a numeric tolerance.
3. Inject a failure: load the adapter onto a base with different weights and see whether anything warns you.
4. Sweep the rank and record held-out loss and adapter size.

## Check your understanding

1. **Why is `B` initialised to zero?** The model then starts identical to the base.
2. **Why does LoRA save less activation memory than optimiser memory?** Backward still passes through the frozen layers.
3. **What is quantised in QLoRA?** The frozen base weights, not the trained adapter.
4. **What does merging trade away?** The ability to serve several adapters from one replica.
5. **Why pin the base digest?** The adapter is a correction relative to those exact weights.
6. **Why can an adapter leak data?** It can memorise the examples it was trained on.

## Related topics

- [Gradient accumulation, activation checkpointing and memory trade-offs](../08-04-accumulation-and-activation-checkpointing/README.md)
- [Numerical formats and quantisation: FP32, BF16, FP16, FP8, INT8 and INT4](../01-05-numerical-formats-quantisation/README.md)
- [Multi-model serving, GPU sharing and consolidation](../05-05-multi-model-serving/README.md)
- [Model registry, artefact management, versioning and rollout strategies](../05-03-model-registry-rollouts/README.md)
- [Choosing a model per task: small models, reasoning models and capability floors](../../applied-ai-and-agent-engineering/01-06-model-selection-per-task/README.md)

## Further reading

- Hu et al., "LoRA: Low-Rank Adaptation of Large Language Models", ICLR 2022.
- Dettmers et al., "QLoRA: Efficient Finetuning of Quantized LLMs", NeurIPS 2023.
- Lester et al., "The Power of Scale for Parameter-Efficient Prompt Tuning", EMNLP 2021.
- Li and Liang, "Prefix-Tuning: Optimizing Continuous Prompts for Generation", ACL 2021.
