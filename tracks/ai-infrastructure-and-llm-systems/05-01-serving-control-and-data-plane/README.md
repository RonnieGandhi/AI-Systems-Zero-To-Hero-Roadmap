# Model-serving architecture: control plane and data plane

> Study notes · AI Infrastructure & LLM Systems · Chapter 5: Model Serving Platforms. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A serving platform has two jobs that fail in different ways: answering requests now, and changing what answers them. When both share a process or a synchronous dependency, a slow registry, a bad configuration push or a restarting controller can cut live token streams. The property worth protecting is that requests keep flowing on the last known good configuration while everything that manages the platform is broken.

## Mental model

The **data plane** is the path a request travels: gateway, router and engine replica. The **control plane** is everything that decides what that path should look like: which model versions exist, how many replicas run, where they run and which traffic they receive. The control plane writes intent. The data plane executes from a local copy of that intent and never waits for permission.

Three rules keep the split honest:

1. **No synchronous control-plane call on the request path.** Whatever the router needs is already cached locally.
2. **Configuration is versioned and complete.** A router applies a whole snapshot or keeps the old one. It never applies half.
3. **Controllers repeatedly compare desired state with observed state.** They do not depend on seeing every event, so a missed notification or a restart heals on the next pass.

## How it works

### The components

```mermaid
flowchart TB
    subgraph ext["Untrusted"]
        C["Client"]
    end
    subgraph dp["Data plane"]
        G["Gateway<br/>(identity, limits)"]
        R["Router"]
        D[("Last good snapshot<br/>on local disk")]
        E["Engine replicas<br/>(GPU)"]
    end
    subgraph cp["Control plane"]
        A["Deployment API"]
        S[("Desired state")]
        K["Controllers<br/>(rollout, autoscale)"]
        M[("Model registry")]
    end
    C -->|"request"| G
    G --> R
    R -->|"dispatch"| E
    A --> S
    S --> K
    K -->|"create or drain"| E
    K -->|"versioned routes"| R
    R -->|"persist"| D
    D -.->|"restart while control plane is down"| R
    E -->|"pull by digest at startup"| M
    E -.->|"load and health reports"| K
```

The gateway handles identity and limits. The router picks a replica. The engine batches and executes. On the management side, an API records intent, controllers act on it, and a registry holds immutable model artefacts.

### Desired state and reconciliation

A deployment is a declaration, not a script. The spec below is illustrative and not a real API.

```yaml
kind: ModelDeployment
name: chat-general
generation: 14
spec:
  artefact: "sha256:4f1c..."     # digest, never a moving tag
  runtime: { engine: vllm, version: "pinned" }
  gpusPerReplica: 2
  replicas: { min: 2, max: 6 }
status:
  observedGeneration: 14
  readyReplicas: 2
```

A controller turns the difference between spec and reality into small, repeatable actions:

```python
def reconcile(name):
    spec = store.get(name)
    replicas = cluster.list(name)            # includes pending ones
    new = [r for r in replicas if r.revision == spec.revision]
    old = [r for r in replicas if r.revision != spec.revision]

    if len(new) < spec.desired:
        if cluster.free_gpus() >= spec.gpus_per_replica:
            cluster.create(name, spec)
        else:
            store.set_condition(name, "InsufficientCapacity")

    serving = [r for r in replicas if r.ready and not r.draining]
    if old and len(serving) > spec.min_ready:
        cluster.drain(old[0])                # no new requests, running ones finish

    routes.publish(name, [r for r in cluster.list(name) if r.ready and not r.draining])
    store.set_observed_generation(name, spec.generation)
```

Repeating a pass is safe because it never creates more new-revision replicas than the spec asks for, and crashing halfway is harmless because the next pass recomputes from observed state. The `generation` and `observedGeneration` pair tells a caller whether the controller has seen the latest edit. The capacity branch matters on GPU clusters, where a rollout that needs a surge replica can wait indefinitely, so the controller has to say why.

### Distributing configuration

Routers receive snapshots by subscription or polling. Each carries a version number. A router validates it, swaps it in atomically and reports which version it now runs. If validation fails, it keeps the previous snapshot and reports the rejection. Envoy's xDS protocol is one established example of this acknowledge-or-reject pattern.

Two interlocks are worth adding. Refuse a snapshot that empties a pool that currently has healthy endpoints, unless the change is explicitly marked as intentional. Persist the last accepted snapshot locally, so a router that restarts during a control-plane outage does not come up with no routes.

### Where the planes meet

Readiness is the handover point. A process being up says nothing about whether it can serve.

```mermaid
stateDiagram-v2
    [*] --> Loading
    Loading --> Warming: weights on GPU
    Loading --> Failed: load error
    Warming --> Ready: test generation passes
    Warming --> Failed: test generation fails
    Ready --> Draining: rollout or scale down
    Ready --> Failed: health check fails
    Draining --> Terminated: streams done or deadline
    Failed --> Terminated: replaced
```

Only `Ready` replicas appear in routing snapshots. Draining removes the replica from routing first, then waits for running streams up to a deadline, then stops the process. Reversing that order sends new requests to a process that is exiting.

### Who owns which state

| State | Owner | Durability | If lost |
|---|---|---|---|
| Deployment spec | Control-plane store | Durable and replicated | The platform cannot be changed |
| Model artefacts | Registry and object storage | Durable | New replicas cannot start |
| Routing snapshot | Router | Cached, persisted locally | Stale routes until resync |
| Load and health | Router and controllers | Soft, rebuilt from reports | Briefly worse balancing |
| Queue and KV cache | Engine replica | Ephemeral | Requests retried, cache recomputed |

Trust boundaries follow the same lines. Clients reach only the gateway. Many engine servers ship with little or no authentication by default, so keep their ports on a private network that only the router can reach. The deployment API needs stronger identity than the inference API and should be audited. Replicas need read-only access to artefacts and should verify digests.

## Worked example

[SIMULATED] This shows why failover capacity cannot come from the control plane. Assume 60 GB of weights, pulled from object storage at 1 GB/s and loaded onto GPUs at 4 GB/s, 5 s to detect a failure and schedule a replacement, 40 s to start and warm the engine, and a free GPU node already available.

```text
time to ready = detect + pull + load + start and warm up
              = 5 + 60/1 + 60/4 + 40
              = 120 s

with weights already cached on the node
              = 5 + 60/4 + 40 = 60 s
```

For that whole window the surviving replicas carry the load. With N equally loaded replicas at utilisation u, losing one gives:

```text
utilisation after one failure = u x N / (N - 1)
N = 3, u = 0.70:  1.05   overloaded, queues grow until the replacement is ready
N = 3, u = 0.60:  0.90   survives, with slower responses
```

The control plane restores the margin. It cannot supply it in the moment.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Push snapshots to routers | Fast convergence | The control plane tracks every subscriber |
| Routers poll on an interval | Simple and tolerant of outages | Staleness up to the interval |
| One shared gateway | One place for identity and limits | A larger blast radius |
| Gateway per model family | Isolation between families | More to operate and upgrade |
| Central router | A wider view of load | An extra hop and a component to scale |
| Client-side balancing | No extra hop | Partial and stale load information |
| Serve from cached state | Availability during outages | Temporarily stale routing |

Decide by listing what must keep working when the control plane is down. Serving usually must. Deployments and quota edits can usually wait. Scaling sits in between: if traffic can spike faster than you can repair the controller, keep a higher minimum replica count.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Requests fail when the registry is down | Something reads the registry on the request path | Dependencies seen in a request trace | Resolve versions at deploy time and cache artefacts |
| All traffic drops after a push | Snapshot with empty or wrong endpoints | Snapshot version applied on each router | Validate, refuse to empty a pool, republish the last good version |
| Rollout never completes | No free GPUs for the new revision | Controller conditions and pending replicas | Report the reason, or drain first and accept lower capacity |
| Replicas flap between ready and not ready | Health checks time out behind long engine steps | Check latency against step duration | Separate liveness from load and allow longer timeouts |
| Routers disagree on traffic weights | Partial propagation | Version reported by each router | Alert on version lag and skew |
| Errors during every scale down | Process exits before routes are updated | Order of deregistration and termination | Deregister, wait, then stop |

## Build it yourself

Build two small processes with stub replicas that stream fake tokens, so no GPU is needed.

1. Write a controller that publishes a versioned routing file from a spec.
2. Write a router that applies a file only if the version is higher and validation passes.
3. Inject failures one at a time: kill the controller in the middle of a rollout, publish a snapshot with no endpoints, and delay one replica's readiness.
4. Measure request success rate, time from a spec edit to the first request on a new replica, and the number of streams cut during drain.

## Check your understanding

1. **Which dependency must the data plane not have?** A synchronous call to the control plane while handling a request, because every control-plane outage would then become a serving outage.
2. **Why reconcile state instead of reacting only to events?** Comparing desired and observed state recovers from missed events and controller restarts without special recovery code.
3. **What should a router do with an invalid snapshot?** Keep the previous one, report the rejected version and raise an alert.
4. **Why is a running process not the same as a ready replica?** Weights may still be loading and the first execution may still be allocating buffers or compiling.
5. **Why must spare capacity exist before a failure?** Starting a replica takes longer than requests can wait.
6. **Which state is safe to lose?** Load reports, queue contents and KV cache, provided clients can retry and the cache can be recomputed.

## Related topics

- [Model registry, artefact management, versioning and rollout strategies](../05-03-model-registry-rollouts/README.md)
- [Request routing, model selection and workload-aware dispatch](../05-04-request-routing/README.md)
- [Model rollout, rollback and compatibility management](../05-08-rollout-and-rollback/README.md)
- [GPU autoscaling, warm pools and scale-to-zero trade-offs](../04-06-gpu-autoscaling/README.md)
- [Replica health, failover and high-availability serving](../06-06-replica-health-failover/README.md)

## Further reading

- Burns et al., "Borg, Omega, and Kubernetes", ACM Queue, 2016.
- Kubernetes documentation, "Controllers".
- Envoy documentation, xDS REST and gRPC protocol.
