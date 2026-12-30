# Kernel profiling and compute or memory bottleneck analysis

> Study notes · AI Infrastructure & LLM Systems · Chapter 6: AI Infrastructure Reliability & Observability. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

More arithmetic throughput does not help a kernel that is waiting on memory, and a larger batch does not help one that is already compute-bound. Guessing which case you are in leads to weeks of work on the wrong part. Naive timing misleads too, because kernel launches return to the host before the GPU has finished.

## Mental model

Time in a model step goes to one of four places: the host preparing and launching work, data moving between memories or devices, kernels limited by arithmetic and kernels limited by memory bandwidth. Profiling is narrowing down which, from the widest view to the narrowest.

For a kernel, the **roofline model** sets the ceiling:

```text
intensity = arithmetic operations / bytes moved to and from memory
attainable rate = min(peak compute rate, intensity x peak memory bandwidth)
ridge point = peak compute rate / peak memory bandwidth
```

Below the ridge point a kernel is bandwidth-bound. Above it, compute-bound.

## How it works

### Measure correctly first

Synchronise before reading a host timer, or use CUDA events that timestamp on the device. Discard warm-up iterations, which include allocation, kernel loading and sometimes compilation. Hold the workload shape fixed (batch size, prompt length, context length) and record it with the result. Check clock and throttle state in [GPU telemetry](../06-01-gpu-telemetry/README.md), or you may be measuring thermals.

### Zoom in by stages

```mermaid
flowchart TB
    S["Step slower than expected"] --> T["Capture a timeline"]
    T --> G{"Gaps between<br/>kernels?"}
    G -->|"yes"| C["Host bound<br/>(scheduler, sampling, syncs)"]
    G -->|"no"| X{"Mostly copies or<br/>collectives?"}
    X -->|"yes"| N["Transfer or communication<br/>bound"]
    X -->|"no"| K["Profile the hot kernels"]
    K --> R{"Which roof is it<br/>near?"}
    R -->|"memory"| M["Move fewer bytes<br/>or amortise them"]
    R -->|"compute"| F["Better kernels<br/>or precision"]
    R -->|"neither"| Z["Poor occupancy, latency<br/>or access pattern"]
```

**Nsight Systems** records a timeline of CPU threads, CUDA API calls, kernels, copies and collectives. It answers where the time goes.

```bash
nsys profile --trace=cuda,nvtx -o step_trace python bench.py
```

**The PyTorch profiler** attributes time to operators and can record tensor shapes, which connects kernels back to model code.

```python
from torch.profiler import ProfilerActivity, profile, record_function, schedule

with profile(activities=[ProfilerActivity.CPU, ProfilerActivity.CUDA],
             schedule=schedule(wait=2, warmup=2, active=5),
             record_shapes=True) as prof:
    for _ in range(9):
        with record_function("decode_step"):
            engine.step()
        prof.step()

# the sort key is named device_time_total in some versions
print(prof.key_averages().table(sort_by="cuda_time_total", row_limit=15))
```

**Nsight Compute** (`ncu`) profiles individual kernels with hardware counters: achieved compute and memory throughput against the peaks, occupancy, cache behaviour and stall reasons. It replays kernels to collect counters, so it is slow and should be filtered to the few kernels that matter. Access to GPU performance counters is often restricted to privileged users, which matters inside containers.

Add NVTX ranges such as `prefill` and `decode` in your own code, so timelines read in terms of the request path.

### Applying the roofline to LLM steps

Consider a linear layer with 16-bit weights and a batch of B token vectors. Each weight is read once per step and used B times:

```text
operations = 2 x weights x B
bytes      = weights x 2            (activations are small by comparison)
intensity  = B operations per byte
```

Decode at small batch sits far left of the ridge point, and batching moves it right. Prefill behaves like a large B, because every prompt token shares one read of the weights.

Attention over a KV cache behaves differently. In one layer, for one new token over L cached positions with key dimension d in total, it performs about `4 x L x d` operations and reads `4 x L x d` bytes at 16-bit precision, an intensity near 1 **regardless of batch size**, because each sequence reads its own cache. Long contexts therefore keep decode memory-bound even when the batch is large. Sharing each key-value head across several query heads reduces the bytes and raises intensity. [Prefill and decode](../03-02-prefill-and-decode/README.md) builds on this.

### Matching fixes to diagnoses

| Diagnosis | Sensible fixes |
|---|---|
| Host bound | Asynchronous scheduling, less per-step Python, remove accidental syncs such as `.item()` in loops |
| Transfer bound | Keep tensors on device, pin host memory, overlap copies |
| Communication bound | Better placement, fewer or larger collectives |
| Memory bound | Quantise weights and cache, larger batches, fused kernels |
| Compute bound | Matrix units at the right precision, tuned kernels, more devices |

### When neither roof explains it

A kernel far below both roofs usually has a structural problem. Common ones are many tiny kernels whose launch cost exceeds their work, strided memory access that fetches far more than it uses, too few resident threads because each block claims many registers or much shared memory, and matrix shapes that underfill the hardware tiles when one dimension is very small. Nsight Compute reports occupancy limits and memory access efficiency that help tell these apart. In multi-GPU runs, also check which rank and which activity the step is actually waiting for. A faster kernel changes nothing if it is hidden behind a longer overlapped transfer, or if its rank then waits at a collective for a slower peer.

## Worked example

[SIMULATED] Assume a GPU with 200 TFLOP/s of usable matrix compute and 2 TB/s of memory bandwidth, and a model with 8 billion 16-bit weights.

```text
ridge point            = 200e12 / 2e12 = 100 operations per byte
weight read per step   = 16 GB / 2 TB/s = 8 ms          (independent of batch)
compute per step       = 2 x 8e9 x B / 200e12 = B x 0.08 ms

B = 1     compute 0.08 ms, memory 8 ms     memory bound
B = 100   compute 8 ms,    memory 8 ms     at the ridge
prefill of 1,000 tokens: compute 80 ms     compute bound
```

The 8 ms floor per decode step cannot be tuned away by faster arithmetic. Only fewer bytes or more bandwidth moves it. The model ignores KV reads, communication and kernel inefficiency, so treat it as a lower bound and compare measured step time against it.

## Trade-offs

| Tool | Granularity | Overhead | Use when |
|---|---|---|---|
| Engine metrics | Per step | Negligible | Always on, to spot regressions |
| PyTorch profiler | Operators | Moderate | Linking cost to model code |
| Nsight Systems | Timeline across processes | Low to moderate | Finding gaps, copies and waits |
| Nsight Compute | Single kernel counters | Very high | Explaining why one kernel is slow |

Start wide. A kernel that is twice as fast is worthless if the step is dominated by gaps between kernels.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Timings implausibly small | Timer read without synchronising | Difference after adding a sync | Synchronise or use device events |
| First run far slower than later ones | Warm-up effects included | Per-iteration times | Discard warm-up iterations |
| Profile does not match production | Different batch and length mix | Shapes recorded in the trace | Replay production-shaped traffic |
| Counter collection fails | Performance counter permission | Tool error message and privileges | Grant access on a dedicated profiling node |
| Numbers jump between runs | Clock changes or a neighbour on the device | Clock reasons and process list | Use an isolated, drained node |
| Host thread busy, GPU idle | Per-step work on the CPU | CPU samples in the timeline | Move work off the critical loop or overlap it |

## Build it yourself

Benchmark a matrix multiply with fixed weights and a batch size from 1 upwards, then plot achieved operations per second against intensity.

1. Find the batch size where the curve flattens and compare it with the ridge point from your device's stated peaks.
2. Inject failures: remove the synchronise call, run the first iteration inside the measurement and add a host-side sleep between launches.
3. Record a timeline for each and confirm you can identify every injected fault from the trace alone.

Without a GPU, do the same with NumPy on a CPU, where the roofline applies just as well.

## Check your understanding

1. **What is arithmetic intensity?** Operations performed per byte moved.
2. **Why is single-sequence decode memory-bound?** All weights are read to produce one token, so there is very little arithmetic per byte.
3. **Why does batching not help attention reads over the KV cache?** Each sequence reads its own cache, so bytes grow with the batch.
4. **Why synchronise before timing?** Launches are asynchronous, so the host can reach the timer before the kernel finishes.
5. **When is Nsight Compute the wrong first tool?** When you do not yet know whether kernels are where the time goes.

## Related topics

- [GPU architecture: compute units, Tensor Cores and memory hierarchy](../01-01-gpu-architecture/README.md)
- [GPU programming: CUDA, kernels and host-device transfers](../01-02-cuda-programming/README.md)
- [Prefill and decode: compute, memory and latency characteristics](../03-02-prefill-and-decode/README.md)
- [Inference tracing from API request to GPU execution](../06-03-inference-tracing/README.md)
- [Training performance: MFU, GPU utilisation and scaling efficiency](../08-08-training-performance-mfu/README.md)

## Further reading

- Williams, Waterman and Patterson, "Roofline: An Insightful Visual Performance Model for Multicore Architectures", Communications of the ACM, 2009.
- NVIDIA Nsight Systems and Nsight Compute documentation.
- PyTorch documentation on `torch.profiler`.
