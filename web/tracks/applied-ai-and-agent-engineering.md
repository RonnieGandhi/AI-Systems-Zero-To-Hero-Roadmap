# Track 2 — Applied AI & Agent Engineering

**Focus:** Engineering useful, reliable, secure and scalable LLM-powered applications, agents and agentic platforms.

**Audience:** Backend, AI and application engineers building AI-powered products and enterprise workflows.

**Depth standard:** Cover model behaviour, context, tools, state, orchestration, evaluation, security, reliability, cost and production operations.

## Chapter 1 — The Model Contract

Treat a model call as a powerful and unreliable dependency, and give it an interface your software can hold to.

- [ ] [Invariants that must hold when the model is wrong](applied-ai-and-agent-engineering/01-01-model-invariants/README.md)
- [ ] [Tokenisation, context limits and output budgets as interface constraints](applied-ai-and-agent-engineering/01-02-tokens-and-output-budgets/README.md)
- [ ] [Instructions as specifications: examples, reasoning effort and ambiguity removal](applied-ai-and-agent-engineering/01-03-instructions-as-specifications/README.md)
- [ ] [Typed outputs: constrained decoding, validation and bounded repair](applied-ai-and-agent-engineering/01-04-typed-outputs/README.md)
- [ ] [Prompts, parameters and schemas as one versioned release unit](applied-ai-and-agent-engineering/01-05-prompt-release-units/README.md)
- [ ] [Choosing a model per task: small models, reasoning models and capability floors](applied-ai-and-agent-engineering/01-06-model-selection-per-task/README.md)
- [ ] [Prompt, retrieval, tool or fine-tune: deciding where a behaviour should live](applied-ai-and-agent-engineering/01-07-where-behaviour-lives/README.md)

## Chapter 2 — Measurement Before Change

Build the instrument that tells you whether a change helped before adding any complexity.

- [ ] [Task success as checkable outcomes with quality, latency and cost budgets](applied-ai-and-agent-engineering/02-01-evaluation-design/README.md)
- [ ] [Evaluation sets built from requirements, failures, exploration and production traffic](applied-ai-and-agent-engineering/02-02-evaluation-datasets/README.md)
- [ ] [Code, model and human graders, and calibrating a judge against people](applied-ai-and-agent-engineering/02-03-evaluation-methods/README.md)
- [ ] [Deciding under non-determinism: repeats, confidence intervals and sample size](applied-ai-and-agent-engineering/02-04-deciding-under-non-determinism/README.md)
- [ ] [Regression gates for prompt, model, tool and retrieval changes](applied-ai-and-agent-engineering/02-05-regression-gates/README.md)

## Chapter 3 — Knowledge Infrastructure

Turn a changing, permissioned corpus into evidence a model can use and a person can check.

- [ ] [Ingestion of layouts, tables, scans and other multimodal documents](applied-ai-and-agent-engineering/03-01-document-ingestion/README.md)
- [ ] [Chunking and document structure: units of retrieval and units of citation](applied-ai-and-agent-engineering/03-02-chunking-and-structure/README.md)
- [ ] [Embedding models, similarity geometry and re-embedding migrations](applied-ai-and-agent-engineering/03-03-embeddings-and-similarity/README.md)
- [ ] [Vector and hybrid search: approximate indexes, filtered queries and score fusion](applied-ai-and-agent-engineering/03-04-vector-and-hybrid-search/README.md)
- [ ] [Query understanding: rewriting, decomposition and source routing](applied-ai-and-agent-engineering/03-05-query-rewriting-routing/README.md)
- [ ] [Iterative retrieval: letting a model search, judge the evidence and stop](applied-ai-and-agent-engineering/03-06-iterative-retrieval/README.md)
- [ ] [Two-stage ranking with bi-encoders and cross-encoders](applied-ai-and-agent-engineering/03-07-reranking/README.md)
- [ ] [Permission-aware retrieval and tenant isolation](applied-ai-and-agent-engineering/03-08-permission-aware-retrieval/README.md)
- [ ] [Freshness, deletion propagation and partitioning at corpus scale](applied-ai-and-agent-engineering/03-09-freshness-and-partitioning/README.md)
- [ ] [Separating retrieval failures from generation failures: recall, groundedness and citations](applied-ai-and-agent-engineering/03-10-retrieval-vs-generation-failures/README.md)

## Chapter 4 — Actions and Side Effects

Engineer the boundary where model output changes something outside the process.

- [ ] [Tool interfaces as API design: names, schemas, errors and result shaping](applied-ai-and-agent-engineering/04-01-tool-schema-design/README.md)
- [ ] [The tool execution pipeline: validation, deadlines and result envelopes](applied-ai-and-agent-engineering/04-02-tool-execution-pipeline/README.md)
- [ ] [Idempotency and unknown outcomes: retrying an action without repeating its effect](applied-ai-and-agent-engineering/04-03-idempotency-unknown-outcomes/README.md)
- [ ] [Previews, compensating actions and partial failure across multi-step changes](applied-ai-and-agent-engineering/04-04-previews-and-compensation/README.md)
- [ ] [Large tool catalogues: discovery, on-demand loading and code as the calling interface](applied-ai-and-agent-engineering/04-05-large-tool-catalogues/README.md)
- [ ] [Tool and agent interoperability protocols: capability negotiation, versioning and trust](applied-ai-and-agent-engineering/04-06-interoperability-protocols/README.md)
- [ ] [Approval as a protocol: exact requests, expiry, escalation and reviewer load](applied-ai-and-agent-engineering/04-07-approval-protocol/README.md)

## Chapter 5 — Durable Agent Execution

Run a multi-step loop that can be interrupted, resumed, stopped and tested.

- [ ] [The agent loop as a runtime: who owns each decision between model, tools, state and policy](applied-ai-and-agent-engineering/05-01-agent-loop-runtime/README.md)
- [ ] [Reactive loops, explicit plans and fixed graphs: choosing the control flow](applied-ai-and-agent-engineering/05-02-control-flow-choices/README.md)
- [ ] [Execution state machines with guarded transitions](applied-ai-and-agent-engineering/05-03-agent-state-machines/README.md)
- [ ] [Checkpoints, replay and resume across process restarts](applied-ai-and-agent-engineering/05-04-checkpoints-durable-state/README.md)
- [ ] [Cancellation, interruption and steering a run in progress](applied-ai-and-agent-engineering/05-05-cancellation-and-steering/README.md)
- [ ] [Termination: budgets, loop detection and verified completion](applied-ai-and-agent-engineering/05-06-stopping-and-budgets/README.md)
- [ ] [Harness design: the policy and verification layer around the loop](applied-ai-and-agent-engineering/05-07-harness-architecture/README.md)
- [ ] [Background and event-driven runs: triggers, leases and wake-ups](applied-ai-and-agent-engineering/05-08-background-and-event-driven-runs/README.md)
- [ ] [Trajectory evaluation: grading choices, side effects and recovery, not only answers](applied-ai-and-agent-engineering/05-09-trajectory-evaluation/README.md)
- [ ] [Simulated environments and fake tools for repeatable agent tests](applied-ai-and-agent-engineering/05-10-simulated-environments/README.md)

## Chapter 6 — Context, State and Memory

Decide what the model sees on this step and what survives after it.

- [ ] [Context assembly: priority, ordering, provenance and cache-friendly layout](applied-ai-and-agent-engineering/06-01-context-assembly/README.md)
- [ ] [Compaction and summarisation without losing decisions or constraints](applied-ai-and-agent-engineering/06-02-context-compaction/README.md)
- [ ] [Long-horizon continuity: progress records, handoffs and fresh-context restarts](applied-ai-and-agent-engineering/06-03-long-horizon-continuity/README.md)
- [ ] [Execution state, working memory and durable memory as separate stores](applied-ai-and-agent-engineering/06-04-memory-architecture/README.md)
- [ ] [The memory write path: extraction, consolidation, conflict and deletion](applied-ai-and-agent-engineering/06-05-memory-write-path/README.md)
- [ ] [The memory read path: retrieval policy and relevance under a budget](applied-ai-and-agent-engineering/06-06-memory-read-path/README.md)

## Chapter 7 — Concurrency and Delegation

Treat multiple agents as a distributed system, because that is what they are.

- [ ] [The case for a second agent: isolation and parallelism against coordination cost](applied-ai-and-agent-engineering/07-01-when-to-use-multi-agent/README.md)
- [ ] [Delegation topologies: orchestrators, specialists, handoffs and subagents](applied-ai-and-agent-engineering/07-02-delegation-topologies/README.md)
- [ ] [Task graphs: decomposition, dependencies, scheduling and aggregation](applied-ai-and-agent-engineering/07-03-task-decomposition/README.md)
- [ ] [Concurrent branches: fan-out limits, backpressure and shared budgets](applied-ai-and-agent-engineering/07-04-concurrent-branches/README.md)
- [ ] [Contracts between agents: messages, artefacts and verifiable handoffs](applied-ai-and-agent-engineering/07-05-agent-contracts/README.md)
- [ ] [Shared-state consistency: versions, leases, fencing and merge conflicts](applied-ai-and-agent-engineering/07-06-shared-state-consistency/README.md)
- [ ] [Deadlock, livelock and failure propagation, with recovery](applied-ai-and-agent-engineering/07-07-coordination-failures/README.md)

## Chapter 8 — Containment and Authority

Assume the model can be steered, and limit what a steered model can reach.

- [ ] [Threat modelling an agent: data, instructions, authority and egress](applied-ai-and-agent-engineering/08-01-agent-threat-modelling/README.md)
- [ ] [Prompt injection: attack paths and the architectures that contain them](applied-ai-and-agent-engineering/08-02-prompt-injection/README.md)
- [ ] [Sandboxed execution: process, container and microVM isolation](applied-ai-and-agent-engineering/08-03-sandboxed-execution/README.md)
- [ ] [Filesystem, network and credential scoping with resource quotas](applied-ai-and-agent-engineering/08-04-resource-scoping-quotas/README.md)
- [ ] [Delegated identity: acting for a user without borrowing all their power](applied-ai-and-agent-engineering/08-05-delegated-identity/README.md)
- [ ] [Policy enforcement at the tool boundary and decision audit trails](applied-ai-and-agent-engineering/08-06-tool-security-policy/README.md)
- [ ] [Tool and model supply chain: untrusted servers, descriptions and updates](applied-ai-and-agent-engineering/08-07-agent-supply-chain/README.md)
- [ ] [Red-teaming agents and keeping every successful attack as a regression test](applied-ai-and-agent-engineering/08-08-red-teaming-agents/README.md)

## Chapter 9 — Operating in Production

Keep a probabilistic service observable, affordable and recoverable while it changes.

- [ ] [Tracing one run end to end across model calls, tools and agents](applied-ai-and-agent-engineering/09-01-agent-observability/README.md)
- [ ] [A failure taxonomy for agent systems and the runbooks attached to it](applied-ai-and-agent-engineering/09-02-failure-taxonomy-runbooks/README.md)
- [ ] [Reliability targets: completion, consistency and recovery rate](applied-ai-and-agent-engineering/09-03-agent-reliability-targets/README.md)
- [ ] [Deadlines, retry budgets, circuit breakers and degraded modes](applied-ai-and-agent-engineering/09-04-deadlines-retries-degraded-modes/README.md)
- [ ] [Admission control, rate limits and provider fallback](applied-ai-and-agent-engineering/09-05-rate-limiting-fallbacks/README.md)
- [ ] [Model routing and cascades with quality guards](applied-ai-and-agent-engineering/09-06-model-routing/README.md)
- [ ] [Response, semantic and retrieval caches: correctness and invalidation](applied-ai-and-agent-engineering/09-07-result-caching/README.md)
- [ ] [Latency and unit economics measured per successful task](applied-ai-and-agent-engineering/09-08-latency-and-cost/README.md)
- [ ] [Shipping changes: shadow runs, canaries, online evaluation and model migrations](applied-ai-and-agent-engineering/09-09-release-and-continuous-eval/README.md)
- [ ] [Feedback loops and bounded self-adaptation](applied-ai-and-agent-engineering/09-10-self-adapting-agents/README.md)

## Chapter 10 — Platforms and Reference Architectures

Compose the earlier chapters into whole systems, each chosen for the property that makes it hard.

- [ ] [The agent platform: shared runtime, gateway, registry and supported paths](applied-ai-and-agent-engineering/10-01-agent-platform/README.md)
- [ ] [Governing many agents: inventory, ownership, data handling and retirement](applied-ai-and-agent-engineering/10-02-agent-fleet-governance/README.md)
- [ ] [Grounded answers over permissioned knowledge: research and synthesis assistants](applied-ai-and-agent-engineering/10-03-knowledge-research-assistants/README.md)
- [ ] [Changing large codebases: from repository search to a verified patch](applied-ai-and-agent-engineering/10-04-codebase-change-agents/README.md)
- [ ] [Where false positives cost trust: automated change review](applied-ai-and-agent-engineering/10-05-code-review-agents/README.md)
- [ ] [Where mistakes hit production: incident investigation and staged remediation](applied-ai-and-agent-engineering/10-06-incident-remediation-agents/README.md)
- [ ] [Where users write the program: natural-language automations as durable workflows](applied-ai-and-agent-engineering/10-07-natural-language-automations/README.md)
- [ ] [Where the interface is a screen: browser and computer-use agents](applied-ai-and-agent-engineering/10-08-computer-use-agents/README.md)

## Implementation & publishing log

| Chapter | Prototype / system design | Evaluation evidence | Newsletter / article |
|---|---|---|---|
| The Model Contract | | | |
| Measurement Before Change | | | |
| Knowledge Infrastructure | | | |
| Actions and Side Effects | | | |
| Durable Agent Execution | | | |
| Context, State and Memory | | | |
| Concurrency and Delegation | | | |
| Containment and Authority | | | |
| Operating in Production | | | |
| Platforms and Reference Architectures | | | |

## Completion standard

A topic is complete when you can explain the underlying model behaviour, design the application architecture, implement a working prototype, evaluate it with meaningful tests, and reason about its reliability, security, cost and scaling limits.
