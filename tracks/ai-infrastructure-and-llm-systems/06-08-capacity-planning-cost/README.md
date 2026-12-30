# Capacity planning, performance modelling and inference cost attribution

> Study notes · AI Infrastructure & LLM Systems · Chapter 6: AI Infrastructure Reliability & Observability. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

GPUs are reserved ahead of demand, and "requests per second" is not a unit of work for an LLM. Provision too little and queues grow without bound. Provision too much and expensive hardware idles. Then someone asks what each team's traffic costs, and a bill per node does not answer it.

## Mental model

Capacity planning compares **demand**, the arrival rate and its token distributions, with **supply**, what one replica delivers while still meeting its latency target. A replica can run out of prefill time, decode throughput or KV memory, and whichever runs out first sets the replica count. A model is useful when it predicts which one, and is corrected by measurement afterwards.

## How it works

### Describe demand

Record peak arrival rate, not the daily average, together with distributions of prompt length, cached prompt share and output length, split by priority class. A change in mix, such as longer outputs after a model upgrade, changes capacity with no change in request rate.

### Measure supply

Benchmark one replica with a replayed, production-shaped trace and raise the load until the latency objective fails. Record the sustained prefill and decode token rates at that point and the KV token capacity. Peak throughput with no latency bound is not a planning number, and neither is a result from uniform short prompts.

### A first-order model

```text
prefill load     = rate x uncached_input_tokens              tokens/s
decode load      = rate x output_tokens                      tokens/s
replicas busy    = prefill load / prefill_rate + decode load / decode_rate
in flight        = rate x time_in_system                     (Little's law)
KV tokens needed = in flight x average context per request
```

The plan is the larger of the time-based and memory-based replica counts, each divided by a target utilisation, plus spares for failures. Adding prefill and decode time linearly ignores how they share iterations, so treat it as an estimate and check it against a load test.

Utilisation targets exist because waiting time rises steeply as a server approaches saturation, and arrivals are bursty. Headroom must also cover the time to add capacity, which includes obtaining a node and loading a model. See [autoscaling and warm pools](../04-06-gpu-autoscaling/README.md).

```mermaid
flowchart LR
    D["Demand<br/>(rate, token mix)"] --> M["Capacity model"]
    B["Replica benchmark<br/>at latency target"] --> M
    M --> P["Replica plan<br/>plus spares"]
    P --> F["Fleet"]
    F --> T["Measured usage<br/>and latency"]
    T -->|"refit when wrong"| M
    T --> A["Attribution"]
    F -->|"GPU hours billed"| A
    A --> R{"Attributed plus idle<br/>equals the bill?"}
    R -->|"no"| X["Find lost or double<br/>counted usage"]
    X --> A
```

### Three horizons

The same model feeds decisions with very different lead times.

| Horizon | Lever | What the model must supply |
|---|---|---|
| Immediately | Admission limits and batch shedding | Safe concurrency per replica |
| Shortly ahead | Autoscaling and warm pools | Replicas needed at the current mix, and the time to add one |
| Weeks to months | Reservations and procurement | Token growth by model and the hardware that will serve it |

Keep scenarios next to the forecast: a zone lost at peak, a new release with longer outputs, a large tenant arriving and a drop in cache hit rate. Each is only a change of inputs to the same few lines of arithmetic, which is the best reason to keep the model simple enough to rerun. When a prediction misses, record which input was wrong. That history tells you which assumptions deserve monitoring.

### Attributing cost

The real cost is GPU time and memory held over time. Token counts are a proxy. A practical method allocates each engine step's cost to the requests in it, weighted by the tokens each one processed:

```python
def attribute(steps, cost_per_second, prefill_weight, decode_weight):
    charged = defaultdict(float)
    for step in steps:
        shares = defaultdict(float)
        for item in step.items:          # one entry per request in the step
            shares[item.tenant] += (item.prefill_tokens * prefill_weight
                                    + item.decode_tokens * decode_weight)
        total = sum(shares.values())
        for tenant, share in shares.items():
            charged[tenant] += step.duration_s * cost_per_second * share / total
    return charged
```

Here `prefill_tokens` counts only tokens that were actually computed, so callers benefit from cache hits, although cached blocks still occupy KV memory.

Everything not charged is **idle cost**: empty replicas, failure spares and warm pools. Decide openly whether the platform absorbs it or spreads it across tenants, and reconcile the total against the bill. If long contexts are what limit capacity, add a term for KV block-seconds, or tenants holding large contexts while generating little will be undercharged. Records for billing need the durability discussed in [audit and attribution](../07-08-audit-and-attribution/README.md).

## Worked example

[SIMULATED] Assume a peak of 20 requests/s, 3,000 input tokens of which half are cached, 500 output tokens and 12 s in the system. One replica sustains 30,000 prefill tokens/s or 4,000 decode tokens/s at the target, and holds 200,000 KV tokens. Ignore memory saved by shared prefixes.

```text
prefill = 20 x 1,500 = 30,000 tokens/s  = 1.0 replica of time
decode  = 20 x 500   = 10,000 tokens/s  = 2.5 replicas of time
time bound at 70% target  = 3.5 / 0.70  = 5.0 replicas

in flight   = 20 x 12                   = 240 requests
KV tokens   = 240 x (3,000 + 250)       = 780,000
memory bound at 80% target = 780,000 / (200,000 x 0.80) = 4.9 replicas

plan = max(5.0, 4.9) rounded up, plus 1 spare = 6 replicas
```

With a replica cost of 10 units per hour, six replicas cost 60 units per hour.

```text
tokens per hour at peak        = 20 x 3,500 x 3,600 = 252 million
cost per million tokens        = 60 / 252  = 0.24 units
if average load is 40% of peak = 60 / 100.8 = 0.60 units
output versus uncached input   = (1/4,000) / (1/30,000) = 7.5 times the GPU time
```

Utilisation changes unit cost far more than most kernel optimisations would.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Generous headroom | Latency survives bursts and failures | Idle cost |
| Aggressive utilisation | Low unit cost | Queueing during any surprise |
| Committed capacity | Availability and often a lower rate | Paying for it whether used or not |
| On-demand capacity | Follows demand | Lead time and possible unavailability |
| Token-based pricing | Simple for callers | Hides differences in KV memory use |
| GPU-time attribution | Closer to real cost | Needs step-level accounting |

Commit to the steady base of demand, absorb variation with flexible capacity and move deferrable batch work into troughs.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Queues at loads the plan allowed | Benchmark mix unlike production | Token length distributions | Re-benchmark with a replayed trace |
| Capacity shrinks with flat traffic | Longer outputs or fewer cache hits | Tokens per request and hit rate | Refit the model and alert on mix drift |
| Preemptions before compute is busy | Memory bound was ignored | KV occupancy at peak | Size for KV tokens or shorten context |
| Scale-up arrives too late | Lead time exceeds the burst | Time from trigger to ready | More warm headroom or forecast-based scaling |
| Attributed cost differs from the bill | Idle, failed or cancelled work missing | Reconciliation by category | Record every step, including aborted requests |

## Build it yourself

Implement the model as a short script, then test it against a queueing simulator.

1. Generate arrivals with a variable rate and long-tailed lengths.
2. Compare predicted replicas with what the simulator needs to meet a queue-time target.
3. Inject failures: double the output lengths, halve the cache hit rate and remove one replica at peak.
4. Attribute simulated cost to three tenants and check that charged plus idle equals the total.

## Check your understanding

1. **Why is request rate alone useless for sizing?** Work per request varies with prompt, cache and output tokens.
2. **What are the usual binding constraints?** Prefill time, decode throughput and KV memory.
3. **Why does an output token usually cost more than an input token?** Decode processes far fewer tokens per second than prefill.
4. **Why reconcile attribution with the bill?** It exposes idle capacity and work that was never recorded.
5. **Why plan from peak rather than average?** Queues form during peaks, and capacity cannot be added instantly.

## Related topics

- [Throughput and latency: TTFT, inter-token latency and tokens/sec](../03-09-ttft-itl-throughput/README.md)
- [GPU autoscaling, warm pools and scale-to-zero trade-offs](../04-06-gpu-autoscaling/README.md)
- [Token-, request-, queue- and model-level metrics](../06-04-serving-metrics/README.md)
- [Audit logging and usage attribution across tenants](../07-08-audit-and-attribution/README.md)
- [Training cost modelling and cluster utilisation](../08-09-training-cost-modelling/README.md)

## Further reading

- Little, "A Proof for the Queuing Formula: L = λW", Operations Research, 1961.
- Harchol-Balter, "Performance Modeling and Design of Computer Systems", Cambridge University Press, 2013.
