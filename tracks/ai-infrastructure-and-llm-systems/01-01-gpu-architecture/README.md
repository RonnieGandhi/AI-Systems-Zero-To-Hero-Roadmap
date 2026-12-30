# GPU architecture: compute units, Tensor Cores and memory hierarchy

> Study notes · AI Infrastructure & LLM Systems · Chapter 1: GPU Computing & Model Fundamentals. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A GPU serving a language model can report full utilisation while most of its arithmetic units wait for weights to arrive from memory. Whether you should batch more, quantise, buy different hardware or leave things alone depends on which resource is the bottleneck. You can only answer that with a working model of the chip.

## Mental model

A GPU is a throughput machine: a very fast factory floor fed by a loading dock. The floor is the compute units, the dock is device memory. The floor can run at full speed only when each delivered byte is used for many operations.

That ratio is called **arithmetic intensity**, the number of floating-point operations performed per byte moved. Every chip has a balance point, its peak compute rate divided by its memory bandwidth. Work below the balance point is memory-bound, and work above it is compute-bound.

Three invariants carry most of the reasoning:

1. **Speed is capped by the lower of two roofs**, peak compute and bandwidth multiplied by intensity.
2. **Distance costs.** Each step away from the arithmetic unit, from registers to on-chip memory to device memory to host memory, adds latency and removes bandwidth.
3. **Parallel work runs in groups.** Tiny, irregular or branchy work leaves lanes empty.

## How it works

### Compute units

An NVIDIA GPU is an array of streaming multiprocessors (SMs). Each SM has its own register file, a fast on-chip scratchpad that can act as L1 cache or shared memory, general-purpose cores for integer and floating-point arithmetic, load and store units, and Tensor Cores. Other vendors use different names for a broadly similar design.

Threads execute in **warps** of 32 that share an instruction stream, a model called SIMT (single instruction, multiple threads). If threads in one warp take different branches, the paths run one after another with the inactive lanes masked. An SM keeps many warps resident and switches to a ready one whenever another is waiting on memory. That is how a GPU hides memory latency: not with large caches and branch prediction, but by always having other work.

A kernel launch describes a grid of thread blocks. Each block is scheduled onto one SM and stays there, so threads in a block can share that SM's scratchpad. The programming model is covered in the CUDA notes linked below.

### Tensor Cores

Tensor Cores are units that perform a small matrix multiply-accumulate, `D = A x B + C`, as a single hardware operation on tiles. For dense matrix multiplication their rate is far higher than the general-purpose cores. They matter because almost all the arithmetic in a Transformer is matrix multiplication.

They are not automatic for arbitrary code:

- **Precision is restricted.** Common modes are FP16, BF16, TF32 and INT8, and recent generations add FP8. A tensor left in FP32 may take a slower path.
- **Shapes matter.** Libraries such as cuBLAS and kernels built with CUTLASS tile the problem. Dimensions that do not align with the tile size are padded or handled by slower edge code.
- **Accumulation is often wider than the inputs.** Low-precision inputs commonly accumulate into FP32, which protects long sums from rounding error.

### Memory hierarchy

| Level | Scope | Who manages it | Typical contents |
|---|---|---|---|
| Registers | One thread | Compiler | Operands being computed now |
| Shared memory and L1 | One SM | Programmer and hardware | Matrix tiles |
| L2 cache | Whole GPU | Hardware | Data reused across SMs |
| Device memory (HBM or GDDR) | One GPU | Memory allocator | Weights, KV cache, activations |
| Host memory | The server | Operating system | Checkpoints, offloaded cache |

```mermaid
flowchart TB
    subgraph host["Host server"]
        H["Host DRAM<br/>(checkpoints, offloaded cache)"]
    end
    subgraph gpu["GPU device"]
        M["Device memory<br/>(weights, KV cache)"]
        L2["L2 cache<br/>(shared by all SMs)"]
        subgraph sm["One streaming multiprocessor, repeated many times"]
            S["Shared memory and L1"]
            R["Register file"]
            TC["Tensor Cores<br/>(matrix tiles)"]
            CC["General cores<br/>(element-wise work)"]
        end
    end
    H -->|"PCIe or host link, slowest"| M
    M -->|"device memory bandwidth"| L2
    L2 --> S
    S --> R
    R --> TC
    R --> CC
```

Access pattern decides how much of the bandwidth you get. Memory moves in fixed-size blocks, so threads that read neighbouring addresses share transfers (coalesced access), while scattered reads fetch whole blocks to use a few bytes. Good matmul kernels load a tile into shared memory once and reuse it many times, which raises intensity without changing the maths.

### The roofline model for LLM phases

```text
attainable FLOP/s    = min(peak FLOP/s, memory bandwidth x arithmetic intensity)
arithmetic intensity = FLOPs performed / bytes moved from device memory
```

Prefill processes many prompt tokens in one pass. Each weight is read once and reused for every token, so intensity is high and compute tends to be the limit. A decode step processes one new token per sequence. The weights still have to be streamed in full, and only the tokens in the batch share that cost, so small batches are memory-bound. [Prefill and decode](../03-02-prefill-and-decode/README.md) follows the consequences for latency.

## Worked example

[SIMULATED] Assume a 7.24 billion parameter model (32 layers, hidden size 4,096, 8 key-value heads of size 128) held in BF16, which is 14.5 GB of weights. Assume a GPU with 500 TFLOP/s of usable BF16 matrix throughput and 2,000 GB/s of memory bandwidth. Both are round numbers chosen for the arithmetic, not a product specification.

```text
balance point       = 500e12 / 2e12            = 250 FLOP per byte
FLOPs per new token = 2 x 7.1e9 matmul weights = 14.2 GFLOP

decode step, batch of B sequences, ignoring the KV cache
  memory time  = 14.5 GB / 2,000 GB/s          = 7.24 ms (independent of B)
  compute time = B x 14.2 GFLOP / 500 TFLOP/s  = B x 0.0284 ms
  crossover    = 7.24 / 0.0284                 = about 255 sequences
```

Now add the KV cache. Each sequence with 2,000 cached tokens reads `2,000 x 128 KiB = 262 MB` per step, and attention over that context adds about 1 GFLOP.

```text
per extra sequence:  memory  = 262 MB / 2,000 GB/s    = 0.131 ms
                     compute = 15.2 GFLOP / 500 TF/s  = 0.030 ms
```

| Batch | Memory bound per step | Compute bound per step | Ceiling on tokens per second |
|---|---|---|---|
| 1 | 7.37 ms | 0.03 ms | about 136 |
| 32 | 11.4 ms | 0.97 ms | about 2,800 |
| 128 | 24.0 ms | 3.9 ms | about 5,300 |

The crossover at 255 disappears. Every added sequence costs about four times more in memory traffic than in arithmetic, so at this context length decode stays memory-bound at any batch size. Batching still helps, because the fixed weight read is shared, but the ceiling approaches `1 / 0.131 ms`, about 7,600 tokens per second. These are lower bounds on time that ignore launch overhead, imperfect caching and everything else a real engine does.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Larger batch | Weight reads shared by more tokens | Longer steps, so higher inter-token latency |
| Lower precision weights and cache | Fewer bytes per step | Accuracy risk and dependence on kernel support |
| More memory bandwidth | Faster decode at small and medium batch | Cost and availability |
| More compute throughput | Faster prefill and large-batch work | Little benefit for low-batch decode |
| More memory capacity | Larger batches and more cached context | No direct speed-up per step |

Identify the bound before choosing. A part with much more compute but the same bandwidth will disappoint a chat workload that is dominated by decode.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Utilisation reads high but token rate is low | The utilisation counter only means some kernel was running | SM occupancy and memory bandwidth from a profiler | Batch more or move fewer bytes |
| A matmul is many times slower than expected | Tensor Cores unused, often FP32 inputs or awkward shapes | Tensor dtypes and kernel names in the trace | Cast to a supported format and pad dimensions |
| Throughput sags after minutes of load | Power or thermal throttling | Clock speeds, temperature and throttle reasons | Fix cooling or power limits and alert on throttling |
| Jobs crash and the system log shows Xid errors | Hardware, driver or application fault, depending on the code | The Xid code, system log and ECC error counters | Fix the program for application faults, drain the device for hardware faults |
| Latency spikes when shapes change | New shapes miss compiled or tuned kernels | Compile and autotune activity in the trace | Bucket shapes and warm up before serving |

Fault handling is owned by [GPU faults, node failures and fault isolation](../06-05-gpu-faults-isolation/README.md).

## Build it yourself

Measure the two roofs of a machine you have access to, then place a workload under them.

```python
import time
import torch

def matmul_tflops(n: int, dtype: torch.dtype, repeats: int = 20) -> float:
    a = torch.randn(n, n, device="cuda", dtype=dtype)
    b = torch.randn(n, n, device="cuda", dtype=dtype)
    a @ b  # warm-up
    torch.cuda.synchronize()
    start = time.perf_counter()
    for _ in range(repeats):
        a @ b
    torch.cuda.synchronize()  # launches are asynchronous
    return 2 * n**3 * repeats / (time.perf_counter() - start) / 1e12
```

1. Sweep `n` across several sizes in FP32 and BF16 to find the compute roof.
2. Time large tensor copies to estimate the bandwidth roof, counting both reads and writes.
3. Time a matrix-vector product and the matrix-matrix product, and compare their intensity with the balance point you measured.
4. Inject a failure: leave one operand path in FP32, or use a size just above a power of two. Record what happens to speed and whether the utilisation reading notices.

Report the hardware, library versions and sizes alongside every figure.

## Check your understanding

1. **Why can utilisation read full while arithmetic units are mostly idle?** The counter records that a kernel was executing, not how much of the chip it used. A kernel stalled on memory counts as busy.
2. **Why is single-sequence decode memory-bound?** It streams all the weights to perform only about two operations per parameter, far below the balance point.
3. **Why does batching stop helping at long context?** The weight read is shared, but each sequence brings its own KV reads, which grow with context length.
4. **When do Tensor Cores go unused?** When the work is not matrix multiplication, or the precision or shape is not supported by the selected kernel.
5. **A new GPU doubles compute but not bandwidth. What improves?** Prefill and other compute-bound work. Low-batch decode barely changes.
6. **Why does branch divergence inside a warp cost time?** The 32 threads share an instruction stream, so different branches execute serially.

## Related topics

- [GPU programming: CUDA, kernels and host-device transfers](../01-02-cuda-programming/README.md)
- [Numerical formats and quantisation](../01-05-numerical-formats-quantisation/README.md)
- [GPU memory accounting](../01-06-gpu-memory-accounting/README.md)
- [Prefill and decode: compute, memory and latency characteristics](../03-02-prefill-and-decode/README.md)
- [Kernel profiling and compute or memory bottleneck analysis](../06-02-kernel-profiling/README.md)

## Further reading

- Williams, Waterman and Patterson, "Roofline: An Insightful Visual Performance Model for Multicore Architectures", Communications of the ACM, 2009.
- NVIDIA, CUDA C++ Programming Guide (official documentation).
