# GPU autoscaling, warm pools and scale-to-zero trade-offs

> Study notes · AI Infrastructure & LLM Systems · Chapter 4: GPU Orchestration & Scheduling. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Traffic can double in seconds, while a new GPU replica may need minutes to become useful: a node has to appear, a large image has to be pulled, weights have to be loaded and the engine has to warm up. An autoscaler that reacts to the wrong signal adds capacity after the spike has passed. Holding spare capacity avoids that and costs money every hour it waits.

## Mental model

Autoscaling is a **control loop with a long actuation delay**. It observes a signal, decides a replica count and waits a long time to see the effect. Whatever traffic can do during that delay has to be absorbed by headroom, queueing or rejection. A warm pool is inventory that shortens the delay.

## How it works

### Where cold start time goes

| Stage | Depends on | Ways to shorten |
|---|---|---|
| Provision a node | Cloud or bare-metal capacity | Keep nodes ready |
| Pull the image | Image size, registry bandwidth | Pre-pull, smaller images, lazy loading |
| Fetch weights | Model size, storage throughput | Node-local cache, parallel reads |
| Load onto GPU | Disk and host link speed | Streamed or memory-mapped loading |
| Engine start and warm-up | Compilation, memory pool setup | Cached compiled artefacts, smaller warm-up matrix |

Measure each stage separately. The one worth fixing is rarely the one people assume. Loading mechanics are covered in [distributed model loading](../02-09-distributed-model-loading/README.md).

### Signals

CPU utilisation says little here, and GPU utilisation is misleading because it reads high whenever any kernel is running. Better signals describe demand against capacity:

- waiting requests or waiting tokens, and time spent queued
- running sequences per replica against the level at which the latency target still holds
- KV block usage and preemptions
- arrival rate of prompt and output tokens

Queue signals are accurate but late, because a queue only forms after capacity is exhausted. Scale on concurrency or token rate with a target below saturation, and keep queue time as a safety trigger.

### The loop

```mermaid
flowchart TB
    T["Traffic"] --> F["Front door<br/>(queues and sheds)"]
    F --> R["Ready replicas"]
    R -->|"queue depth, running tokens"| M["Metrics pipeline"]
    M --> A["Autoscaler<br/>(target and stabilisation)"]
    A -->|"scale up"| W{"Warm replica<br/>available?"}
    W -->|"yes, seconds"| R
    W -->|"no, minutes"| C["Provision node, pull,<br/>load, warm up"]
    C -->|"ready check passes"| R
    A -->|"scale down"| D["Drain: stop routing,<br/>finish streams"]
    D --> X["Return to pool or release"]
```

The Kubernetes Horizontal Pod Autoscaler sizes a deployment roughly as `ceil(current replicas x current metric / target metric)`. For custom signals such as waiting requests it reads from a metrics adapter:

```yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: llm-server
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: llm-server
  minReplicas: 2
  maxReplicas: 20
  metrics:
    - type: Pods
      pods:
        metric:
          name: inference_requests_in_flight
        target:
          type: AverageValue
          averageValue: "48"
  behavior:
    scaleDown:
      stabilizationWindowSeconds: 600
```

The metric name is an example. Set the target from a load test of one replica against its latency targets, not from a guess.

### The unit of scaling

A replica that needs tensor or pipeline parallelism is a group of GPUs, sometimes spanning nodes. Capacity then arrives in large steps, one missing GPU blocks the whole step and the group needs [gang scheduling](../04-04-gang-scheduling/README.md). Each model is also its own pool with its own signal, so ten lightly used models need ten sets of headroom unless they share replicas through adapters or multi-model serving.

A new replica must not receive traffic until warm-up has finished. Tie readiness to a completed test generation, or the first users pay for compilation and the latency spike can trigger still more scaling.

### Scaling down

Scale up quickly and down slowly. Removing a replica needs a drain: stop new routing, let running streams finish, then terminate, with a grace period longer than your longest realistic generation. Removing a replica also discards its [prefix cache](../03-06-prefix-caching/README.md), so the survivors see more prefill just after a scale-down.

### Warm pools and scale to zero

A warm pool can hold capacity at different depths: a node with the image cached, a process with weights in host memory or a fully loaded idle replica. Deeper means faster and more expensive.

Scale to zero needs something that stays up to accept the request, hold it and trigger a start. That can be a message queue watched by an event-driven autoscaler such as KEDA, or a request-holding proxy such as the activator in Knative. The first caller waits for the whole cold start. It suits internal tools, batch queues and long-tail models with patient users.

## Worked example

[SIMULATED] Assume node provisioning takes 180 s, image pull 90 s, 16 GB of weights arrive at 1 GB/s and engine start takes 40 s. Each replica serves 10 requests/s. Three replicas are running when arrivals jump from 20 to 40 requests/s.

```text
cold start        = 180 + 90 + 16 + 40           = 326 s
shortfall         = 40 - 30                      = 10 requests/s
excess by then    = 10 x 326                     = 3,260 requests to queue or reject

warm pool, 1 idle loaded replica (ready in a few seconds)
capacity          = 40 requests/s                backlog stays small
price             = 1 replica paid for while idle
```

The 16 s of weight transfer is a small share here. Faster storage would barely help, while keeping nodes provisioned with images cached would remove 270 s.

## Trade-offs

| Strategy | You gain | You pay |
|---|---|---|
| Fixed capacity | No cold starts | Paying for the peak all day |
| Reactive autoscaling | Cost follows load | Slow response to spikes |
| Scheduled or predictive | Capacity ready for known patterns | Wrong when patterns change |
| Warm pool | Fast reaction | Idle GPUs |
| Scale to zero | No idle cost | Very slow first request |

Combine them: a scheduled floor for the daily cycle, reactive scaling above it and load shedding for what neither catches. See [admission control](../03-10-admission-control-backpressure/README.md).

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Replica count oscillates | Noisy metric or short stabilisation | Metric and replica history together | Longer scale-down window, smoother signal |
| Capacity arrives after the spike | Cold start longer than the burst | Time per startup stage | Warm pool, pre-pulled images, earlier signal |
| Keeps adding replicas past need | New replicas not yet ready, signal still high | Ready against desired count | Cap the scale step, count pending capacity |
| Streams cut off during scale-down | No drain or short grace period | Terminations against active streams | Drain hook, longer grace period |
| Scale-up stuck Pending | No GPU capacity to provision | Node provisioner events | Reserved capacity, fallback GPU type or region |
| Many replicas start slowly together | Weight store or registry saturated | Transfer rate per replica | Node-local caches, staggered starts |

## Build it yourself

1. Simulate arrivals with a daily curve and random spikes, replicas with a fixed service rate and a cold start delay.
2. Implement reactive scaling on queue time, then on concurrency, then add a warm pool.
3. Inject failures: a provisioner that returns no capacity for ten minutes, a metrics pipeline that stalls and a doubled cold start.
4. Compare requests shed, p99 queue time and idle replica hours. All outputs are simulated.

## Check your understanding

1. **Why is GPU utilisation a poor scaling signal?** It reports that work is running, not how close the replica is to its limit.
2. **What does the cold start delay determine?** How much headroom or queueing is needed to ride out a change in traffic.
3. **Why scale down more slowly than up?** Removing capacity too early costs another cold start and loses cached prefixes.
4. **What must exist for scale to zero?** A component that stays up to receive and hold requests while a replica starts.
5. **Which stage should you optimise first?** The longest one in your own measurements.
6. **Why does autoscaling not replace admission control?** It cannot act within the time a spike takes to overwhelm the queue.

## Related topics

- [Admission control, queueing and backpressure](../03-10-admission-control-backpressure/README.md)
- [Cluster provisioning, node lifecycle and capacity management](../04-07-cluster-node-lifecycle/README.md)
- [Distributed model loading, placement and checkpoint handling](../02-09-distributed-model-loading/README.md)
- [Model-serving architecture: control plane and data plane](../05-01-serving-control-and-data-plane/README.md)
- [Capacity planning, performance modelling and inference cost attribution](../06-08-capacity-planning-cost/README.md)

## Further reading

- Kubernetes documentation, Horizontal Pod Autoscaling.
- KEDA documentation.
