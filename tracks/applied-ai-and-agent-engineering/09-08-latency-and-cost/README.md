# Latency and unit economics measured per successful task

> Study notes · Applied AI & Agent Engineering · Chapter 9: Operating in Production. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

The bill and the response time of an agent come from factors that multiply each other: steps per run, tokens per step, retries and unit price. Because each step resends what earlier steps produced, total input grows roughly with the square of the step count. A team that trims its system prompt while oversized tool results are doubling the history is working on the wrong term.

## Mental model

Track two quantities and keep them separate.

```text
cost per successful task = (model + tool + failure handling cost) / successful tasks
task latency             = length of the critical path through the run
```

Optimise the first under a target for the second, with a floor on quality. Cost per model call is the wrong unit, because a cheaper call that causes one more step or one more failed task is not cheaper.

## How it works

### Where the tokens go

Let `S` be the stable prefix (instructions and tool schemas), `h` the average history added per step, `o` the output per step and `n` the number of steps.

```text
total input tokens  = n x S + h x n x (n - 1) / 2
total output tokens = n x o
```

The second input term is quadratic in `n`. For long runs, removing steps and limiting `h` matter more than shrinking `S`. Take all four values from [traces](../09-01-agent-observability/README.md), split by task type, before changing anything.

### Where the time goes

Each step costs time to first token (which includes any queueing), then output tokens multiplied by inter-token latency, then tool time. Input length mainly affects time to first token. Output is produced one token at a time, so long answers usually dominate a step. The serving-side view is in [throughput and latency: TTFT, inter-token latency and tokens/sec](../../ai-infrastructure-and-llm-systems/03-09-ttft-itl-throughput/README.md).

### Levers, by the term they shrink

**What each step carries.** Tool results are often the largest and most controllable part of `h`. Return only needed fields, paginate, or store the full result and return a reference with a short extract. Say in the result how to fetch more, so truncation is visible to the model. Allocate a budget per context section, as in [context assembly](../06-01-context-assembly/README.md). Load tool schemas [on demand](../04-05-large-tool-catalogues/README.md) when the catalogue is large. Compact history at thresholds rather than every step, because each [compaction](../06-02-context-compaction/README.md) costs a model call and invalidates the cached prefix.

**The number of steps.** Offer task-shaped tools, such as one call that returns an order with its shipments instead of three lookups. Let independent reads run in parallel. Do deterministic work (parsing, formatting, routing on a fixed rule) in code. Enforce [stopping conditions and budgets](../05-06-stopping-and-budgets/README.md).

**Unit price and unit time.** Use [prompt caching](../06-01-context-assembly/README.md) and [route easy work to smaller models](../09-06-model-routing/README.md). Ask for diffs, identifiers or structured fields instead of restated content. For offline work, many providers offer asynchronous batch processing at a lower price with a much longer completion window. Streaming improves perceived latency but changes neither total time nor cost.

```mermaid
flowchart TB
    T["Traces: tokens and time per span"] --> D{"What dominates?"}
    D -->|"history growth"| H["Trim results, compact"]
    D -->|"step count"| N["Coarser tools, parallel reads"]
    D -->|"fixed prefix"| P["Prompt caching, fewer schemas"]
    D -->|"output length"| O["Diffs and structured output"]
    D -->|"tool or queue time"| L["Parallelise, cache, hedge reads"]
    H --> E["Run the evaluation suite"]
    N --> E
    P --> E
    O --> E
    L --> E
    E -->|"success holds"| S["Ship behind a flag"]
    E -->|"success drops"| R["Revert"]
    S --> T
```

### Budgets at run time

Optimisation lowers the average. Budgets bound the worst case. Before each model call, check that the remaining tokens, money and time can cover the estimated input plus the maximum output. When they cannot, degrade deliberately (shorter context, smaller model, partial answer) instead of failing in the middle of an action.

### Tail latency compounds

With `n` sequential calls that are each slow with probability `p`, independently, the chance a run meets at least one slow call is `1 - (1 - p)^n`. Per-call percentiles therefore understate what users of long runs experience. A hedged request (a second copy sent after a delay) can cut the tail for side-effect-free calls, at the price of extra tokens.

## Worked example

### One run, four configurations

[SIMULATED] Assume prices in units per 1,000 tokens: input 1.0, output 5.0, cache write 1.25, cache read 0.1. The baseline run has 8 steps, `S = 5,000`, `h = 2,500` and 400 output tokens per step.

```text
configuration                steps      h    input tokens    cost in units
baseline                         8   2,500       110,000     110.0 + 16.0 = 126.0
cap tool results                 8     800        62,400      62.4 + 16.0 =  78.4
plus merged lookup tool          6     800        42,000      42.0 + 12.0 =  54.0
plus prompt caching              6     800        42,000      11.3 + 3.3 + 12.0 = 26.6
```

In the last row 9,000 tokens are written to the cache and 33,000 are read from it.

### Why success rate decides

[SIMULATED] Assume a person finishes every failed task at a cost of 1,000 units, so all tasks end successfully and cost per successful task equals the expected cost per task. The baseline agent succeeds 90% of the time and the cheapest configuration 80%.

```text
baseline : 126.0 + 0.10 x 1,000 = 226.0
cheapest :  26.6 + 0.20 x 1,000 = 226.6
```

A ten point drop in success erases a saving of almost 100 units per task. Without the failure term, the cheaper system looks about five times better.

### Latency

[SIMULATED] Assume 0.8 seconds to first token, 20 ms per output token and 1 second of tool time per step.

```text
8 steps, 400 output tokens : 8 x (0.8 + 8.0 + 1.0) = 78.4 s
6 steps, 400 output tokens : 6 x (0.8 + 8.0 + 1.0) = 58.8 s
6 steps, 200 output tokens : 6 x (0.8 + 4.0 + 1.0) = 34.8 s
```

Removing two steps saves 19.6 seconds. Halving output saves another 24. For the tail, if 2% of calls are slow, a run with 10 sequential calls meets at least one with probability `1 - 0.98^10`, about 18%.

## Trade-offs

| Technique | What it saves | What it risks |
|---|---|---|
| Truncating tool results | Input tokens | Dropping the fact the model needed |
| Compaction | Input on later steps | Lost detail and a cold prompt cache |
| Parallel tool calls | Latency | Wasted work and ordering bugs when calls depend on each other |
| Smaller model | Price and time per call | Lower success rate and more steps |
| Hedged requests | Tail latency | Duplicate tokens, unsafe with side effects |
| Coarser tools | Steps | Less flexibility and larger single results |
| Tighter output limit | Cost and time | Truncated output that has to be retried |

Change one thing at a time and judge it on cost per successful task, not on tokens alone.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Spend jumps with flat traffic | Retry storm, loop, larger tool results or lost cache | Tokens per run by step, cached share | Per-run budgets and alerts on per-run cost |
| p99 far above p50 | Very long outputs, many steps or one slow tool | Critical path of the slowest runs | Per-step deadlines, output limits |
| Cost fell and complaints rose | Truncation or a model change removed needed information | Success rate by task slice | Gate each optimisation on evaluation |
| Answers cut off mid-sentence | Output limit reached | Finish reason on the model span | Raise the limit for that task or ask for a shorter format |
| An optimisation shows no effect | It targeted a term that does not dominate | Share of tokens and time by span kind | Measure first |

## Build it yourself

Write a cost ledger that wraps a fake model and records tokens, time and outcome per step. Run a fixed set of tasks, then inject a tool that returns fifty times more data on one call in ten. Measure input tokens per step, cost per successful task and the latency distribution. Add truncation with a fetch-more tool and compare.

## Check your understanding

1. **Why does total input grow quadratically with steps?** Every step resends the history that all previous steps added.
2. **Why measure cost per successful task?** It charges for failures and extra steps, which per-call cost hides.
3. **What does streaming improve?** The time until the user sees something. Total time and cost are unchanged.
4. **Why can compaction raise cost in the short term?** It needs a summarisation call and invalidates the cached prefix.
5. **When are parallel tool calls safe?** When the calls are independent, and preferably read-only.
6. **Why do agents feel tail latency more than single calls?** Many sequential calls give many chances to hit a slow one.

## Related topics

- [Tracing one run end to end across model calls, tools and agents](../09-01-agent-observability/README.md)
- [Response, semantic and retrieval caches: correctness and invalidation](../09-07-result-caching/README.md)
- [Model routing and cascades with quality guards](../09-06-model-routing/README.md)
- [Context assembly: priority, ordering, provenance and cache-friendly layout](../06-01-context-assembly/README.md)
- [Termination: budgets, loop detection and verified completion](../05-06-stopping-and-budgets/README.md)
- [Throughput and latency: TTFT, inter-token latency and tokens/sec](../../ai-infrastructure-and-llm-systems/03-09-ttft-itl-throughput/README.md)

## Further reading

- Dean and Barroso, "The Tail at Scale", Communications of the ACM, 2013.
