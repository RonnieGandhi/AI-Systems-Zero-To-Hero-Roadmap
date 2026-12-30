# Track 1 — AI Infrastructure & LLM Systems

**Focus:** Infrastructure and systems engineering required to deploy, serve, optimise, secure and scale models in production.

**Audience:** Platform, infrastructure and ML systems engineers.

**Depth standard:** Cover internal mechanics, architecture, implementation, distributed trade-offs, capacity, cost, failure modes and operations.

## Chapter 1 — GPU Computing & Model Fundamentals

- [ ] [GPU architecture: compute units, Tensor Cores and memory hierarchy](ai-infrastructure-and-llm-systems/01-01-gpu-architecture/README.md)
- [ ] [GPU programming: CUDA, kernels and host-device transfers](ai-infrastructure-and-llm-systems/01-02-cuda-programming/README.md)
- [ ] [Transformer execution: attention, feed-forward layers and model flow](ai-infrastructure-and-llm-systems/01-03-transformer-execution/README.md)
- [ ] [Model dimensions, parameter counts and memory requirements](ai-infrastructure-and-llm-systems/01-04-model-size-and-memory/README.md)
- [ ] [Numerical formats and quantisation: FP32, BF16, FP16, FP8, INT8 and INT4](ai-infrastructure-and-llm-systems/01-05-numerical-formats-quantisation/README.md)
- [ ] [GPU memory accounting: weights, activations, temporary buffers and KV cache](ai-infrastructure-and-llm-systems/01-06-gpu-memory-accounting/README.md)

## Chapter 2 — Distributed LLM Inference

- [ ] [Single-GPU and multi-GPU inference architectures](ai-infrastructure-and-llm-systems/02-01-single-vs-multi-gpu-inference/README.md)
- [ ] [Tensor parallelism: sharding weights and coordinating layer execution](ai-infrastructure-and-llm-systems/02-02-tensor-parallelism/README.md)
- [ ] [Pipeline parallelism: layer partitioning and microbatch scheduling](ai-infrastructure-and-llm-systems/02-03-pipeline-parallelism/README.md)
- [ ] [Data parallelism and replica-based inference](ai-infrastructure-and-llm-systems/02-04-data-parallelism-replicas/README.md)
- [ ] [Expert parallelism and mixture-of-experts routing](ai-infrastructure-and-llm-systems/02-05-expert-parallelism-moe/README.md)
- [ ] [Distributed attention and communication overheads](ai-infrastructure-and-llm-systems/02-06-distributed-attention-communication/README.md)
- [ ] [NCCL collectives: AllReduce, AllGather, ReduceScatter and All-to-All](ai-infrastructure-and-llm-systems/02-07-nccl-collectives/README.md)
- [ ] [GPU interconnects: PCIe, NVLink, InfiniBand and RDMA](ai-infrastructure-and-llm-systems/02-08-gpu-interconnects/README.md)
- [ ] [Distributed model loading, placement and checkpoint handling](ai-infrastructure-and-llm-systems/02-09-distributed-model-loading/README.md)

## Chapter 3 — LLM Serving & Inference Optimisation

- [ ] [Anatomy of an inference engine and request execution lifecycle](ai-infrastructure-and-llm-systems/03-01-inference-engine-anatomy/README.md)
- [ ] [Prefill and decode: compute, memory and latency characteristics](ai-infrastructure-and-llm-systems/03-02-prefill-and-decode/README.md)
- [ ] [Dynamic and continuous batching](ai-infrastructure-and-llm-systems/03-03-continuous-batching/README.md)
- [ ] [PagedAttention and block-based KV cache allocation](ai-infrastructure-and-llm-systems/03-04-paged-attention/README.md)
- [ ] [KV cache lifecycle, eviction, offloading and capacity planning](ai-infrastructure-and-llm-systems/03-05-kv-cache-lifecycle/README.md)
- [ ] [Prefix caching and shared-context reuse](ai-infrastructure-and-llm-systems/03-06-prefix-caching/README.md)
- [ ] [Speculative decoding and draft-model execution](ai-infrastructure-and-llm-systems/03-07-speculative-decoding/README.md)
- [ ] [Disaggregated prefill and decode architectures](ai-infrastructure-and-llm-systems/03-08-disaggregated-prefill-decode/README.md)
- [ ] [Throughput and latency: TTFT, inter-token latency and tokens/sec](ai-infrastructure-and-llm-systems/03-09-ttft-itl-throughput/README.md)
- [ ] [Admission control, queueing and backpressure](ai-infrastructure-and-llm-systems/03-10-admission-control-backpressure/README.md)

## Chapter 4 — GPU Orchestration & Scheduling

- [ ] [GPU allocation, placement and bin-packing strategies](ai-infrastructure-and-llm-systems/04-01-gpu-allocation-bin-packing/README.md)
- [ ] [Kubernetes GPU scheduling, device plugins and resource discovery](ai-infrastructure-and-llm-systems/04-02-kubernetes-gpu-scheduling/README.md)
- [ ] [GPU partitioning and sharing: MIG, time-slicing and trade-offs](ai-infrastructure-and-llm-systems/04-03-mig-and-time-slicing/README.md)
- [ ] [Gang scheduling and coordinated multi-GPU placement](ai-infrastructure-and-llm-systems/04-04-gang-scheduling/README.md)
- [ ] [Multi-node workload placement and topology awareness](ai-infrastructure-and-llm-systems/04-05-topology-aware-placement/README.md)
- [ ] [GPU autoscaling, warm pools and scale-to-zero trade-offs](ai-infrastructure-and-llm-systems/04-06-gpu-autoscaling/README.md)
- [ ] [Cluster provisioning, node lifecycle and capacity management](ai-infrastructure-and-llm-systems/04-07-cluster-node-lifecycle/README.md)

## Chapter 5 — Model Serving Platforms

- [ ] [Model-serving architecture: control plane and data plane](ai-infrastructure-and-llm-systems/05-01-serving-control-and-data-plane/README.md)
- [ ] [Serving runtimes: vLLM, SGLang, TensorRT-LLM and Triton](ai-infrastructure-and-llm-systems/05-02-serving-runtimes/README.md)
- [ ] [Model registry, artefact management, versioning and rollout strategies](ai-infrastructure-and-llm-systems/05-03-model-registry-rollouts/README.md)
- [ ] [Request routing, model selection and workload-aware dispatch](ai-infrastructure-and-llm-systems/05-04-request-routing/README.md)
- [ ] [Multi-model serving, GPU sharing and consolidation](ai-infrastructure-and-llm-systems/05-05-multi-model-serving/README.md)
- [ ] [Streaming responses, cancellation and client disconnect handling](ai-infrastructure-and-llm-systems/05-06-streaming-and-cancellation/README.md)
- [ ] [Rate limits, quotas, priority classes and admission policies](ai-infrastructure-and-llm-systems/05-07-rate-limits-and-priorities/README.md)
- [ ] [Model rollout, rollback and compatibility management](ai-infrastructure-and-llm-systems/05-08-rollout-and-rollback/README.md)

## Chapter 6 — AI Infrastructure Reliability & Observability

- [ ] [GPU telemetry: utilisation, memory, power, temperature and health](ai-infrastructure-and-llm-systems/06-01-gpu-telemetry/README.md)
- [ ] [Kernel profiling and compute or memory bottleneck analysis](ai-infrastructure-and-llm-systems/06-02-kernel-profiling/README.md)
- [ ] [Inference tracing from API request to GPU execution](ai-infrastructure-and-llm-systems/06-03-inference-tracing/README.md)
- [ ] [Token-, request-, queue- and model-level metrics](ai-infrastructure-and-llm-systems/06-04-serving-metrics/README.md)
- [ ] [GPU faults, node failures and fault isolation](ai-infrastructure-and-llm-systems/06-05-gpu-faults-isolation/README.md)
- [ ] [Replica health, failover and high-availability serving](ai-infrastructure-and-llm-systems/06-06-replica-health-failover/README.md)
- [ ] [Checkpointing, restart and workload recovery](ai-infrastructure-and-llm-systems/06-07-checkpoint-and-recovery/README.md)
- [ ] [Capacity planning, performance modelling and inference cost attribution](ai-infrastructure-and-llm-systems/06-08-capacity-planning-cost/README.md)
- [ ] [SLOs for latency, availability and throughput](ai-infrastructure-and-llm-systems/06-09-slos/README.md)

## Chapter 7 — AI Platform Security & Multi-Tenancy

- [ ] [Multi-tenant GPU architecture and noisy-neighbour controls](ai-infrastructure-and-llm-systems/07-01-multi-tenant-gpu/README.md)
- [ ] [Tenant quotas, scheduling fairness and resource governance](ai-infrastructure-and-llm-systems/07-02-tenant-quotas-fairness/README.md)
- [ ] [Workload isolation and container/runtime security](ai-infrastructure-and-llm-systems/07-03-workload-isolation/README.md)
- [ ] [Model access control, identity and authorisation](ai-infrastructure-and-llm-systems/07-04-model-access-control/README.md)
- [ ] [Data governance, retention and residency for inference workloads](ai-infrastructure-and-llm-systems/07-05-data-governance/README.md)
- [ ] [Secrets management and secure configuration delivery](ai-infrastructure-and-llm-systems/07-06-secrets-management/README.md)
- [ ] [Network boundaries, private connectivity and egress controls](ai-infrastructure-and-llm-systems/07-07-network-boundaries-egress/README.md)
- [ ] [Audit logging and usage attribution across tenants](ai-infrastructure-and-llm-systems/07-08-audit-and-attribution/README.md)

## Chapter 8 — LLM Training & Adaptation Infrastructure

- [ ] [Distributed training fundamentals and execution lifecycle](ai-infrastructure-and-llm-systems/08-01-distributed-training-fundamentals/README.md)
- [ ] [Data, tensor and pipeline parallelism for training](ai-infrastructure-and-llm-systems/08-02-training-parallelism/README.md)
- [ ] [ZeRO and FSDP: sharding parameters, gradients and optimiser states](ai-infrastructure-and-llm-systems/08-03-zero-and-fsdp/README.md)
- [ ] [Gradient accumulation, activation checkpointing and memory trade-offs](ai-infrastructure-and-llm-systems/08-04-accumulation-and-activation-checkpointing/README.md)
- [ ] [LoRA, QLoRA and parameter-efficient fine-tuning](ai-infrastructure-and-llm-systems/08-05-lora-qlora-peft/README.md)
- [ ] [Training data pipelines and input throughput](ai-infrastructure-and-llm-systems/08-06-training-data-pipelines/README.md)
- [ ] [Checkpoint creation, storage, sharding and restore](ai-infrastructure-and-llm-systems/08-07-training-checkpoints/README.md)
- [ ] [Training performance: MFU, GPU utilisation and scaling efficiency](ai-infrastructure-and-llm-systems/08-08-training-performance-mfu/README.md)
- [ ] [Training cost modelling and cluster utilisation](ai-infrastructure-and-llm-systems/08-09-training-cost-modelling/README.md)

## Implementation & publishing log

| Chapter | Prototype / experiment | Benchmark or evidence | Newsletter / article |
|---|---|---|---|
| GPU Computing & Model Fundamentals | | | |
| Distributed LLM Inference | | | |
| LLM Serving & Inference Optimisation | | | |
| GPU Orchestration & Scheduling | | | |
| Model Serving Platforms | | | |
| Reliability & Observability | | | |
| Security & Multi-Tenancy | | | |
| Training & Adaptation Infrastructure | | | |

## Completion standard

A topic is complete when you can explain its internal mechanics, draw the architecture, implement or reproduce a meaningful example, quantify relevant trade-offs, and describe its failure modes and operational considerations.
