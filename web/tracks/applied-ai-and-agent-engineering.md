# Track 2 — Applied AI & Agent Engineering

**Focus:** Engineering useful, reliable, secure and scalable LLM-powered applications, agents and agentic platforms.

**Audience:** Backend, AI and application engineers building AI-powered products and enterprise workflows.

**Depth standard:** Cover model behaviour, context, tools, state, orchestration, evaluation, security, reliability, cost and production operations.

## Chapter 1 — LLM Foundations & Prompt Engineering

- [ ] [Mental models for building software around probabilistic LLMs](applied-ai-and-agent-engineering/01-01-llm-mental-models/README.md)
- [ ] [Prompt construction, few-shot examples and reasoning strategies](applied-ai-and-agent-engineering/01-02-prompting-few-shot-reasoning/README.md)
- [ ] [Structured generation: JSON Schema, constrained decoding and validation](applied-ai-and-agent-engineering/01-03-structured-generation/README.md)
- [ ] [Prompt failure modes: ambiguity, injection, omissions and format drift](applied-ai-and-agent-engineering/01-04-prompt-failure-modes/README.md)
- [ ] [Reliable prompt design, iteration and version management](applied-ai-and-agent-engineering/01-05-prompt-design-versioning/README.md)
- [ ] [Context windows, tokenisation and context-budget allocation](applied-ai-and-agent-engineering/01-06-context-windows-tokenisation/README.md)
- [ ] [Prompt infrastructure: templates, registries, configuration and experimentation](applied-ai-and-agent-engineering/01-07-prompt-infrastructure/README.md)
- [ ] [Small language models and task-specific model selection](applied-ai-and-agent-engineering/01-08-small-language-models/README.md)

## Chapter 2 — Tool Use, Retrieval & RAG

- [ ] [Function calling and robust tool-schema design](applied-ai-and-agent-engineering/02-01-tool-schema-design/README.md)
- [ ] [Tool execution infrastructure: validation, retries, timeouts and idempotency](applied-ai-and-agent-engineering/02-02-tool-execution-infrastructure/README.md)
- [ ] [Embeddings, vector representations and similarity measures](applied-ai-and-agent-engineering/02-03-embeddings-and-similarity/README.md)
- [ ] [Vector retrieval, hybrid search and metadata-aware filtering](applied-ai-and-agent-engineering/02-04-hybrid-search-filtering/README.md)
- [ ] [Query rewriting, expansion, decomposition and routing](applied-ai-and-agent-engineering/02-05-query-rewriting-routing/README.md)
- [ ] [Bi-encoder retrieval and cross-encoder reranking](applied-ai-and-agent-engineering/02-06-reranking/README.md)
- [ ] [Semantic caching and retrieval-result reuse](applied-ai-and-agent-engineering/02-07-semantic-caching/README.md)
- [ ] [RAG evaluation: recall, precision, relevance and groundedness](applied-ai-and-agent-engineering/02-08-rag-evaluation/README.md)
- [ ] [Retrieval over large corpora: indexing, freshness and partitioning](applied-ai-and-agent-engineering/02-09-indexing-freshness-partitioning/README.md)
- [ ] [Designing and operating RAG over millions of documents](applied-ai-and-agent-engineering/02-10-rag-over-millions/README.md)

## Chapter 3 — Single-Agent Architecture

- [ ] [Agent anatomy: model, instructions, tools, state and runtime](applied-ai-and-agent-engineering/03-01-agent-anatomy/README.md)
- [ ] [Observe-reason-act loops and iterative execution](applied-ai-and-agent-engineering/03-02-observe-reason-act-loop/README.md)
- [ ] [ReAct, planning and structured task execution](applied-ai-and-agent-engineering/03-03-react-and-planning/README.md)
- [ ] [Tool selection, execution feedback and result interpretation](applied-ai-and-agent-engineering/03-04-tool-selection-feedback/README.md)
- [ ] [Long-running tasks: checkpoints, resume and durable state](applied-ai-and-agent-engineering/03-05-checkpoints-durable-state/README.md)
- [ ] [Human approval, escalation and intervention patterns](applied-ai-and-agent-engineering/03-06-human-in-the-loop/README.md)
- [ ] [Coding agents: repository understanding, editing and command execution](applied-ai-and-agent-engineering/03-07-coding-agents/README.md)
- [ ] [Agent stopping conditions, budgets and termination policies](applied-ai-and-agent-engineering/03-08-stopping-and-budgets/README.md)

## Chapter 4 — Multi-Agent Systems & Memory

- [ ] [When to use multi-agent systems and when not to](applied-ai-and-agent-engineering/04-01-when-to-use-multi-agent/README.md)
- [ ] [Orchestrator, planner and specialist-agent architectures](applied-ai-and-agent-engineering/04-02-orchestrator-specialists/README.md)
- [ ] [Parallel agents, subagents and delegated execution](applied-ai-and-agent-engineering/04-03-parallel-agents-subagents/README.md)
- [ ] [Task decomposition, dependency graphs and result aggregation](applied-ai-and-agent-engineering/04-04-task-decomposition/README.md)
- [ ] [Shared state, message passing and inter-agent contracts](applied-ai-and-agent-engineering/04-05-shared-state-contracts/README.md)
- [ ] [Memory architecture: short-term, long-term and episodic memory](applied-ai-and-agent-engineering/04-06-memory-architecture/README.md)
- [ ] [Memory write, retrieval, update and consolidation paths](applied-ai-and-agent-engineering/04-07-memory-read-write-paths/README.md)
- [ ] [Working-memory limits, context budgeting and compaction](applied-ai-and-agent-engineering/04-08-working-memory-compaction/README.md)
- [ ] [Agent synchronisation, contention, deadlocks and coordination failures](applied-ai-and-agent-engineering/04-09-coordination-failures/README.md)

## Chapter 5 — Context Engineering & Agent Harnesses

- [ ] [Context assembly: selecting and ordering information for each step](applied-ai-and-agent-engineering/05-01-context-assembly/README.md)
- [ ] [Memory retrieval policies and relevance-aware context selection](applied-ai-and-agent-engineering/05-02-memory-retrieval-policies/README.md)
- [ ] [Context compaction, summarisation and long-horizon continuity](applied-ai-and-agent-engineering/05-03-long-horizon-continuity/README.md)
- [ ] [Tool discovery, schema exposure and dynamic tool loading](applied-ai-and-agent-engineering/05-04-dynamic-tool-loading/README.md)
- [ ] [Agent state machines, execution graphs and transition control](applied-ai-and-agent-engineering/05-05-agent-state-machines/README.md)
- [ ] [Harness architecture: runtime, policies, tools and verification](applied-ai-and-agent-engineering/05-06-harness-architecture/README.md)
- [ ] [Sandboxed execution and isolated development environments](applied-ai-and-agent-engineering/05-07-sandboxed-execution/README.md)
- [ ] [File-system, process and network permissions](applied-ai-and-agent-engineering/05-08-permissions-model/README.md)
- [ ] [Coding-agent workflows: inspect, plan, edit, execute and verify](applied-ai-and-agent-engineering/05-09-coding-agent-workflows/README.md)

## Chapter 6 — Evaluation, Safety & Guardrails

- [ ] [Evaluation design: task success, quality, latency and cost](applied-ai-and-agent-engineering/06-01-evaluation-design/README.md)
- [ ] [Building representative evaluation datasets and test suites](applied-ai-and-agent-engineering/06-02-evaluation-datasets/README.md)
- [ ] [Rule-based, model-based and human evaluation methods](applied-ai-and-agent-engineering/06-03-evaluation-methods/README.md)
- [ ] [Exploratory, adversarial and scenario-based testing](applied-ai-and-agent-engineering/06-04-adversarial-testing/README.md)
- [ ] [Prompt injection and untrusted-content handling](applied-ai-and-agent-engineering/06-05-prompt-injection/README.md)
- [ ] [Tool-level security, permissions and policy enforcement](applied-ai-and-agent-engineering/06-06-tool-security-policy/README.md)
- [ ] [Regression testing across prompts, models and application versions](applied-ai-and-agent-engineering/06-07-regression-testing/README.md)
- [ ] [Agent reliability: completion rates, recovery and consistency](applied-ai-and-agent-engineering/06-08-agent-reliability/README.md)
- [ ] [Safety boundaries, approval gates and auditability](applied-ai-and-agent-engineering/06-09-safety-approvals-audit/README.md)

## Chapter 7 — Production AI Systems

- [ ] [Agent and LLM observability: traces, spans and execution timelines](applied-ai-and-agent-engineering/07-01-agent-observability/README.md)
- [ ] [Prompt, response and semantic caching strategies](applied-ai-and-agent-engineering/07-02-caching-strategies/README.md)
- [ ] [Latency, token usage and cost optimisation](applied-ai-and-agent-engineering/07-03-latency-and-cost/README.md)
- [ ] [Retries, timeouts, cancellation and failure recovery](applied-ai-and-agent-engineering/07-04-retries-timeouts-recovery/README.md)
- [ ] [Rate limiting, concurrency control and provider fallbacks](applied-ai-and-agent-engineering/07-05-rate-limiting-fallbacks/README.md)
- [ ] [Model selection and routing based on task requirements](applied-ai-and-agent-engineering/07-06-model-routing/README.md)
- [ ] [Self-adapting agents: boundaries, feedback and controlled updates](applied-ai-and-agent-engineering/07-07-self-adapting-agents/README.md)
- [ ] [Multi-agent production failure modes and operational runbooks](applied-ai-and-agent-engineering/07-08-multi-agent-production-failures/README.md)
- [ ] [Release management, experimentation and continuous evaluation](applied-ai-and-agent-engineering/07-09-release-and-continuous-eval/README.md)

## Chapter 8 — Real-World Agentic Platforms

- [ ] [Natural-language workflow engines and durable execution](applied-ai-and-agent-engineering/08-01-workflow-engines/README.md)
- [ ] [Enterprise knowledge, research and information-synthesis agents](applied-ai-and-agent-engineering/08-02-enterprise-research-agents/README.md)
- [ ] [Repository-aware coding assistants and multi-file editing](applied-ai-and-agent-engineering/08-03-repository-coding-assistants/README.md)
- [ ] [Automated code review and software engineering agents](applied-ai-and-agent-engineering/08-04-code-review-agents/README.md)
- [ ] [Incident investigation, diagnosis and remediation workflows](applied-ai-and-agent-engineering/08-05-incident-remediation-agents/README.md)
- [ ] [Internal developer platforms and agent enablement](applied-ai-and-agent-engineering/08-06-agent-developer-platforms/README.md)
- [ ] [Enterprise agent identity, governance and lifecycle management](applied-ai-and-agent-engineering/08-07-agent-identity-governance/README.md)
- [ ] [End-to-end agentic platforms for production workloads](applied-ai-and-agent-engineering/08-08-end-to-end-agentic-platform/README.md)

## Implementation & publishing log

| Chapter | Prototype / system design | Evaluation evidence | Newsletter / article |
|---|---|---|---|
| LLM Foundations & Prompt Engineering | | | |
| Tool Use, Retrieval & RAG | | | |
| Single-Agent Architecture | | | |
| Multi-Agent Systems & Memory | | | |
| Context Engineering & Agent Harnesses | | | |
| Evaluation, Safety & Guardrails | | | |
| Production AI Systems | | | |
| Real-World Agentic Platforms | | | |

## Completion standard

A topic is complete when you can explain the underlying model behaviour, design the application architecture, implement a working prototype, evaluate it with meaningful tests, and reason about its reliability, security, cost and scaling limits.
