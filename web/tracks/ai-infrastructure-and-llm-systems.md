# Track 1 — AI Infrastructure & LLM Systems

**Focus:** Infrastructure and systems engineering required to deploy, serve, optimise, secure and scale models in production.

**Audience:** Platform, infrastructure and ML systems engineers.

**Depth standard:** Cover internal mechanics, architecture, implementation, distributed trade-offs, capacity, cost, failure modes and operations.

## Chapter 1 — GPU Computing & Model Fundamentals

- [ ] [GPU architecture](ai-infrastructure-and-llm-systems/01-01-gpu-architecture/README.md)
- [ ] [CUDA programming](ai-infrastructure-and-llm-systems/01-02-cuda-programming/README.md)
- [ ] [Transformer execution](ai-infrastructure-and-llm-systems/01-03-transformer-execution/README.md)
- [ ] [Model size and memory](ai-infrastructure-and-llm-systems/01-04-model-size-and-memory/README.md)
- [ ] [Quantisation](ai-infrastructure-and-llm-systems/01-05-numerical-formats-quantisation/README.md)
- [ ] [GPU memory accounting](ai-infrastructure-and-llm-systems/01-06-gpu-memory-accounting/README.md)

## Chapter 2 — Distributed LLM Inference

- [ ] [Single vs multi-GPU](ai-infrastructure-and-llm-systems/02-01-single-vs-multi-gpu-inference/README.md)
- [ ] [Tensor parallelism](ai-infrastructure-and-llm-systems/02-02-tensor-parallelism/README.md)
- [ ] [Pipeline parallelism](ai-infrastructure-and-llm-systems/02-03-pipeline-parallelism/README.md)
- [ ] [Data parallelism](ai-infrastructure-and-llm-systems/02-04-data-parallelism-replicas/README.md)
- [ ] [Expert parallelism (MoE)](ai-infrastructure-and-llm-systems/02-05-expert-parallelism-moe/README.md)
- [ ] [Distributed attention](ai-infrastructure-and-llm-systems/02-06-distributed-attention-communication/README.md)
- [ ] [NCCL collectives](ai-infrastructure-and-llm-systems/02-07-nccl-collectives/README.md)
- [ ] [GPU interconnects](ai-infrastructure-and-llm-systems/02-08-gpu-interconnects/README.md)
- [ ] [Distributed model loading](ai-infrastructure-and-llm-systems/02-09-distributed-model-loading/README.md)

## Chapter 3 — LLM Serving & Inference Optimisation

- [ ] [Inference engine anatomy](ai-infrastructure-and-llm-systems/03-01-inference-engine-anatomy/README.md)
- [ ] [Prefill and decode](ai-infrastructure-and-llm-systems/03-02-prefill-and-decode/README.md)
- [ ] [Continuous batching](ai-infrastructure-and-llm-systems/03-03-continuous-batching/README.md)
- [ ] [PagedAttention](ai-infrastructure-and-llm-systems/03-04-paged-attention/README.md)
- [ ] [KV cache management](ai-infrastructure-and-llm-systems/03-05-kv-cache-lifecycle/README.md)
- [ ] [Prefix caching](ai-infrastructure-and-llm-systems/03-06-prefix-caching/README.md)
- [ ] [Speculative decoding](ai-infrastructure-and-llm-systems/03-07-speculative-decoding/README.md)
- [ ] [Disaggregated serving](ai-infrastructure-and-llm-systems/03-08-disaggregated-prefill-decode/README.md)
- [ ] [Latency and throughput](ai-infrastructure-and-llm-systems/03-09-ttft-itl-throughput/README.md)
- [ ] [Admission control](ai-infrastructure-and-llm-systems/03-10-admission-control-backpressure/README.md)

## Chapter 4 — GPU Orchestration & Scheduling

- [ ] [GPU allocation](ai-infrastructure-and-llm-systems/04-01-gpu-allocation-bin-packing/README.md)
- [ ] [GPUs on Kubernetes](ai-infrastructure-and-llm-systems/04-02-kubernetes-gpu-scheduling/README.md)
- [ ] [MIG and time-slicing](ai-infrastructure-and-llm-systems/04-03-mig-and-time-slicing/README.md)
- [ ] [Gang scheduling](ai-infrastructure-and-llm-systems/04-04-gang-scheduling/README.md)
- [ ] [Topology-aware placement](ai-infrastructure-and-llm-systems/04-05-topology-aware-placement/README.md)
- [ ] [GPU autoscaling](ai-infrastructure-and-llm-systems/04-06-gpu-autoscaling/README.md)
- [ ] [Cluster management](ai-infrastructure-and-llm-systems/04-07-cluster-node-lifecycle/README.md)

## Chapter 5 — Model Serving Platforms

- [ ] [Serving architecture](ai-infrastructure-and-llm-systems/05-01-serving-control-and-data-plane/README.md)
- [ ] [Serving runtimes](ai-infrastructure-and-llm-systems/05-02-serving-runtimes/README.md)
- [ ] [Model registry](ai-infrastructure-and-llm-systems/05-03-model-registry-rollouts/README.md)
- [ ] [Request routing](ai-infrastructure-and-llm-systems/05-04-request-routing/README.md)
- [ ] [Multi-model serving](ai-infrastructure-and-llm-systems/05-05-multi-model-serving/README.md)
- [ ] [Response streaming](ai-infrastructure-and-llm-systems/05-06-streaming-and-cancellation/README.md)
- [ ] [Rate limits and quotas](ai-infrastructure-and-llm-systems/05-07-rate-limits-and-priorities/README.md)
- [ ] [Rollout and rollback](ai-infrastructure-and-llm-systems/05-08-rollout-and-rollback/README.md)

## Chapter 6 — AI Infrastructure Reliability & Observability

- [ ] [GPU telemetry](ai-infrastructure-and-llm-systems/06-01-gpu-telemetry/README.md)
- [ ] [Kernel profiling](ai-infrastructure-and-llm-systems/06-02-kernel-profiling/README.md)
- [ ] [Inference tracing](ai-infrastructure-and-llm-systems/06-03-inference-tracing/README.md)
- [ ] [Serving metrics](ai-infrastructure-and-llm-systems/06-04-serving-metrics/README.md)
- [ ] [GPU fault isolation](ai-infrastructure-and-llm-systems/06-05-gpu-faults-isolation/README.md)
- [ ] [Replica failover](ai-infrastructure-and-llm-systems/06-06-replica-health-failover/README.md)
- [ ] [Checkpoint recovery](ai-infrastructure-and-llm-systems/06-07-checkpoint-and-recovery/README.md)
- [ ] [Capacity and cost planning](ai-infrastructure-and-llm-systems/06-08-capacity-planning-cost/README.md)
- [ ] [Inference SLOs](ai-infrastructure-and-llm-systems/06-09-slos/README.md)

## Chapter 7 — AI Platform Security & Multi-Tenancy

- [ ] [Multi-tenant GPUs](ai-infrastructure-and-llm-systems/07-01-multi-tenant-gpu/README.md)
- [ ] [Tenant quotas and fairness](ai-infrastructure-and-llm-systems/07-02-tenant-quotas-fairness/README.md)
- [ ] [Workload isolation](ai-infrastructure-and-llm-systems/07-03-workload-isolation/README.md)
- [ ] [Model access control](ai-infrastructure-and-llm-systems/07-04-model-access-control/README.md)
- [ ] [Data governance](ai-infrastructure-and-llm-systems/07-05-data-governance/README.md)
- [ ] [Secrets management](ai-infrastructure-and-llm-systems/07-06-secrets-management/README.md)
- [ ] [Network boundaries](ai-infrastructure-and-llm-systems/07-07-network-boundaries-egress/README.md)
- [ ] [Audit logging](ai-infrastructure-and-llm-systems/07-08-audit-and-attribution/README.md)

## Chapter 8 — LLM Training & Adaptation Infrastructure

- [ ] [Distributed training](ai-infrastructure-and-llm-systems/08-01-distributed-training-fundamentals/README.md)
- [ ] [Training parallelism](ai-infrastructure-and-llm-systems/08-02-training-parallelism/README.md)
- [ ] [ZeRO and FSDP](ai-infrastructure-and-llm-systems/08-03-zero-and-fsdp/README.md)
- [ ] [Training memory savings](ai-infrastructure-and-llm-systems/08-04-accumulation-and-activation-checkpointing/README.md)
- [ ] [LoRA and QLoRA](ai-infrastructure-and-llm-systems/08-05-lora-qlora-peft/README.md)
- [ ] [Training data pipelines](ai-infrastructure-and-llm-systems/08-06-training-data-pipelines/README.md)
- [ ] [Training checkpoints](ai-infrastructure-and-llm-systems/08-07-training-checkpoints/README.md)
- [ ] [Training efficiency](ai-infrastructure-and-llm-systems/08-08-training-performance-mfu/README.md)
- [ ] [Training cost](ai-infrastructure-and-llm-systems/08-09-training-cost-modelling/README.md)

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
