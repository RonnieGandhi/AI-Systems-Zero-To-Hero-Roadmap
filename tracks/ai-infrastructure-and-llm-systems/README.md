# Track 1 — AI Infrastructure & LLM Systems

[← Back to Engineering the AI Stack](../../README.md) · [Study Checklist](../ai-infrastructure-and-llm-systems.md) · [Other Track: Applied AI & Agent Engineering](../applied-ai-and-agent-engineering/README.md)

**8 chapters · 66 modules · 104,519 words (~8 hours reading)**

**Focus:** Infrastructure and systems engineering required to deploy, serve, optimise, secure, and scale models in production.

**Audience:** Platform, infrastructure, and ML systems engineers.

**Depth standard:** Internal mechanics, architecture, implementation, distributed trade-offs, capacity, cost, failure modes, and operations.

> **Note on figures:** Numbers marked `[SIMULATED]` inside modules are calculations from stated assumptions, not hardware or workload measurements.

## Chapter progression

```mermaid
flowchart LR
    C1["Ch 1: GPU & Model<br/>Fundamentals"] --> C2["Ch 2: Distributed<br/>LLM Inference"]
    C2 --> C3["Ch 3: Serving &<br/>Optimisation"]
    C3 --> C4["Ch 4: Orchestration<br/>& Scheduling"]
    C3 --> C5["Ch 5: Serving<br/>Platforms"]
    C4 --> C5
    C5 --> C6["Ch 6: Reliability &<br/>Observability"]
    C5 --> C7["Ch 7: Security &<br/>Multi-Tenancy"]
    C1 --> C8["Ch 8: Training &<br/>Adaptation Infra"]
    C2 --> C8
```

## Chapters at a glance

| Ch | Chapter | Modules | ~Words | Focus |
|---:|---|---:|---:|---|
| 1 | [GPU Computing & Model Fundamentals](#chapter-1--gpu-computing--model-fundamentals) | 6 | 10,183 | GPU execution model, CUDA kernels, Transformer compute/memory flow, parameter math, quantisation formats, and full VRAM accounting. |
| 2 | [Distributed LLM Inference](#chapter-2--distributed-llm-inference) | 9 | 14,118 | Scaling inference beyond one GPU: tensor, pipeline, data, and expert parallelism, distributed attention, NCCL collectives, interconnects, and distributed loading. |
| 3 | [LLM Serving & Inference Optimisation](#chapter-3--llm-serving--inference-optimisation) | 10 | 16,716 | Inside modern LLM serving engines: prefill vs decode, continuous batching, PagedAttention, KV cache lifecycle, prefix caching, speculative decoding, disaggregation, and backpressure. |
| 4 | [GPU Orchestration & Scheduling](#chapter-4--gpu-orchestration--scheduling) | 7 | 10,157 | Running GPU fleets on clusters: bin-packing, Kubernetes scheduling, MIG and time-slicing, gang scheduling, topology-aware placement, autoscaling, and node lifecycle. |
| 5 | [Model Serving Platforms](#chapter-5--model-serving-platforms) | 8 | 12,579 | Control plane and data plane design, vLLM/SGLang/TensorRT-LLM/Triton comparisons, model registries, workload-aware routing, multi-model serving, streaming, rate limits, and safe rollouts. |
| 6 | [AI Infrastructure Reliability & Observability](#chapter-6--ai-infrastructure-reliability--observability) | 9 | 13,948 | Telemetry from GPU to API request: DCGM signals, kernel profiling, distributed tracing, serving metrics, fault isolation, HA failover, recovery, capacity/cost modelling, and SLOs. |
| 7 | [AI Platform Security & Multi-Tenancy](#chapter-7--ai-platform-security--multi-tenancy) | 8 | 12,892 | Shared GPU platforms in production: noisy-neighbour controls, tenant quotas, isolation, model access control, data residency, secrets, egress boundaries, and audit attribution. |
| 8 | [LLM Training & Adaptation Infrastructure](#chapter-8--llm-training--adaptation-infrastructure) | 9 | 13,926 | Distributed training lifecycle, 3D parallelism, ZeRO/FSDP, activation checkpointing, LoRA/QLoRA, input pipelines, checkpointing, MFU, and training cost modelling. |

## Chapter 1 — GPU Computing & Model Fundamentals

GPU execution model, CUDA kernels, Transformer compute/memory flow, parameter math, quantisation formats, and full VRAM accounting.

| # | Module | ~Read |
|---:|---|---:|
| 1.1 | [GPU architecture: compute units, Tensor Cores and memory hierarchy](01-01-gpu-architecture/README.md) | 9 min |
| 1.2 | [GPU programming: CUDA, kernels and host-device transfers](01-02-cuda-programming/README.md) | 7 min |
| 1.3 | [Transformer execution: attention, feed-forward layers and model flow](01-03-transformer-execution/README.md) | 7 min |
| 1.4 | [Model dimensions, parameter counts and memory requirements](01-04-model-size-and-memory/README.md) | 8 min |
| 1.5 | [Numerical formats and quantisation: FP32, BF16, FP16, FP8, INT8 and INT4](01-05-numerical-formats-quantisation/README.md) | 7 min |
| 1.6 | [GPU memory accounting: weights, activations, temporary buffers and KV cache](01-06-gpu-memory-accounting/README.md) | 7 min |

## Chapter 2 — Distributed LLM Inference

Scaling inference beyond one GPU: tensor, pipeline, data, and expert parallelism, distributed attention, NCCL collectives, interconnects, and distributed loading.

| # | Module | ~Read |
|---:|---|---:|
| 2.1 | [Single-GPU and multi-GPU inference architectures](02-01-single-vs-multi-gpu-inference/README.md) | 7 min |
| 2.2 | [Tensor parallelism: sharding weights and coordinating layer execution](02-02-tensor-parallelism/README.md) | 8 min |
| 2.3 | [Pipeline parallelism: layer partitioning and microbatch scheduling](02-03-pipeline-parallelism/README.md) | 7 min |
| 2.4 | [Data parallelism and replica-based inference](02-04-data-parallelism-replicas/README.md) | 7 min |
| 2.5 | [Expert parallelism and mixture-of-experts routing](02-05-expert-parallelism-moe/README.md) | 7 min |
| 2.6 | [Distributed attention and communication overheads](02-06-distributed-attention-communication/README.md) | 8 min |
| 2.7 | [NCCL collectives: AllReduce, AllGather, ReduceScatter and All-to-All](02-07-nccl-collectives/README.md) | 8 min |
| 2.8 | [GPU interconnects: PCIe, NVLink, InfiniBand and RDMA](02-08-gpu-interconnects/README.md) | 7 min |
| 2.9 | [Distributed model loading, placement and checkpoint handling](02-09-distributed-model-loading/README.md) | 7 min |

## Chapter 3 — LLM Serving & Inference Optimisation

Inside modern LLM serving engines: prefill vs decode, continuous batching, PagedAttention, KV cache lifecycle, prefix caching, speculative decoding, disaggregation, and backpressure.

| # | Module | ~Read |
|---:|---|---:|
| 3.1 | [Anatomy of an inference engine and request execution lifecycle](03-01-inference-engine-anatomy/README.md) | 9 min |
| 3.2 | [Prefill and decode: compute, memory and latency characteristics](03-02-prefill-and-decode/README.md) | 8 min |
| 3.3 | [Dynamic and continuous batching](03-03-continuous-batching/README.md) | 8 min |
| 3.4 | [PagedAttention and block-based KV cache allocation](03-04-paged-attention/README.md) | 9 min |
| 3.5 | [KV cache lifecycle, eviction, offloading and capacity planning](03-05-kv-cache-lifecycle/README.md) | 9 min |
| 3.6 | [Prefix caching and shared-context reuse](03-06-prefix-caching/README.md) | 8 min |
| 3.7 | [Speculative decoding and draft-model execution](03-07-speculative-decoding/README.md) | 7 min |
| 3.8 | [Disaggregated prefill and decode architectures](03-08-disaggregated-prefill-decode/README.md) | 7 min |
| 3.9 | [Throughput and latency: TTFT, inter-token latency and tokens/sec](03-09-ttft-itl-throughput/README.md) | 7 min |
| 3.10 | [Admission control, queueing and backpressure](03-10-admission-control-backpressure/README.md) | 7 min |

## Chapter 4 — GPU Orchestration & Scheduling

Running GPU fleets on clusters: bin-packing, Kubernetes scheduling, MIG and time-slicing, gang scheduling, topology-aware placement, autoscaling, and node lifecycle.

| # | Module | ~Read |
|---:|---|---:|
| 4.1 | [GPU allocation, placement and bin-packing strategies](04-01-gpu-allocation-bin-packing/README.md) | 6 min |
| 4.2 | [Kubernetes GPU scheduling, device plugins and resource discovery](04-02-kubernetes-gpu-scheduling/README.md) | 7 min |
| 4.3 | [GPU partitioning and sharing: MIG, time-slicing and trade-offs](04-03-mig-and-time-slicing/README.md) | 6 min |
| 4.4 | [Gang scheduling and coordinated multi-GPU placement](04-04-gang-scheduling/README.md) | 7 min |
| 4.5 | [Multi-node workload placement and topology awareness](04-05-topology-aware-placement/README.md) | 7 min |
| 4.6 | [GPU autoscaling, warm pools and scale-to-zero trade-offs](04-06-gpu-autoscaling/README.md) | 7 min |
| 4.7 | [Cluster provisioning, node lifecycle and capacity management](04-07-cluster-node-lifecycle/README.md) | 6 min |

## Chapter 5 — Model Serving Platforms

Control plane and data plane design, vLLM/SGLang/TensorRT-LLM/Triton comparisons, model registries, workload-aware routing, multi-model serving, streaming, rate limits, and safe rollouts.

| # | Module | ~Read |
|---:|---|---:|
| 5.1 | [Model-serving architecture: control plane and data plane](05-01-serving-control-and-data-plane/README.md) | 8 min |
| 5.2 | [Serving runtimes: vLLM, SGLang, TensorRT-LLM and Triton](05-02-serving-runtimes/README.md) | 8 min |
| 5.3 | [Model registry, artefact management, versioning and rollout strategies](05-03-model-registry-rollouts/README.md) | 7 min |
| 5.4 | [Request routing, model selection and workload-aware dispatch](05-04-request-routing/README.md) | 7 min |
| 5.5 | [Multi-model serving, GPU sharing and consolidation](05-05-multi-model-serving/README.md) | 7 min |
| 5.6 | [Streaming responses, cancellation and client disconnect handling](05-06-streaming-and-cancellation/README.md) | 7 min |
| 5.7 | [Rate limits, quotas, priority classes and admission policies](05-07-rate-limits-and-priorities/README.md) | 7 min |
| 5.8 | [Model rollout, rollback and compatibility management](05-08-rollout-and-rollback/README.md) | 7 min |

## Chapter 6 — AI Infrastructure Reliability & Observability

Telemetry from GPU to API request: DCGM signals, kernel profiling, distributed tracing, serving metrics, fault isolation, HA failover, recovery, capacity/cost modelling, and SLOs.

| # | Module | ~Read |
|---:|---|---:|
| 6.1 | [GPU telemetry: utilisation, memory, power, temperature and health](06-01-gpu-telemetry/README.md) | 8 min |
| 6.2 | [Kernel profiling and compute or memory bottleneck analysis](06-02-kernel-profiling/README.md) | 7 min |
| 6.3 | [Inference tracing from API request to GPU execution](06-03-inference-tracing/README.md) | 7 min |
| 6.4 | [Token-, request-, queue- and model-level metrics](06-04-serving-metrics/README.md) | 7 min |
| 6.5 | [GPU faults, node failures and fault isolation](06-05-gpu-faults-isolation/README.md) | 7 min |
| 6.6 | [Replica health, failover and high-availability serving](06-06-replica-health-failover/README.md) | 7 min |
| 6.7 | [Checkpointing, restart and workload recovery](06-07-checkpoint-and-recovery/README.md) | 7 min |
| 6.8 | [Capacity planning, performance modelling and inference cost attribution](06-08-capacity-planning-cost/README.md) | 7 min |
| 6.9 | [SLOs for latency, availability and throughput](06-09-slos/README.md) | 7 min |

## Chapter 7 — AI Platform Security & Multi-Tenancy

Shared GPU platforms in production: noisy-neighbour controls, tenant quotas, isolation, model access control, data residency, secrets, egress boundaries, and audit attribution.

| # | Module | ~Read |
|---:|---|---:|
| 7.1 | [Multi-tenant GPU architecture and noisy-neighbour controls](07-01-multi-tenant-gpu/README.md) | 8 min |
| 7.2 | [Tenant quotas, scheduling fairness and resource governance](07-02-tenant-quotas-fairness/README.md) | 8 min |
| 7.3 | [Workload isolation and container/runtime security](07-03-workload-isolation/README.md) | 8 min |
| 7.4 | [Model access control, identity and authorisation](07-04-model-access-control/README.md) | 7 min |
| 7.5 | [Data governance, retention and residency for inference workloads](07-05-data-governance/README.md) | 7 min |
| 7.6 | [Secrets management and secure configuration delivery](07-06-secrets-management/README.md) | 7 min |
| 7.7 | [Network boundaries, private connectivity and egress controls](07-07-network-boundaries-egress/README.md) | 7 min |
| 7.8 | [Audit logging and usage attribution across tenants](07-08-audit-and-attribution/README.md) | 7 min |

## Chapter 8 — LLM Training & Adaptation Infrastructure

Distributed training lifecycle, 3D parallelism, ZeRO/FSDP, activation checkpointing, LoRA/QLoRA, input pipelines, checkpointing, MFU, and training cost modelling.

| # | Module | ~Read |
|---:|---|---:|
| 8.1 | [Distributed training fundamentals and execution lifecycle](08-01-distributed-training-fundamentals/README.md) | 7 min |
| 8.2 | [Data, tensor and pipeline parallelism for training](08-02-training-parallelism/README.md) | 7 min |
| 8.3 | [ZeRO and FSDP: sharding parameters, gradients and optimiser states](08-03-zero-and-fsdp/README.md) | 7 min |
| 8.4 | [Gradient accumulation, activation checkpointing and memory trade-offs](08-04-accumulation-and-activation-checkpointing/README.md) | 7 min |
| 8.5 | [LoRA, QLoRA and parameter-efficient fine-tuning](08-05-lora-qlora-peft/README.md) | 7 min |
| 8.6 | [Training data pipelines and input throughput](08-06-training-data-pipelines/README.md) | 7 min |
| 8.7 | [Checkpoint creation, storage, sharding and restore](08-07-training-checkpoints/README.md) | 7 min |
| 8.8 | [Training performance: MFU, GPU utilisation and scaling efficiency](08-08-training-performance-mfu/README.md) | 7 min |
| 8.9 | [Training cost modelling and cluster utilisation](08-09-training-cost-modelling/README.md) | 7 min |

## Completion standard

A topic is complete when you can explain its internal mechanics, draw the architecture, implement or reproduce a meaningful example, quantify relevant trade-offs, and describe its failure modes and operational considerations.

## Self-study checklist

Prefer a tick-box tracker when working through this track? Use the synced checklist in [`tracks/ai-infrastructure-and-llm-systems.md`](../ai-infrastructure-and-llm-systems.md).
