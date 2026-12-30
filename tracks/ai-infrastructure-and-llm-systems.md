# Track 1 — AI Infrastructure & LLM Systems

**Focus:** Infrastructure and systems engineering required to deploy, serve, optimise, secure and scale models in production.

**Audience:** Platform, infrastructure and ML systems engineers.

**Depth standard:** Cover internal mechanics, architecture, implementation, distributed trade-offs, capacity, cost, failure modes and operations.

## Chapter 1 — GPU Computing & Model Fundamentals

- [ ] GPU architecture: compute units, Tensor Cores and memory hierarchy
- [ ] GPU programming: CUDA, kernels and host-device transfers
- [ ] Transformer execution: attention, feed-forward layers and model flow
- [ ] Model dimensions, parameter counts and memory requirements
- [ ] Numerical formats and quantisation: FP32, BF16, FP16, FP8, INT8 and INT4
- [ ] GPU memory accounting: weights, activations, temporary buffers and KV cache

## Chapter 2 — Distributed LLM Inference

- [ ] Single-GPU and multi-GPU inference architectures
- [ ] Tensor parallelism: sharding weights and coordinating layer execution
- [ ] Pipeline parallelism: layer partitioning and microbatch scheduling
- [ ] Data parallelism and replica-based inference
- [ ] Expert parallelism and mixture-of-experts routing
- [ ] Distributed attention and communication overheads
- [ ] NCCL collectives: AllReduce, AllGather, ReduceScatter and All-to-All
- [ ] GPU interconnects: PCIe, NVLink, InfiniBand and RDMA
- [ ] Distributed model loading, placement and checkpoint handling

## Chapter 3 — LLM Serving & Inference Optimisation

- [ ] Anatomy of an inference engine and request execution lifecycle
- [ ] Prefill and decode: compute, memory and latency characteristics
- [ ] Dynamic and continuous batching
- [ ] PagedAttention and block-based KV cache allocation
- [ ] KV cache lifecycle, eviction, offloading and capacity planning
- [ ] Prefix caching and shared-context reuse
- [ ] Speculative decoding and draft-model execution
- [ ] Disaggregated prefill and decode architectures
- [ ] Throughput and latency: TTFT, inter-token latency and tokens/sec
- [ ] Admission control, queueing and backpressure

## Chapter 4 — GPU Orchestration & Scheduling

- [ ] GPU allocation, placement and bin-packing strategies
- [ ] Kubernetes GPU scheduling, device plugins and resource discovery
- [ ] GPU partitioning and sharing: MIG, time-slicing and trade-offs
- [ ] Gang scheduling and coordinated multi-GPU placement
- [ ] Multi-node workload placement and topology awareness
- [ ] GPU autoscaling, warm pools and scale-to-zero trade-offs
- [ ] Cluster provisioning, node lifecycle and capacity management

## Chapter 5 — Model Serving Platforms

- [ ] Model-serving architecture: control plane and data plane
- [ ] Serving runtimes: vLLM, SGLang, TensorRT-LLM and Triton
- [ ] Model registry, artefact management, versioning and rollout strategies
- [ ] Request routing, model selection and workload-aware dispatch
- [ ] Multi-model serving, GPU sharing and consolidation
- [ ] Streaming responses, cancellation and client disconnect handling
- [ ] Rate limits, quotas, priority classes and admission policies
- [ ] Model rollout, rollback and compatibility management

## Chapter 6 — AI Infrastructure Reliability & Observability

- [ ] GPU telemetry: utilisation, memory, power, temperature and health
- [ ] Kernel profiling and compute or memory bottleneck analysis
- [ ] Inference tracing from API request to GPU execution
- [ ] Token-, request-, queue- and model-level metrics
- [ ] GPU faults, node failures and fault isolation
- [ ] Replica health, failover and high-availability serving
- [ ] Checkpointing, restart and workload recovery
- [ ] Capacity planning, performance modelling and inference cost attribution
- [ ] SLOs for latency, availability and throughput

## Chapter 7 — AI Platform Security & Multi-Tenancy

- [ ] Multi-tenant GPU architecture and noisy-neighbour controls
- [ ] Tenant quotas, scheduling fairness and resource governance
- [ ] Workload isolation and container/runtime security
- [ ] Model access control, identity and authorisation
- [ ] Data governance, retention and residency for inference workloads
- [ ] Secrets management and secure configuration delivery
- [ ] Network boundaries, private connectivity and egress controls
- [ ] Audit logging and usage attribution across tenants

## Chapter 8 — LLM Training & Adaptation Infrastructure

- [ ] Distributed training fundamentals and execution lifecycle
- [ ] Data, tensor and pipeline parallelism for training
- [ ] ZeRO and FSDP: sharding parameters, gradients and optimiser states
- [ ] Gradient accumulation, activation checkpointing and memory trade-offs
- [ ] LoRA, QLoRA and parameter-efficient fine-tuning
- [ ] Training data pipelines and input throughput
- [ ] Checkpoint creation, storage, sharding and restore
- [ ] Training performance: MFU, GPU utilisation and scaling efficiency
- [ ] Training cost modelling and cluster utilisation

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
