# GPU programming: CUDA, kernels and host-device transfers

> Study notes · AI Infrastructure & LLM Systems · Chapter 1: GPU Computing & Model Fundamentals. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An inference server that looks GPU-bound is often waiting on its own host code: launching small kernels one at a time, copying data through the wrong kind of memory, or forcing the device to finish so Python can read one number. The kernel is only half of a GPU program. The other half is the order in which two processors wait for each other.

## Mental model

There are two processors with two memory spaces and a queue between them. The host (CPU) enqueues work, such as kernel launches and copies. The device (GPU) drains the queue on its own schedule. A kernel launch is closer to sending a message than calling a function.

Three invariants follow:

1. **A launch does not wait for the kernel to finish.** Timing and errors show up later, often at an unrelated line.
2. **Order is guaranteed within a stream, not between streams.** Cross-stream dependencies must be stated.
3. **A processor can only work on memory it can reach.** Moving data between spaces takes time that must be scheduled.

## How it works

### Kernels and the execution grid

A kernel is a function executed by many threads. You choose a grid of blocks and a number of threads per block, and each thread computes which data it owns from its indices.

```cpp
__global__ void saxpy(int n, float a, const float* x, float* y) {
  int i = blockIdx.x * blockDim.x + threadIdx.x;
  if (i < n) {            // the last block is usually only partly used
    y[i] = a * x[i] + y[i];
  }
}
```

Threads in one block can cooperate through shared memory and wait for each other with `__syncthreads()`. Blocks are independent and may run in any order, which is what lets the same code scale across GPUs with different numbers of SMs. The hardware view is in the [GPU architecture notes](../01-01-gpu-architecture/README.md).

### Host-device transfers

Device memory is separate, so a program allocates on both sides and copies explicitly.

```cpp
float *h_x, *h_y, *d_x, *d_y;
size_t bytes = n * sizeof(float);
cudaMallocHost((void**)&h_x, bytes);   // page-locked (pinned) host memory
cudaMallocHost((void**)&h_y, bytes);
cudaMalloc((void**)&d_x, bytes);       // device memory
cudaMalloc((void**)&d_y, bytes);
// ... fill h_x and h_y ...

cudaStream_t s;
cudaStreamCreate(&s);
cudaMemcpyAsync(d_x, h_x, bytes, cudaMemcpyHostToDevice, s);
cudaMemcpyAsync(d_y, h_y, bytes, cudaMemcpyHostToDevice, s);
saxpy<<<(n + 255) / 256, 256, 0, s>>>(n, 2.0f, d_x, d_y);
cudaMemcpyAsync(h_y, d_y, bytes, cudaMemcpyDeviceToHost, s);
cudaError_t err = cudaStreamSynchronize(s);  // wait here and check errors
```

The GPU's DMA engines can only read host pages that are guaranteed not to move. With ordinary pageable memory the driver first copies into a pinned staging buffer, which adds a copy and can make an "asynchronous" transfer block the caller. Pinned memory avoids that, but it is costly to allocate and reduces what the operating system can page, so serving code allocates a pool once and reuses it.

```mermaid
sequenceDiagram
    participant H as Host thread
    participant Q as Stream queue
    participant G as GPU
    H->>Q: enqueue input copy (pinned, async)
    H->>Q: enqueue kernel A
    H->>Q: enqueue kernel B
    Note over H: host prepares the next batch
    Q->>G: copy runs
    Q->>G: kernel A runs
    Q->>G: kernel B runs
    H->>Q: synchronize (host blocks)
    G-->>H: completion, or the first pending error
```

### Streams, events and hidden synchronisation

Separate streams allow copies and compute to overlap, for example uploading the next prompt while the current step runs. A dependency across streams is expressed with an event: record it in the producer stream with `cudaEventRecord`, then make the consumer stream wait with `cudaStreamWaitEvent`. The wait happens on the device, so the host is not stalled.

Frameworks hide the queue but not its behaviour. In PyTorch, `.item()`, `.cpu()`, printing a tensor and branching on a tensor value all force the host to wait. One such call inside a decode loop stops the host from running ahead of the device. The usual upload pattern is `tensor.pin_memory()` followed by `.to("cuda", non_blocking=True)`.

### Allocation and launch overhead

Asking the driver for memory is slow and can synchronise the device, so frameworks keep a caching allocator and serving engines reserve large pools up front. Every launch also costs host time. A model executed as hundreds of tiny operations can be limited by how fast one CPU thread issues them. Three remedies are common:

- **Fusion**: one kernel does what several did, which also removes round trips to device memory.
- **Compilation**: tools such as `torch.compile` generate fused kernels from a traced graph.
- **Graph capture**: CUDA Graphs record a sequence of launches and replay it as one unit. Shapes and addresses are mostly fixed at capture, so engines capture a few batch sizes and pad to the nearest one.

## Worked example

### The bottleneck in a decode step

[SIMULATED] Assume a decode step has 2 ms of GPU work issued as 600 separate kernel launches, and each launch costs 10 µs of host time.

```text
host issue time   = 600 x 10 µs             = 6 ms
step time         = about max(2 ms, 6 ms)   = 6 ms, so the GPU idles for 4 ms
with graph replay = assume 0.2 ms of issue  = step returns to about 2 ms
```

A faster GPU would change nothing in the first case.

### What crosses the host link

[SIMULATED] Assume 25 GB/s of effective host-device bandwidth, a batch of 64 and a vocabulary of 32,000.

| Transfer per step | Size | Time at 25 GB/s |
|---|---|---|
| 64 sampled token ids, 8 bytes each | 512 bytes | dominated by fixed latency |
| Last-position logits in FP32 | `64 x 32,000 x 4` = 8.2 MB | 0.33 ms |
| One 2,000-token KV cache at 128 KiB per token | 262 MB | 10.5 ms |

This is why engines sample on the device and return ids, and why moving KV cache to the host is a deliberate decision.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Synchronous calls | Errors and timings where you expect them | Host and device take turns |
| Asynchronous streams | Copy and compute overlap | Ordering bugs and deferred errors |
| Pinned memory | Direct transfers that do not block | Expensive allocation, less pageable memory |
| Graph capture or compilation | Much lower launch overhead | Fixed shapes, compile time, harder debugging |
| Hand-written kernels | Fusion the library cannot express | Maintenance and portability burden |

Write kernels last. Profile first, remove accidental synchronisation, then try the framework's compiler.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Exception points at an innocent line | Errors surface at the next synchronisation | Rerun with `CUDA_LAUNCH_BLOCKING=1` | Fix at the real call site |
| "device-side assert triggered", then every call fails | Out-of-range index, for example a token id beyond the embedding table | Input ids, vocabulary size, position limits | Validate on the host and restart the process |
| Gaps between kernels in the timeline | Launch overhead or per-item synchronisation | Profiler timeline of host and device | Batch, fuse, compile, remove scalar reads |
| Slow or uneven transfers | Pageable buffers, or a CPU on the far socket | Pinned flag and CPU affinity | Pin, and bind the process near its GPU |
| Occasional wrong numbers | Missing dependency between streams | Event record and wait pairs | Add the dependency |

A failed assert leaves the CUDA context unusable, so catching the exception and continuing is not a recovery strategy. The server should exit and be replaced.

## Build it yourself

1. Time a large matrix multiplication with and without `torch.cuda.synchronize()` before reading the clock, and explain the difference.
2. Compare upload time from pageable and pinned tensors across several sizes.
3. Write a loop with one `.item()` per iteration, profile it, then remove the call and compare the timelines.
4. Inject a failure: feed an embedding layer an id equal to the vocabulary size. Record which line raises, then repeat with `CUDA_LAUNCH_BLOCKING=1`.

## Check your understanding

1. **Why does timing a kernel without synchronising mislead?** The clock measures how long it took to enqueue the launch, not to execute it.
2. **Why is one scalar read in a decode loop expensive?** The host must wait for all queued work, then start issuing again from an empty queue.
3. **What does pinned memory change?** The GPU can transfer it directly by DMA, so the copy can overlap other host work.
4. **A kernel in stream B reads data copied in stream A. What is required?** An event recorded after the copy in A and waited on in B.
5. **Why can fewer launches speed up a step with identical arithmetic?** The host issue rate was the limit, and fusion also avoids re-reading data.
6. **Why must a serving process exit after a device-side assert?** Its CUDA context is corrupted, so later calls fail regardless of their inputs.

## Related topics

- [GPU architecture: compute units, Tensor Cores and memory hierarchy](../01-01-gpu-architecture/README.md)
- [GPU memory accounting](../01-06-gpu-memory-accounting/README.md)
- [NCCL collectives](../02-07-nccl-collectives/README.md)
- [Kernel profiling and compute or memory bottleneck analysis](../06-02-kernel-profiling/README.md)
- [Inference tracing from API request to GPU execution](../06-03-inference-tracing/README.md)

## Further reading

- NVIDIA, CUDA C++ Programming Guide (official documentation).
- PyTorch documentation, "CUDA semantics".
