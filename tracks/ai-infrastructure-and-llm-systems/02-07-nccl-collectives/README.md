# NCCL collectives: AllReduce, AllGather, ReduceScatter and All-to-All

> Study notes · AI Infrastructure & LLM Systems · Chapter 2: Distributed LLM Inference. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Every sharded engine spends part of each step inside collective operations, and one rank that calls them in the wrong order stalls the whole group without a useful error. Knowing what each collective moves, and how the library moves it, explains both the cost and the hangs.

## Mental model

A collective is a single operation performed jointly by every member of a group (a communicator). Each rank contributes a defined piece and receives a defined piece. NCCL is NVIDIA's library of these operations for GPUs, and frameworks call it on your behalf.

Three invariants:

1. **All ranks issue the same collectives, in the same order, with matching counts and types.**
2. **Nobody finishes unless everybody arrives.**
3. **The operation sets the minimum bytes per rank, and the algorithm sets the number of message steps.**

## How it works

### The four operations

```text
rank r starts with buffer x_r. Where needed it is cut into N chunks x_r[0..N-1].

AllReduce      every rank ends with   x_0 + x_1 + ... + x_(N-1)
ReduceScatter  rank i ends with       x_0[i] + x_1[i] + ... + x_(N-1)[i]
AllGather      every rank ends with   x_0, x_1, ..., x_(N-1) concatenated
All-to-All     rank i ends with       x_0[i], x_1[i], ..., x_(N-1)[i] concatenated
```

| Operation | Typical use in inference | Minimum bytes sent per rank |
|---|---|---|
| AllReduce | Summing row-parallel outputs | `2 x S x (N-1) / N` |
| ReduceScatter | Summing when each rank needs only a slice | `S x (N-1) / N` |
| AllGather | Collecting logit or head slices | `S x (N-1) / N`, with S the gathered total |
| All-to-All | Expert dispatch, swapping position and head splits | `S x (N-1) / N` |

An AllReduce is a ReduceScatter followed by an AllGather, which is where the factor of two comes from.

### Algorithms

A **ring** passes chunks from neighbour to neighbour. It uses every link evenly and reaches the minimum byte count, but the number of steps grows linearly with `N`. A **tree** combines values up and down a hierarchy in a number of steps that grows with `log N`, which suits small messages. NCCL chooses by message size, hardware topology and network, and some switches can perform reductions themselves. `NCCL_ALGO` can override the choice, mainly for diagnosis.

A ring AllReduce on three ranks, with the buffer cut into chunks a, b and c:

```mermaid
sequenceDiagram
    participant R0 as Rank 0
    participant R1 as Rank 1
    participant R2 as Rank 2
    Note over R0,R2: reduce-scatter phase
    R0->>R1: a (own values)
    R1->>R2: b (own values)
    R2->>R0: c (own values)
    R0->>R1: c (sum of ranks 2 and 0)
    R1->>R2: a (sum of ranks 0 and 1)
    R2->>R0: b (sum of ranks 1 and 2)
    Note over R0,R2: R0 has full b, R1 full c, R2 full a
    Note over R0,R2: all-gather phase
    R0->>R1: full b
    R1->>R2: full c
    R2->>R0: full a
    R0->>R1: full a
    R1->>R2: full b
    R2->>R0: full c
```

### Using it

The C API creates a communicator once, and each call, such as `ncclAllReduce`, is enqueued on a CUDA stream and runs asynchronously like a kernel. In many NCCL versions, All-to-All is built from grouped `ncclSend` and `ncclRecv` calls. Most serving code reaches all of this through a framework:

```python
import os
import torch
import torch.distributed as dist

dist.init_process_group("nccl")
torch.cuda.set_device(int(os.environ["LOCAL_RANK"]))
rank, n = dist.get_rank(), dist.get_world_size()
x = torch.full((n * 4,), float(rank), device="cuda")

total = x.clone()
dist.all_reduce(total)                        # in place, sum by default

piece = torch.empty(4, device="cuda")
dist.reduce_scatter_tensor(piece, x)          # rank i gets chunk i of the sum

gathered = torch.empty(n * x.numel(), device="cuda")
dist.all_gather_into_tensor(gathered, x)

swapped = torch.empty_like(x)
dist.all_to_all_single(swapped, x)            # chunk j goes to rank j
```

### Groups, ordering and asynchronous handles

An engine that combines layouts needs more than one communicator, for example one per tensor-parallel group and another across pipeline or data-parallel ranks. In PyTorch, `dist.new_group` creates them, and every process in the job must call it in the same order, including processes that are not members. Collectives in separate groups are matched separately, which opens the door to deadlock: if rank 0 is waiting in group A for rank 1 while rank 1 is waiting in group B for rank 0, neither collective completes. Fix a global order for cross-group operations.

Passing `async_op=True` returns a handle so the host can launch other work and wait later. The collective still has to be issued in the same order on every rank, and the result is not safe to read until the handle completes.

### Knowing what it chose

Set `NCCL_DEBUG=INFO` to log the interfaces and transports selected at start-up. `NCCL_SOCKET_IFNAME` restricts the network interface, while `NCCL_IB_DISABLE` and `NCCL_P2P_DISABLE` switch off InfiniBand or direct GPU transfers to isolate a problem. NVIDIA's `nccl-tests` programs measure each collective on your own hardware.

## Worked example

[SIMULATED] A 64 MB buffer across 8 ranks, using the ring minimums.

| Operation | Bytes sent per rank | At an assumed 100 GB/s each way |
|---|---|---|
| AllReduce | 112 MB | 1.12 ms |
| ReduceScatter | 56 MB | 0.56 ms |
| AllGather (64 MB result) | 56 MB | 0.56 ms |
| All-to-All | 56 MB | 0.56 ms |

For tiny messages the steps dominate. A ring AllReduce takes `2 x (N-1)` = 14 steps, while a tree up and down takes about `2 x log2 N` = 6. At an assumed 1 µs per step that is 14 µs against 6 µs, repeated at every layer.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Ring | Fewest bytes per link for large messages | Latency grows with group size |
| Tree | Fewer steps for small messages | Less even link use in some topologies |
| ReduceScatter instead of AllReduce | Half the bytes | Only valid when a slice is enough |
| In-network reduction | Less data crossing the fabric | Depends on specific switches and setup |
| Overlapping collectives with compute | Hidden transfer time | Ordering bugs that appear as hangs |

Leave algorithm selection to the library. Your leverage is in the size of messages, the number of collectives per step and where the ranks are placed.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Hang with GPUs still reading busy | A rank skipped or reordered a collective, or died | Stack dump of every rank, for example with `py-spy dump` | Group timeouts and tear down all ranks |
| Multi-node run far slower than expected | Traffic fell back to TCP sockets | Transport lines in the `NCCL_DEBUG=INFO` log | Fix the InfiniBand or RoCE setup |
| Start-up fails or stalls | Wrong interface, blocked ports or little shared memory in a container | Init log and container shared memory size | Pin the interface and enlarge shared memory |
| Silent wrong values or a crash | Counts or types differ, or equal-sized calls issued in a different order | Log operation and shape per rank before each call | Derive sizes and order from one shared plan |
| Occasional timeouts under load | One slow rank or a flaky link | Per-rank timing and link error counters | Drain the faulty device or node |

After a timeout or a lost rank the communicator is not usable. Recovery means restarting the group and re-creating it.

## Build it yourself

Write the ring yourself on CPU with the Gloo backend, then compare it with `dist.all_reduce`.

```python
def ring_allreduce(x: torch.Tensor) -> None:       # x is 1-D, length divisible by n
    rank, n = dist.get_rank(), dist.get_world_size()
    chunks = list(x.chunk(n))                      # views into x
    right, left = (rank + 1) % n, (rank - 1) % n

    def exchange(send_i, recv_i):
        buf = torch.empty_like(chunks[recv_i])
        request = dist.isend(chunks[send_i], right)
        dist.recv(buf, left)
        request.wait()
        return buf

    for step in range(n - 1):                      # reduce-scatter
        recv_i = (rank - step - 1) % n
        chunks[recv_i] += exchange((rank - step) % n, recv_i)
    for step in range(n - 1):                      # all-gather
        recv_i = (rank - step) % n
        chunks[recv_i].copy_(exchange((rank - step + 1) % n, recv_i))
```

1. Check results for 2, 3 and 4 processes.
2. Time it against the library across message sizes.
3. Inject a failure: make one rank skip the second phase, set a short group timeout and record what each rank reports.

## Check your understanding

1. **How does AllReduce relate to ReduceScatter and AllGather?** It is the first followed by the second.
2. **Why is a ring good for large messages?** Every link carries data at once and each rank sends close to the minimum number of bytes.
3. **Why might a tree win for small messages?** It needs fewer sequential steps, and startup latency dominates there.
4. **Why can a mismatched collective order hang or corrupt results?** Calls are matched by order, so ranks either wait for an operation that never comes or combine the wrong buffers.
5. **Where does All-to-All appear in inference?** Moving tokens to experts and reshuffling between position and head splits.
6. **What is the first log to read for slow multi-node traffic?** The NCCL information log, to see which transport was chosen.

## Related topics

- [Tensor parallelism: sharding weights and coordinating layer execution](../02-02-tensor-parallelism/README.md)
- [Expert parallelism and mixture-of-experts routing](../02-05-expert-parallelism-moe/README.md)
- [Distributed attention and communication overheads](../02-06-distributed-attention-communication/README.md)
- [GPU interconnects: PCIe, NVLink, InfiniBand and RDMA](../02-08-gpu-interconnects/README.md)
- [GPU programming: CUDA, kernels and host-device transfers](../01-02-cuda-programming/README.md)

## Further reading

- NVIDIA, NCCL documentation (official documentation).
- Thakur, Rabenseifner and Gropp, "Optimization of Collective Communication Operations in MPICH", International Journal of High Performance Computing Applications, 2005.
- Patarasuk and Yuan, "Bandwidth Optimal All-reduce Algorithms for Clusters of Workstations", Journal of Parallel and Distributed Computing, 2009.
