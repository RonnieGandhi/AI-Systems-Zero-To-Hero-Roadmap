# Training cost modelling and cluster utilisation

> Study notes · AI Infrastructure & LLM Systems · Chapter 8: LLM Training & Adaptation Infrastructure. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Training estimates usually miss even when the arithmetic count is right, because they assume that every reserved GPU computes useful steps every second. Queueing, restarts, abandoned experiments and idle reservations decide what is actually paid for.

## Mental model

Think of a funnel. You pay for GPU hours. Some are allocated to jobs, some of those run training steps, some steps survive to the final model and only part of each step is model arithmetic. Every stage has a ratio that you can measure, and the ratios multiply.

Keep price as a variable until the end. Hours follow from the model, the data and the system, while price follows from your contract.

```mermaid
flowchart TB
    P["GPU hours paid for"] --> A["Allocated to a job"]
    P -.->|"lost"| L1["Unassigned: fragmentation,<br/>gaps, maintenance"]
    A --> R["Running training steps"]
    A -.->|"lost"| L2["Start-up, evaluation,<br/>idle interactive sessions"]
    R --> U["Steps that survive"]
    R -.->|"lost"| L3["Redone after failure<br/>or preemption"]
    U --> M["Model arithmetic"]
    U -.->|"lost"| L4["Communication, memory<br/>stalls, data wait"]
```

## How it works

### Estimate one run

```python
def estimate(flops_per_token, tokens, gpus, peak_flops, mfu, goodput):
    """Return (productive wall hours, GPU hours the job must be allocated)."""
    wall_hours = flops_per_token * tokens / (gpus * peak_flops * mfu) / 3600
    return wall_hours, wall_hours * gpus / goodput
```

The FLOPs per token formula and the meaning of MFU are in the [training performance notes](../08-08-training-performance-mfu/README.md). Do not assume MFU. Run your actual code on the target hardware and scale for a short time, and use what you measure.

**Goodput** here is the fraction of allocated time that advances the model. It loses time to checkpoint stalls, work redone after failures, restart and rendezvous, evaluation and compilation. Count each loss once. Data waits, and anything else inside the window where you measured MFU, already lower MFU.

For failures, a useful first estimate is:

```text
lost time per failure = checkpoint interval / 2 + restart time
number of failures    = run length / mean time between failures of the job
```

Failure rate rises with the number of nodes, so a figure measured on a small job does not carry over.

### Estimate the programme

The final run is one line of the budget. Add small-scale debugging, hyperparameter and architecture sweeps, data ablations, failed runs and post-training stages. These can together exceed the final run. Scaling-law style experiments at small size are a way to spend a little to avoid wasting a lot, so budget them on purpose.

### Choose how to buy

```text
cost per useful GPU hour = price per GPU hour / (utilisation x goodput)
utilisation here = share of paid hours allocated to jobs, not the nvidia-smi figure

reservation: pay r for every hour of the term
on demand:   pay d only for hours used
reservation is cheaper when utilisation > r / d
```

Preemptible capacity lowers price and lowers goodput. It pays off only if checkpoints are frequent compared with the time between preemptions and restart is automatic.

GPU hours usually dominate, but they are not the whole bill. Checkpoints multiply by their retention count, datasets are often kept in several processed versions and moving either between regions or providers can be both charged and slow. Estimate these from sizes you already know.

### Track the run against the plan

An estimate helps only if someone compares it with reality. From the first day, record allocated hours, productive hours and MFU. Set decision points in advance: if the loss or the MFU at a given token count misses a stated threshold, pause and investigate. Ending a bad run early can save more than any tuning of the run itself.

### Raise cluster utilisation

Track three separate numbers: GPUs allocated as a share of GPUs owned, activity while allocated and useful arithmetic while active. A cluster can be fully allocated and mostly idle.

Low allocation usually comes from [gang scheduling](../04-04-gang-scheduling/README.md), where free GPUs wait for enough companions, and from [fragmentation](../04-01-gpu-allocation-bin-packing/README.md). Backfill holes with small preemptible jobs and apply priorities and quotas. Low activity often comes from interactive sessions holding devices. Reporting allocation by team, not only usage, gives owners a reason to release them.

### Attribute the hours to teams

Showback reports what each team held. Chargeback bills it. Either one needs rules written in advance for queued, preempted and failed work and for idle reservations. Counting allocation and not activity makes releasing unused GPUs worthwhile. Losses caused by the platform, such as node failures, are better carried by the platform, or teams will design around the accounting instead of the problem. The borrowing mechanics are in the [quota and fairness notes](../07-02-tenant-quotas-fairness/README.md).

## Worked example

### A run, then a programme

[SIMULATED] Assume 4.84e10 FLOPs per token (the model in the performance notes), 1 trillion tokens, 256 GPUs with a peak of 300 TFLOP/s each, MFU of 40% and goodput of 85%.

```text
total work    = 4.84e10 x 1e12                  = 4.84e22 FLOPs
throughput    = 256 x 3.0e14 x 0.40             = 3.07e16 FLOPs per second
wall time     = 4.84e22 / 3.07e16 / 3600        = 438 hours of productive time
GPU hours     = 438 x 256                       = 112,000
with goodput  = 112,000 / 0.85                  = 132,000
with experiments equal to the final run         = 264,000

sensitivity: MFU 30% instead of 40% turns 132,000 into 176,000
```

These are allocated hours. Divide by the share of paid hours that gets allocated, then multiply by your own price per GPU hour. The sensitivity line is often more useful to a reviewer than the headline, because it shows which assumption to measure next.

Part of the goodput gap can be predicted. With a checkpoint stall of 60 seconds every 38 minutes, about 2.6% is lost to saving. With one failure per 12 hours costing 19 minutes of redone work and an assumed 10 minute restart, another 4% goes to failures.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Reserved capacity | Guaranteed GPUs and lower unit price | Paying for idle hours |
| On-demand capacity | Pay for what you use | Higher price and uncertain availability |
| Preemptible capacity | Lowest price | Lost work and restart engineering |
| More GPUs per job | Sooner results | More failures, often lower efficiency |
| Very high cluster utilisation | Less waste | Longer queues and slower experiments |

A cluster run near full allocation makes researchers wait. Decide what queue delay is acceptable, then size capacity to it. Idle headroom is the price of fast iteration.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Budget exhausted before the final run | Experiments never estimated | Spend by category | Programme budget with a reserve |
| Cluster full, little progress | Allocation mistaken for use | Activity per allocated GPU | Idle detection and reclaim |
| Large jobs wait for days | Fragmentation and no gang policy | Free GPUs against job shapes | Placement policy and backfill |
| Preemptible job never finishes | Checkpoint interval near preemption interval | Progress per restart | Shorter interval, cheaper saves |
| Run costs far above estimate | Assumed MFU or goodput | Measured values against plan | Re-estimate from a calibration run |

## Build it yourself

Put the estimator into a script or sheet with every assumption as a named input.

1. Calibrate MFU from a short run on a small model.
2. Inject a failure process: draw random failures and preemptions, and simulate redone work for several checkpoint intervals.
3. Compare the simulated goodput with the first-order formula.
4. Find the two inputs to which total GPU hours are most sensitive.

## Check your understanding

1. **Why is MFU not enough to estimate cost?** It ignores time lost to failures, waiting, evaluation and idle allocation.
2. **When does a reservation beat on-demand?** When utilisation exceeds the ratio of reserved to on-demand price.
3. **Why can a fully allocated cluster be wasteful?** Allocated GPUs may be idle or redoing work.
4. **What makes preemptible capacity workable?** Cheap, frequent checkpoints and automatic restart.
5. **Why does a bigger job often cost more GPU hours?** Efficiency tends to fall and failures become more frequent.
6. **What should a cost estimate show besides the total?** Its assumptions and sensitivity to them.

## Related topics

- [Training performance: MFU, GPU utilisation and scaling efficiency](../08-08-training-performance-mfu/README.md)
- [Checkpoint creation, storage, sharding and restore](../08-07-training-checkpoints/README.md)
- [Gang scheduling and coordinated multi-GPU placement](../04-04-gang-scheduling/README.md)
- [GPU allocation, placement and bin-packing strategies](../04-01-gpu-allocation-bin-packing/README.md)
- [Capacity planning, performance modelling and inference cost attribution](../06-08-capacity-planning-cost/README.md)

## Further reading

- Hoffmann et al., "Training Compute-Optimal Large Language Models", 2022.
- Jeon et al., "Analysis of Large-Scale Multi-Tenant GPU Clusters for DNN Training Workloads", USENIX ATC 2019.
