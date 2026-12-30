# Kubernetes GPU scheduling, device plugins and resource discovery

> Study notes · AI Infrastructure & LLM Systems · Chapter 4: GPU Orchestration & Scheduling. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Kubernetes has no built-in idea of a GPU. With the long-standing device plugin model, a node advertises GPUs as an opaque integer, so the default scheduler can count them but cannot tell from that number which model they are, how much memory they have or which pairs share a fast link. Most confusing GPU scheduling behaviour comes from that gap between what the hardware is and what the API knows.

## Mental model

In the device plugin model there are two decisions made by two different components. The **scheduler** picks a node, using counts and labels. The **kubelet** on that node picks which physical devices the container gets, helped by a **device plugin** that knows the hardware. Anything the scheduler cannot express as a count or a label, it cannot reason about.

## How it works

### What a GPU node needs

A working node has a stack, and each layer can fail on its own:

1. The kernel driver.
2. A container toolkit that lets the runtime expose devices and driver libraries to containers.
3. A device plugin, usually a DaemonSet, that reports devices to the kubelet.
4. A discovery component that writes node labels such as GPU model and memory.
5. A metrics exporter. For NVIDIA hardware this is commonly the DCGM exporter, see [GPU telemetry](../06-01-gpu-telemetry/README.md).

The NVIDIA GPU Operator installs and manages these together.

### The device plugin protocol

The device plugin is a gRPC server on the node that talks to the kubelet over a local socket.

```mermaid
sequenceDiagram
    participant DP as Device plugin
    participant K as Kubelet
    participant A as API server
    participant S as Scheduler
    participant CR as Container runtime
    DP->>K: Register resource name
    K->>DP: ListAndWatch
    DP-->>K: device ids and health
    K->>A: node capacity and allocatable
    S->>A: watch pending pods and nodes
    S->>A: bind pod to node
    A-->>K: pod assigned
    K->>DP: Allocate chosen device ids
    DP-->>K: device nodes, mounts and env vars
    K->>CR: start container with devices
    DP-->>K: health change on a device
    K->>A: lower allocatable
```

`ListAndWatch` is a stream, so health changes arrive without polling. An unhealthy device reduces the node's allocatable count, but pods already using it are not necessarily stopped, so something else must react to the fault. The plugin may also implement `GetPreferredAllocation` to suggest which devices should be given out together.

### Requesting GPUs

GPUs are **extended resources**. They are requested in `limits`, they must be whole numbers, requests and limits must be equal, and they cannot be overcommitted.

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: inference-worker
spec:
  nodeSelector:
    nvidia.com/gpu.product: EXAMPLE-MODEL
  tolerations:
    - key: nvidia.com/gpu
      operator: Exists
      effect: NoSchedule
  containers:
    - name: server
      image: registry.example.com/llm-server:1.0
      resources:
        limits:
          nvidia.com/gpu: 2
          memory: 64Gi
          cpu: "16"
```

The `nodeSelector` label comes from discovery and pins a model. The taint and toleration keep ordinary pods off expensive nodes. Set CPU and memory too, or a CPU-hungry neighbour can strand the GPUs, as discussed in [bin-packing](../04-01-gpu-allocation-bin-packing/README.md).

### Making the scheduler pack GPUs

The default node scoring favours spreading load, which fragments GPU nodes. The `NodeResourcesFit` plugin can instead score the most allocated node highest, weighted on the GPU resource. Run it as a separate scheduler profile so that only GPU workloads are affected:

```yaml
apiVersion: kubescheduler.config.k8s.io/v1
kind: KubeSchedulerConfiguration
profiles:
  - schedulerName: gpu-binpack
    pluginConfig:
      - name: NodeResourcesFit
        args:
          scoringStrategy:
            type: MostAllocated
            resources:
              - name: nvidia.com/gpu
                weight: 5
              - name: cpu
                weight: 1
```

Pods opt in with `schedulerName: gpu-binpack`. Managed clusters may not let you change scheduler configuration, in which case the choices are a second scheduler deployment or a batch scheduler that offers packing. Two independent schedulers can race for the same free devices, and the kubelet then rejects the loser, so give each one its own node pool.

### Topology on the node

The scheduler sees a count, so two GPUs on a node may sit on different sockets. The kubelet's **Topology Manager** can align CPU cores and devices to NUMA nodes, with policies from `none` through `best-effort` and `restricted` to `single-numa-node`. The stricter policies reject a pod at admission when alignment is impossible, and the scheduler may not have known that would happen.

### Dynamic Resource Allocation

Dynamic Resource Allocation (DRA) is the newer model. Drivers publish `ResourceSlice` objects describing devices and their attributes, and workloads make a `ResourceClaim` with a `DeviceClass` and selectors. The scheduler can then choose devices by property, such as memory size or a shared interconnect, instead of counting anonymous units. It changes how drivers and manifests are written, so check the maturity of the feature and driver in your cluster version.

## Worked example

You can practise scheduling behaviour without any GPU by advertising a fake extended resource on a test node, which the Kubernetes documentation describes for custom hardware.

```bash
kubectl patch node my-node --subresource=status --type=json \
  -p='[{"op": "add", "path": "/status/capacity/example.com~1gpu", "value": "4"}]'

kubectl describe node my-node
kubectl get events --field-selector reason=FailedScheduling
```

With four fake devices on the node, expect two pods asking for two each to bind and a third to stay Pending with an insufficient resource event. Nothing distinguishes one fake device from another, which is exactly the information the count model lacks.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Device plugin with integer counts | Simple, mature and widely supported | No selection by attribute or topology |
| Dynamic Resource Allocation | Rich selection and sharing semantics | Newer API, driver support needed |
| Operator-managed node stack | Consistent installs and upgrades | Another control loop that can change nodes |
| Baked node images | Predictable and fast to boot | Rebuild and roll for every driver change |
| Strict topology policy | Aligned placement | Pods rejected at admission on nodes that looked free |

Start with the device plugin and labels. Move to DRA when you need to select by device properties that labels cannot express, such as on mixed nodes.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Pod Pending, insufficient GPUs, though nodes have them | Devices not advertised, or already allocated | `kubectl describe node`, allocatable against allocated | Restart or fix the plugin, find the holder |
| Allocatable dropped to zero | Plugin crashed or all devices marked unhealthy | Plugin logs, node events, kernel log | Drain and diagnose the node |
| Container starts but sees no GPU | Toolkit or runtime class misconfigured | Run a diagnostic command inside the container | Fix runtime configuration, validate at node join |
| Works on some nodes only | Driver and library versions differ | Versions by node label | One baseline per pool |
| Pod rejected after scheduling | Topology Manager could not align | Pod status reason | Relax the policy or resize the request |
| Failed job left the GPU busy | Orphaned process or stuck device | Processes holding the device | Node health check, reset or reboot |

A privileged container, or one given device access outside the plugin, can use GPUs that the scheduler believes are free. Restrict those paths, as covered in [workload isolation](../07-03-workload-isolation/README.md).

## Build it yourself

1. Create a local test cluster and advertise a fake resource as above on two nodes.
2. Deploy workloads with node selectors, taints and tolerations.
3. Inject failures: lower a node's advertised capacity while pods run, request more than any node has and remove a required label.
4. Record which pods stay Pending, which events explain why and whether running pods are affected.

## Check your understanding

1. **With a device plugin, what can the default scheduler know about a GPU?** How many of a named resource a node has free, plus whatever labels and taints describe the node.
2. **With a device plugin, who picks the physical device?** The kubelet, using the plugin.
3. **Why can you not request half a GPU this way?** Extended resources are whole numbers. Sharing needs the plugin or driver to advertise slices or replicas.
4. **Does marking a device unhealthy stop the pod using it?** Not by itself. It reduces allocatable capacity.
5. **Why can Topology Manager reject a bound pod?** Alignment is checked on the node after scheduling.
6. **What does DRA add?** Descriptions of devices that the scheduler can select against.

## Related topics

- [GPU allocation, placement and bin-packing strategies](../04-01-gpu-allocation-bin-packing/README.md)
- [GPU partitioning and sharing: MIG, time-slicing and trade-offs](../04-03-mig-and-time-slicing/README.md)
- [Gang scheduling and coordinated multi-GPU placement](../04-04-gang-scheduling/README.md)
- [Cluster provisioning, node lifecycle and capacity management](../04-07-cluster-node-lifecycle/README.md)
- [GPU telemetry: utilisation, memory, power, temperature and health](../06-01-gpu-telemetry/README.md)

## Further reading

- Kubernetes documentation, Device Plugins and Schedule GPUs.
- Kubernetes documentation, Dynamic Resource Allocation.
- NVIDIA GPU Operator documentation.
