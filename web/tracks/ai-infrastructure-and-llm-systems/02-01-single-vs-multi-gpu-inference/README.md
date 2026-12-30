# Single-GPU and multi-GPU inference architectures

> Study notes · AI Infrastructure & LLM Systems · Chapter 2: Distributed LLM Inference. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A model that does not fit on one GPU has to be split, but splitting it over more devices than necessary adds communication to every token and turns one faulty GPU into a much larger outage. How you spread a model and its traffic across hardware decides latency, cache capacity and blast radius at the same time.

## Mental model

There are two independent moves. You can **split** one copy of the model across several GPUs, or you can **copy** the model and divide the requests. Splitting pools memory and bandwidth for each request. Copying multiplies throughput and isolates failures.

Three invariants:

1. **A split engine is one failure domain.** Its ranks execute in lockstep, so one lost rank stops all of them.
2. **Every replica pays for the weights again.**
3. **Communication is paid on every step**, not once per request.

## How it works

### The layouts

| Layout | What is divided | Traffic between GPUs | Details |
|---|---|---|---|
| Single GPU | Nothing | None | |
| Replicas | Requests | None during a step | [Data parallelism](../02-04-data-parallelism-replicas/README.md) |
| Tensor parallel (TP) | Each layer's matrices | Collectives inside every layer | [Tensor parallelism](../02-02-tensor-parallelism/README.md) |
| Pipeline parallel (PP) | Groups of layers | Activations handed between stages | [Pipeline parallelism](../02-03-pipeline-parallelism/README.md) |
| Expert parallel (EP) | Experts of a mixture-of-experts model | Tokens sent to experts and back | [Expert parallelism](../02-05-expert-parallelism-moe/README.md) |
| Disaggregated | Prefill and decode phases | Cache transferred between pools | [Disaggregation](../03-08-disaggregated-prefill-decode/README.md) |

The layouts compose. An engine with TP of 4 and PP of 2 occupies 8 GPUs, and three such replicas occupy 24.

### How a split engine runs a step

One scheduler decides what the next step contains: which sequences, which token positions and which cache blocks. It sends that plan to every worker, and each worker runs its own shard of the model. Cache bookkeeping must agree on all ranks. Under tensor parallelism, for example, block 17 on rank 0 and block 17 on rank 3 hold different heads of the same tokens. Collectives are matched by the order in which each rank issues them, so a worker that takes a different branch can hang the group or silently combine the wrong tensors.

```mermaid
flowchart TB
    R["Router"] --> S1
    R --> S2
    subgraph e1["Engine A (one failure domain)"]
        S1["Scheduler"] -->|"step plan"| W0["Worker GPU 0"]
        S1 -->|"step plan"| W1["Worker GPU 1"]
        W0 <-->|"collectives every layer"| W1
        W0 -->|"sampled tokens"| S1
    end
    subgraph e2["Engine B (replica)"]
        S2["Scheduler"] --> W2["Worker GPU 2"]
        S2 --> W3["Worker GPU 3"]
        W2 <--> W3
    end
    W1 -.->|"rank fails or hangs"| X["Restart all of engine A"]
    X -.-> R
```

### Choosing in order

1. **If the model plus enough cache fits on one GPU**, run replicas. Stop here unless one request's latency misses its target.
2. **If it almost fits**, test whether a narrower precision holds your quality bar before adding GPUs.
3. **If it fits within one node**, use tensor parallelism over the node's fast GPU links, with the smallest degree that leaves enough cache.
4. **If one node is not enough**, put tensor parallelism inside each node and pipeline or expert parallelism across nodes. Run per-layer collectives between nodes only if that network is fast enough for them.

A higher TP degree than memory requires can still be right for latency, because each token then uses more compute and memory bandwidth. It stops paying off when communication takes over, which is earlier for small batches on slow links.

## Worked example

[SIMULATED] Assume one node with eight 80 GB GPUs. Keep 10 percent headroom (8 GB) and 4 GB for runtime and activations on each. The large reference model has 141 GB of BF16 weights, 320 KiB of cache per token and 8 key-value heads.

| Layout | Weights per GPU | Cache per GPU | Cache tokens per engine | Cache tokens on the node |
|---|---|---|---|---|
| Four engines, TP 2 | 70.5 GB | none, weights overflow | does not fit | does not fit |
| Two engines, TP 4 | 35.3 GB | 32.7 GB | about 399,000 | about 799,000 |
| One engine, TP 8 | 17.6 GB | 50.4 GB | about 1.23 million | about 1.23 million |

The single TP 8 engine holds about 54 percent more cached context, because the node stores the weights once instead of twice. It pays for that with eight-way communication on every layer, and one failed GPU removes all of the node's capacity instead of half. Which is better depends on whether your traffic is limited by cache (long context, many concurrent streams) or by step latency and availability.

## Trade-offs

| Layout | Single-request latency | Memory efficiency | Throughput scaling | Failure impact |
|---|---|---|---|---|
| Replicas | Unchanged | Weights duplicated | Close to linear | One replica |
| Tensor parallel | Can improve with fast links | Weights stored once | Good with large batches | Whole engine |
| Pipeline parallel | Slightly worse | Weights stored once | Needs many concurrent sequences | Whole engine |
| Expert parallel | Depends on routing and links | Necessary for very large MoE models | Good when load is balanced | Whole engine |

Prefer the smallest engine that meets the latency target and holds your context mix, then replicate it.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Engine stops producing tokens without crashing | One rank is dead or stuck and others wait in a collective | Per-rank logs and stack dumps | Collective timeouts, then restart the whole engine |
| Only one rank runs out of memory | Another process on that device, or unequal GPUs | Per-device memory and process list | Exclusive and homogeneous placement |
| Adding GPUs made decode slower | Communication now dominates the step | Step timeline split into compute and collectives | Lower the TP degree or keep it inside a node |
| One GPU fault removes much more capacity than planned | Engines span many devices | Mapping of engines to GPUs and hosts | Smaller engines and spare capacity |
| All steps slow, no errors | One throttled or degraded device drags the group | Per-rank step time and link status | Drain and replace the straggler |

## Build it yourself

Write a layout planner before reserving hardware.

```python
def layouts(weight_gb, kv_bytes_per_token, gpus=8, gpu_gb=80.0, reserved_gb=12.0):
    for tp in (1, 2, 4, 8):
        cache_gb = gpu_gb - reserved_gb - weight_gb / tp
        if cache_gb <= 0 or tp > gpus:
            continue
        engines = gpus // tp
        tokens = engines * tp * cache_gb * 1e9 / kv_bytes_per_token
        yield {"tp": tp, "engines": engines, "cache_tokens": int(tokens)}
```

1. Reproduce the table above, then try an 8-bit version of the model.
2. Add the case where key-value heads are fewer than the TP degree, so cache is duplicated.
3. Inject a failure: remove one GPU and report the remaining capacity for each layout, including engines that can no longer start.
4. Add a minimum-capacity requirement under failure and see which layouts survive it.

## Check your understanding

1. **Why do replicas not pool cache capacity?** Each replica has its own memory, and a request running on one cannot use free blocks on another.
2. **Why can one large engine hold more context than two small ones?** It stores the weights once, leaving more of the same hardware for cache.
3. **What happens when one GPU fails in a four-way engine?** The other three cannot complete their collectives, so the whole engine restarts.
4. **When is pipeline parallelism preferable to tensor parallelism across nodes?** When the inter-node network is weak, because pipeline stages exchange far fewer messages.
5. **Why must all ranks agree on the step plan?** Collectives match by order, so divergence hangs the group or mixes up data.
6. **What should you try before adding GPUs to fit a model?** A narrower precision, validated against your quality bar.

## Related topics

- [Tensor parallelism: sharding weights and coordinating layer execution](../02-02-tensor-parallelism/README.md)
- [Data parallelism and replica-based inference](../02-04-data-parallelism-replicas/README.md)
- [GPU interconnects: PCIe, NVLink, InfiniBand and RDMA](../02-08-gpu-interconnects/README.md)
- [GPU memory accounting](../01-06-gpu-memory-accounting/README.md)
- [Request routing, model selection and workload-aware dispatch](../05-04-request-routing/README.md)

## Further reading

- Zheng et al., "Alpa: Automating Inter- and Intra-Operator Parallelism for Distributed Deep Learning", OSDI 2022.
- Li et al., "AlpaServe: Statistical Multiplexing with Model Parallelism for Deep Learning Serving", OSDI 2023.
