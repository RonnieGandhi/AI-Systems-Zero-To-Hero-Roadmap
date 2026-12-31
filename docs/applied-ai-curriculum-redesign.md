# Applied AI & Agent Engineering: curriculum redesign

Status: adopted. The live roadmap is `web/tracks/applied-ai-and-agent-engineering.md`. "Current" below means the 8-chapter roadmap it replaced.

## Organising idea

The current roadmap is organised by technique, in roughly the order the field adopted them. This one is organised by what an engineer has to guarantee at each boundary of the system: the model call, the evidence behind every change, the knowledge it reads, the actions it takes, the run that must survive, the state it keeps, the other agents it shares work with, the authority it holds and the service it runs as.

## A. Curriculum architecture

### Chapter 1 — The Model Contract

Treat a model call as a powerful and unreliable dependency, and give it an interface your software can hold to.

- 1.1 Invariants that must hold when the model is wrong
- 1.2 Tokenisation, context limits and output budgets as interface constraints
- 1.3 Instructions as specifications: examples, reasoning effort and ambiguity removal
- 1.4 Typed outputs: constrained decoding, validation and bounded repair
- 1.5 Prompts, parameters and schemas as one versioned release unit
- 1.6 Choosing a model per task: small models, reasoning models and capability floors
- 1.7 Prompt, retrieval, tool or fine-tune: deciding where a behaviour should live

### Chapter 2 — Measurement Before Change

Build the instrument that tells you whether a change helped before adding any complexity.

- 2.1 Task success as checkable outcomes with quality, latency and cost budgets
- 2.2 Evaluation sets built from requirements, failures, exploration and production traffic
- 2.3 Code, model and human graders, and calibrating a judge against people
- 2.4 Deciding under non-determinism: repeats, confidence intervals and sample size
- 2.5 Regression gates for prompt, model, tool and retrieval changes

### Chapter 3 — Knowledge Infrastructure

Turn a changing, permissioned corpus into evidence a model can use and a person can check.

- 3.1 Ingestion of layouts, tables, scans and other multimodal documents
- 3.2 Chunking and document structure: units of retrieval and units of citation
- 3.3 Embedding models, similarity geometry and re-embedding migrations
- 3.4 Vector and hybrid search: approximate indexes, filtered queries and score fusion
- 3.5 Query understanding: rewriting, decomposition and source routing
- 3.6 Iterative retrieval: letting a model search, judge the evidence and stop
- 3.7 Two-stage ranking with bi-encoders and cross-encoders
- 3.8 Permission-aware retrieval and tenant isolation
- 3.9 Freshness, deletion propagation and partitioning at corpus scale
- 3.10 Separating retrieval failures from generation failures: recall, groundedness and citations

### Chapter 4 — Actions and Side Effects

Engineer the boundary where model output changes something outside the process.

- 4.1 Tool interfaces as API design: names, schemas, errors and result shaping
- 4.2 The tool execution pipeline: validation, deadlines and result envelopes
- 4.3 Idempotency and unknown outcomes: retrying an action without repeating its effect
- 4.4 Previews, compensating actions and partial failure across multi-step changes
- 4.5 Large tool catalogues: discovery, on-demand loading and code as the calling interface
- 4.6 Tool and agent interoperability protocols: capability negotiation, versioning and trust
- 4.7 Approval as a protocol: exact requests, expiry, escalation and reviewer load

### Chapter 5 — Durable Agent Execution

Run a multi-step loop that can be interrupted, resumed, stopped and tested.

- 5.1 The agent loop as a runtime: who owns each decision between model, tools, state and policy
- 5.2 Reactive loops, explicit plans and fixed graphs: choosing the control flow
- 5.3 Execution state machines with guarded transitions
- 5.4 Checkpoints, replay and resume across process restarts
- 5.5 Cancellation, interruption and steering a run in progress
- 5.6 Termination: budgets, loop detection and verified completion
- 5.7 Harness design: the policy and verification layer around the loop
- 5.8 Background and event-driven runs: triggers, leases and wake-ups
- 5.9 Trajectory evaluation: grading choices, side effects and recovery, not only answers
- 5.10 Simulated environments and fake tools for repeatable agent tests

### Chapter 6 — Context, State and Memory

Decide what the model sees on this step and what survives after it.

- 6.1 Context assembly: priority, ordering, provenance and cache-friendly layout
- 6.2 Compaction and summarisation without losing decisions or constraints
- 6.3 Long-horizon continuity: progress records, handoffs and fresh-context restarts
- 6.4 Execution state, working memory and durable memory as separate stores
- 6.5 The memory write path: extraction, consolidation, conflict and deletion
- 6.6 The memory read path: retrieval policy and relevance under a budget

### Chapter 7 — Concurrency and Delegation

Treat multiple agents as a distributed system, because that is what they are.

- 7.1 The case for a second agent: isolation and parallelism against coordination cost
- 7.2 Delegation topologies: orchestrators, specialists, handoffs and subagents
- 7.3 Task graphs: decomposition, dependencies, scheduling and aggregation
- 7.4 Concurrent branches: fan-out limits, backpressure and shared budgets
- 7.5 Contracts between agents: messages, artefacts and verifiable handoffs
- 7.6 Shared-state consistency: versions, leases, fencing and merge conflicts
- 7.7 Deadlock, livelock and failure propagation, with recovery

### Chapter 8 — Containment and Authority

Assume the model can be steered, and limit what a steered model can reach.

- 8.1 Threat modelling an agent: data, instructions, authority and egress
- 8.2 Prompt injection: attack paths and the architectures that contain them
- 8.3 Sandboxed execution: process, container and microVM isolation
- 8.4 Filesystem, network and credential scoping with resource quotas
- 8.5 Delegated identity: acting for a user without borrowing all their power
- 8.6 Policy enforcement at the tool boundary and decision audit trails
- 8.7 Tool and model supply chain: untrusted servers, descriptions and updates
- 8.8 Red-teaming agents and keeping every successful attack as a regression test

### Chapter 9 — Operating in Production

Keep a probabilistic service observable, affordable and recoverable while it changes.

- 9.1 Tracing one run end to end across model calls, tools and agents
- 9.2 A failure taxonomy for agent systems and the runbooks attached to it
- 9.3 Reliability targets: completion, consistency and recovery rate
- 9.4 Deadlines, retry budgets, circuit breakers and degraded modes
- 9.5 Admission control, rate limits and provider fallback
- 9.6 Model routing and cascades with quality guards
- 9.7 Response, semantic and retrieval caches: correctness and invalidation
- 9.8 Latency and unit economics measured per successful task
- 9.9 Shipping changes: shadow runs, canaries, online evaluation and model migrations
- 9.10 Feedback loops and bounded self-adaptation

### Chapter 10 — Platforms and Reference Architectures

Compose the earlier chapters into whole systems, each chosen for the property that makes it hard.

- 10.1 The agent platform: shared runtime, gateway, registry and supported paths
- 10.2 Governing many agents: inventory, ownership, data handling and retirement
- 10.3 Grounded answers over permissioned knowledge: research and synthesis assistants
- 10.4 Changing large codebases: from repository search to a verified patch
- 10.5 Where false positives cost trust: automated change review
- 10.6 Where mistakes hit production: incident investigation and staged remediation
- 10.7 Where users write the program: natural-language automations as durable workflows
- 10.8 Where the interface is a screen: browser and computer-use agents

## B. Coverage migration

Change types: **Moved** (same scope, new home), **Reframed** (same subject, new angle), **Merged** (combined with other topics), **Split** (divided between topics).

| Old | Current topic (shortened) | New | Change |
|---|---|---|---|
| 1.1 | Mental models for probabilistic LLMs | 1.1 | Reframed |
| 1.2 | Prompts, few-shot and reasoning | 1.3 | Merged |
| 1.3 | Structured generation | 1.4 | Reframed |
| 1.4 | Prompt failure modes | 1.3, 1.4, 8.2 | Split |
| 1.5 | Prompt design and versioning | 1.5 | Merged |
| 1.6 | Context windows and budgets | 1.2, 6.1 | Split |
| 1.7 | Prompt infrastructure | 1.5 | Merged |
| 1.8 | Small and task-specific models | 1.6 | Reframed |
| 2.1 | Function calling and schemas | 4.1 | Moved |
| 2.2 | Tool execution infrastructure | 4.2, 4.3 | Split |
| 2.3 | Embeddings and similarity | 3.3 | Reframed |
| 2.4 | Vector, hybrid and filtered search | 3.4 | Moved |
| 2.5 | Query rewriting and routing | 3.5 | Moved |
| 2.6 | Bi-encoders and cross-encoders | 3.7 | Moved |
| 2.7 | Semantic caching | 9.7 | Merged |
| 2.8 | RAG evaluation | 3.10 | Reframed |
| 2.9 | Indexing, freshness, partitioning | 3.9 | Merged |
| 2.10 | RAG over millions of documents | 3.9, 10.3 | Split |
| 3.1 | Agent anatomy | 5.1 | Merged |
| 3.2 | Observe-reason-act loops | 5.1 | Merged |
| 3.3 | ReAct and planning | 5.2 | Reframed |
| 3.4 | Tool selection and feedback | 4.1, 4.5 | Split |
| 3.5 | Checkpoints and durable state | 5.4 | Merged |
| 3.6 | Human approval and escalation | 4.7 | Merged |
| 3.7 | Coding agents | 10.4 | Merged |
| 3.8 | Stopping conditions and budgets | 5.6 | Moved |
| 4.1 | When to use multi-agent | 7.1 | Moved |
| 4.2 | Orchestrator and specialists | 7.2 | Merged |
| 4.3 | Parallel agents and subagents | 7.2, 7.4 | Split |
| 4.4 | Decomposition and dependency graphs | 7.3 | Moved |
| 4.5 | Shared state and contracts | 7.5, 7.6 | Split |
| 4.6 | Memory architecture | 6.4 | Reframed |
| 4.7 | Memory write and retrieval paths | 6.5, 6.6 | Split |
| 4.8 | Working memory and compaction | 6.2 | Merged |
| 4.9 | Synchronisation and deadlocks | 7.6, 7.7 | Split |
| 5.1 | Context assembly | 6.1 | Merged |
| 5.2 | Memory retrieval policies | 6.6 | Merged |
| 5.3 | Compaction and continuity | 6.2, 6.3 | Split |
| 5.4 | Dynamic tool loading | 4.5 | Merged |
| 5.5 | State machines and graphs | 5.3 | Moved |
| 5.6 | Harness architecture | 5.7 | Moved |
| 5.7 | Sandboxed execution | 8.3 | Moved |
| 5.8 | File, process and network permissions | 8.4 | Moved |
| 5.9 | Coding-agent workflows | 10.4 | Merged |
| 6.1 | Evaluation design | 2.1 | Moved |
| 6.2 | Evaluation datasets | 2.2 | Merged |
| 6.3 | Rule, model and human evaluation | 2.3 | Moved |
| 6.4 | Exploratory and adversarial testing | 2.2, 8.8 | Split |
| 6.5 | Prompt injection | 8.2 | Merged |
| 6.6 | Tool security and policy | 8.6 | Merged |
| 6.7 | Regression testing | 2.5 | Moved |
| 6.8 | Agent reliability | 5.9, 9.3 | Split |
| 6.9 | Approval gates and auditability | 4.7, 8.6 | Split |
| 7.1 | Observability | 9.1 | Moved |
| 7.2 | Prompt, response, semantic caching | 6.1, 9.7 | Split |
| 7.3 | Latency, tokens and cost | 9.8 | Reframed |
| 7.4 | Retries, cancellation, recovery | 4.3, 5.5, 9.4 | Split |
| 7.5 | Rate limits and fallbacks | 9.5 | Moved |
| 7.6 | Model routing | 9.6 | Moved |
| 7.7 | Self-adapting agents | 9.10 | Reframed |
| 7.8 | Multi-agent production failures | 7.7, 9.2 | Split |
| 7.9 | Releases and continuous evaluation | 9.9 | Moved |
| 8.1 | Natural-language workflow engines | 10.7, 5.4 | Split |
| 8.2 | Enterprise research agents | 10.3 | Merged |
| 8.3 | Repository coding assistants | 10.4 | Merged |
| 8.4 | Code review agents | 10.5 | Reframed |
| 8.5 | Incident remediation | 10.6 | Reframed |
| 8.6 | Developer platforms and enablement | 10.1 | Merged |
| 8.7 | Agent identity, governance, lifecycle | 8.5, 10.2 | Split |
| 8.8 | End-to-end agentic platforms | 10.1 | Merged |

### Added

| New | Topic | Why it was missing |
|---|---|---|
| 1.7 | Where a behaviour should live | No topic covered the choice between prompting, retrieval, tools and fine-tuning |
| 2.4 | Deciding under non-determinism | Evaluation had no statistical footing as a topic of its own |
| 3.1 | Document ingestion | Parsing was absent |
| 3.2 | Chunking and structure | Chunking was absent, the largest gap in the current roadmap |
| 3.6 | Iterative retrieval | Retrieval was treated as a single pass |
| 3.8 | Permission-aware retrieval | No topic owned access control on retrieved content |
| 4.4 | Compensation and partial failure | Retries were covered, undoing was not |
| 4.6 | Interoperability protocols | Absent |
| 5.8 | Background and event-driven runs | Absent |
| 5.10 | Simulated environments | Absent |
| 8.1 | Threat modelling | Controls were listed with no model to choose them by |
| 8.7 | Supply chain | Absent |
| 10.8 | Browser and computer-use agents | Absent |

### Merged duplicates

| Overlap in the current roadmap | Now |
|---|---|
| Caching in 2.7 and 7.2 | 9.7 |
| Durable execution in 3.5 and 8.1 | 5.4 |
| Context budgeting and compaction in 1.6, 4.8, 5.1 and 5.3 | 6.1 to 6.3 |
| Memory retrieval in 4.7 and 5.2 | 6.6 |
| Approval in 3.6 and 6.9 | 4.7 |
| Coding agents in 3.7, 5.9 and 8.3 | 10.4 |
| Retries in 2.2 and 7.4 | 4.3 for effects, 9.4 for services |
| Coordination failures in 4.9 and 7.8 | 7.7 |

### Omissions

No subject was removed. Two stopped being standalone topics. "RAG over millions of documents" is scale work (3.9) plus a whole system (10.3). "Coding agents" is one reference architecture (10.4) built from the loop, sandbox and verification topics.

## C. Differentiation analysis

### Overlap in the current roadmap

The current roadmap follows the reference closely. Its chapters 1, 2, 3, 4, 6 and 7 line up in order with the reference's six sessions: prompting, tools with retrieval, single agents, multi-agent with memory, evaluation with safety, and production. Several of its closing topics also share subjects with the reference's design exercises: large-scale retrieval, incident remediation, code review and a natural-language workflow engine.

### What changes

| Dimension | New arrangement |
|---|---|
| Evaluation | Second chapter, so every later chapter can be measured. Agent-specific evaluation sits with the agent runtime |
| Tools and retrieval | Separated. Reading evidence and changing the world have different failure costs |
| Execution | One runtime chapter covering state, recovery, cancellation, termination and testing |
| Context and memory | One chapter about what survives a step, no longer spread over three |
| Multi-agent | Framed as distributed systems: backpressure, fencing and failure propagation |
| Security | One containment chapter that starts from a threat model and assumes injection succeeds |
| Capstones | Named by the property that makes each hard: false positives, production access, user-written programs, screen interfaces |
| Format | Self-paced reference. No weekly sessions, demo counts or design-exercise lists |

### Overlap that remains

Prompting, structured output, tool calling, hybrid search and reranking, agent loops, checkpoints, human approval, multi-agent patterns, memory, evaluation, prompt caching, observability and cost are shared subjects. Any credible curriculum covers them. The capstone subjects in 10.3 to 10.7 still overlap too. Only the framing differs, so if distance matters most there, choose different example systems.

This compares the two outlines only. It is not a legal view on originality.

## D. Quality assessment

| Measure | Result |
|---|---|
| Chapters | 10 |
| Topics | 78 (the current roadmap has 70) |
| Coverage | All 70 current topics are mapped. 13 topics are new |
| Duplicates | Eight overlap clusters merged |
| Smallest and largest chapter | 5 topics (chapter 2), 10 topics (chapters 3, 5, 9) |

**Near neighbours that need a clear boundary when written:** 4.3 and 9.4 (repeating effects against keeping a service up), 4.7 and 8.6 (asking a person against enforcing a rule), 4.6 and 8.7 (speaking a protocol against trusting what answers), 6.1 and 9.7 (provider prompt cache layout against your own result caches), 7.7 and 9.2 (coordination failures against the general taxonomy).

**Progression.** A first draft put agent trajectory evaluation and simulated environments in chapter 2, before agents existed, so they moved to 5.9 and 5.10. Two forward references remain. Approval (4.7) relies on a durable pause that 5.4 explains, and the threats in chapter 8 are relevant from chapter 4 onward, so chapters 1 and 4 should carry a short warning and a link.

**Accessibility.** Chapters 1 to 3 assume general backend experience only.

**Depth.** This is an outline. Depth is decided when the notes are written, and each topic should meet the track's existing completion standard: explain it, design it, build it, test it and reason about its failure, security and cost.

**Relevance for 2027 and beyond.** Not verified. The reasoning behind this draft has a knowledge cutoff of January 2026 and no web access. Review 1.6, 4.5, 4.6 and 10.8 against current practice first, since they depend most on how models and protocols have moved.

## What adopting this involves

- 13 new notes to write, and the notes behind merged or split topics to rewrite.
- Folder names and URLs change with chapter numbers. That costs nothing while the branch is unpublished, and needs redirects afterwards.
- Progress is stored by topic slug, so renamed slugs would lose saved ticks after release.
- XP currently gives 2x to every chapter numbered 8 or higher. With ten chapters that rule should apply to chapter 10 only.
- The AI Infrastructure track is unaffected.
