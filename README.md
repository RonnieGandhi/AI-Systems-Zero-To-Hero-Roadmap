<div align="center">

# Engineering the AI Stack

**An open, implementation-first roadmap for building, serving, securing, and operating production AI systems.**

[![Chapters](https://img.shields.io/badge/chapters-18-0f172a?style=flat-square)](#curriculum)
[![Modules](https://img.shields.io/badge/modules-144-0369a1?style=flat-square)](#curriculum)
[![Words](https://img.shields.io/badge/words-~256k-0d9488?style=flat-square)](#at-a-glance)
[![License: CC BY 4.0](https://img.shields.io/badge/license-CC%20BY%204.0-475569?style=flat-square)](LICENSE)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-16a34a?style=flat-square)](CONTRIBUTING.md)

[At a Glance](#at-a-glance) · [Reading Paths](#start-here-suggested-reading-paths) · [Track 1: AI Infra](#track-1--ai-infrastructure--llm-systems) · [Track 2: Applied AI & Agents](#track-2--applied-ai--agent-engineering) · [Module Anatomy](#inside-every-module) · [Contributing](#contributing)

</div>

---

Most AI resources stop at a working demo or a paper summary. Production systems break somewhere else entirely: memory-bandwidth ceilings, KV cache eviction, non-deterministic evaluations, duplicate side effects after timeouts, prompt injection across untrusted context, noisy neighbours on shared GPUs, and runaway unit economics.

**Engineering the AI Stack** is a structured, self-contained curriculum of **144 deep-dive study modules (~256,000 words)** written for practicing engineers. Every module focuses on internal mechanics, concrete worked examples, explicit trade-offs, production failure modes, and something you can build yourself.

> **No external prerequisites to browse.** Every module is plain Markdown rendered directly on GitHub, cross-linked to neighbouring topics, and requires no proprietary platform or paid course.

## At a glance

| Track | Chapters | Modules | ~Words | Built for | Start |
|---|---:|---:|---:|---|---|
| **Track 1 — AI Infrastructure & LLM Systems** | 8 | 66 | ~105k | Platform, infrastructure, and ML systems engineers | [Track Overview](tracks/ai-infrastructure-and-llm-systems/README.md) · [Checklist](tracks/ai-infrastructure-and-llm-systems.md) |
| **Track 2 — Applied AI & Agent Engineering** | 10 | 78 | ~151k | Backend, AI, and application engineers | [Track Overview](tracks/applied-ai-and-agent-engineering/README.md) · [Checklist](tracks/applied-ai-and-agent-engineering.md) |
| **Total** | **18** | **144** | **~256k** | **End-to-end production AI systems** | **~19 hours of reading** |

<sub>Reading-time estimates assume ~220 words per minute and do not include hands-on exercises.</sub>

## How the two tracks fit together

```mermaid
flowchart TB
    subgraph T1["Track 1 · AI Infrastructure & LLM Systems (66 modules)"]
        direction LR
        I1["Ch 1–2<br/>GPUs, Math &<br/>Distributed Inference"] --> I2["Ch 3–5<br/>Serving Engines,<br/>Scheduling & Platforms"]
        I2 --> I3["Ch 6–7<br/>Reliability, SLOs,<br/>Security & Multi-Tenancy"]
        I1 --> I4["Ch 8<br/>Training &<br/>Adaptation Infra"]
    end

    subgraph T2["Track 2 · Applied AI & Agent Engineering (78 modules)"]
        direction LR
        A1["Ch 1–2<br/>Model Contract &<br/>Evaluation"] --> A2["Ch 3–4<br/>Knowledge, RAG &<br/>Safe Tool Execution"]
        A2 --> A3["Ch 5–7<br/>Durable Execution,<br/>Memory & Multi-Agent"]
        A3 --> A4["Ch 8–10<br/>Containment, Ops &<br/>Reference Platforms"]
    end

    I2 -->|"Model APIs, latency,<br/>throughput & cost"| A1
    I3 -->|"Isolation, quotas &<br/>observability"| A4
```

## Start here: suggested reading paths

You do not need to read from `01-01` to `10-08` linearly. Pick the path closest to the system you are building or operating today:

### Backend / application engineer shipping an LLM feature

1. [Invariants that must hold when the model is wrong](tracks/applied-ai-and-agent-engineering/01-01-model-invariants/README.md)
2. [Typed outputs: constrained decoding, validation and bounded repair](tracks/applied-ai-and-agent-engineering/01-04-typed-outputs/README.md)
3. [Prompt, retrieval, tool or fine-tune: deciding where a behaviour should live](tracks/applied-ai-and-agent-engineering/01-07-where-behaviour-lives/README.md)
4. [Task success as checkable outcomes with quality, latency and cost budgets](tracks/applied-ai-and-agent-engineering/02-01-evaluation-design/README.md)
5. [Regression gates for prompt, model, tool and retrieval changes](tracks/applied-ai-and-agent-engineering/02-05-regression-gates/README.md)
6. [Vector and hybrid search](tracks/applied-ai-and-agent-engineering/03-04-vector-and-hybrid-search/README.md) & [Separating retrieval failures from generation failures](tracks/applied-ai-and-agent-engineering/03-10-retrieval-vs-generation-failures/README.md)

### Engineer building reliable, safe production agents

1. [Tool interfaces as API design](tracks/applied-ai-and-agent-engineering/04-01-tool-schema-design/README.md) & [Idempotency and unknown outcomes](tracks/applied-ai-and-agent-engineering/04-03-idempotency-unknown-outcomes/README.md)
2. [The agent loop as a runtime](tracks/applied-ai-and-agent-engineering/05-01-agent-loop-runtime/README.md) & [Checkpoints, replay and resume](tracks/applied-ai-and-agent-engineering/05-04-checkpoints-durable-state/README.md)
3. [Execution state, working memory and durable memory](tracks/applied-ai-and-agent-engineering/06-04-memory-architecture/README.md)
4. [The case for a second agent](tracks/applied-ai-and-agent-engineering/07-01-when-to-use-multi-agent/README.md)
5. [Threat modelling an agent](tracks/applied-ai-and-agent-engineering/08-01-agent-threat-modelling/README.md) & [Prompt injection containment](tracks/applied-ai-and-agent-engineering/08-02-prompt-injection/README.md)
6. [Tracing one run end to end](tracks/applied-ai-and-agent-engineering/09-01-agent-observability/README.md) & [Latency and unit economics per successful task](tracks/applied-ai-and-agent-engineering/09-08-latency-and-cost/README.md)

### ML systems / platform engineer scaling LLM inference

1. [GPU architecture: compute units, Tensor Cores and memory hierarchy](tracks/ai-infrastructure-and-llm-systems/01-01-gpu-architecture/README.md) & [GPU memory accounting](tracks/ai-infrastructure-and-llm-systems/01-06-gpu-memory-accounting/README.md)
2. [Tensor parallelism](tracks/ai-infrastructure-and-llm-systems/02-02-tensor-parallelism/README.md) & [NCCL collectives](tracks/ai-infrastructure-and-llm-systems/02-07-nccl-collectives/README.md)
3. [Prefill and decode](tracks/ai-infrastructure-and-llm-systems/03-02-prefill-and-decode/README.md), [Continuous batching](tracks/ai-infrastructure-and-llm-systems/03-03-continuous-batching/README.md) & [PagedAttention](tracks/ai-infrastructure-and-llm-systems/03-04-paged-attention/README.md)
4. [Throughput and latency: TTFT, ITL and tokens/sec](tracks/ai-infrastructure-and-llm-systems/03-09-ttft-itl-throughput/README.md)
5. [Serving runtimes: vLLM, SGLang, TensorRT-LLM and Triton](tracks/ai-infrastructure-and-llm-systems/05-02-serving-runtimes/README.md)
6. [Capacity planning, performance modelling and inference cost attribution](tracks/ai-infrastructure-and-llm-systems/06-08-capacity-planning-cost/README.md) & [SLOs](tracks/ai-infrastructure-and-llm-systems/06-09-slos/README.md)

### Tech lead / architect designing an AI platform

1. [Model-serving architecture: control plane and data plane](tracks/ai-infrastructure-and-llm-systems/05-01-serving-control-and-data-plane/README.md)
2. [Multi-tenant GPU architecture and noisy-neighbour controls](tracks/ai-infrastructure-and-llm-systems/07-01-multi-tenant-gpu/README.md)
3. [Permission-aware retrieval and tenant isolation](tracks/applied-ai-and-agent-engineering/03-08-permission-aware-retrieval/README.md)
4. [Delegated identity](tracks/applied-ai-and-agent-engineering/08-05-delegated-identity/README.md) & [Policy enforcement at the tool boundary](tracks/applied-ai-and-agent-engineering/08-06-tool-security-policy/README.md)
5. [The agent platform: shared runtime, gateway, registry and supported paths](tracks/applied-ai-and-agent-engineering/10-01-agent-platform/README.md)
6. [Governing many agents](tracks/applied-ai-and-agent-engineering/10-02-agent-fleet-governance/README.md)

---

## Curriculum

### Track 1 — AI Infrastructure & LLM Systems

Infrastructure and systems engineering required to deploy, serve, optimise, secure, and scale models in production.

**Browse all 66 modules:** [Track 1 Overview](tracks/ai-infrastructure-and-llm-systems/README.md) · [Tick-box Checklist](tracks/ai-infrastructure-and-llm-systems.md)

| Ch | Chapter | Modules | Core focus |
|---:|---|---:|---|
| 1 | [GPU Computing & Model Fundamentals](tracks/ai-infrastructure-and-llm-systems/README.md#chapter-1--gpu-computing--model-fundamentals) | 6 | GPU architecture, CUDA, Transformer execution, parameter math, quantisation, VRAM accounting |
| 2 | [Distributed LLM Inference](tracks/ai-infrastructure-and-llm-systems/README.md#chapter-2--distributed-llm-inference) | 9 | Tensor, pipeline, data, and expert parallelism, distributed attention, NCCL, interconnects |
| 3 | [LLM Serving & Inference Optimisation](tracks/ai-infrastructure-and-llm-systems/README.md#chapter-3--llm-serving--inference-optimisation) | 10 | Prefill/decode, continuous batching, PagedAttention, KV cache, prefix caching, speculative decoding, backpressure |
| 4 | [GPU Orchestration & Scheduling](tracks/ai-infrastructure-and-llm-systems/README.md#chapter-4--gpu-orchestration--scheduling) | 7 | Bin-packing, Kubernetes GPU scheduling, MIG/time-slicing, gang scheduling, topology, autoscaling |
| 5 | [Model Serving Platforms](tracks/ai-infrastructure-and-llm-systems/README.md#chapter-5--model-serving-platforms) | 8 | Control/data plane, vLLM/SGLang/TensorRT-LLM/Triton, registries, routing, streaming, rollouts |
| 6 | [AI Infrastructure Reliability & Observability](tracks/ai-infrastructure-and-llm-systems/README.md#chapter-6--ai-infrastructure-reliability--observability) | 9 | GPU telemetry, kernel profiling, tracing, metrics, fault isolation, failover, capacity, SLOs |
| 7 | [AI Platform Security & Multi-Tenancy](tracks/ai-infrastructure-and-llm-systems/README.md#chapter-7--ai-platform-security--multi-tenancy) | 8 | Noisy neighbours, quotas, isolation, access control, residency, secrets, egress, audit |
| 8 | [LLM Training & Adaptation Infrastructure](tracks/ai-infrastructure-and-llm-systems/README.md#chapter-8--llm-training--adaptation-infrastructure) | 9 | Distributed training, ZeRO/FSDP, activation checkpointing, LoRA/QLoRA, data pipelines, MFU, cost |

### Track 2 — Applied AI & Agent Engineering

Engineering useful, reliable, secure, and scalable LLM-powered applications, agents, and agentic platforms.

**Browse all 78 modules:** [Track 2 Overview](tracks/applied-ai-and-agent-engineering/README.md) · [Tick-box Checklist](tracks/applied-ai-and-agent-engineering.md)

| Ch | Chapter | Modules | Core focus |
|---:|---|---:|---|
| 1 | [The Model Contract](tracks/applied-ai-and-agent-engineering/README.md#chapter-1--the-model-contract) | 7 | Invariants, token/output budgets, specifications, typed outputs, versioned release units, model selection |
| 2 | [Measurement Before Change](tracks/applied-ai-and-agent-engineering/README.md#chapter-2--measurement-before-change) | 5 | Eval design, datasets, code/model/human graders, non-determinism statistics, regression gates |
| 3 | [Knowledge Infrastructure](tracks/applied-ai-and-agent-engineering/README.md#chapter-3--knowledge-infrastructure) | 10 | Ingestion, chunking, embeddings, hybrid search, query routing, reranking, ACLs, freshness, failure attribution |
| 4 | [Actions and Side Effects](tracks/applied-ai-and-agent-engineering/README.md#chapter-4--actions-and-side-effects) | 7 | Tool APIs, execution pipelines, idempotency, compensation, large catalogues, protocols, approvals |
| 5 | [Durable Agent Execution](tracks/applied-ai-and-agent-engineering/README.md#chapter-5--durable-agent-execution) | 10 | Runtime ownership, control flow, state machines, checkpoints/replay, cancellation, harnesses, verification |
| 6 | [Context, State and Memory](tracks/applied-ai-and-agent-engineering/README.md#chapter-6--context-state-and-memory) | 6 | Context assembly, compaction, long-horizon continuity, separate memory stores, write & read paths |
| 7 | [Concurrency and Delegation](tracks/applied-ai-and-agent-engineering/README.md#chapter-7--concurrency-and-delegation) | 7 | Single vs multi-agent, topologies, task graphs, fan-out budgets, contracts, consistency, deadlocks |
| 8 | [Containment and Authority](tracks/applied-ai-and-agent-engineering/README.md#chapter-8--containment-and-authority) | 8 | Threat modelling, prompt injection, sandboxing, resource scoping, delegated identity, policy, red-teaming |
| 9 | [Operating in Production](tracks/applied-ai-and-agent-engineering/README.md#chapter-9--operating-in-production) | 10 | Tracing, runbooks, reliability targets, retries/circuit breakers, routing, caching, unit economics, releases |
| 10 | [Platforms and Reference Architectures](tracks/applied-ai-and-agent-engineering/README.md#chapter-10--platforms-and-reference-architectures) | 8 | Agent platforms, fleet governance, research, codebase-change, code review, incident, automation & computer-use agents |

---

## Inside every module

All 144 modules follow the same predictable engineering template so you can jump straight to the section you need:

| Section | What you get |
|---|---|
| **Mental model** | The core abstraction and invariants worth remembering |
| **How it works** | Internal mechanics, architecture, formulas, and diagrams |
| **Worked example** | Concrete calculation or end-to-end walkthrough *(142 / 144 modules)* |
| **Trade-offs** | What you gain, what you pay, and when not to use it |
| **Failure modes and debugging** | Symptoms, root causes, and diagnostic steps |
| **Build it yourself** | Practical prototype or experiment to turn theory into intuition |
| **Check your understanding** | Short questions with concise answers |
| **Related topics** | Cross-links to neighbouring modules across the track |
| **Further reading** | Primary papers, vendor docs, and specifications *(140 / 144 modules)* |

> **A note on `[SIMULATED]` figures**
>
> Numbers marked **`[SIMULATED]`** are back-of-the-envelope calculations from explicitly stated assumptions — **not** measured benchmarks on specific hardware or workloads. Separating derived math from empirical measurement keeps the notes honest. Reproducible benchmarks that replace `[SIMULATED]` figures are among the most valuable pull requests you can send.

## How to use this roadmap

- **Self-study:** Fork the repo and tick modules off in [`tracks/ai-infrastructure-and-llm-systems.md`](tracks/ai-infrastructure-and-llm-systems.md) or [`tracks/applied-ai-and-agent-engineering.md`](tracks/applied-ai-and-agent-engineering.md).
- **Engineering reading groups:** Pick one chapter per sprint, assign a module per meeting, and discuss the *Trade-offs*, *Failure modes*, and *Build it yourself* sections against your own stack.
- **Design reviews & interviews:** Use the *Mental model* and *Failure modes* sections as checklists when reviewing serving architectures, RAG pipelines, or agentic workflows.
- **Offline reading:** Clone locally and open in any Markdown viewer or editor:

```bash
git clone https://github.com/RonnieGandhi/AI-Systems-Zero-To-Hero-Roadmap.git
```

## Contributing

Contributions are welcome — especially:

- Reproducible measurements replacing `[SIMULATED]` calculations (with hardware, versions, and methodology)
- Technical corrections, sharper failure modes, and updated framework/runtime details
- Diagrams and broken-link fixes

Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. To validate all internal links and heading anchors locally:

```bash
python3 .github/scripts/check_links.py
```

## License & citation

Written content in this repository is licensed under the **[Creative Commons Attribution 4.0 International License (CC BY 4.0)](LICENSE)**. You are free to share and adapt the material for any purpose, including teaching and internal training, with appropriate attribution.

```bibtex
@misc{gandhi_engineering_ai_stack,
  author       = {Ronnie R Gandhi},
  title        = {Engineering the AI Stack: An Implementation-First Roadmap for Production AI Systems},
  howpublished = {\url{https://github.com/RonnieGandhi/AI-Systems-Zero-To-Hero-Roadmap}},
  license      = {CC-BY-4.0}
}
```
