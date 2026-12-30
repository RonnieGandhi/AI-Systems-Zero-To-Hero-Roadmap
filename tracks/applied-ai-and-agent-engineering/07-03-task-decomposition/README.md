# Task graphs: decomposition, dependencies, scheduling and aggregation

> Study notes · Applied AI & Agent Engineering · Chapter 7: Concurrency and Delegation. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An agent splits a quarterly report into sales, cost and support sections and runs them in parallel. Each section picks its own idea of "the quarter", one by calendar and one by the last ninety days, and the summary adds numbers that do not belong together. Decomposition is only safe when the dependencies, including the shared decisions, are written down.

## Mental model

A decomposed task is a directed acyclic graph. Each node is a unit of work with declared inputs and outputs. An edge means one node needs something another produces. Aggregation is a node too, with its own inputs, checks and failure modes.

Two invariants matter:

1. **Every input a node needs comes through an edge or the original request.** Nothing is assumed to be common knowledge.
2. **A node runs only when all its dependencies have succeeded**, or when the graph states what to do if they have not.

## How it works

### Cut along seams

| Split by | Example | Aggregation is mostly |
|---|---|---|
| Data partition | One node per repository or month | Merge by key |
| Aspect | Security, performance and style review | Union with de-duplication |
| Stage | Extract, analyse, write | The last stage |
| Hypothesis | One node per possible root cause | Selection based on evidence |

A good node can be checked on its own, needs little context from its siblings and fits comfortably in one agent run. Decisions that several nodes depend on, such as the date range, currency or definition of "active user", become an upstream node whose output they all consume.

### Represent the graph as data

```mermaid
flowchart LR
    S["Fix scope:<br/>period, currency"] --> A["Fetch sales"]
    S --> B["Fetch costs"]
    S --> C["Fetch tickets"]
    A --> D["Analyse sales"]
    B --> E["Analyse costs"]
    D --> V{"Coverage and<br/>consistency checks"}
    E --> V
    C --> V
    V -->|"pass"| F["Aggregate"]
    V -->|"gap or conflict"| R["Re-run named node<br/>or disclose"]
    R -->|"re-run"| V
    R -->|"disclosed gap"| F
    F --> O["Report"]
```

A planner may propose the graph, but code should validate it before anything runs.

```python
from collections import deque

def topo_order(nodes):                      # nodes: {id: [dependency ids]}
    missing = {d for deps in nodes.values() for d in deps} - nodes.keys()
    if missing:
        raise ValueError(f"unknown dependencies: {sorted(missing)}")
    waiting = {n: len(set(deps)) for n, deps in nodes.items()}
    users = {n: [m for m, deps in nodes.items() if n in deps] for n in nodes}
    ready = deque(n for n, k in waiting.items() if k == 0)
    order = []
    while ready:
        n = ready.popleft()
        order.append(n)
        for m in users[n]:
            waiting[m] -= 1
            if waiting[m] == 0:
                ready.append(m)
    if len(order) != len(nodes):
        raise ValueError("cycle in plan")
    return order
```

At run time the same bookkeeping gives the ready set, which can be dispatched in parallel as in [Concurrent branches: fan-out limits, backpressure and shared budgets](../07-04-concurrent-branches/README.md). Persist each node's status and output, so a restart or a retry redoes only what is needed.

A structurally valid graph can still be a poor plan. Before running it, also check that every node has an acceptance test, that every output is consumed or appears in the final result, and that node count and depth are within limits. An output nobody reads is wasted spend. A requirement of the request that maps to no node is a gap that per-node checks will not notice.

Key each stored node output by a hash of its inputs, its definition and, where it reads live data, the version of that data. A replan or retry can then reuse results whose key is unchanged and rerun only what is affected.

### Failure propagates along edges

When a node fails after its retries, its dependants have three options: skip and report, run with a declared gap, or substitute a fallback. Choose per edge when the graph is built. The worst option is easy to get by accident: the dependant receives an empty value and treats it as "nothing to report".

### Graphs that grow

Some work is only known at run time: list the affected services, then analyse each. A map node expands into one child per item. Bound it. State the maximum number of children and what happens to the rest, and apply the parent's budget to the whole expansion.

### Aggregation

Use code wherever the combination has a rule: concatenate, join on a key, sum, take the maximum, count votes. Use a model where judgement is needed to synthesise prose, and give it structured inputs.

```json
{"node": "analyse_costs", "status": "ok", "period": "2026-Q1", "currency": "EUR",
 "claims": [{"text": "Storage spend rose", "evidence": ["cost-export:row-214"]}],
 "gaps": ["Two accounts have no tags"]}
```

Before synthesis, check that all expected nodes reported, that shared fields such as `period` and `currency` agree and that duplicate claims are merged. Conflicts should be surfaced, not quietly resolved by whichever sentence the model found more convincing.

When results exceed the context window, reduce in levels: summarise groups, then summarise the summaries. Each level loses detail, so carry evidence references upward.

Retrieval queries are decomposed with the same ideas, on a smaller scale, in [Query understanding: rewriting, decomposition and source routing](../03-05-query-rewriting-routing/README.md).

## Worked example

### The critical path

[SIMULATED] Assume these node durations for the graph above, with unlimited concurrency.

```text
scope 5 s | fetch sales 20, costs 35, tickets 15 | analyse sales 30, costs 20 | aggregate 25

path via sales    = 5 + 20 + 30 + 25 = 80 s
path via costs    = 5 + 35 + 20 + 25 = 85 s   critical path
path via tickets  = 5 + 15 + 25      = 45 s
total work        = 150 s
```

Making the cost fetch 10 s faster does not save 10 s. The cost path drops to 75 s, the sales path becomes critical at 80 s and the run improves by only 5 s. Measure the path before optimising a node.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Fine-grained nodes | Cheap retries and parallelism | Hand-off loss and orchestration overhead |
| Coarse nodes | Shared context inside the node | A failure redoes more work |
| Static graph | Predictable, reviewable and testable | Cannot react to surprises |
| Dynamic expansion | Fits the actual data | Unbounded cost if not capped |
| Model synthesis | Handles nuance | Can blend or invent claims |

Decompose until each node can be verified, then stop.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Sections disagree on basics | Shared decision not modelled | Parameters each node used | Add an upstream scope node |
| Run never finishes | Cycle or dependency on a missing node | Validation of the plan | Reject invalid graphs before start |
| Report silently lacks a section | Empty output treated as success | Node statuses at aggregation | Explicit status and coverage check |
| Unsupported statements in the summary | Synthesiser filling gaps | Claims without evidence | Require references and verify them |
| Cost spikes on some inputs | Unbounded map expansion | Child count per run | Cap, sample or ask |

## Build it yourself

Implement the report graph with functions standing in for agents.

1. Validate and schedule it, persisting node outputs.
2. Inject a failure in one fetch and try each propagation option.
3. Inject a hidden assumption by letting two nodes choose their own period, then add the consistency check and the scope node.
4. Measure wall-clock time against the critical path and record how much a retry redoes.

## Check your understanding

1. **Why model shared decisions as nodes?** So every consumer uses the same value and the dependency is visible.
2. **What does a cycle in a plan mean?** No valid execution order exists, so the plan must be rejected.
3. **What determines the minimum running time of a graph?** Its longest path by duration.
4. **When should aggregation be code and when a model?** Code when there is a rule for combining, a model when judgement and prose are needed.
5. **Why is an empty result from a failed node dangerous?** It reads as "nothing found" to whatever consumes it.
6. **Why cap a map step?** The number of items is data-dependent and can be far larger than expected.

## Related topics

- [Reactive loops, explicit plans and fixed graphs: choosing the control flow](../05-02-control-flow-choices/README.md)
- [Delegation topologies: orchestrators, specialists, handoffs and subagents](../07-02-delegation-topologies/README.md)
- [Concurrent branches: fan-out limits, backpressure and shared budgets](../07-04-concurrent-branches/README.md)
- [Execution state machines with guarded transitions](../05-03-agent-state-machines/README.md)
- [Query understanding: rewriting, decomposition and source routing](../03-05-query-rewriting-routing/README.md)

## Further reading

- Kahn, "Topological sorting of large networks", Communications of the ACM, 1962.
- Zhou et al., "Least-to-Most Prompting Enables Complex Reasoning in Large Language Models", ICLR 2023.
- Khot et al., "Decomposed Prompting: A Modular Approach for Solving Complex Tasks", ICLR 2023.
