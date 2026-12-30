# Data, tensor and pipeline parallelism for training

> Study notes · AI Infrastructure & LLM Systems · Chapter 8: LLM Training & Adaptation Infrastructure. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A model whose weights fit comfortably on one GPU can still fail to train on it, because gradients and optimiser state need several times as much memory again. Splitting the work fixes that and creates communication. The three ways of splitting differ in what moves, how often and how much delay they tolerate.

## Mental model

A training step can be divided along three axes: by **examples** (data parallel), **inside each layer** (tensor parallel) or **between layers** (pipeline parallel). For each axis, ask what is copied on every GPU, what is sent between them and whether computation waits for it.

The axes compose. The product of the three degrees equals the number of GPUs, and most of the design work is deciding which degree goes on which link.

## How it works

### Data parallelism

Every GPU holds the whole model and processes different examples. Gradients are averaged with an AllReduce once per optimiser step. It is the simplest form, scales well and saves no memory at all, because weights, gradients and optimiser state are all duplicated. [ZeRO and FSDP](../08-03-zero-and-fsdp/README.md) remove that duplication.

### Tensor parallelism

One layer is split across GPUs. In the Megatron-LM arrangement of a two-layer feed-forward block, the first matrix is split by columns and the second by rows:

```text
x (copied to both GPUs)
GPU a:  h_a = activation(x . W1_a)     y_a = h_a . W2_a
GPU b:  h_b = activation(x . W1_b)     y_b = h_b . W2_b
forward:   y  = y_a + y_b      (summed with an AllReduce)
backward:  dx = dx_a + dx_b    (summed with an AllReduce)
```

Attention heads are split in the same spirit. In this classic Megatron-LM layout, a transformer layer needs about four AllReduces per micro-batch: two in the forward pass and two in the backward pass. Computation blocks on each one, so tensor parallelism belongs on the fastest links, normally inside one node. The [inference notes](../02-02-tensor-parallelism/README.md) cover the sharding itself.

### Pipeline parallelism

Each GPU, or group of GPUs, owns a contiguous run of layers. Activations pass forward and gradients pass back between neighbouring stages only. To keep stages busy, a batch is cut into micro-batches.

**GPipe** runs all forward passes and then all backward passes, so it holds activations for every micro-batch unless it recomputes them. **One-forward-one-backward (1F1B)** schedules start backward as early as possible, which bounds the number of micro-batches in flight:

```text
4 stages, equal cost assumed for F (forward) and B (backward), . is idle

time     1    2    3    4    5    6    7    8    9    10
stage 1  F1   F2   F3   F4   .    .    .    B1   F5   B2
stage 2  .    F1   F2   F3   .    .    B1   F4   B2   F5
stage 3  .    .    F1   F2   .    B1   F3   B2   F4   B3
stage 4  .    .    .    F1   B1   F2   B2   F3   B3   F4
```

The idle cells, which arise as the pipeline fills and drains, are the **bubble**. With `p` balanced stages and `m` micro-batches per optimiser step, the idle fraction is:

```text
bubble = (p - 1) / (m + p - 1)
```

Interleaved schedules give each GPU several smaller, non-adjacent chunks of layers, which shrinks the bubble and increases traffic.

### Combining the axes

```mermaid
flowchart LR
    subgraph r1["Data-parallel replica 1"]
        subgraph s1["Pipeline stage 1, one node"]
            A["GPU 0"]
            B["GPU 1"]
        end
        subgraph s2["Pipeline stage 2, one node"]
            C["GPU 2"]
            D["GPU 3"]
        end
    end
    subgraph r2["Data-parallel replica 2"]
        E["Stage 1: GPUs 4 and 5"]
        F["Stage 2: GPUs 6 and 7"]
    end
    A <-->|"tensor AllReduce"| B
    C <-->|"tensor AllReduce"| D
    s1 -->|"activations forward, gradients back"| s2
    E --> F
    r1 <-->|"gradient AllReduce per step"| r2
```

The usual placement is tensor parallelism within a node, pipeline stages across nodes and data parallelism over whole copies of that pipeline.

Other splits build on these. Mixture-of-experts models place experts on different GPUs and exchange tokens between them, as described under [expert parallelism](../02-05-expert-parallelism-moe/README.md). Sequence parallelism divides activations along the sequence inside a tensor group, which reduces memory for operations that would otherwise be repeated on every member, such as normalisation, and turns the AllReduces above into ReduceScatter and AllGather pairs. Context parallelism splits very long sequences across GPUs within attention itself.

### Choosing the degrees

Without sharded training state, memory sets a minimum for the product of the tensor and pipeline degrees. The bubble sets a practical limit on pipeline depth, because the micro-batch count comes out of the global batch:

```text
micro-batches per pipeline per step   m = B / (d x b)
B global batch, d data-parallel degree, b micro-batch size (in examples)
```

With a fixed global batch, adding data-parallel replicas leaves fewer micro-batches for each pipeline, so the bubble grows. A deep pipeline therefore needs a large global batch or a small data-parallel degree. Work in this order. Find the smallest tensor times pipeline product that fits, keep the tensor degree within a node, then check that `m` is several times the pipeline depth.

## Worked example

### Does it fit?

[SIMULATED] Assume 13 billion parameters, an 80 GB GPU and 16 bytes per parameter: 2 for BF16 weights, 2 for gradients, 4 for an FP32 master copy and 8 for two FP32 Adam moments. Activations are excluded.

```text
data parallel only     13e9 x 16          = 208 GB per GPU, does not fit
tensor 4               208 / 4            =  52 GB
tensor 2 x pipeline 2  208 / (2 x 2)      =  52 GB
```

### Why tensor parallelism stays on fast links

[SIMULATED] Further assume tensor degree 4, micro-batches of 4 by 4,096 tokens, hidden size 5,120, 40 layers and BF16 activations.

```text
one AllReduce buffer   = 4 x 4,096 x 5,120 x 2 bytes = 168 MB
sent per GPU (ring)    = 2 x 168 x 3/4               = 252 MB
per micro-batch        = 40 layers x 4 x 252 MB      = 40 GB
at 200 GB per second   = 0.2 s
at  20 GB per second   = 2.0 s
```

Both bandwidths are assumptions. The tenfold ratio between them is what decides the placement. For pipeline depth 4, the bubble formula gives 27% idle with 8 micro-batches and 8.6% with 32.

## Trade-offs

| Axis | Saves memory on | Traffic | Waits for it | Main limit |
|---|---|---|---|---|
| Data | Nothing by itself | All gradients, once per step | Partly overlapped | Per-GPU model memory |
| Tensor | Weights, gradients, state, most activations | Activations, several times per layer | Yes, every layer | Latency and bandwidth of the link |
| Pipeline | Weights, gradients, state per stage | Activations between neighbours | Only through the bubble | Stage balance and micro-batch count |

Use data parallelism alone, with sharded state, for as long as one layer's computation fits comfortably on a GPU. Add tensor parallelism within a node when activations or single layers are too large. Add pipeline stages when the model must span nodes and you have enough micro-batches to hide the bubble.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Step time jumps at a new scale | A tensor group spans two nodes | Rank to node mapping | Keep tensor groups inside a node |
| GPUs idle in a regular pattern | Bubble or an unbalanced stage | Timeline per stage | More micro-batches, rebalance layers |
| Only one stage runs out of memory | Embeddings, output head or loss on that stage | Peak memory per rank | Give that stage fewer layers |
| Replicated weights drift apart | Missing gradient synchronisation in a group | Parameter checksums across ranks | Compare against a single-GPU run |
| Loss differs between layouts | Dropout randomness or reduction order | Run without dropout on a fixed batch | Controlled seeds and tolerances |

## Build it yourself

Write column-split and row-split linear layers across two CPU processes with the `gloo` backend.

1. Compare outputs and gradients with a single-process layer on the same input.
2. Inject a failure: remove the backward AllReduce. Outputs still match, so find the check that catches it.
3. Add a two-stage pipeline with point-to-point sends and print each stage's timeline.
4. Vary the micro-batch count and measure idle time.

## Check your understanding

1. **Why does data parallelism not let you train a bigger model?** Every GPU holds all weights, gradients and optimiser state.
2. **Why is tensor parallelism sensitive to latency?** Each layer blocks on collectives in both directions.
3. **Which backward AllReduce does a column-split layer need?** The gradient with respect to its shared input, because each GPU computes only part of it.
4. **How do you shrink the pipeline bubble?** Use more micro-batches per step, shallower pipelines or interleaved stages.
5. **What is the GPU count of tensor 8, pipeline 4 and data 16?** Their product, which is 512.

## Related topics

- [ZeRO and FSDP: sharding parameters, gradients and optimiser states](../08-03-zero-and-fsdp/README.md)
- [Gradient accumulation, activation checkpointing and memory trade-offs](../08-04-accumulation-and-activation-checkpointing/README.md)
- [Tensor parallelism: sharding weights and coordinating layer execution](../02-02-tensor-parallelism/README.md)
- [Pipeline parallelism: layer partitioning and microbatch scheduling](../02-03-pipeline-parallelism/README.md)
- [NCCL collectives: AllReduce, AllGather, ReduceScatter and All-to-All](../02-07-nccl-collectives/README.md)

## Further reading

- Shoeybi et al., "Megatron-LM: Training Multi-Billion Parameter Language Models Using Model Parallelism", 2019.
- Huang et al., "GPipe: Efficient Training of Giant Neural Networks using Pipeline Parallelism", NeurIPS 2019.
- Narayanan et al., "Efficient Large-Scale Language Model Training on GPU Clusters Using Megatron-LM", SC 2021.
