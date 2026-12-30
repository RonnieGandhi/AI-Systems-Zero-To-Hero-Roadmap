# GPU telemetry: utilisation, memory, power, temperature and health

> Study notes · AI Infrastructure & LLM Systems · Chapter 6: AI Infrastructure Reliability & Observability. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A dashboard can report a fully utilised GPU that is producing a fraction of the tokens it could. The same dashboard can stay green while a GPU throttles its clocks or accumulates memory errors. Telemetry is useful only if it answers whether a device is busy, productive and healthy, and whose work it is doing.

## Mental model

Ask four questions of every GPU, and expect a different signal for each: is it **allocated**, is it **busy**, is it **productive** and is it **healthy**. Then add a fifth: **who** is using it.

The signals come from layers. The driver exposes counters. A node agent samples them and attaches labels. A backend stores and alerts. Consumers such as autoscalers, health controllers and cost reports act on them. Each layer can lose information: by averaging, by sampling too slowly or by dropping the label that says which workload was running.

## How it works

### Where the numbers come from

**NVML** is the driver's management library and the source behind `nvidia-smi`. **DCGM** (Data Center GPU Manager) builds on it with field collection, profiling counters, health checks and diagnostics. **dcgm-exporter** publishes DCGM fields in Prometheus format. Hardware and driver faults appear as **Xid** messages in the kernel log. Above the device, the serving engine reports what the GPU cannot know: batch size, KV cache occupancy and tokens produced.

```mermaid
flowchart LR
    subgraph host["GPU node"]
        DRV["Driver and NVML"]
        DC["DCGM exporter"]
        KU["Kubelet pod<br/>resources API"]
        KL["Kernel log<br/>(Xid)"]
        EN["Engine metrics"]
    end
    subgraph backend["Monitoring"]
        TS[("Time series")]
        LG["Log pipeline"]
        AL["Alerts"]
        HC["Health controller"]
    end
    DRV --> DC
    KU -->|"device to pod"| DC
    DRV -.->|"faults"| KL
    DC -->|"scrape"| TS
    EN -->|"scrape"| TS
    KL --> LG
    TS --> AL
    LG --> AL
    AL --> HC
    HC -.->|"cordon or drain"| host
```

A minimal direct read through the official Python bindings (`nvidia-ml-py`) shows what is available:

```python
import pynvml as nv

nv.nvmlInit()
for index in range(nv.nvmlDeviceGetCount()):
    gpu = nv.nvmlDeviceGetHandleByIndex(index)
    memory = nv.nvmlDeviceGetMemoryInfo(gpu)
    util = nv.nvmlDeviceGetUtilizationRates(gpu)
    print(
        nv.nvmlDeviceGetUUID(gpu),
        util.gpu,                  # share of time any kernel was running
        util.memory,               # share of time memory was read or written
        memory.used, memory.total, # bytes
        nv.nvmlDeviceGetPowerUsage(gpu),                    # milliwatts
        nv.nvmlDeviceGetTemperature(gpu, nv.NVML_TEMPERATURE_GPU),
        nv.nvmlDeviceGetCurrentClocksThrottleReasons(gpu),  # bitmask
    )
nv.nvmlShutdown()
```

### Utilisation is not one number

The familiar GPU utilisation figure is the share of the sample period in which at least one kernel was executing. One tiny kernel keeps it high. It measures time, not how much of the chip was used.

| Signal (DCGM field) | What it tells you | What it misses |
|---|---|---|
| Utilisation (`DCGM_FI_DEV_GPU_UTIL`) | Some kernel was running | How much hardware that kernel used |
| SM active (`DCGM_FI_PROF_SM_ACTIVE`) | Share of streaming multiprocessors holding work | Whether the work was matrix math or waiting |
| SM occupancy (`DCGM_FI_PROF_SM_OCCUPANCY`) | Resident warps against the maximum | Low values can be normal for compute-bound matrix kernels |
| Tensor pipe (`DCGM_FI_PROF_PIPE_TENSOR_ACTIVE`) | Matrix units working | Decode is memory-bound, so low can be expected |
| DRAM active (`DCGM_FI_PROF_DRAM_ACTIVE`) | Memory interface busy | Whether it moved weights, KV cache or copies |

The profiling fields need hardware and driver support, and they use performance counters that other profilers also want. Pause the collector before running [kernel profiling](../06-02-kernel-profiling/README.md).

### Memory

Device memory used is close to meaningless for load on an LLM server, because engines commonly preallocate a KV cache pool at start. The gauge sits high and flat whether there are no requests or hundreds. Read occupancy from the engine and use device memory to catch other things: a second process on the card, growth over days that suggests fragmentation or a leak, and headroom before an out-of-memory failure. [GPU memory accounting](../01-06-gpu-memory-accounting/README.md) breaks down what fills it.

### Power, temperature and clocks

Under a power or thermal limit a GPU lowers its clocks and keeps working. Nothing errors. Latency rises. The **clock event reasons** bitmask (throttle reasons in older tools) says why, for example a software power cap, a hardware thermal slowdown or an external power brake. Track SM clock next to it, and memory temperature separately from GPU temperature where the device reports both. In a tensor-parallel group every rank waits for the slowest, so one hot card slows the whole replica.

### Health

- **ECC errors.** Corrected errors are fixed in hardware and worth trending. Uncorrected errors can corrupt or kill work. Volatile counts reset with the driver, aggregate counts persist across resets.
- **Row remapping or page retirement.** The device replaces bad memory. A pending or failed remap calls for a reset or replacement.
- **Link errors.** Rising PCIe replay or NVLink error counters point to a marginal link before it fails.
- **Xid events.** Each has a code. Some indicate an application bug, others a failing device. The exporter's Xid field holds the most recent code, not a count, so treat the kernel log as the event source.
- **Active checks.** `dcgmi diag` runs diagnostics. Levels that stress the device belong on drained nodes.

Response to these signals is covered in [GPU faults and isolation](../06-05-gpu-faults-isolation/README.md).

### Labels and attribution

A GPU UUID alone does not help an on-call engineer. The exporter can join each device to its pod through the kubelet pod resources API, giving labels for namespace, pod and container, from which you derive model and tenant. MIG instances report as separate entities. Under time-slicing, device-level counters cover every process on the card and do not split cleanly by pod, so take attribution there from the engines. Keep request ids out of metric labels, which would explode series cardinality. Put them in [traces](../06-03-inference-tracing/README.md).

### Sampling and alerting

A gauge scraped every so often shows one instant of each interval, so short stalls and spikes disappear. Sample more often on the node and export maximums, or use cumulative counters where they exist. Alert on conditions that need action:

```yaml
groups:
  - name: gpu-health
    rules:
      - alert: GpuUncorrectableMemoryError    # enable this field in the exporter first
        expr: increase(DCGM_FI_DEV_ECC_DBE_VOL_TOTAL[10m]) > 0
      - alert: GpuLinkReplaysRising
        expr: increase(DCGM_FI_DEV_PCIE_REPLAY_COUNTER[10m]) > 0
        for: 10m
      - alert: GpuTelemetryMissing
        expr: absent_over_time(DCGM_FI_DEV_GPU_TEMP[5m])
```

The exporter's field list is configurable and not every field is enabled by default. The ECC counters are commented out in the shipped list of many versions, and a rule on a series that does not exist never fires. The last rule matters: a GPU that has fallen off the bus, or a dead exporter, stops reporting rather than reporting a bad value. Because `absent_over_time` fires only when every series is gone, also compare the number of reporting GPUs with the inventory.

## Worked example

[SIMULATED] Two services on identical GPUs, each with kernels running 90% of wall time.

```text
service A: batch 1,  decode step 20 ms   tokens/s = 1 / 0.020  = 50
service B: batch 64, decode step 25 ms   tokens/s = 64 / 0.025 = 2,560
utilisation reported by both             = about 90%
```

The batch sizes and step times are assumptions, chosen to show the shape of the problem. Utilisation cannot separate these two, so never autoscale or judge efficiency on it alone. Use tokens per second against a measured ceiling, queue depth and KV occupancy.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Frequent sampling | Visibility of short events | Agent overhead and storage |
| Profiling counters | A view of productive work | Contention with profilers, limited hardware support |
| Pod and tenant labels | Attribution and routing of alerts | Series cardinality and churn |
| Device signals only | Uniform across all workloads | No notion of tokens or requests |
| Engine signals added | Meaningful efficiency | Names and semantics differ by engine |

Collect health signals on every node without exception. Add detailed profiling where you make capacity decisions.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| High utilisation, low throughput | Small batches or memory-bound stalls | Tensor and DRAM activity, batch size | Fix batching before adding GPUs |
| One replica slower than identical peers | Power or thermal throttling | Clock event reasons and SM clock | Fix cooling or power, drain if persistent |
| Memory shows full on an idle server | Preallocated KV pool | Engine KV occupancy | Alert on engine occupancy instead |
| GPU silently missing from dashboards | Device lost or exporter down | Reporting count against inventory, kernel log | Alert on absence and drain the node |
| Metrics cannot be tied to a team | Missing pod labels or shared GPU | Exporter pod mapping | Enable the mapping, use engine metrics when sharing |
| Gaps during performance tests | Profiler holding the counters | Collector logs | Schedule profiling on a drained node |

## Build it yourself

Write a small exporter around the NVML snippet, or a fake NVML if you have no GPU.

1. Sample often, export the last value and the maximum per scrape interval, and add an owner label from a static map.
2. Inject failures: make a device raise errors on read, freeze one value, add a short spike between scrapes and kill the exporter.
3. Check which of these your alerts detect and how long each takes.

## Check your understanding

1. **What does GPU utilisation actually measure?** The share of time at least one kernel was executing, regardless of how much of the chip it used.
2. **Why is used memory a poor load signal for LLM serving?** The engine reserves its KV pool in advance, so usage barely moves with traffic.
3. **How does throttling show up?** As lower clocks and higher latency with no errors, explained by the clock event reasons.
4. **Why alert on missing data?** A lost device or dead agent produces silence, which threshold alerts never catch.
5. **Why keep request ids out of metric labels?** Each new value creates a new series, which overwhelms the time series store.
6. **Which counters help spot a marginal link early?** PCIe replay and NVLink error counters that keep increasing.

## Related topics

- [Kernel profiling and compute or memory bottleneck analysis](../06-02-kernel-profiling/README.md)
- [Token-, request-, queue- and model-level metrics](../06-04-serving-metrics/README.md)
- [GPU faults, node failures and fault isolation](../06-05-gpu-faults-isolation/README.md)
- [Kubernetes GPU scheduling, device plugins and resource discovery](../04-02-kubernetes-gpu-scheduling/README.md)
- [Agent and LLM observability: traces, spans and execution timelines](../../applied-ai-and-agent-engineering/07-01-agent-observability/README.md)

## Further reading

- NVIDIA NVML API reference.
- NVIDIA Data Center GPU Manager (DCGM) documentation and the dcgm-exporter project.
- NVIDIA documentation on Xid errors.
