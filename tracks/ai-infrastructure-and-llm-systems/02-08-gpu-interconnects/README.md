# GPU interconnects: PCIe, NVLink, InfiniBand and RDMA

> Study notes · AI Infrastructure & LLM Systems · Chapter 2: Distributed LLM Inference. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Two servers with identical GPUs can deliver very different multi-GPU performance because their data takes different paths. Traffic may cross a dedicated GPU switch, climb through a PCIe hierarchy and two CPU sockets, or leave through a network card attached to the wrong one. The path that traffic actually takes matters more than the fastest link in the box.

## Mental model

Picture a road map where each segment has a width (bandwidth) and a delay (latency). A transfer moves at the pace of the narrowest segment on its route and pays the delay of every hop.

Three invariants:

1. **The narrowest segment on the real path sets the rate.**
2. **Latency dominates small messages, bandwidth dominates large ones.**
3. **Direct paths avoid extra copies**, but only when hardware, drivers and permissions all allow them.

## How it works

### The links

- **PCIe** connects the CPU to GPUs, network cards and storage through a tree of switches. Each generation roughly doubles the rate per lane. A link bundles several lanes, commonly 16 for a GPU and fewer for many storage devices. Links are shared wherever the tree narrows.
- **NVLink** is NVIDIA's GPU-to-GPU link. On larger systems NVSwitch chips let every GPU in the node, or in some designs the rack, talk to every other at full rate.
- **InfiniBand** is a switched network fabric for traffic between hosts. **RoCE** carries the same style of access over Ethernet.
- **RDMA** (remote direct memory access) lets a network card move data between registered memory on two machines without the CPU copying it. **GPUDirect RDMA** extends this to GPU memory, so data does not bounce through host memory.

GPUDirect also has a peer-to-peer form for direct transfers between GPUs in one host, over PCIe or NVLink. GPU memory access by a network card needs driver support, such as the `nvidia-peermem` kernel module or the kernel's dma-buf mechanism.

```mermaid
flowchart TB
    subgraph nodeA["Node A"]
        CPU0["CPU socket 0"] --- CPU1["CPU socket 1"]
        CPU0 --- SW0["PCIe switch 0"]
        CPU1 --- SW1["PCIe switch 1"]
        SW0 --- G0["GPU 0"]
        SW0 --- N0["NIC 0"]
        SW1 --- G1["GPU 1"]
        SW1 --- N1["NIC 1"]
        G0 --- NVS["NVSwitch<br/>(GPU-to-GPU)"]
        G1 --- NVS
    end
    N0 --- FAB["InfiniBand or RoCE fabric"]
    N1 --- FAB
    FAB --- B["Node B"]
```

In this layout, GPU 0 to GPU 1 uses the GPU switch. GPU 0 sending off-node should use NIC 0, which shares its PCIe switch. Using NIC 1 would cross both CPU sockets.

### Reading the topology

`nvidia-smi topo -m` prints how every pair of GPUs and network cards is connected:

| Code | Path between the two devices |
|---|---|
| `NV#` | A bonded set of NVLink links |
| `PIX` | At most one PCIe bridge |
| `PXB` | Several PCIe bridges, without crossing the host bridge |
| `PHB` | Through a PCIe host bridge, usually the CPU |
| `NODE` | Across host bridges within one NUMA node |
| `SYS` | Across the interconnect between NUMA nodes |

Check link health too. `lspci -vv` shows a PCIe link's capability (`LnkCap`) and negotiated state (`LnkSta`). Read the state under load, because an idle link may run at a lower speed to save power. `ibstat` reports InfiniBand port state and rate, and `nvidia-smi nvlink --status` reports NVLink.

### Placement

Many multi-GPU servers carry one network card per GPU, or per pair of GPUs, so that off-node traffic does not funnel through one device. Some cluster networks connect the card in the same position on every server to the same switch, a "rail" design, which keeps traffic between corresponding GPUs on one hop. Either way the benefit disappears if a process uses the wrong card.

A process should run on the CPU socket near its GPU, and each rank should use the nearest network card. Placement across nodes is covered in [topology-aware placement](../04-05-topology-aware-placement/README.md).

## Worked example

[SIMULATED] Assume the following round figures per direction. They are inputs for arithmetic, not specifications.

```text
transfer time = latency + bytes / bandwidth
```

| Path | Latency | Bandwidth | 1 MB | 67 MB |
|---|---|---|---|---|
| GPU switch (NVLink class) | 3 µs | 200 GB/s | 8 µs | 0.34 ms |
| GPU to GPU over PCIe | 5 µs | 25 GB/s | 45 µs | 2.7 ms |
| Node to node with RDMA | 5 µs | 45 GB/s | 27 µs | 1.5 ms |
| Node to node over TCP | 30 µs | 5 GB/s | 230 µs | 13.4 ms |

A 1 MB message is roughly what a 64-sequence decode step reduces per operation in the [tensor parallel example](../02-02-tensor-parallelism/README.md), which repeats it 160 times. On these assumptions that is about 1.3 ms over the GPU switch and 37 ms over TCP, before counting the extra hops of a real collective algorithm.

## Trade-offs

| Interconnect | Strength | Limitation | Usual role |
|---|---|---|---|
| PCIe | Present everywhere | Lower bandwidth, shared upstream links | Host to device, small multi-GPU servers |
| NVLink and NVSwitch | Very high bandwidth inside a node | Specific hardware, limited reach | Tensor parallelism |
| InfiniBand | Low-latency RDMA between hosts | Separate fabric to buy and operate | Multi-node collectives |
| RoCE | RDMA on Ethernet | Needs careful congestion and loss configuration | Multi-node where Ethernet is standard |
| TCP over Ethernet | Works anywhere | CPU copies and higher latency | Control traffic and storage |

Buy and place for your communication pattern. Replicas barely need a fast GPU interconnect, while tensor parallelism depends on it.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Slow transfers between GPUs in one host | Peer-to-peer unavailable or routed through the CPU | Topology matrix and NCCL start-up log | Place ranks on directly linked GPUs, fix driver setup |
| One device slower than its siblings | PCIe link trained at reduced width or speed | `LnkSta` under load | Reseat or check firmware, drain meanwhile |
| Multi-node job much slower than planned | Fallback to TCP, or a far network card | Transport lines in logs, affinity | Restore RDMA, pair GPUs with near cards |
| Intermittent slowness across many nodes | Congestion or pause storms in the fabric | Switch port counters | Tune congestion control, isolate traffic |
| Error counters rising on one port | Faulty cable, port or link | Fabric and NVLink error counters | Drain and replace |
| RDMA works on host, fails in container | Devices not exposed or locked-memory limit too low | `/dev/infiniband` and `ulimit -l` | Mount devices and raise the limit |

## Build it yourself

1. Print the topology matrix and predict which GPU pairs are fastest before measuring.
2. Run `all_reduce_perf` from NVIDIA's `nccl-tests` on a near pair and a far pair, across message sizes.
3. Fit latency and bandwidth for each path from the results.
4. Inject a failure: set `NCCL_P2P_DISABLE=1` on one host, or `NCCL_IB_DISABLE=1` across two, and measure how much slower each message size becomes.
5. Turn what you learned into a start-up check that rejects a node whose links are degraded.

Without multiple GPUs, repeat the exercise between two processes over loopback and a real network to see the two cost regimes.

## Check your understanding

1. **What sets the rate of a transfer that crosses several links?** The narrowest segment on the path.
2. **Why does RDMA reduce latency and CPU load?** The network card moves data between registered buffers without the CPU copying it.
3. **What does GPUDirect RDMA add?** The network card can read and write GPU memory without staging in host memory.
4. **Why check PCIe link state under load?** Idle links may drop speed to save power, which looks like a fault.
5. **Why does NIC placement matter?** A card on the other socket forces traffic across the CPU interconnect.
6. **Which forms of parallelism are most sensitive to interconnect quality?** Tensor and expert parallelism, because they communicate inside every layer.

## Related topics

- [Tensor parallelism: sharding weights and coordinating layer execution](../02-02-tensor-parallelism/README.md)
- [NCCL collectives](../02-07-nccl-collectives/README.md)
- [Distributed model loading, placement and checkpoint handling](../02-09-distributed-model-loading/README.md)
- [Multi-node workload placement and topology awareness](../04-05-topology-aware-placement/README.md)
- [GPU faults, node failures and fault isolation](../06-05-gpu-faults-isolation/README.md)

## Further reading

- NVIDIA, GPUDirect RDMA documentation (official documentation).
- InfiniBand Trade Association, InfiniBand Architecture Specification.
