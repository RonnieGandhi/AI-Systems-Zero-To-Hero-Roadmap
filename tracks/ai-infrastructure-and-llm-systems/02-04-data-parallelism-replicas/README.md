# Data parallelism and replica-based inference

> Study notes · AI Infrastructure & LLM Systems · Chapter 2: Distributed LLM Inference. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Adding replicas is the simplest way to add capacity, yet a blind load balancer can leave one replica buried in long prompts while another sits idle. Each replica also keeps its own KV cache, so where a request lands affects its cost, and losing a replica throws away work that must be redone.

## Mental model

A replica is an independent engine holding the full model, either on one GPU or on a sharded group. A router chooses one for each request. Nothing is exchanged between replicas while they execute, which is why throughput scales almost linearly and failures stay contained.

Three invariants:

1. **Replicas share the model artefact and nothing else.** Cache and queue are local.
2. **Placement decides both waiting time and cache reuse.**
3. **The fleet must still meet demand with some replicas missing.**

## How it works

### Where the split happens

The usual form is separate server processes behind a router. Some engines can also manage several data-parallel groups inside one deployment. Either way, data parallelism composes with the other layouts: each replica can itself be a tensor or pipeline parallel group.

### Routing policies

| Policy | Idea | Blind spot |
|---|---|---|
| Round robin | Next in turn | Request size and current load |
| Least outstanding requests | Fewest in flight | A 100-token and a 100,000-token request count the same |
| Least outstanding tokens | Fewest queued plus estimated tokens | Output length is unknown |
| Power of two choices | Sample two and take the less loaded | Worse than perfect knowledge, though far better than a blind pick |
| Prefix or session affinity | Return to where the cache is warm | Can create hot spots |

Load signals usually come from the engines: running requests, queue depth and KV cache utilisation. They are always a little stale. If every router picks the single least loaded replica from the same stale view, they all pile onto it. Sampling two candidates breaks that herd. Affinity is covered with [prefix caching](../03-06-prefix-caching/README.md), and router design in [request routing](../05-04-request-routing/README.md).

### Failure and failover

```mermaid
flowchart TB
    C["Clients"] --> G["Router<br/>(policy and retry budget)"]
    G --> Q{"Replica with<br/>spare capacity?"}
    Q -->|"no"| REJ["Reject early<br/>with a retry hint"]
    Q -->|"yes"| R1["Replica 1<br/>(own KV cache)"]
    Q -->|"yes"| R2["Replica 2<br/>(own KV cache)"]
    R1 -->|"load and progress"| G
    R2 -->|"load and progress"| G
    R2 -.->|"fails mid-request"| F{"Output already<br/>streamed to client?"}
    F -->|"no"| G
    F -->|"yes"| E["Return an error, or resume<br/>from prompt plus output"]
```

A process that answers a health check may still be wedged in a hung collective. Readiness should reflect progress, for example that tokens were produced recently while work was queued, or that a tiny synthetic generation completes.

A request that had not streamed anything can be retried elsewhere. Once tokens have reached the client, a retry would repeat or contradict them. The options are to surface the error or to resume by sending the prompt and the partial output, which pays for prefill again. Retries need a budget, or one failure turns into a wave of extra load on the survivors.

### Draining and rollouts

Removing a replica deliberately should look nothing like a crash. The router stops sending it new work, in-flight streams run to completion or to a deadline, and only then does the process exit. Long generations make this slow, so set the deadline explicitly and decide what happens to stragglers. During a rollout, start replacement replicas and wait until they are warm before draining old ones, because a new replica is not capacity until its weights are loaded.

## Worked example

### Sizing a pool

[SIMULATED] Assume 20 requests per second at peak and a mean request duration of 10 seconds. Little's law gives the average number in flight:

```text
in flight = arrival rate x mean duration = 20 x 10 = 200 requests
```

Assume each replica's cache pool holds 442,000 tokens and an average request occupies 4,000 tokens of it, so cache allows about 110 concurrent requests per replica. Two replicas cover 200 with little margin. Three leave room to lose one. Token throughput must be checked separately, because a pool can have enough memory and still too little bandwidth to meet its inter-token latency target.

### Why load awareness matters

[SIMULATED] Treat each of 8 replicas as a server that handles one request at a time with exponentially distributed service time `S`, at 80 percent utilisation.

```text
random placement: eight separate M/M/1 queues
  mean wait = 0.8 / (1 - 0.8) x S                = 4.0 S

one shared queue (ideal placement): M/M/8 with 6.4 offered load
  probability of waiting (Erlang C)              = about 0.46
  mean wait = 0.46 / (8 - 6.4) x S               = about 0.29 S
```

A real engine batches many requests, so these magnitudes do not transfer. The direction does: random placement strands capacity that a load-aware router can use.

```python
import random

def simulate(pick, replicas=8, load=0.8, n=200_000, seed=1):
    rng = random.Random(seed)
    free_at, now, waited = [0.0] * replicas, 0.0, 0.0
    for _ in range(n):
        now += rng.expovariate(load * replicas)   # mean service time is 1
        i = pick(rng, free_at)
        start = max(now, free_at[i])
        waited += start - now
        free_at[i] = start + rng.expovariate(1.0)
    return waited / n

def random_pick(rng, free_at):
    return rng.randrange(len(free_at))

def two_choices(rng, free_at):
    return min(rng.sample(range(len(free_at)), 2), key=free_at.__getitem__)

def least_work(rng, free_at):
    return min(range(len(free_at)), key=free_at.__getitem__)
```

### Headroom for failure

[SIMULATED] The same fleet carries 6.4 replicas of work. Losing one raises utilisation to `6.4 / 7` = 91 percent. Losing two gives `6.4 / 6` = 107 percent, so the queue grows without limit until load is shed.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Many small replicas | Contained failures and fine-grained scaling | Weights duplicated in each |
| Fewer large engines | More pooled cache per engine | Bigger blast radius and coarser scaling |
| Affinity routing | Cache reuse and faster first token | Uneven load |
| Pure load balancing | Even queues | Repeated prefill of shared prefixes |
| Warm spare replicas | Fast recovery | Idle GPUs |

Start with load-aware routing and add affinity with a load ceiling, so a popular prefix can spill to other replicas.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| One replica queues while others idle | Size-blind policy or sticky hot spot | Queue and token counts per replica | Token-aware routing and an affinity cap |
| Load multiplies after a replica dies | Immediate client retries | Retry rate against success rate | Retry budget, backoff and early rejection |
| Replica passes health checks but emits nothing | Liveness-only probe | Time since last token with work queued | Progress-based readiness |
| Answers differ between replicas | Version or configuration skew | Model digest and engine settings | Pin artefacts and roll out per pool |
| Capacity collapses during a rollout | Too many replicas restarted while others load | Ready replica count over time | Surge capacity and a limit on unavailable |
| Replicas die one after another | One pathological request retried everywhere | Request identifiers near each crash | Input limits and no retry after a crash repeats |

## Build it yourself

1. Run the simulation with each policy and compare mean and tail waits.
2. Replace exponential service times with a heavy-tailed distribution.
3. Make the router's view of load update only every few service times, and watch the least-loaded policy herd.
4. Inject a failure: remove one replica mid-run and let its requests retry. Add a retry budget and compare the recovery.

## Check your understanding

1. **Why does throughput scale nearly linearly with replicas?** They exchange nothing while executing, so no communication cost grows.
2. **Why is request count a poor load signal?** Requests differ enormously in prompt and output length.
3. **Why sample two replicas instead of always taking the best?** It avoids many routers herding onto one target on stale information, at little cost.
4. **Why is retrying a partially streamed request different?** The client already holds output that a fresh generation may contradict.
5. **What does a failover cost beyond the lost request?** The cache is gone, so the prompt must be prefilled again on another replica.
6. **How much spare capacity is enough?** Enough that the remaining replicas stay below saturation with the failures you plan to tolerate.

## Related topics

- [Single-GPU and multi-GPU inference architectures](../02-01-single-vs-multi-gpu-inference/README.md)
- [Prefix caching and shared-context reuse](../03-06-prefix-caching/README.md)
- [Request routing, model selection and workload-aware dispatch](../05-04-request-routing/README.md)
- [Replica health, failover and high-availability serving](../06-06-replica-health-failover/README.md)
- [GPU autoscaling, warm pools and scale-to-zero trade-offs](../04-06-gpu-autoscaling/README.md)

## Further reading

- Mitzenmacher, "The Power of Two Choices in Randomized Load Balancing", IEEE Transactions on Parallel and Distributed Systems, 2001.
- Dean and Barroso, "The Tail at Scale", Communications of the ACM, 2013.
