You declare "run five copies", and independent programs that never call each other make it true and keep it true. Explaining why that works, and what breaks first at 10,000 nodes, is the whole question.

> **The answer in 30 seconds.** Store desired state in etcd, a consensus-backed store, and let only the API server touch it. Controllers, the scheduler and node agents watch for changes and keep comparing what should exist with what does. Scale comes from caching watches, paging lists and protecting the API server from overload.

## Functional requirements

1. Create and update workloads and services declaratively through an API.
2. Schedule each pod onto a suitable node.
3. Keep reality matching the declaration when pods or nodes fail.
4. Authenticate, authorize and apply policy to every request.
5. Roll out changes and let services find each other.

**Out of scope:** writing a container runtime, the network plugin's internals and application design.

**Ask before designing:** one large cluster or a fleet of them, how many nodes and pods in the largest, and are tenants trusted teams or unrelated customers?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| API availability | 99.95% | Several API servers, five etcd members |
| Correctness | No lost or silently overwritten updates | Consensus and version checks |
| Scheduling | p99 under 5 s when capacity exists | An in-memory view of nodes |
| Storage latency | etcd disk sync p99 under 10 ms | Dedicated fast disks |
| Watch recovery | Watchers reconnect within 2 s at p99 | A warm cache and resumable watches |
| Workloads | Keep running if the control plane is down | Nodes act on what they already know |

## Capacity estimates

Take a stress case of 10,000 nodes and 500,000 pods. This is **beyond** the 5,000 nodes and 150,000 pods that upstream Kubernetes is designed and tested for, so say so.

| Estimate | Working | So what |
|---|---|---|
| Stored data | 500K pods × 5 KB = 2.5 GB, before anything else | Over etcd's 2 GB default quota |
| Node heartbeats | 10,000 nodes ÷ every 10 s = 1,000 writes a second | Make them tiny objects |
| Scheduling burst | 50,000 pods ÷ 300 s = about 170 a second | About 6 ms per pod, and raise the scheduler's client rate limit |
| One full pod list | 500K × 5 KB = 2.5 GB in one response | Always paginate |
| One change to a 5,000 pod service | 1 MB object × 10,000 nodes = 10 GB sent | Split endpoint lists into slices |

The 5 KB per pod and 200 bytes per endpoint are assumptions. The sentence to say: **the limit is bytes read, watched and synced to disk, not the number of objects alone.** See [back-of-the-envelope estimation](/system-design/core-concepts/01-back-of-the-envelope-estimation).

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Object | `spec` (wanted), `status` (observed), `resourceVersion` | Kind, namespace, name |
| Deployment, ReplicaSet, Pod | A chain of ownership | Owner references and labels |
| Node | Capacity, conditions, taints | Name |
| Service, EndpointSlice | A stable address and the ready pod IPs behind it | Labels |
| Lease | Who holds a role, or a node's heartbeat | Name |

```
etcd key                               value
/registry/deployments/shop/checkout    the serialized object
/registry/pods/shop/checkout-7d9f-x2k  the serialized object

metadata:
  uid: 9f1c...             new object with the same name, new uid
  resourceVersion: 2847561 changes on every write, compare for equality only
  ownerReferences: [ReplicaSet checkout-7d9f]
  labels: {app: checkout}
spec:   {nodeName: node-417, containers: [...]}
status: {phase: Running, conditions: [Ready]}
```

There are no secondary indexes in etcd to lean on. The API server keeps its own in memory, such as pods by node name. etcd is the only truth, and every cache above it can be rebuilt.

## API design

```
POST  /api/v1/namespaces/{ns}/pods
PUT   .../pods/{name}                     stale resourceVersion -> 409
PUT   .../pods/{name}/status              status written separately from spec
GET   .../pods?limit=500&continue=...
GET   .../pods?watch=true&resourceVersion=N     too old -> 410, list again
POST  .../pods/{name}/binding             the scheduler assigns a node
```

- A 409 means someone else wrote first: read again and reapply.
- A 410 means your history is gone: take a fresh list and watch from its version. An expired `continue` token also returns 410.
- A 429 means the API server is shedding load: wait as long as `Retry-After` says.

## High-level design

### Push commands, or reconcile state?

| | Orchestrator sends commands | Components reconcile declared state |
|---|---|---|
| A lost message | The action never happens | The next comparison fixes it |
| A restarted component | Needs to recover its task list | Reads current state and carries on |
| Speed | Immediate and ordered | Eventual |
| Debugging | Follow one call chain | Follow several loops |

**My advice:** reconcile, the way Kubernetes does. Controllers are **level-triggered**: they act on the difference between now and wanted, so missing an event costs time, not correctness. Events only say when to look.

> Related: [Leases and Fencing](/system-design/playbooks/control-plane-and-fencing).

### Draw this

```board
group green State: client api etcd
group blue Control loops: controllers scheduler

client [0,0] white: kubectl and CI | declares desired state
api [1,0] white: API servers x3 | auth, admission | watch cache
etcd [2,0] green: etcd x5 | Raft quorum | 3 zones
backup [3,0] yellow: Snapshots | object storage

controllers [0,1] blue: Controller manager | one active leader
scheduler [2,1] blue: Scheduler | filter, score, bind

kubelet [1,2] white: Kubelet on each node | watches its pods
runtime [2,2] white: Runtime and network | containers, pod IPs

client -> api
api -> etcd
etcd ..> backup
controllers -> api
scheduler -> api
kubelet -> api
kubelet -> runtime
```

On a real whiteboard, build it up in this order:

1. **Truth and a door:** etcd, with the API server as its only client.
2. **Intent becomes pods:** controllers create them, the scheduler picks nodes.
3. **Pods become processes:** each kubelet watches its node's pods and reports back.
4. **Survive scale and failure:** more API servers, watch cache, etcd quorum, backups.

### One write, end to end

1. CI applies a Deployment asking for 50 copies. An API server authenticates the caller and checks its permissions.
2. Mutating webhooks add defaults, the schema is checked and validating webhooks approve.
3. The API server writes to etcd. The etcd leader replies once three of five members have it on disk.
4. Every API server's watch on etcd delivers the new object to its cache, and on to the watchers.
5. The Deployment controller creates a ReplicaSet, which creates 50 pods with no node.
6. The scheduler binds each pod to a node.
7. That node's kubelet starts the containers, the network plugin assigns an IP and the kubelet reports `Running`.
8. Ready pods appear in an EndpointSlice, and service routing on every node updates.

## Deep dives

### What happens when you create a Deployment?

```diagram
apply -> authn -> authz -> mutate -> schema -> validate -> etcd
Deployment controller -> ReplicaSet -> Pods (no node yet)
scheduler -> binds pod to node -> kubelet -> runtime and CNI -> status Running
ready pod -> EndpointSlice -> service routing updates
```

**The obvious approach** is a deploy service that calls the scheduler, which calls the nodes. If it crashes after starting 20 of 50 pods, something has to remember what was left.

**Instead**, no component calls the next. Each watches the API server and writes its result back, so the progress is the data itself. A restarted ReplicaSet controller counts 20 pods, wants 50 and creates 30.

A rolling update is the same idea. A changed pod template gets a new hash and a new ReplicaSet. The Deployment controller then raises the new one and lowers the old one within `maxSurge` and `maxUnavailable`, both 25% by default. A new version that never becomes ready stalls the rollout with most old pods still serving. That is only true if your readiness probe really tests readiness.

Deletion works the same way. Owner references let a garbage collector remove ReplicaSets and pods whose parent is gone. An object with a finalizer is only marked for deletion, and stays until the controller responsible has cleaned up outside the cluster, such as a cloud load balancer. A finalizer whose controller is gone is why objects stay `Terminating` forever.

**What bites:** a controller's cache is behind its own writes, so it might not yet see the 30 pods it just asked for and create 30 more. Controllers remember what they expect to see and wait for it before acting again.

### How does a controller never miss a change?

**The obvious approach** is to react to events. A disconnect, a restart or a crash half way through handling one loses it for good.

**Instead**, list once, then watch from that list's version, and treat events as hints:

```board
title: The reconcile loop
watch [0,0] white: List, then watch | keeps a local cache
queue [1,0] purple: Work queue | object keys, deduped
work [2,0] blue: Reconcile | compare and act
write [3,0] green: API server | checks version

watch -> queue
queue -> work
work -> write
work ..> queue: retry
```

```
reconcile(key):
    want = cache.get(key)
    have = cache.objects_owned_by(want)
    create, update or delete the difference
    write status with want.resourceVersion   # 409 -> requeue with backoff
```

The queue holds names, not events, so 100 changes to one object become one pass over its latest state. A failing key backs off exponentially without blocking others.

The version check is what makes a stale cache safe. A write based on old data gets a 409 instead of overwriting. When the watch falls behind what etcd has kept, the server answers 410 and the controller lists again. Periodic bookmark events move its version forward during quiet times, so it can usually resume instead, but their timing is not promised.

### How does the scheduler choose a node?

**The obvious approach** scores every node by live CPU usage. With 10,000 nodes that is slow, and usage says nothing about what a new pod will need.

**Instead**, for one pod at a time:

1. **Filter** out nodes that cannot take it: not enough unreserved CPU or memory by **requests**, taints, affinity rules.
2. **Stop early.** In a large cluster it needs only a sample of nodes that fit, by default as low as 5%, about 500 here.
3. **Score** those, for spread, packing and images already present.
4. **Assume** the winner in its own cache, so the next pod sees that space as used.
5. **Bind** by writing through the API. If it fails, forget the assumption and requeue.

At 170 pods a second you have about 6 ms each, which is why the scheduler works from memory, samples nodes and binds in the background. It checks nodes in parallel but decides pods one by one, so two pods never take the same space.

**Why the binding goes through the API:** it is refused if the pod is already bound or deleted, so a scheduler acting on old data cannot move a running pod. The kubelet runs its own admission check too, and rejects a pod that no longer fits.

Packing tightly (`MostAllocated`) saves money. Spreading leaves headroom for bursts and failures. Topology spread constraints keep replicas in different zones. If nothing fits, a higher priority pod may preempt lower ones, otherwise it waits as Pending and a cluster autoscaler may add a node. Pods with no requests make all of this meaningless.

### What breaks first at scale?

Usually the API server, under lists and watches, before etcd or the scheduler.

**Lists.** One unpaginated list of every pod makes an API server build gigabytes in memory. Ten tools doing it after a restart kill it, their retries move to the next server, and that one dies too. Require pagination, use informers and filter with field selectors: each kubelet asks only for its own node's pods.

**Restarts are the worst moment.** A new API server has an empty watch cache, and clients of the old one all reconnect. Load the cache before reporting ready, let clients resume from their last version instead of relisting, spread reconnects with jitter and roll one server at a time.

**Watch fan-out.** With 15,000 or more watch streams, etcd must not serve them. Each API server holds one watch per resource type on etcd and fans out from its own cache. EndpointSlices keep changes small: 100 endpoints each, so one pod restarting resends about 20 KB to each node, not 1 MB.

**Overload.** API Priority and Fairness sorts requests into levels and flows, each with its own share of concurrency and queues. A looping operator fills its own queue and gets 429, while node heartbeats and leader elections still get through.

**etcd** comes next. It is one replicated log, limited by disk sync, and every member holds all the data. Old revisions accumulate until compacted, and freed space returns only after defragmenting. Hit the quota and it raises an alarm that accepts little except reads and deletes. Alert well before, move high-churn `Event` objects to a separate etcd and defragment one member at a time.

> Consensus is covered in [Replication](/system-design/core-concepts/08-replication-failover-and-leader-election).

### What keeps working when things fail?

| Failure | Effect | Recovery |
|---|---|---|
| One API server dies | Its watchers reconnect | The load balancer drops it |
| One zone of a 2+2+1 etcd | At least 3 of 5 remain, writes continue | Replace members one at a time |
| etcd loses quorum | No changes. Running pods keep running | Restore members, or restore a snapshot |
| Active scheduler dies | Pending pods wait some seconds | A standby takes the Lease |
| Node goes silent | Marked unready, pods evicted minutes later | Replacements are scheduled |
| Most of a zone goes silent, not all | Eviction slows right down | It may be the network. A fully dead zone is evicted at the normal rate while others are healthy |

With the control plane gone, containers keep running, kubelets restart crashed ones and service routing keeps its last rules. Nothing moves to another node.

A leader Lease is renewed through the API with a version check. It is not a fencing token. An old leader that paused can act briefly, and version checks on writes are what limit the damage.

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Consensus store | One ordered, consistent history | Write throughput and size |
| Reconciliation loops | Self-healing | Delay before reality catches up |
| Watch cache | Cheap fan-out | Memory, and reads that may be slightly behind |
| Webhook failure policy `Fail` | Policy is always enforced | A broken webhook blocks writes |
| Many small clusters | Small blast radius | More to operate, lower utilisation |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Controllers call the kubelet to start pods" | Everyone watches the API server |
| "Add etcd members to scale writes" | More members make writes no faster |
| "Namespaces isolate tenants" | Add RBAC, quotas, network policy and pod security, or use separate clusters |
| "If a watch drops, we lose events" | Relist, then compare desired with actual |
| "Control plane down means an outage" | Running workloads continue, but cannot be changed or replaced |
| "Run more schedulers to go faster" | Standbys add availability. Parallel schedulers need split nodes or conflict handling |

**How deep to go:** with one to two years of experience, the components, the Deployment flow and reconciliation are a strong answer. Senior candidates are expected to discuss etcd quorum, watch scaling, overload and upgrades.

## 60-second recall

- **Truth:** etcd, five members, behind the API server only.
- **Loop:** list, watch, compare, act, record status.
- **Scheduler:** filter, sample, score, bind.
- **Concurrency:** `resourceVersion`, 409 on conflict, 410 means relist.
- **Scale:** watch cache, pagination, EndpointSlices, priority and fairness.
- **Failure:** running pods survive, changes stop.
- **Line to remember:** events tell you when to look, state tells you what to do.

:::depth Senior | Why a silent node is hard | You cannot tell dead from unreachable.
A kubelet renews a Lease about every 10 seconds, separately from the much larger node object. After under a minute of silence the node is marked unready and tainted. By default pods tolerate that for five more minutes before eviction.

The node may still be running them behind a network partition. A Deployment creates replacements anyway, so two copies can exist briefly. A StatefulSet does **not** replace a pod with the same name until the old one is confirmed gone, because two writers on one volume could corrupt data.

Forcing that deletion is you asserting the node is dead. Be sure, or cut off its storage first.

The controller also protects against its own bad view. It rate limits how fast it evicts, about one node every 10 seconds by default, slows further when more than about half of a zone is unhealthy, and stops if every zone looks dead. A broken link to the control plane should not reschedule the whole cluster onto nothing.
:::

:::depth Senior | Reads that may be stale | The cache is fast, so ask what freshness you need.
A list or get with `resourceVersion=0` accepts any recent copy from the cache, which may lag. It can even be older than something you saw from another API server.

Leaving it unset asks for the latest state, served either by a quorum read in etcd or, in newer versions, by a cache that first confirms it has caught up. A list with `resourceVersion=N` and `resourceVersionMatch=NotOlderThan` accepts anything at least as new as N, which is how a client avoids going backwards. `Exact` asks for the state at precisely N, and fails with 410 once that has been compacted.

Controllers work from informer caches that are always a little behind. That is safe for updates because writes carry `resourceVersion`, so acting on old data produces a conflict, not a silent overwrite.

Creating is the exception to watch, since there is no version to conflict with. Deterministic names help: a second create of the same name fails, where a generated name would quietly make a duplicate.
:::

:::depth Senior | Admission webhooks can take down the cluster | Your policy service is now in the write path.
Mutating webhooks run one after another and validating ones in parallel, all before anything is stored. With failure policy `Fail`, a dead webhook blocks every matching create, possibly including the pods that would repair the webhook. With `Ignore`, requests pass unchecked.

Run several replicas, use short timeouts of a few seconds rather than the maximum of 30, exclude system namespaces and the webhook's own namespace, and match only the resources you need. Choose `Fail` for security rules and `Ignore` for conveniences. Keep a documented way to remove the webhook configuration by hand.

For simple checks, built-in validating admission policies run inside the API server and avoid the network call altogether.

Test what happens with the webhook switched off before production does it for you.

Watch webhook latency as part of API latency. Two mutating hooks at 500 ms each add a second to every pod create, which shows up as slow scaling long before anything errors.
:::

:::depth Senior | Sharing a cluster between tenants | A namespace is a folder, not a wall.
A namespace scopes names and policies. It isolates nothing by itself. Stack the controls:

- RBAC so each team's accounts act only in its namespaces.
- ResourceQuota to cap CPU, memory and object counts, and LimitRange to give every container default requests.
- Network policies that deny by default, using a network plugin that enforces them.
- Pod security at the restricted level, so no privileged containers or host access.
- Taints and dedicated node pools where kernels must not be shared, with admission rules stopping tenants from adding their own tolerations.

Test the rules by trying to break them from inside a tenant pod.

They still share the API server, etcd and cluster-wide objects such as custom resource definitions. One team's controller can slow everyone, which is what Priority and Fairness limits.

For unrelated customers, give each a separate cluster or a much stronger sandbox. Say which threat you are designing for before choosing. A shared cluster suits colleagues who might make mistakes, not strangers who might attack.
:::

:::depth Staff | Restoring etcd | A restore is time travel.
A snapshot taken 15 minutes ago forgets recent writes. Nodes may run pods the store has never heard of, and watchers hold versions newer than the restored data.

Stop the API servers, restore all members from one snapshot, bump the revision and mark older history compacted so clients are forced to relist (recent etcd tooling supports this), then start the API servers. Keep them unready until their watch caches have loaded, and bring controllers back in stages, or they all reconcile at once and overload what you just repaired.

Before letting controllers act, ask what they will delete. A pod running on a node with no object behind it gets removed, and an external load balancer or disk created after the snapshot may be orphaned. Reconcile those by hand.

Back up secrets encryption keys separately, or the restored secrets are unreadable. Rehearse the whole procedure, and time it, because that number is your real recovery time.
:::

:::depth Staff | Running a thousand clusters | Isolation by multiplying, not by growing.
Give each cluster its own control plane and etcd. A central fleet service provisions, upgrades and pushes policy, and must not be needed for a cluster to keep running.

Upgrade in waves: a few internal clusters, then a small share of customers, with automatic halt on error rates. Upgrade API servers first, since kubelets may be older than them but never newer. Within a cluster, drain nodes a few at a time and respect pod disruption budgets.

Do not stretch one etcd across regions. Every write would pay the round trip. For regional recovery, keep configuration in git and snapshots elsewhere, build a new quorum in the target region, validate it and then move the API endpoint.

Keep monitoring per cluster too, so one view shows which are behind or unhealthy.

Policy pushed from the hub deserves the same staged rollout as code. A bad rule sent to all 1,000 clusters at once removes the isolation you built by having 1,000 of them.
:::
