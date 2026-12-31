# Track 2 — Applied AI & Agent Engineering

[← Back to Engineering the AI Stack](../../README.md) · [Study Checklist](../applied-ai-and-agent-engineering.md) · [Other Track: AI Infrastructure & LLM Systems](../ai-infrastructure-and-llm-systems/README.md)

**10 chapters · 78 modules · 151,324 words (~11 hours reading)**

**Focus:** Engineering useful, reliable, secure, and scalable LLM-powered applications, agents, and agentic platforms.

**Audience:** Backend, AI, and application engineers building AI-powered products and enterprise workflows.

**Depth standard:** Model behaviour, evaluation, retrieval, tool use, durable execution, context and memory, multi-agent coordination, security, production reliability, cost, and platform architecture.

> **Note on figures:** Numbers marked `[SIMULATED]` inside modules are calculations from stated assumptions, not hardware or workload measurements.

## Chapter progression

```mermaid
flowchart LR
    C1["Ch 1: The Model<br/>Contract"] --> C2["Ch 2: Measurement<br/>Before Change"]
    C2 --> C3["Ch 3: Knowledge<br/>Infrastructure"]
    C2 --> C4["Ch 4: Actions &<br/>Side Effects"]
    C3 --> C5["Ch 5: Durable Agent<br/>Execution"]
    C4 --> C5
    C5 --> C6["Ch 6: Context, State<br/>& Memory"]
    C6 --> C7["Ch 7: Concurrency<br/>& Delegation"]
    C4 --> C8["Ch 8: Containment<br/>& Authority"]
    C5 --> C8
    C7 --> C9["Ch 9: Operating in<br/>Production"]
    C8 --> C9
    C9 --> C10["Ch 10: Platforms &<br/>Reference Arch"]
```

## Chapters at a glance

| Ch | Chapter | Modules | ~Words | Focus |
|---:|---|---:|---:|---|
| 1 | [The Model Contract](#chapter-1--the-model-contract) | 7 | 13,685 | Building reliable software around a probabilistic, stateless component: invariants, token/output budgets, instructions as specs, typed outputs, versioned release units, model selection, and where behaviour belongs. |
| 2 | [Measurement Before Change](#chapter-2--measurement-before-change) | 5 | 9,311 | Measuring before changing anything: checkable task outcomes, representative eval sets, code/model/human graders, statistical decisions under non-determinism, and CI regression gates. |
| 3 | [Knowledge Infrastructure](#chapter-3--knowledge-infrastructure) | 10 | 17,825 | Turning messy, permissioned corpora into grounded context: multimodal ingestion, chunking, embeddings, hybrid search, query understanding, iterative retrieval, reranking, ACL enforcement, freshness, and failure attribution. |
| 4 | [Actions and Side Effects](#chapter-4--actions-and-side-effects) | 7 | 14,102 | Connecting models to real systems safely: tool API design, execution pipelines, idempotency and unknown outcomes, previews and compensation, large tool catalogues, interoperability protocols, and human approval protocols. |
| 5 | [Durable Agent Execution](#chapter-5--durable-agent-execution) | 10 | 19,551 | Building loops that survive restarts and stay controllable: runtime ownership, control-flow choices, guarded state machines, checkpoints/replay, cancellation, termination budgets, execution harnesses, and verification loops. |
| 6 | [Context, State and Memory](#chapter-6--context-state-and-memory) | 6 | 12,228 | Managing what the model sees across steps and sessions: per-step context assembly, compaction, long-horizon continuity, separate state/memory stores, memory write paths, and budgeted read paths. |
| 7 | [Concurrency and Delegation](#chapter-7--concurrency-and-delegation) | 7 | 13,703 | When and how to add more agents: cost vs benefit, delegation topologies, task graphs, concurrent fan-out and shared budgets, inter-agent contracts, shared-state consistency, and coordination failures. |
| 8 | [Containment and Authority](#chapter-8--containment-and-authority) | 8 | 16,331 | Treating agents as untrusted actors with real authority: threat modelling, prompt injection containment, sandboxing, resource/credential scoping, delegated identity, tool policy enforcement, supply chain, and red-teaming. |
| 9 | [Operating in Production](#chapter-9--operating-in-production) | 10 | 18,134 | Running agents reliably and economically: end-to-end tracing, failure taxonomies and runbooks, reliability targets, retries/circuit breakers, rate limits and fallbacks, model routing, caching, unit economics, progressive releases, and bounded self-adaptation. |
| 10 | [Platforms and Reference Architectures](#chapter-10--platforms-and-reference-architectures) | 8 | 16,454 | Putting it all together: shared agent platforms, fleet governance, and reference architectures for research assistants, codebase-change agents, code review, incident remediation, natural-language automations, and computer-use agents. |

## Chapter 1 — The Model Contract

Building reliable software around a probabilistic, stateless component: invariants, token/output budgets, instructions as specs, typed outputs, versioned release units, model selection, and where behaviour belongs.

| # | Module | ~Read |
|---:|---|---:|
| 1.1 | [Invariants that must hold when the model is wrong](01-01-model-invariants/README.md) | 8 min |
| 1.2 | [Tokenisation, context limits and output budgets as interface constraints](01-02-tokens-and-output-budgets/README.md) | 9 min |
| 1.3 | [Instructions as specifications: examples, reasoning effort and ambiguity removal](01-03-instructions-as-specifications/README.md) | 10 min |
| 1.4 | [Typed outputs: constrained decoding, validation and bounded repair](01-04-typed-outputs/README.md) | 9 min |
| 1.5 | [Prompts, parameters and schemas as one versioned release unit](01-05-prompt-release-units/README.md) | 10 min |
| 1.6 | [Choosing a model per task: small models, reasoning models and capability floors](01-06-model-selection-per-task/README.md) | 7 min |
| 1.7 | [Prompt, retrieval, tool or fine-tune: deciding where a behaviour should live](01-07-where-behaviour-lives/README.md) | 9 min |

## Chapter 2 — Measurement Before Change

Measuring before changing anything: checkable task outcomes, representative eval sets, code/model/human graders, statistical decisions under non-determinism, and CI regression gates.

| # | Module | ~Read |
|---:|---|---:|
| 2.1 | [Task success as checkable outcomes with quality, latency and cost budgets](02-01-evaluation-design/README.md) | 8 min |
| 2.2 | [Evaluation sets built from requirements, failures, exploration and production traffic](02-02-evaluation-datasets/README.md) | 9 min |
| 2.3 | [Code, model and human graders, and calibrating a judge against people](02-03-evaluation-methods/README.md) | 7 min |
| 2.4 | [Deciding under non-determinism: repeats, confidence intervals and sample size](02-04-deciding-under-non-determinism/README.md) | 11 min |
| 2.5 | [Regression gates for prompt, model, tool and retrieval changes](02-05-regression-gates/README.md) | 7 min |

## Chapter 3 — Knowledge Infrastructure

Turning messy, permissioned corpora into grounded context: multimodal ingestion, chunking, embeddings, hybrid search, query understanding, iterative retrieval, reranking, ACL enforcement, freshness, and failure attribution.

| # | Module | ~Read |
|---:|---|---:|
| 3.1 | [Ingestion of layouts, tables, scans and other multimodal documents](03-01-document-ingestion/README.md) | 10 min |
| 3.2 | [Chunking and document structure: units of retrieval and units of citation](03-02-chunking-and-structure/README.md) | 9 min |
| 3.3 | [Embedding models, similarity geometry and re-embedding migrations](03-03-embeddings-and-similarity/README.md) | 7 min |
| 3.4 | [Vector and hybrid search: approximate indexes, filtered queries and score fusion](03-04-vector-and-hybrid-search/README.md) | 7 min |
| 3.5 | [Query understanding: rewriting, decomposition and source routing](03-05-query-rewriting-routing/README.md) | 7 min |
| 3.6 | [Iterative retrieval: letting a model search, judge the evidence and stop](03-06-iterative-retrieval/README.md) | 9 min |
| 3.7 | [Two-stage ranking with bi-encoders and cross-encoders](03-07-reranking/README.md) | 7 min |
| 3.8 | [Permission-aware retrieval and tenant isolation](03-08-permission-aware-retrieval/README.md) | 10 min |
| 3.9 | [Freshness, deletion propagation and partitioning at corpus scale](03-09-freshness-and-partitioning/README.md) | 10 min |
| 3.10 | [Separating retrieval failures from generation failures: recall, groundedness and citations](03-10-retrieval-vs-generation-failures/README.md) | 7 min |

## Chapter 4 — Actions and Side Effects

Connecting models to real systems safely: tool API design, execution pipelines, idempotency and unknown outcomes, previews and compensation, large tool catalogues, interoperability protocols, and human approval protocols.

| # | Module | ~Read |
|---:|---|---:|
| 4.1 | [Tool interfaces as API design: names, schemas, errors and result shaping](04-01-tool-schema-design/README.md) | 10 min |
| 4.2 | [The tool execution pipeline: validation, deadlines and result envelopes](04-02-tool-execution-pipeline/README.md) | 9 min |
| 4.3 | [Idempotency and unknown outcomes: retrying an action without repeating its effect](04-03-idempotency-unknown-outcomes/README.md) | 9 min |
| 4.4 | [Previews, compensating actions and partial failure across multi-step changes](04-04-previews-and-compensation/README.md) | 9 min |
| 4.5 | [Large tool catalogues: discovery, on-demand loading and code as the calling interface](04-05-large-tool-catalogues/README.md) | 9 min |
| 4.6 | [Tool and agent interoperability protocols: capability negotiation, versioning and trust](04-06-interoperability-protocols/README.md) | 9 min |
| 4.7 | [Approval as a protocol: exact requests, expiry, escalation and reviewer load](04-07-approval-protocol/README.md) | 9 min |

## Chapter 5 — Durable Agent Execution

Building loops that survive restarts and stay controllable: runtime ownership, control-flow choices, guarded state machines, checkpoints/replay, cancellation, termination budgets, execution harnesses, and verification loops.

| # | Module | ~Read |
|---:|---|---:|
| 5.1 | [The agent loop as a runtime: who owns each decision between model, tools, state and policy](05-01-agent-loop-runtime/README.md) | 10 min |
| 5.2 | [Reactive loops, explicit plans and fixed graphs: choosing the control flow](05-02-control-flow-choices/README.md) | 7 min |
| 5.3 | [Execution state machines with guarded transitions](05-03-agent-state-machines/README.md) | 9 min |
| 5.4 | [Checkpoints, replay and resume across process restarts](05-04-checkpoints-durable-state/README.md) | 10 min |
| 5.5 | [Cancellation, interruption and steering a run in progress](05-05-cancellation-and-steering/README.md) | 10 min |
| 5.6 | [Termination: budgets, loop detection and verified completion](05-06-stopping-and-budgets/README.md) | 7 min |
| 5.7 | [Harness design: the policy and verification layer around the loop](05-07-harness-architecture/README.md) | 8 min |
| 5.8 | [Background and event-driven runs: triggers, leases and wake-ups](05-08-background-and-event-driven-runs/README.md) | 10 min |
| 5.9 | [Trajectory evaluation: grading choices, side effects and recovery, not only answers](05-09-trajectory-evaluation/README.md) | 9 min |
| 5.10 | [Simulated environments and fake tools for repeatable agent tests](05-10-simulated-environments/README.md) | 9 min |

## Chapter 6 — Context, State and Memory

Managing what the model sees across steps and sessions: per-step context assembly, compaction, long-horizon continuity, separate state/memory stores, memory write paths, and budgeted read paths.

| # | Module | ~Read |
|---:|---|---:|
| 6.1 | [Context assembly: priority, ordering, provenance and cache-friendly layout](06-01-context-assembly/README.md) | 11 min |
| 6.2 | [Compaction and summarisation without losing decisions or constraints](06-02-context-compaction/README.md) | 10 min |
| 6.3 | [Long-horizon continuity: progress records, handoffs and fresh-context restarts](06-03-long-horizon-continuity/README.md) | 9 min |
| 6.4 | [Execution state, working memory and durable memory as separate stores](06-04-memory-architecture/README.md) | 6 min |
| 6.5 | [The memory write path: extraction, consolidation, conflict and deletion](06-05-memory-write-path/README.md) | 10 min |
| 6.6 | [The memory read path: retrieval policy and relevance under a budget](06-06-memory-read-path/README.md) | 10 min |

## Chapter 7 — Concurrency and Delegation

When and how to add more agents: cost vs benefit, delegation topologies, task graphs, concurrent fan-out and shared budgets, inter-agent contracts, shared-state consistency, and coordination failures.

| # | Module | ~Read |
|---:|---|---:|
| 7.1 | [The case for a second agent: isolation and parallelism against coordination cost](07-01-when-to-use-multi-agent/README.md) | 7 min |
| 7.2 | [Delegation topologies: orchestrators, specialists, handoffs and subagents](07-02-delegation-topologies/README.md) | 10 min |
| 7.3 | [Task graphs: decomposition, dependencies, scheduling and aggregation](07-03-task-decomposition/README.md) | 7 min |
| 7.4 | [Concurrent branches: fan-out limits, backpressure and shared budgets](07-04-concurrent-branches/README.md) | 11 min |
| 7.5 | [Contracts between agents: messages, artefacts and verifiable handoffs](07-05-agent-contracts/README.md) | 9 min |
| 7.6 | [Shared-state consistency: versions, leases, fencing and merge conflicts](07-06-shared-state-consistency/README.md) | 10 min |
| 7.7 | [Deadlock, livelock and failure propagation, with recovery](07-07-coordination-failures/README.md) | 9 min |

## Chapter 8 — Containment and Authority

Treating agents as untrusted actors with real authority: threat modelling, prompt injection containment, sandboxing, resource/credential scoping, delegated identity, tool policy enforcement, supply chain, and red-teaming.

| # | Module | ~Read |
|---:|---|---:|
| 8.1 | [Threat modelling an agent: data, instructions, authority and egress](08-01-agent-threat-modelling/README.md) | 10 min |
| 8.2 | [Prompt injection: attack paths and the architectures that contain them](08-02-prompt-injection/README.md) | 8 min |
| 8.3 | [Sandboxed execution: process, container and microVM isolation](08-03-sandboxed-execution/README.md) | 9 min |
| 8.4 | [Filesystem, network and credential scoping with resource quotas](08-04-resource-scoping-quotas/README.md) | 8 min |
| 8.5 | [Delegated identity: acting for a user without borrowing all their power](08-05-delegated-identity/README.md) | 10 min |
| 8.6 | [Policy enforcement at the tool boundary and decision audit trails](08-06-tool-security-policy/README.md) | 11 min |
| 8.7 | [Tool and model supply chain: untrusted servers, descriptions and updates](08-07-agent-supply-chain/README.md) | 10 min |
| 8.8 | [Red-teaming agents and keeping every successful attack as a regression test](08-08-red-teaming-agents/README.md) | 9 min |

## Chapter 9 — Operating in Production

Running agents reliably and economically: end-to-end tracing, failure taxonomies and runbooks, reliability targets, retries/circuit breakers, rate limits and fallbacks, model routing, caching, unit economics, progressive releases, and bounded self-adaptation.

| # | Module | ~Read |
|---:|---|---:|
| 9.1 | [Tracing one run end to end across model calls, tools and agents](09-01-agent-observability/README.md) | 9 min |
| 9.2 | [A failure taxonomy for agent systems and the runbooks attached to it](09-02-failure-taxonomy-runbooks/README.md) | 10 min |
| 9.3 | [Reliability targets: completion, consistency and recovery rate](09-03-agent-reliability-targets/README.md) | 9 min |
| 9.4 | [Deadlines, retry budgets, circuit breakers and degraded modes](09-04-deadlines-retries-degraded-modes/README.md) | 10 min |
| 9.5 | [Admission control, rate limits and provider fallback](09-05-rate-limiting-fallbacks/README.md) | 7 min |
| 9.6 | [Model routing and cascades with quality guards](09-06-model-routing/README.md) | 7 min |
| 9.7 | [Response, semantic and retrieval caches: correctness and invalidation](09-07-result-caching/README.md) | 10 min |
| 9.8 | [Latency and unit economics measured per successful task](09-08-latency-and-cost/README.md) | 7 min |
| 9.9 | [Shipping changes: shadow runs, canaries, online evaluation and model migrations](09-09-release-and-continuous-eval/README.md) | 7 min |
| 9.10 | [Feedback loops and bounded self-adaptation](09-10-self-adapting-agents/README.md) | 7 min |

## Chapter 10 — Platforms and Reference Architectures

Putting it all together: shared agent platforms, fleet governance, and reference architectures for research assistants, codebase-change agents, code review, incident remediation, natural-language automations, and computer-use agents.

| # | Module | ~Read |
|---:|---|---:|
| 10.1 | [The agent platform: shared runtime, gateway, registry and supported paths](10-01-agent-platform/README.md) | 10 min |
| 10.2 | [Governing many agents: inventory, ownership, data handling and retirement](10-02-agent-fleet-governance/README.md) | 10 min |
| 10.3 | [Grounded answers over permissioned knowledge: research and synthesis assistants](10-03-knowledge-research-assistants/README.md) | 10 min |
| 10.4 | [Changing large codebases: from repository search to a verified patch](10-04-codebase-change-agents/README.md) | 11 min |
| 10.5 | [Where false positives cost trust: automated change review](10-05-code-review-agents/README.md) | 7 min |
| 10.6 | [Where mistakes hit production: incident investigation and staged remediation](10-06-incident-remediation-agents/README.md) | 7 min |
| 10.7 | [Where users write the program: natural-language automations as durable workflows](10-07-natural-language-automations/README.md) | 10 min |
| 10.8 | [Where the interface is a screen: browser and computer-use agents](10-08-computer-use-agents/README.md) | 10 min |

## Completion standard

A topic is complete when you can explain the underlying model behaviour, design the application architecture, implement a working prototype, evaluate it with meaningful tests, and reason about its reliability, security, cost, and scaling limits.

## Self-study checklist

Prefer a tick-box tracker when working through this track? Use the synced checklist in [`tracks/applied-ai-and-agent-engineering.md`](../applied-ai-and-agent-engineering.md).
