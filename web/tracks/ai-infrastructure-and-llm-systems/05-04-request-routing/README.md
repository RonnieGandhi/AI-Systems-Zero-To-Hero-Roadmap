# Request routing, model selection and workload-aware dispatch

> Study notes · AI Infrastructure & LLM Systems · Chapter 5: Model Serving Platforms. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

LLM requests differ in cost by orders of magnitude, and replicas are not interchangeable because each holds its own KV cache and loaded adapters. Round-robin balances request counts, not work, and scatters requests that could have reused a cached prefix. A router has to place each request using load information that is already slightly out of date, without piling everything onto whichever replica looked best a moment ago.

## Mental model

Routing is two decisions. **Model selection** decides which pool may serve a request, from the requested model name, tenant policy and capability needs such as context length. **Dispatch** decides which replica in that pool gets it, from three signals: how much work the request brings, how much work each replica already has and what each replica already holds in cache. Locality and balance pull against each other, so a good policy prefers locality until balance suffers.

## How it works

### Selecting the pool

Most platforms route on an explicit model or alias, then apply policy: is this tenant allowed, does the context fit, does the pool support the requested adapter, modality or structured output mode. Choosing a model from the content of the task is an application concern with its own quality risks, covered in [model selection and routing](../../applied-ai-and-agent-engineering/07-06-model-routing/README.md). The infrastructure job is to execute that decision and report which model served it.

### Estimating the work

A router can count or estimate prompt tokens before dispatch. Output length is unknown, so use `max_tokens` as the bound or a running average per route. A simple work estimate is:

```text
work = (prompt_tokens - cached_tokens) x prefill_cost
     + expected_output_tokens x decode_cost
```

The two cost weights come from measuring your own engine. [Prefill and decode](../03-02-prefill-and-decode/README.md) explains why they differ.

### Load signals

Outstanding requests is the easy signal and a weak one. Outstanding tokens, engine queue depth and KV cache occupancy are better. The router can track what it has sent itself, instantly but blind to other routers, or read replica reports, complete but stale.

Staleness causes herding: every router sees the same idle replica and sends it everything. **Power of two random choices** avoids this cheaply. Pick two replicas at random and use the less loaded one. Random sampling keeps routers from converging on one target while still steering away from busy replicas.

### Locality

If many requests start with the same long prefix, sending them to the same replica lets [prefix caching](../03-06-prefix-caching/README.md) skip most of the prefill. Common approaches are hashing the first blocks of the prompt onto a consistent hash ring, keeping an approximate prefix tree per replica in the router, and asking replicas to publish which blocks they hold. Adapter affinity is the same idea for loaded LoRA weights.

The risk is a hot key. A simplified bounded-load rule keeps affinity only while the preferred replica is not far above average:

```python
def dispatch(request, replicas):
    eligible = [r for r in replicas if r.ready and r.can_serve(request)]
    if not eligible:
        raise NoCapacity("no replica fits this request")

    mean_load = sum(r.load for r in eligible) / len(eligible)
    preferred = ring.lookup(prefix_key(request), eligible)
    # the floor keeps affinity when the pool is nearly idle
    if preferred.load <= max(IDLE_LOAD, 1.25 * mean_load):
        return preferred

    pair = random.sample(eligible, min(2, len(eligible)))
    return min(pair, key=lambda r: r.load)
```

Here `load` is outstanding estimated work, increased on dispatch and reduced on completion, cancellation or failure. Missing one of those decrements makes a replica look busy forever.

```mermaid
flowchart TB
    Q["Request"] --> P["Resolve model and policy"]
    P --> F{"Any eligible replica<br/>with room?"}
    F -->|"no"| W["Bounded queue<br/>or reject"]
    F -->|"yes"| H["Prefix key lookup"]
    H --> B{"Preferred replica<br/>within load bound?"}
    B -->|"yes"| R1["Replica with warm prefix"]
    B -->|"no"| R2["Less loaded of two<br/>random replicas"]
    R1 --> S["Chosen replica streams response"]
    R2 --> S
    S -.->|"load and cache reports"| H
    S -.->|"fails before first token, retry once"| F
    W -->|"capacity frees up"| F
```

### Routable units

In sharded serving, the routable unit is a whole tensor-parallel group, not a GPU. In [disaggregated serving](../03-08-disaggregated-prefill-decode/README.md) the router or scheduler chooses a prefill worker and a decode worker and must consider the cost of moving KV cache between them. New replicas need a slow start: a pure least-loaded policy floods an empty, cold replica the moment it appears.

## Worked example

[SIMULATED] Assume 100 tenants with equal traffic, each with its own 2,000-token system prompt, 100 unique tokens per request, 4 replicas, and room on each replica for 40 system prompts.

```text
random dispatch:
  each replica sees all 100 prefixes but holds 40      hit rate about 40%
  tokens prefilled per request = 100 + 0.6 x 2000 = 1,300

prefix-key dispatch:
  each replica sees about 25 prefixes, all fit         hit rate near 100%
  tokens prefilled per request = 100 after warm-up
```

The gap depends on the assumptions. With one shared system prompt, every replica warms it quickly and affinity buys little. With one tenant sending half the traffic, the load bound spills part of that tenant onto other replicas, which then cache the same prefix.

## Trade-offs

| Policy | Strength | Weakness |
|---|---|---|
| Round-robin | Trivial and stateless | Ignores request size and cache |
| Least outstanding requests | Cheap load awareness | Treats a long prompt like a short one |
| Least outstanding work | Tracks real cost better | Needs estimates and reliable decrements |
| Two random choices | Resists herding with stale data | Slightly worse than a perfect global view |
| Prefix-key affinity | High cache reuse | Hot keys and uneven load without a bound |
| Central scheduler with full state | Best placement decisions | A scaling bottleneck and failure point |

Start with two choices on outstanding work. Add prefix affinity once you can measure prompt overlap and cache hit rate, because affinity without shared prefixes only adds imbalance.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| One replica hot while others idle | Hot prefix key or sticky sessions | Requests and tokens per replica by key | Bound the load and allow spill-over |
| Load oscillates between replicas | Herding on stale reports | Age of load data at decision time | Random sampling and local in-flight accounting |
| Replica receives nothing over time | Load counter never decremented | Router counter against engine running count | Decrement on every exit path and reconcile periodically |
| Cache hit rate collapses after scaling | Key remapping on membership change | Fraction of keys moved | Consistent hashing, not modulo |
| Long prompts fail on some replicas | Pool mixes different context limits | Per-replica capability report | Filter on eligibility or split the pool |
| Latency spike when a replica joins | Cold replica takes a burst | Share of traffic in its first minute | Slow start and pre-warm common prefixes |

## Build it yourself

Write a discrete-event simulator with several replicas, each with a work queue and a small LRU prefix cache.

1. Generate requests with a skewed tenant distribution and widely varying lengths.
2. Compare round-robin, two choices and bounded prefix affinity on the same trace.
3. Inject failures: delay load reports, add a cold replica mid-run, make one tenant suddenly dominant and drop completion events so counters drift.
4. Record per-replica work imbalance, cache hit rate and the distribution of queue time.

## Check your understanding

1. **Why is request count a poor load signal for LLMs?** One request with a long prompt and long output can cost as much as many short ones.
2. **What problem does choosing between two random replicas solve?** Routers with the same stale view no longer all pick the same replica.
3. **Why bound prefix affinity?** A popular prefix would otherwise overload one replica while others sit idle.
4. **When does prefix routing add little?** When prompts share no long prefix, or when a few shared prefixes fit on every replica anyway.
5. **What must happen when a request is cancelled?** Its estimated work must be removed from the router's load for that replica.

## Related topics

- [Prefix caching and shared-context reuse](../03-06-prefix-caching/README.md)
- [Admission control, queueing and backpressure](../03-10-admission-control-backpressure/README.md)
- [Multi-model serving, GPU sharing and consolidation](../05-05-multi-model-serving/README.md)
- [Rate limits, quotas, priority classes and admission policies](../05-07-rate-limits-and-priorities/README.md)
- [Replica health, failover and high-availability serving](../06-06-replica-health-failover/README.md)

## Further reading

- Mitzenmacher, "The Power of Two Choices in Randomized Load Balancing", IEEE Transactions on Parallel and Distributed Systems, 2001.
- Mirrokni, Thorup and Zadimoghaddam, "Consistent Hashing with Bounded Loads", SODA 2018.
