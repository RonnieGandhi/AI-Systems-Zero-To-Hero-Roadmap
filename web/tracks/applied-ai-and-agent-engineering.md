# Track 2 — Applied AI & Agent Engineering

**Focus:** Engineering useful, reliable, secure and scalable LLM-powered applications, agents and agentic platforms.

**Audience:** Backend, AI and application engineers building AI-powered products and enterprise workflows.

**Depth standard:** Cover model behaviour, context, tools, state, orchestration, evaluation, security, reliability, cost and production operations.

## Chapter 1 — The Model Contract

Treat a model call as a powerful and unreliable dependency, and give it an interface your software can hold to.

- [ ] [Model invariants](applied-ai-and-agent-engineering/01-01-model-invariants/README.md)
- [ ] [Tokens and context limits](applied-ai-and-agent-engineering/01-02-tokens-and-output-budgets/README.md)
- [ ] [Instructions as specs](applied-ai-and-agent-engineering/01-03-instructions-as-specifications/README.md)
- [ ] [Typed outputs](applied-ai-and-agent-engineering/01-04-typed-outputs/README.md)
- [ ] [Prompt releases](applied-ai-and-agent-engineering/01-05-prompt-release-units/README.md)
- [ ] [Model selection](applied-ai-and-agent-engineering/01-06-model-selection-per-task/README.md)
- [ ] [Prompt, RAG, tool or fine-tune](applied-ai-and-agent-engineering/01-07-where-behaviour-lives/README.md)

## Chapter 2 — Measurement Before Change

Build the instrument that tells you whether a change helped before adding any complexity.

- [ ] [Task success criteria](applied-ai-and-agent-engineering/02-01-evaluation-design/README.md)
- [ ] [Evaluation datasets](applied-ai-and-agent-engineering/02-02-evaluation-datasets/README.md)
- [ ] [Graders and judges](applied-ai-and-agent-engineering/02-03-evaluation-methods/README.md)
- [ ] [Statistical confidence](applied-ai-and-agent-engineering/02-04-deciding-under-non-determinism/README.md)
- [ ] [Regression gates](applied-ai-and-agent-engineering/02-05-regression-gates/README.md)

## Chapter 3 — Knowledge Infrastructure

Turn a changing, permissioned corpus into evidence a model can use and a person can check.

- [ ] [Document ingestion](applied-ai-and-agent-engineering/03-01-document-ingestion/README.md)
- [ ] [Chunking](applied-ai-and-agent-engineering/03-02-chunking-and-structure/README.md)
- [ ] [Embeddings](applied-ai-and-agent-engineering/03-03-embeddings-and-similarity/README.md)
- [ ] [Hybrid search](applied-ai-and-agent-engineering/03-04-vector-and-hybrid-search/README.md)
- [ ] [Query rewriting and routing](applied-ai-and-agent-engineering/03-05-query-rewriting-routing/README.md)
- [ ] [Iterative retrieval](applied-ai-and-agent-engineering/03-06-iterative-retrieval/README.md)
- [ ] [Reranking](applied-ai-and-agent-engineering/03-07-reranking/README.md)
- [ ] [Permission-aware retrieval](applied-ai-and-agent-engineering/03-08-permission-aware-retrieval/README.md)
- [ ] [Freshness and deletion](applied-ai-and-agent-engineering/03-09-freshness-and-partitioning/README.md)
- [ ] [Retrieval vs generation failures](applied-ai-and-agent-engineering/03-10-retrieval-vs-generation-failures/README.md)

## Chapter 4 — Actions and Side Effects

Engineer the boundary where model output changes something outside the process.

- [ ] [Tool design](applied-ai-and-agent-engineering/04-01-tool-schema-design/README.md)
- [ ] [Tool execution pipeline](applied-ai-and-agent-engineering/04-02-tool-execution-pipeline/README.md)
- [ ] [Idempotent actions](applied-ai-and-agent-engineering/04-03-idempotency-unknown-outcomes/README.md)
- [ ] [Previews and compensation](applied-ai-and-agent-engineering/04-04-previews-and-compensation/README.md)
- [ ] [Large tool catalogues](applied-ai-and-agent-engineering/04-05-large-tool-catalogues/README.md)
- [ ] [Interoperability protocols](applied-ai-and-agent-engineering/04-06-interoperability-protocols/README.md)
- [ ] [Human approval](applied-ai-and-agent-engineering/04-07-approval-protocol/README.md)

## Chapter 5 — Durable Agent Execution

Run a multi-step loop that can be interrupted, resumed, stopped and tested.

- [ ] [The agent loop](applied-ai-and-agent-engineering/05-01-agent-loop-runtime/README.md)
- [ ] [Control flow choices](applied-ai-and-agent-engineering/05-02-control-flow-choices/README.md)
- [ ] [Agent state machines](applied-ai-and-agent-engineering/05-03-agent-state-machines/README.md)
- [ ] [Checkpoints and resume](applied-ai-and-agent-engineering/05-04-checkpoints-durable-state/README.md)
- [ ] [Cancellation and steering](applied-ai-and-agent-engineering/05-05-cancellation-and-steering/README.md)
- [ ] [Stopping and budgets](applied-ai-and-agent-engineering/05-06-stopping-and-budgets/README.md)
- [ ] [Agent harness](applied-ai-and-agent-engineering/05-07-harness-architecture/README.md)
- [ ] [Background agents](applied-ai-and-agent-engineering/05-08-background-and-event-driven-runs/README.md)
- [ ] [Trajectory evaluation](applied-ai-and-agent-engineering/05-09-trajectory-evaluation/README.md)
- [ ] [Simulated environments](applied-ai-and-agent-engineering/05-10-simulated-environments/README.md)

## Chapter 6 — Context, State and Memory

Decide what the model sees on this step and what survives after it.

- [ ] [Context assembly](applied-ai-and-agent-engineering/06-01-context-assembly/README.md)
- [ ] [Context compaction](applied-ai-and-agent-engineering/06-02-context-compaction/README.md)
- [ ] [Long-running tasks](applied-ai-and-agent-engineering/06-03-long-horizon-continuity/README.md)
- [ ] [Agent memory](applied-ai-and-agent-engineering/06-04-memory-architecture/README.md)
- [ ] [Memory writes](applied-ai-and-agent-engineering/06-05-memory-write-path/README.md)
- [ ] [Memory reads](applied-ai-and-agent-engineering/06-06-memory-read-path/README.md)

## Chapter 7 — Concurrency and Delegation

Treat multiple agents as a distributed system, because that is what they are.

- [ ] [When to use multiple agents](applied-ai-and-agent-engineering/07-01-when-to-use-multi-agent/README.md)
- [ ] [Delegation patterns](applied-ai-and-agent-engineering/07-02-delegation-topologies/README.md)
- [ ] [Task decomposition](applied-ai-and-agent-engineering/07-03-task-decomposition/README.md)
- [ ] [Fan-out limits](applied-ai-and-agent-engineering/07-04-concurrent-branches/README.md)
- [ ] [Agent contracts](applied-ai-and-agent-engineering/07-05-agent-contracts/README.md)
- [ ] [Shared-state consistency](applied-ai-and-agent-engineering/07-06-shared-state-consistency/README.md)
- [ ] [Coordination failures](applied-ai-and-agent-engineering/07-07-coordination-failures/README.md)

## Chapter 8 — Containment and Authority

Assume the model can be steered, and limit what a steered model can reach.

- [ ] [Agent threat modelling](applied-ai-and-agent-engineering/08-01-agent-threat-modelling/README.md)
- [ ] [Prompt injection](applied-ai-and-agent-engineering/08-02-prompt-injection/README.md)
- [ ] [Sandboxing](applied-ai-and-agent-engineering/08-03-sandboxed-execution/README.md)
- [ ] [Resource scoping and quotas](applied-ai-and-agent-engineering/08-04-resource-scoping-quotas/README.md)
- [ ] [Delegated identity](applied-ai-and-agent-engineering/08-05-delegated-identity/README.md)
- [ ] [Tool policy enforcement](applied-ai-and-agent-engineering/08-06-tool-security-policy/README.md)
- [ ] [Agent supply chain](applied-ai-and-agent-engineering/08-07-agent-supply-chain/README.md)
- [ ] [Red-teaming](applied-ai-and-agent-engineering/08-08-red-teaming-agents/README.md)

## Chapter 9 — Operating in Production

Keep a probabilistic service observable, affordable and recoverable while it changes.

- [ ] [Agent tracing](applied-ai-and-agent-engineering/09-01-agent-observability/README.md)
- [ ] [Failure taxonomy](applied-ai-and-agent-engineering/09-02-failure-taxonomy-runbooks/README.md)
- [ ] [Reliability targets](applied-ai-and-agent-engineering/09-03-agent-reliability-targets/README.md)
- [ ] [Timeouts and degraded modes](applied-ai-and-agent-engineering/09-04-deadlines-retries-degraded-modes/README.md)
- [ ] [Rate limits and fallbacks](applied-ai-and-agent-engineering/09-05-rate-limiting-fallbacks/README.md)
- [ ] [Model routing](applied-ai-and-agent-engineering/09-06-model-routing/README.md)
- [ ] [Result caching](applied-ai-and-agent-engineering/09-07-result-caching/README.md)
- [ ] [Latency and cost](applied-ai-and-agent-engineering/09-08-latency-and-cost/README.md)
- [ ] [Releases and online evals](applied-ai-and-agent-engineering/09-09-release-and-continuous-eval/README.md)
- [ ] [Self-adapting agents](applied-ai-and-agent-engineering/09-10-self-adapting-agents/README.md)

## Chapter 10 — Platforms and Reference Architectures

Compose the earlier chapters into whole systems, each chosen for the property that makes it hard.

- [ ] [Agent platform](applied-ai-and-agent-engineering/10-01-agent-platform/README.md)
- [ ] [Agent governance](applied-ai-and-agent-engineering/10-02-agent-fleet-governance/README.md)
- [ ] [Research assistants](applied-ai-and-agent-engineering/10-03-knowledge-research-assistants/README.md)
- [ ] [Coding agents](applied-ai-and-agent-engineering/10-04-codebase-change-agents/README.md)
- [ ] [Code review agents](applied-ai-and-agent-engineering/10-05-code-review-agents/README.md)
- [ ] [Incident response agents](applied-ai-and-agent-engineering/10-06-incident-remediation-agents/README.md)
- [ ] [Natural-language automations](applied-ai-and-agent-engineering/10-07-natural-language-automations/README.md)
- [ ] [Computer-use agents](applied-ai-and-agent-engineering/10-08-computer-use-agents/README.md)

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
