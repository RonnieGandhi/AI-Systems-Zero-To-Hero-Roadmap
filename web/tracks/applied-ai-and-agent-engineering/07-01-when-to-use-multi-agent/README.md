# The case for a second agent: isolation and parallelism against coordination cost

> Study notes · Applied AI & Agent Engineering · Chapter 7: Concurrency and Delegation. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A team splits one assistant into a researcher, a writer and a reviewer. Latency and spend rise, and the writer confidently recommends an option the researcher had already ruled out, because that detail never made it into the hand-off. Splitting work across agents buys isolation and parallelism at the price of information. It is worth doing only when you can name what you are buying.

## Mental model

A multi-agent system is several model contexts that do not share a context window. Whatever one knows reaches another only through a message, or through a shared record that the other reads. Every boundary between them is a lossy channel. Whatever one agent learned and did not write down in one of those places is gone for the others.

So the question is not whether specialists sound sensible. It is whether **the benefit of a separate context exceeds the cost of what is lost crossing into it**.

## How it works

### What makes something a separate agent

A different system prompt with a job title is not much of a boundary. The boundaries that matter are:

- its own context window and history,
- its own tools and permissions,
- possibly its own model,
- its own lifecycle, budget and failure.

If none of these differ, you have one agent with several prompts, and a plain function calling a model is usually simpler.

### Reasons that hold up

**Context isolation.** A subtask reads a great deal and needs to return little. A search subagent can wade through long documents and return a page of findings, leaving the main context clean.

**Real parallelism.** Several parts have no dependency on each other, such as reviewing separate modules or gathering facts from separate sources.

**Separation of privilege.** The agent that reads untrusted web pages has no write tools. The agent that can act receives only structured, validated fields from it. The split reduces what injected text can reach, though free-text messages can still carry it.

**Independent checking.** A reviewer with a fresh context is not anchored on the author's reasoning. It helps most when it can also run checks, and less when it is the same model reading the same claims.

**Different cost or capability needs.** A cheap model can do bulk classification while a stronger one makes the judgement.

### Reasons that do not

- Mirroring a human organisation chart. Models do not have the constraints that made those roles necessary.
- A single prompt that has grown unwieldy. Load instructions and tools when relevant instead, as in [Large tool catalogues: discovery, on-demand loading and code as the calling interface](../04-05-large-tool-catalogues/README.md).
- Tightly coupled work, such as editing interdependent files, where each decision constrains the next.
- Expecting more agents to mean more intelligence. Agents from the same model tend to share blind spots.

### The costs

Each boundary adds tokens to restate the task, latency to wait, a new place for errors and a new message format to keep compatible. Parallel agents can also make incompatible decisions that nobody sees until the outputs are combined. Debugging means reconstructing several histories and the order in which they interacted.

### A decision path

```mermaid
flowchart TB
    T["Task"] --> A{"Can one agent with good tools<br/>meet quality, speed and safety needs?"}
    A -->|"yes"| S["Stay with one agent"]
    A -->|"not sure"| M["Measure a single-agent baseline first"]
    M --> A
    A -->|"no"| B{"Which limit did it hit?"}
    B -->|"context flooded by side work"| I["Add subagents that return summaries"]
    B -->|"independent parts, too slow"| P["Fan out in parallel"]
    B -->|"risky input near powerful tools"| Q["Split by privilege"]
    B -->|"missed errors"| V["Add a verifier with checks"]
    B -->|"missing knowledge or tools"| S2["Fix retrieval or tools, not topology"]
```

Start with the smallest change that addresses the measured limit. Most designs that need a second agent need exactly one, called like a tool.

## Worked example

### What isolation can save

[SIMULATED] Assume a main agent has 10 steps left after a research phase. The raw research material is 50,000 tokens and a good summary is 2,000 tokens. Doing the research inline costs 60,000 input tokens. A subagent spends 120,000 on it, because it must rediscover background that the main agent already holds.

```text
done inline:   60,000 + (50,000 x 10)    = 560,000 input tokens
delegated:     120,000 + (2,000 x 10)    = 140,000 input tokens
```

The saving exists because the raw material would otherwise be re-read on every later step. With only one step left, delegation would cost more (122,000 against 110,000).

### What hand-offs can lose

[SIMULATED] Assume each hand-off carries everything the receiver needs with probability 0.95, independently.

```text
1 hand-off:   0.95      = 95%
4 hand-offs:  0.95 ^ 4  = 81%
8 hand-offs:  0.95 ^ 8  = 66%
```

The inputs are invented, but the shape matters. Long chains of agents passing prose accumulate loss, which argues for few boundaries and for passing structured data and references to source material.

## Trade-offs

| Topology | You gain | You pay | Fits |
|---|---|---|---|
| One agent with tools | Shared context, simple tracing | Context fills and work is serial | Most tasks |
| One agent plus subagents as tools | Isolation with a single owner | Summaries can omit things | Research and search heavy work |
| Fixed pipeline of agents | Clear stages and checks | Rigid, and early errors flow on | Stable multi-stage processes |
| Orchestrator with parallel workers | Speed and breadth | Cost and merge conflicts | Independent subtasks |
| Peers talking freely | Flexibility | Hard to bound or debug | Rarely worth it in production |

Prefer a single owner of the final answer. It gives one place to apply policy, budgets and verification.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| No better than one agent, much dearer | No real limit was being addressed | Baseline on the same cases | Collapse back to one agent |
| Constraint ignored by a worker | Not included in the delegation | The exact message the worker received | Structured task contract with constraints |
| Outputs contradict each other | Coupled work done in parallel | Shared assumptions between subtasks | Decide shared choices first, then fan out |
| Agents keep handing work back and forth | No owner or exit rule | Hand-off trace | One orchestrator and a hop limit |
| Injected text spreads | Free-text messages trusted by receivers | Provenance of the message | Typed fields, validation and privilege split |

## Build it yourself

Take a research-and-summarise task with 20 questions that have known answers.

1. Build the single-agent version and score it.
2. Add one search subagent that returns findings with source references.
3. Inject a failure by omitting one user constraint from the delegation message and see whether anything catches it.
4. Compare quality, total input tokens, wall-clock time and the time it takes you to diagnose a wrong answer.

Keep the multi-agent version only if it wins on something you care about by a margin that survives repeated runs.

## Check your understanding

1. **What is the basic cost of an agent boundary?** Information that was not put in the message is unavailable on the other side.
2. **Name two sound reasons to split.** Context isolation and independent parallel work. Privilege separation and independent checking also qualify.
3. **Why is a persona prompt not enough to call something a separate agent?** Without different context, tools or lifecycle there is no real boundary.
4. **Why is tightly coupled work a poor fit for parallel agents?** Each would make choices the others depend on without seeing them.
5. **What should you build before a multi-agent design?** A single-agent baseline with measurements on representative cases.
6. **When does delegation cost more tokens than it saves?** When the raw material would be re-read so few times that the subagent's extra overhead outweighs the re-reading it avoids.

## Related topics

- [Delegation topologies: orchestrators, specialists, handoffs and subagents](../07-02-delegation-topologies/README.md)
- [Concurrent branches: fan-out limits, backpressure and shared budgets](../07-04-concurrent-branches/README.md)
- [Contracts between agents: messages, artefacts and verifiable handoffs](../07-05-agent-contracts/README.md)
- [Deadlock, livelock and failure propagation, with recovery](../07-07-coordination-failures/README.md)
- [Task success as checkable outcomes with quality, latency and cost budgets](../02-01-evaluation-design/README.md)

## Further reading

- Cemri et al., "Why Do Multi-Agent LLM Systems Fail?", arXiv, 2025.
