# GPU faults, node failures and fault isolation

> Study notes · AI Infrastructure & LLM Systems · Chapter 6: AI Infrastructure Reliability & Observability. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A GPU can vanish from the bus, report uncorrectable memory errors, leave every peer in a collective waiting forever or keep running at reduced speed. In a multi-GPU replica one bad device stops the whole group. The job is to detect the fault, limit what it takes down and keep new work off suspect hardware without draining healthy capacity by mistake.

## Mental model

Separate three things: the **fault** (a bad memory cell), the **error** it causes (a corrupted value or driver event) and the **failure** users see (requests time out). Then ask two questions of every event. What is the smallest domain that can be restarted to clear it: a process, a GPU, a node or a fabric segment? Is it likely to come back?

Remediation is a ladder. Restart the workload, reset the device, reboot the node, remove the hardware. Climb only as far as the evidence requires.

## How it works

### Fault classes

| Class | Typical evidence | First suspicion |
|---|---|---|
| Application fault | Illegal access or MMU fault (Xid 13, 31) | A bug in kernel code or inputs |
| Memory error | Uncorrectable ECC (Xid 48), row remap events (63, 64) | Failing memory |
| Device lost | Xid 79, the GPU has fallen off the bus | PCIe, power or device failure |
| Link error | NVLink errors (Xid 74), PCIe replays | A marginal link or connector |
| Thermal or power | Clock event reasons, rising temperature | Cooling or power delivery |
| Node | Missed heartbeats, kernel panic, NIC or disk errors | The host, not the GPU |
| Silent | Wrong results or hangs with no event | Hardware corruption or a software deadlock |

Code meanings and recommended actions can change between driver generations, so hold the mapping as versioned data and check NVIDIA's Xid documentation. The same "application" code appearing on one device across unrelated workloads is a hardware suspect.

### Detection

No single source sees everything. Watch the kernel log or register for NVML Xid events. Compare reporting devices with inventory, because a lost GPU goes quiet. Put a watchdog on engine step progress and a timeout on the process group, because a collective with a dead rank simply waits. Run periodic known-answer tests, a fixed computation with a stored expected result, to catch silent corruption that raises no event.

### Containing the blast radius

The failure domain of a sharded replica is every GPU and host in it. [Tensor parallelism](../02-02-tensor-parallelism/README.md) across two nodes doubles the hardware whose failure stops that replica. MIG instances are designed to keep one instance's application faults away from the others, although losing the physical GPU takes down all of them. Time-slicing provides no such isolation, and processes sharing a GPU through MPS can be affected by one another's fatal errors.

In Kubernetes, the device plugin can report a GPU as unhealthy to the kubelet, which then stops allocating it to new pods. Pods already holding the device are not stopped by this. A node problem detector can surface kernel events as node conditions. Cordoning stops new placement. Draining moves existing work. They are separate actions and you will often want the first long before the second.

### A remediation state machine

```mermaid
stateDiagram-v2
    state "Healthy" as h
    state "Suspect" as s
    state "Cordoned" as c
    state "Draining" as d
    state "Reset or reboot" as r
    state "Validating" as v
    state "Quarantined" as q
    [*] --> h
    h --> s: error event
    s --> h: application fault explained
    s --> c: hardware evidence
    c --> d: replacement capacity ready
    d --> r: no processes remain
    r --> v: device visible again
    r --> q: does not recover
    v --> h: diagnostics pass
    v --> q: diagnostics fail or repeat fault
```

A GPU reset needs every process using the device to exit, and on some platforms NVLink-connected GPUs cannot be reset individually. Do not return hardware to service only because it reappeared. Run diagnostics such as `dcgmi diag`, a known-answer inference and a collective test across the group, then give it a small share of traffic.

The function below is a simplified example policy, not NVIDIA's recommended actions. It treats 13, 31, 43 and 45 as application codes, which on their own usually do not indicate broken hardware. Code 45 is cleanup after an abort or an earlier error, so when another code arrives with it, decide on that other code.

```python
APPLICATION_CODES = {13, 31, 43, 45}

def decide(xid, hardware_events_last_day):
    if hardware_events_last_day >= 3:
        return "quarantine"              # stop trusting resets
    if xid in APPLICATION_CODES:
        return "restart_workload"
    if xid == 79:
        return "cordon_drain_reboot"
    if xid in {48, 63, 95}:
        return "cordon_drain_reset"
    if xid == 64:
        return "quarantine"              # remapping could not be recorded
    return "cordon_and_investigate"
```

Add one interlock: a ceiling on how many nodes automation may cordon at once. A faulty rule or a bad driver rollout can otherwise remove the whole fleet faster than any hardware failure.

## Worked example

[SIMULATED] Assume each GPU has a probability of 0.001 per day of needing removal, independently, and repair takes 2 days.

```text
chance per day that a replica loses a GPU
  1 GPU replica:   about 0.001
  8 GPU replica:   1 - (1 - 0.001)^8 = about 0.008

fleet of 256 GPUs, expected GPUs out at any time
  = 256 x 0.001 x 2 = about 0.5 GPUs
if each removal drains a whole 8 GPU node
  = 0.5 x 8 = about 4 GPUs of capacity out on average
```

Averages understate the risk, because real failures cluster by rack, power feed, driver version and hardware batch. Plan spare capacity for losing a domain, not just a device.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Cordon on the first error | Less work lands on bad hardware | Healthy capacity removed by false positives |
| Wait for repeats | Fewer false positives | More failed requests in between |
| Reset the GPU | Fast, neighbours may keep running | Not always possible or sufficient |
| Reboot the node | Clears driver state | Every workload on the node moves |
| Smaller replica groups | Smaller blast radius | Lower maximum model size per replica |
| Keep idle spares | Quick replacement | Cost of unused GPUs |

Be aggressive with unambiguous events such as a lost device or uncorrectable memory errors. Be patient with application-level codes until they repeat across workloads.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Replica hangs without errors | A rank died and peers wait in a collective | Per-rank last completed step | Watchdog that restarts the whole group |
| New pods keep failing on one node | Bad device still advertised | Kernel log against device health state | Cordon and feed events to the device plugin |
| GPU reset fails | A process or agent still holds the device | Processes using the GPU, including monitoring | Stop agents first or reboot |
| Occasional nonsense output | Silent corruption or a software bug | Known-answer test on each device | Quarantine a device that fails repeatedly |
| Many nodes cordoned at once | Rule matches a common benign event | Event codes behind the actions | Rate-limit remediation and page a human |
| Repaired node fails again quickly | Returned without real validation | Fault history by GPU UUID | Keep history across reboots and replace |

## Build it yourself

Simulate a fleet with a controller that receives fault events.

1. Implement the state machine, the action table and a cordon ceiling.
2. Inject failures: a lost device, a rank that stops responding with no event, a storm of application faults from one bad job, and the same error on every node at once.
3. Check that the storm does not quarantine good hardware and that the fleet-wide case halts automation and alerts.
4. Record time from fault to no further placement, and capacity removed per incident.

## Check your understanding

1. **Why does one failed GPU stop a whole tensor-parallel replica?** Every layer needs all shards, and collectives wait for every rank.
2. **Why are hangs harder than crashes?** Nothing reports an error, so only progress watchdogs and timeouts reveal them.
3. **What is the difference between cordon and drain?** Cordon blocks new placement. Drain removes the work already there.
4. **Why cap automated cordoning?** A bad rule could remove far more capacity than any real fault.
5. **Why validate before returning a device?** Reappearing after a reset does not show that the underlying fault has gone.

## Related topics

- [GPU telemetry: utilisation, memory, power, temperature and health](../06-01-gpu-telemetry/README.md)
- [Replica health, failover and high-availability serving](../06-06-replica-health-failover/README.md)
- [Checkpointing, restart and workload recovery](../06-07-checkpoint-and-recovery/README.md)
- [Cluster provisioning, node lifecycle and capacity management](../04-07-cluster-node-lifecycle/README.md)
- [GPU partitioning and sharing: MIG, time-slicing and trade-offs](../04-03-mig-and-time-slicing/README.md)

## Further reading

- NVIDIA documentation on Xid errors and on DCGM diagnostics.
- Kubernetes Node Problem Detector documentation.
- Hochschild et al., "Cores That Don't Count", HotOS 2021, on silent corruption in processors.
