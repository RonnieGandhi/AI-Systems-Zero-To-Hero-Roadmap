# Replica health, failover and high-availability serving

> Study notes · AI Infrastructure & LLM Systems · Chapter 6: AI Infrastructure Reliability & Observability. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An engine can accept connections and answer a health check while its scheduler loop is stuck. A busy engine can miss the same check and be restarted while doing useful work, and a restart then takes minutes. Failover has to notice real failures quickly, leave busy replicas alone and deal honestly with streams that were already half delivered.

## Mental model

Health is three separate questions with three separate actions:

- **Alive:** should this process be restarted?
- **Ready:** should new requests be sent here?
- **Progressing:** is it actually producing tokens for the work it holds?

Availability then comes from redundancy that already exists, the time to detect a failure and the time to move work away. Because starting a replica is slow, redundancy cannot be created on demand.

## How it works

### Probes

Kubernetes has three probes, which do not line up one to one with these questions. Progress has no probe of its own, so it has to be built into the others. A **startup probe** covers model loading and suppresses the others until it passes. A **readiness probe** removes the pod from service endpoints. A **liveness probe** restarts the container.

```yaml
startupProbe:
  httpGet: { path: /health/loaded, port: 8000 }
  periodSeconds: 10
  failureThreshold: 90      # allows 15 minutes of loading
readinessProbe:
  httpGet: { path: /health/ready, port: 8000 }
  periodSeconds: 5
  failureThreshold: 3
livenessProbe:
  httpGet: { path: /health/live, port: 8000 }
  periodSeconds: 10
  failureThreshold: 6
```

The values are examples. Serve health endpoints from a thread that is not blocked by model execution, but report what the engine loop is doing:

```python
def ready(engine, now):
    if engine.draining or not engine.model_loaded:
        return False
    if not engine.has_work():
        return True
    # busy_since is set when work arrives at an idle engine
    last_progress = max(engine.last_step_at, engine.busy_since)
    return now - last_progress <= STALL_LIMIT
```

An idle engine takes no steps, so only a replica with work and no progress is stalled. The clock starts when work arrives, or the first request after a quiet period would look like a stall. Set the limit above the longest legitimate step, such as a large prefill. Removing a stalled replica from routing does not recover it, so let liveness fail too once the stall has lasted far longer than that. A periodic synthetic generation with a known-good check covers faults that leave the loop running but the output wrong.

Be careful about failing readiness because a replica is overloaded. Its load moves to the others, which then fail the same check. Overload belongs to [admission control](../03-10-admission-control-backpressure/README.md), not to health.

### Passive health at the router

Probes are periodic. The router sees every failure as it happens. Eject a replica after consecutive connection errors or a clear latency outlier, then re-admit it through a trial request. Cap the share of a pool that can be ejected. Some proxies, Envoy among them, switch to sending traffic to all hosts when too few remain healthy, because a doubtful replica is better than none.

### Failing over requests

```mermaid
sequenceDiagram
    participant C as Client
    participant R as Router
    participant A as Replica A
    participant B as Replica B
    C->>R: request
    R->>A: dispatch
    A--xR: fails before first token
    R->>R: mark suspect and check retry budget
    R->>B: redispatch
    B-->>R: tokens
    R-->>C: stream
    B--xR: fails mid stream
    R-->>C: error event, answer incomplete
    C->>R: client decides whether to retry
```

The safe boundary is the first token delivered to the client. Queued requests and requests with no output can be redispatched invisibly. After tokens have reached the client, a fresh generation may differ from what was already shown. A router can instead replay the prompt plus the partial output as a continuation, if the engine can continue an unfinished assistant turn. That pays the prefill again and can corrupt half-emitted structured output, so make it an explicit opt-in. Actions with side effects are the application's problem, covered in [retries, timeouts and recovery](../../applied-ai-and-agent-engineering/09-04-deadlines-retries-degraded-modes/README.md).

Retries need a **budget**, expressed as a small fraction of normal traffic, with backoff and jitter. Without one, a partial outage multiplies load and can keep the system down after the original fault has gone. Hedging, which sends a second copy of a slow request, doubles expensive GPU work. If used at all, hedge only before the first token and cancel the loser immediately.

### Topology

Spread replicas across nodes, racks and zones, and check that the scheduler actually did so. List shared dependencies too: gateway, router, configuration and the artefact store that every restart needs. A bad release or configuration fails every replica at once, which redundancy does not help, so [staged rollout](../05-08-rollout-and-rollback/README.md) is part of availability. Decide in advance how to degrade: shed batch work first, then shorten output limits or route to a smaller model if callers have agreed to it.

## Worked example

[SIMULATED] Demand needs 10 replicas, and the service must survive the loss of one zone.

```text
replicas per zone = ceil(10 / (zones - 1))

zones   per zone   total   spare over demand
  2        10        20          100%
  3         5        15           50%
  6         2        12           20%
```

[SIMULATED] Detection time also costs requests. With a 5 s probe period and 3 failures required, a dead replica may receive traffic for about 15 s. At an assumed 20 requests per second to that replica, up to 300 requests fail unless the router ejects it on the first connection errors.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Aggressive probe thresholds | Fast detection | Restarts of healthy but busy replicas |
| Lenient thresholds | Stability under load | Longer exposure to a dead replica |
| Automatic retry | Hides short failures | Extra load and duplicate work |
| Fail fast to the caller | Predictable load | The client must handle it |
| More zones | Less spare capacity needed | Cross-zone traffic and placement constraints |
| Warm standby replicas | Fast recovery | Idle GPUs |

Keep liveness lenient and router ejection quick. A wrongly ejected replica can return in moments, while a wrongly restarted one has to load the model again.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Restart loop during deployment | Liveness fires before loading ends | Probe events against load duration | Add or lengthen the startup probe |
| Replicas fail one after another | Readiness tied to load | Order of failures against queue depth | Shed at admission and remove load from readiness |
| Green health, no tokens | Probe does not touch the engine loop | Time of the last step | Progress-based readiness |
| Outage outlasts its cause | Retry storm | Retry share of traffic | Retry budgets, jitter and load shedding |
| One zone failure overloads the rest | Spare capacity assumed, never verified | Actual spread and peak utilisation | Enforce spread and test zone loss |
| Truncated answers after failover | Client treats cut stream as complete | Terminal event handling | Require a finish reason |

## Build it yourself

Run three fake replicas behind a small router.

1. Implement the three health questions, passive ejection and a retry budget.
2. Inject failures: freeze one engine loop while its HTTP server stays up, kill a replica mid-stream, make one replica slow and fail all three at once.
3. Remove the retry budget and repeat the partial outage.
4. Record detection time, failed requests, extra work caused by retries and time to return to normal.

## Check your understanding

1. **Why should liveness and readiness differ?** Restarting is expensive and destructive, while removing from routing is cheap and reversible.
2. **Why is a stall check conditional on having work?** An idle engine makes no progress by design.
3. **Why can readiness based on load cause cascading failure?** Removing one replica raises the load on the rest until they fail too.
4. **When is a retry invisible to the caller?** Before any output has been delivered.
5. **What does a retry budget protect against?** Retries multiplying load during a partial outage.
6. **Which failure does replication not cover?** A bad release or shared dependency that affects every replica.

## Related topics

- [Model-serving architecture: control plane and data plane](../05-01-serving-control-and-data-plane/README.md)
- [Request routing, model selection and workload-aware dispatch](../05-04-request-routing/README.md)
- [Streaming responses, cancellation and client disconnect handling](../05-06-streaming-and-cancellation/README.md)
- [GPU faults, node failures and fault isolation](../06-05-gpu-faults-isolation/README.md)
- [SLOs for latency, availability and throughput](../06-09-slos/README.md)

## Further reading

- Beyer et al., "Site Reliability Engineering", O'Reilly, 2016, chapter on addressing cascading failures.
- Bronson et al., "Metastable Failures in Distributed Systems", HotOS 2021.
- Kubernetes documentation on liveness, readiness and startup probes.
