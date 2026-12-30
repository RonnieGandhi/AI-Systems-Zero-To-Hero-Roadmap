# Track 2 — Applied AI & Agent Engineering

**Focus:** Engineering useful, reliable, secure and scalable LLM-powered applications, agents and agentic platforms.

**Audience:** Backend, AI and application engineers building AI-powered products and enterprise workflows.

**Depth standard:** Cover model behaviour, context, tools, state, orchestration, evaluation, security, reliability, cost and production operations.

## Chapter 1 — LLM Foundations & Prompt Engineering

- [ ] Mental models for building software around probabilistic LLMs
- [ ] Prompt construction, few-shot examples and reasoning strategies
- [ ] Structured generation: JSON Schema, constrained decoding and validation
- [ ] Prompt failure modes: ambiguity, injection, omissions and format drift
- [ ] Reliable prompt design, iteration and version management
- [ ] Context windows, tokenisation and context-budget allocation
- [ ] Prompt infrastructure: templates, registries, configuration and experimentation
- [ ] Small language models and task-specific model selection

## Chapter 2 — Tool Use, Retrieval & RAG

- [ ] Function calling and robust tool-schema design
- [ ] Tool execution infrastructure: validation, retries, timeouts and idempotency
- [ ] Embeddings, vector representations and similarity measures
- [ ] Vector retrieval, hybrid search and metadata-aware filtering
- [ ] Query rewriting, expansion, decomposition and routing
- [ ] Bi-encoder retrieval and cross-encoder reranking
- [ ] Semantic caching and retrieval-result reuse
- [ ] RAG evaluation: recall, precision, relevance and groundedness
- [ ] Retrieval over large corpora: indexing, freshness and partitioning
- [ ] Designing and operating RAG over millions of documents

## Chapter 3 — Single-Agent Architecture

- [ ] Agent anatomy: model, instructions, tools, state and runtime
- [ ] Observe-reason-act loops and iterative execution
- [ ] ReAct, planning and structured task execution
- [ ] Tool selection, execution feedback and result interpretation
- [ ] Long-running tasks: checkpoints, resume and durable state
- [ ] Human approval, escalation and intervention patterns
- [ ] Coding agents: repository understanding, editing and command execution
- [ ] Agent stopping conditions, budgets and termination policies

## Chapter 4 — Multi-Agent Systems & Memory

- [ ] When to use multi-agent systems and when not to
- [ ] Orchestrator, planner and specialist-agent architectures
- [ ] Parallel agents, subagents and delegated execution
- [ ] Task decomposition, dependency graphs and result aggregation
- [ ] Shared state, message passing and inter-agent contracts
- [ ] Memory architecture: short-term, long-term and episodic memory
- [ ] Memory write, retrieval, update and consolidation paths
- [ ] Working-memory limits, context budgeting and compaction
- [ ] Agent synchronisation, contention, deadlocks and coordination failures

## Chapter 5 — Context Engineering & Agent Harnesses

- [ ] Context assembly: selecting and ordering information for each step
- [ ] Memory retrieval policies and relevance-aware context selection
- [ ] Context compaction, summarisation and long-horizon continuity
- [ ] Tool discovery, schema exposure and dynamic tool loading
- [ ] Agent state machines, execution graphs and transition control
- [ ] Harness architecture: runtime, policies, tools and verification
- [ ] Sandboxed execution and isolated development environments
- [ ] File-system, process and network permissions
- [ ] Coding-agent workflows: inspect, plan, edit, execute and verify

## Chapter 6 — Evaluation, Safety & Guardrails

- [ ] Evaluation design: task success, quality, latency and cost
- [ ] Building representative evaluation datasets and test suites
- [ ] Rule-based, model-based and human evaluation methods
- [ ] Exploratory, adversarial and scenario-based testing
- [ ] Prompt injection and untrusted-content handling
- [ ] Tool-level security, permissions and policy enforcement
- [ ] Regression testing across prompts, models and application versions
- [ ] Agent reliability: completion rates, recovery and consistency
- [ ] Safety boundaries, approval gates and auditability

## Chapter 7 — Production AI Systems

- [ ] Agent and LLM observability: traces, spans and execution timelines
- [ ] Prompt, response and semantic caching strategies
- [ ] Latency, token usage and cost optimisation
- [ ] Retries, timeouts, cancellation and failure recovery
- [ ] Rate limiting, concurrency control and provider fallbacks
- [ ] Model selection and routing based on task requirements
- [ ] Self-adapting agents: boundaries, feedback and controlled updates
- [ ] Multi-agent production failure modes and operational runbooks
- [ ] Release management, experimentation and continuous evaluation

## Chapter 8 — Real-World Agentic Platforms

- [ ] Natural-language workflow engines and durable execution
- [ ] Enterprise knowledge, research and information-synthesis agents
- [ ] Repository-aware coding assistants and multi-file editing
- [ ] Automated code review and software engineering agents
- [ ] Incident investigation, diagnosis and remediation workflows
- [ ] Internal developer platforms and agent enablement
- [ ] Enterprise agent identity, governance and lifecycle management
- [ ] End-to-end agentic platforms for production workloads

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
