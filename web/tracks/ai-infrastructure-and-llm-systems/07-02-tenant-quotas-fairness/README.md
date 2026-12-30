# Tenant quotas, scheduling fairness and resource governance

> Study notes · AI Infrastructure & LLM Systems · Chapter 7: AI Platform Security & Multi-Tenancy. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A limit of requests per minute treats a short classification and a very long document analysis as equal. A tenant sending the second kind can take almost all of a GPU while staying inside its quota. Fair sharing needs a unit of cost, a way to charge actual usage when cost is unknown at admission, and a rule for who waits.

## Mental model

Three controls are often blurred together:

- **Quota** is a budget: how much a tenant may consume over time or hold at once.
- **Share** is a weight: how contended capacity is divided right now.
- **Priority** is an order: who goes first, and who is evicted first.

A good policy keeps three invariants. A tenant with a guaranteed share can start work within a bounded time. Idle capacity can be borrowed by someone else, which is called work conservation. Charges are settled against what actually ran, not against what was estimated.

## How it works

### Choosing a unit of cost

Count weighted tokens rather than requests:

```text
cost = w_in x uncached_input + w_cached x cached_input + w_out x output
```

Derive the weights from measurements of each model on your hardware. Output tokens usually weigh more than input tokens, because decode produces one token per sequence per step while prefill processes many at once.

Cost is a flow. KV memory is a stock, held for as long as a sequence runs. A tenant with slow, very long generations can stay under its rate limit and still occupy most of the cache, so you also need a cap on concurrent sequences or KV tokens held.

### Charging when the output length is unknown

At the gateway, a token bucket per tenant reserves prompt tokens plus `max_tokens`, then refunds the unused part on completion. The [rate limit and priority notes](../05-07-rate-limits-and-priorities/README.md) cover bucket mechanics and admission policy. For tenant accounting, three details matter:

- Settlement is keyed by request ID and is idempotent, so a retried callback cannot refund twice.
- Cancellation, engine failure and client disconnect all settle with the tokens actually processed.
- Every reservation has an expiry. A crashed gateway replica must not leak a tenant's budget for ever.

### Ordering contended work

A rate limit bounds what arrives. It does not decide the order when several tenants have queued work. That needs a queue per tenant and a fair scheduler. **Deficit round robin** is simple and handles uneven request sizes:

```python
def next_round(queues, weights, deficit, quantum, fits):
    """One deficit round robin pass over per-tenant queues."""
    admitted = []
    for tenant, queue in queues.items():
        if queue:
            deficit[tenant] += quantum * weights[tenant]
        while queue and queue[0].cost <= deficit[tenant] and fits(queue[0]):
            request = queue.popleft()
            deficit[tenant] -= request.cost
            admitted.append(request)
        if not queue:
            deficit[tenant] = 0  # no saving up while idle
    return admitted
```

If `fits` fails because KV memory is full, deficit keeps growing, so cap it. Otherwise a blocked tenant later bursts far past its share. This sketch also starts every pass with the same tenant and lets small requests take space that a large one is waiting for. A production scheduler should rotate the start and hold space back for a request that has waited too long. Fair admission decides who starts. It does not isolate latency once requests share a batch, which needs the per-step controls in the [multi-tenant notes](../07-01-multi-tenant-gpu/README.md).

Another approach, described by Sheng and co-authors as the Virtual Token Counter, charges each tenant as tokens are actually served and admits from the tenant with the lowest counter. That avoids guessing output length up front. When an idle tenant returns, its counter is raised to at least the lowest counter among waiting tenants, so it cannot claim service it did not use earlier.

```mermaid
flowchart TB
    R["Request with verified tenant"] --> B{"Tenant budget<br/>available?"}
    B -->|"no"| X["Reject with retry hint"]
    B -->|"yes, reserve"| Q["Per-tenant queue"]
    Q --> S{"Fair scheduler:<br/>weight and KV space"}
    S -->|"not yet"| Q
    S -->|"admit"| E["Serving engine"]
    E -->|"KV pressure"| P["Preempt borrowed<br/>or low priority work"]
    P --> Q
    E --> U["Actual usage record"]
    U -->|"settle reservation"| B
```

### Hierarchies, floors and borrowing

Real quotas form a tree: organisation, team, workload. Give each node a guaranteed floor, a ceiling and a weight. A request must fit under the ceiling at every ancestor. It may exceed its own floor only when capacity above it is unused.

Borrowing is only safe if you define reclaim. When the lender returns, borrowed work is either preempted (by swapping or recomputing KV state) or allowed to drain. Draining is simpler, but the lender's guarantee is then delayed by up to the longest borrowed request. Cap the output length of borrowed work if you choose it.

### More than one resource

A tenant with huge contexts is limited by memory, while a tenant with many short prompts is limited by compute. Equalising tokens alone can starve one of them. **Dominant Resource Fairness** compares each tenant's largest share across resources and serves the tenant whose dominant share is lowest, after weighting.

### Cluster-level governance

Serving queues only share the replicas that exist. Who gets GPUs at all is decided by the cluster. A Kubernetes `ResourceQuota` caps GPU requests per namespace:

```yaml
apiVersion: v1
kind: ResourceQuota
metadata:
  name: gpu-quota
  namespace: team-a
spec:
  hard:
    requests.nvidia.com/gpu: "8"
```

It only rejects pods that would exceed the cap. It does not queue or lend, and it counts only what pods request, so it cannot see a pod that [reaches a GPU without requesting one](../07-03-workload-isolation/README.md). Job queueing systems such as Kueue add queues with nominal quotas, borrowing between them and preemption.

## Worked example

### Round robin by request or by cost

[SIMULATED] Tenants A and B have equal weight and both keep their queues full. Each A request costs 16,000 units and each B request costs 1,000.

```text
round robin by request, one each per turn
  A share = 16,000 / 17,000 = 94%
  B share =  1,000 / 17,000 =  6%

deficit round robin, quantum 4,000 each, over four rounds
  A: deficit reaches 16,000 in round 4, admits 1 request   = 16,000 units
  B: admits 4 requests in every round, 16 requests         = 16,000 units
  A share = 50%, B share = 50%
```

### The price of pessimistic reservation

[SIMULATED] Assume `w_in = 1`, `w_out = 4`, a 2,000-token prompt, `max_tokens` of 4,096 and 300 tokens actually produced.

```text
reserved = 2,000 + 4 x 4,096 = 18,384
actual   = 2,000 + 4 x 300   =  3,200
refund   = 15,184
```

A bucket of 100,000 units admits 5 such requests concurrently on reservations, although their actual cost would fit 31. You can require realistic `max_tokens` values, or reserve a predicted length from history and allow the bucket to go into bounded debt.

## Trade-offs

| Policy | You gain | You pay |
|---|---|---|
| Fixed limit per tenant | Predictable and easy to explain | Idle GPUs while tenants are throttled |
| Fair share with borrowing | High utilisation with guarantees | Preemption logic and harder explanations |
| Strict priority | Critical work goes first | Low classes can starve |
| Dedicated capacity per tenant | Strong latency predictability | No statistical multiplexing |

Use fair share with floors by default. Add a small number of priority classes for genuinely different urgency, and reserve dedicated capacity for tenants whose contracts require it.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Tenant throttled while GPUs are idle | Limits split statically per gateway replica | Rejections against cluster load | Lease budget from a shared store, allow borrowing |
| Budget drains and never recovers | Reservations not settled on abort | Open reservations older than any request | Expiry leases and settlement on every exit path |
| Low priority work never runs | Strict priority without ageing | Oldest queued age per class | Ageing or a minimum share |
| One tenant still dominates | Fairness applied to requests, not cost | Cost served per tenant | Cost-weighted scheduling |
| Limits bypassed | Quota keyed on API key, not tenant | Usage grouped by tenant | Aggregate keys under one tenant budget |
| Total outage when the limiter store fails | Fail closed with no fallback | Limiter error rate | Conservative local limits during the outage |

## Build it yourself

Write a simulator with three tenants of different request sizes and a fixed service rate.

1. Compare first come first served, request round robin and deficit round robin.
2. Inject a failure: kill a gateway while it holds reservations, then add expiry leases.
3. Make one tenant idle for a long period, then let it return, and check whether it can monopolise the server.
4. Record served cost share and queue-time distribution per tenant.

## Check your understanding

1. **Why is requests per minute a weak limit for LLMs?** Request cost varies by orders of magnitude with prompt and output length.
2. **Why do you need a KV or concurrency cap as well as a rate limit?** Memory is held over time, which a consumption rate does not bound.
3. **Why reset a deficit counter when a queue is empty?** An idle tenant should not bank credit and later burst past its share.
4. **What does work conservation require to stay fair?** A defined reclaim path for borrowed capacity.
5. **Why is a namespace GPU quota not fair scheduling?** It only admits or rejects pods. It neither orders waiting work nor lends unused quota.
6. **When does equal token share give an unfair result?** When tenants are bottlenecked on different resources, such as memory and compute.

## Related topics

- [Rate limits, quotas, priority classes and admission policies](../05-07-rate-limits-and-priorities/README.md)
- [Admission control, queueing and backpressure](../03-10-admission-control-backpressure/README.md)
- [Multi-tenant GPU architecture and noisy-neighbour controls](../07-01-multi-tenant-gpu/README.md)
- [Audit logging and usage attribution across tenants](../07-08-audit-and-attribution/README.md)
- [GPU allocation, placement and bin-packing strategies](../04-01-gpu-allocation-bin-packing/README.md)

## Further reading

- Sheng et al., "Fairness in Serving Large Language Models", OSDI 2024.
- Shreedhar and Varghese, "Efficient Fair Queueing Using Deficit Round Robin", SIGCOMM 1995.
- Ghodsi et al., "Dominant Resource Fairness: Fair Allocation of Multiple Resource Types", NSDI 2011.
