# Cluster provisioning, node lifecycle and capacity management

> Study notes · AI Infrastructure & LLM Systems · Chapter 4: GPU Orchestration & Scheduling. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

GPU nodes fail, degrade and need upgrades, and the worst case is not a dead node but a half-broken one. A node with one flaky device or a slow network link still looks schedulable, receives work and ruins every distributed job placed on it. The rule worth enforcing is that a node accepts work only after proving it is healthy.

## Mental model

Treat every node as a **state machine** with an owner for each transition. Capacity is not the number of nodes you bought. It is the number that are validated, healthy, schedulable and not set aside for something else, and that number changes every day.

## How it works

### Lifecycle

```mermaid
stateDiagram-v2
    state "Provisioning" as provisioning
    state "Validating" as validating
    state "In service" as ready
    state "Cordoned and draining" as draining
    state "Quarantined" as quarantine
    state "Repair or upgrade" as repair
    state "Retired" as retired
    [*] --> provisioning
    provisioning --> validating : image and drivers installed
    validating --> ready : all checks pass
    validating --> quarantine : a check fails
    ready --> draining : fault or planned work
    draining --> quarantine : fault
    draining --> repair : planned work
    quarantine --> repair : diagnosed
    repair --> validating : changes applied
    quarantine --> retired : unrecoverable
    retired --> [*]
```

There is no edge from repair straight back to service. Every path into service goes through validation.

### Provisioning and baseline

A node is defined by firmware, operating system image, kernel driver, container toolkit, network drivers and the agents that run on it. Pin the combination as one versioned baseline and build it into images or apply it declaratively. Mixed versions inside one job are a source of failures that look like application bugs, so label each node with its baseline and keep multi-node jobs within one.

### Acceptance checks

Validation should exercise what jobs will use:

- device count and memory as expected, with no pending memory errors
- hardware diagnostics, for NVIDIA devices `dcgmi diag`
- sustained load long enough to reach thermal steady state
- intra-node and inter-node collective bandwidth, for example with the `nccl-tests` suite
- storage and registry throughput

Compare results with the fleet, not only with a pass mark. A node running well below its peers still passes "it works" and then sets the pace for every job that has to wait for it.

### Detecting trouble in service

Watch kernel log Xid messages from the NVIDIA driver, memory error counters, thermal and power throttling, link errors and jobs that fail repeatedly on the same node. Turn findings into node conditions that the scheduler respects. In Kubernetes the node-problem-detector project can publish conditions, and a controller then applies taints. The signals and their collection belong to [GPU telemetry](../06-01-gpu-telemetry/README.md), and fault handling to [GPU faults and isolation](../06-05-gpu-faults-isolation/README.md).

### Draining safely

```bash
#!/usr/bin/env bash
set -euo pipefail
NODE="${1:?usage: drain.sh NODE_NAME}"

# stop new placements, then move running work away
kubectl cordon "$NODE"
kubectl drain "$NODE" --ignore-daemonsets --delete-emptydir-data \
  --grace-period=600 --timeout=30m

# on the node itself, after it is empty
# dcgmi diag -r 3

# only after validation passes
# kubectl uncordon "$NODE"
```

Cordon stops new pods. Drain evicts existing ones and respects disruption budgets, so a budget that allows no disruption blocks it. A distributed job does not survive losing one member, so prefer to wait for long jobs to finish or checkpoint them before draining.

### Automated remediation with limits

Automation should escalate: restart the agent, reset the device, reboot, replace. Cap how many nodes it may cordon at once and per failure domain. A bad health check or a faulty driver rollout can otherwise drain the whole cluster faster than a person can respond. Count repeat offenders, and retire a node that keeps returning with the same fault.

### Upgrades

Upgrade a canary group first and run real workloads there before expanding. Roll by failure domain in batches small enough that the remaining capacity still covers demand. Keep the previous baseline available for rollback.

## Worked example

[SIMULATED] Assume peak demand needs 100 nodes, 2% of nodes are unhealthy or in repair at any time and upgrades take 5 nodes out at once.

```text
nodes to provision = (100 + 5) / 0.98 = 107.1, so 108
```

[SIMULATED] Now assume each node independently fails once in 1,000 days on average. A job that uses 64 nodes sees a failure about every `1,000 / 64 = 15.6` days. A job that uses 1,000 nodes sees one about daily. Larger jobs need shorter checkpoint intervals and faster replacement even when individual hardware is reliable.

Spare capacity is also procurement time. If new hardware takes months to arrive, plan against a demand forecast and a failure rate, and decide in advance which workloads give up capacity during a shortage.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Strict acceptance tests | Fewer bad nodes reach jobs | Slower return to service |
| Automatic remediation | Fast recovery out of hours | Risk of mass action from a bad signal |
| Repair in place | Keeps hardware and locality | Recurring faults if the root cause is missed |
| Replace on fault | Simple and quick | Needs spares and loses evidence unless captured |
| Fast rolling upgrades | Short period of mixed versions | Less capacity and larger blast radius |

Capture logs and diagnostics before rebooting or replacing. Evidence is usually gone afterwards.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Jobs fail repeatedly on one node | Undetected hardware fault | Failures grouped by node, kernel log | Quarantine after repeated job failures |
| Capacity shrinks over weeks | Cordoned nodes forgotten | Time each node has spent out of service | Owner and deadline on every quarantine |
| Node flaps in and out of service | Intermittent fault or threshold too tight | State transition history | Require a full revalidation, limit returns |
| Multi-node job fails after an upgrade | Mixed driver or library baseline | Baseline label of every member | Keep jobs within one baseline |
| Drain never completes | Disruption budget or stuck pod | Blocking pods and budgets | Fix the budget, coordinate with the owner |
| Many nodes drained at once | Faulty health check | What the nodes have in common | Global remediation cap and a stop switch |

## Build it yourself

1. Implement the state machine above as a controller over a list of fake nodes with health signals.
2. Add validation, a concurrency cap on draining and a repeat-offender rule.
3. Inject failures: a node that flaps, a health check that suddenly reports every node bad and a repair that does not fix the fault.
4. Record capacity over time, jobs disrupted and whether any node entered service without validation.

## Check your understanding

1. **Why is a degraded node worse than a dead one?** It keeps receiving work and slows or breaks jobs without an obvious error.
2. **Why must repair lead to validation and not to service?** A repair is a claim until tests confirm it.
3. **What does a disruption budget do during drain?** It limits voluntary evictions and can block the drain.
4. **Why cap automated remediation?** A wrong signal applied to every node is an outage.
5. **Why do large jobs fail more often than the per-node rate suggests?** Any one of many nodes failing stops the job.
6. **What should be counted as capacity?** Only validated, healthy, schedulable nodes that are not reserved.

## Related topics

- [GPU allocation, placement and bin-packing strategies](../04-01-gpu-allocation-bin-packing/README.md)
- [GPU autoscaling, warm pools and scale-to-zero trade-offs](../04-06-gpu-autoscaling/README.md)
- [GPU telemetry: utilisation, memory, power, temperature and health](../06-01-gpu-telemetry/README.md)
- [GPU faults, node failures and fault isolation](../06-05-gpu-faults-isolation/README.md)
- [Checkpointing, restart and workload recovery](../06-07-checkpoint-and-recovery/README.md)

## Further reading

- NVIDIA DCGM documentation.
- NVIDIA documentation, Xid errors.
- Jeon et al., "Analysis of Large-Scale Multi-Tenant GPU Clusters for DNN Training Workloads", USENIX ATC 2019.
