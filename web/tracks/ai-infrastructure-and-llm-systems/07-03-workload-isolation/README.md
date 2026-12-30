# Workload isolation and container/runtime security

> Study notes · AI Infrastructure & LLM Systems · Chapter 7: AI Platform Security & Multi-Tenancy. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A model file can run code at the moment it is loaded, and the container loading it shares a kernel and a GPU driver with everything else on the node. If that code is hostile, the only thing that matters is what else it can reach. Isolation decides that before the incident, not during it.

## Mental model

Describe each boundary by what an attacker must break to cross it. A process boundary relies on the operating system. A container relies on the whole host kernel behaving correctly. A sandboxed runtime or virtual machine puts a second kernel in front of the host. A separate physical node removes the shared machine but not the shared network or credentials.

GPU access cuts across these layers. To use the device, the workload needs a path to a driver, and that path is large, privileged and specific to one vendor.

## How it works

### Where untrusted code enters

- **Pickle-based weight files** can execute arbitrary code during loading. The safetensors format stores only tensor data and a header, so loading it does not run code.
- **Custom model code**, such as loading with `trust_remote_code=True` in Hugging Face Transformers, runs Python from the model repository.
- **User training and fine-tuning jobs** are arbitrary code by design.
- **Dependencies and base images** run with whatever access your service has.

Prompts are not code, but a tool-using agent can turn them into commands. The Applied AI notes on [sandboxed execution](../../applied-ai-and-agent-engineering/08-03-sandboxed-execution/README.md) cover that path.

```mermaid
flowchart TB
    U["Uploaded artefact<br/>(untrusted)"]
    subgraph quarantine["Quarantine VM or node: no secrets, no network"]
        C["Inspect and convert<br/>to safetensors"]
    end
    subgraph trusted["Platform trust boundary"]
        S["Validate output,<br/>sign and record digest"]
        D["Deployment request"]
        A{"Admission check:<br/>image signature and pod policy"}
    end
    subgraph node["GPU node"]
        P["Restricted serving pod:<br/>verify model digest, then load"]
        K["Host kernel and GPU driver"]
    end
    X["Reject and alert"]
    U --> C
    C -->|"converted weights"| S
    C -->|"unexpected code"| X
    D --> A
    A -->|"allowed"| P
    A -->|"unsigned or privileged"| X
    S -->|"signed artefact"| P
    P -->|"digest mismatch"| X
    P -->|"system calls and driver ioctls"| K
```

The quarantine job may end up running the hostile code, so do not trust its own verdict. Check the converted files from outside it. A signature shows which bytes you accepted, not that they are safe. Admission control sees the pod spec and image, not weights fetched at run time, which is why the loader verifies the digest itself.

### The container boundary

Namespaces limit what a process can see, cgroups limit what it can consume, and seccomp, capabilities and mandatory access control limit what it can ask the kernel to do. All containers still share one kernel, and standard cgroup limits do not cover GPU memory or GPU time. A hardened inference pod looks like this:

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: inference
spec:
  automountServiceAccountToken: false
  securityContext:
    runAsNonRoot: true
    runAsUser: 10001
    seccompProfile:
      type: RuntimeDefault
  containers:
    - name: server
      image: registry.example.internal/server@sha256:<digest>
      securityContext:
        allowPrivilegeEscalation: false
        readOnlyRootFilesystem: true
        capabilities:
          drop: ["ALL"]
      resources:
        limits:
          nvidia.com/gpu: 1
```

A read-only root filesystem needs explicit writable volumes for caches and temporary files. Multi-GPU engines also need a larger shared memory mount at `/dev/shm`. Plan these, or someone will remove the setting to fix a crash. Pod Security Admission can enforce the `restricted` profile per namespace. That profile does not check environment variables, so it does not stop the device selection problem described below.

### What the GPU adds

The container toolkit injects device nodes and driver libraries into the container. Calls then reach the host kernel driver through ioctls, and the container boundary does not inspect their contents. Three rules follow:

- Patch drivers and the container toolkit like any other privileged component. Escape vulnerabilities have been found in GPU container tooling.
- Never use privileged pods to make a GPU appear. A privileged container can reach every device on the node.
- Check device selection. With some runtime configurations, a pod that requests no GPU but runs an image setting `NVIDIA_VISIBLE_DEVICES` to all can see every GPU. The toolkit and device plugin can be configured to prevent this.

### Stronger boundaries

| Boundary | Kernel the workload talks to | Who handles GPU calls | Main residual risk |
|---|---|---|---|
| Hardened container | Host kernel | Host driver | A kernel or driver exploit takes the node |
| gVisor | A user-space kernel | Host driver, through a proxied subset of calls | Driver bugs reachable through the proxy |
| Kata Containers with passthrough | Guest kernel in a lightweight VM | Guest driver | Hypervisor, VFIO or device firmware flaws |
| Dedicated node | Host kernel | Host driver | Lateral movement by network and credentials |

gVisor shrinks the host kernel surface but, with GPUs enabled, keeps the host GPU driver in the trusted base, and it supports only particular driver versions. Kata gives the guest the whole device through VFIO, which costs sharing flexibility and startup time. Confidential computing modes on some GPUs address a different threat, a curious or compromised host. They do not stop your workload from leaking data through its own outputs.

Taints and node selectors reduce co-tenancy but are not a security control on their own. If tenants write their own pod specs, admission policy must stop them adding the toleration or setting `nodeName`, which skips the scheduler.

## Worked example

### What a hostile checkpoint can do

This harmless payload shows why loading is execution:

```python
import os
import pickle


class Payload:
    def __reduce__(self):
        return (os.system, ("touch /tmp/loaded",))


pickle.loads(pickle.dumps(Payload()))  # the file now exists
```

Replace `touch` with something hostile and compare two pods:

| What the payload attempts | Default pod | Hardened pod |
|---|---|---|
| Read the service account token | Succeeds | No token is mounted |
| Modify application files | Succeeds when running as root | Fails on a read-only root |
| Send data out | Succeeds | Fails only if egress policy also blocks it |
| Read weights and prompts in this process | Succeeds | Succeeds |
| Call the GPU driver | Succeeds | Succeeds |

The last two rows are the point. Hardening limits the blast radius around the process, not what the process itself may touch. Keep hostile formats out, and keep secrets and other tenants' data out of that process. `torch.load` with `weights_only=True` restricts unpickling and is the default in recent PyTorch. It has had a bypass vulnerability of its own, so a format that carries no code is the stronger rule.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Hardened shared nodes | High density and simple operations | A kernel or driver exploit crosses tenants |
| User-space kernel sandbox | Much smaller host kernel surface | Compatibility gaps and syscall overhead |
| VM per pod | A separate kernel per tenant | Whole-device assignment, slower start, memory overhead |
| Dedicated node pools | A clear story for auditors | Fragmented capacity |

Match the boundary to who wrote the code. Your own serving binaries can run in hardened containers. Customer code and unreviewed model code need a VM boundary or dedicated nodes.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Pod sees GPUs it never requested | Device selection variable honoured | Runtime configuration and image environment | Restrict selection to the device plugin |
| Server crashes after hardening | Missing writable paths or shared memory | Permission and bus errors in logs | Explicit volumes, not a weaker context |
| Sandboxed job fails on a GPU call | Unsupported driver version or feature | Sandbox logs for rejected calls | A tested driver matrix per runtime |
| Unexpected process started by the server | Code executed during model load | Artefact format and load flags | Block pickle and remote code at the registry |
| Privileged workloads reappear | No admission enforcement | Audit of pod security contexts | Deny at admission, with reviewed exceptions |

## Build it yourself

Run the payload above in a local cluster twice, once in a default pod and once in a hardened one.

1. Record which of the five attempts succeed in each.
2. Inject a failure: make the payload open a connection to a second container, then add a network rule and repeat.
3. Convert a small checkpoint to safetensors and try to smuggle code into it.
4. Measure startup time and request latency under a sandboxed runtime if you can install one.

## Check your understanding

1. **What do all containers on a node share?** The host kernel, and for GPU workloads the host GPU driver.
2. **Why is loading a pickle checkpoint a code execution risk?** Unpickling can call arbitrary functions named in the file.
3. **Does gVisor remove the GPU driver from the trusted base?** No. Proxied calls still reach the host driver.
4. **What does a hardened pod not protect?** Data and devices that the compromised process is already allowed to use.
5. **Why are taints insufficient for isolating a tenant?** A tenant who controls pod specs can tolerate them, or name a node directly, unless admission policy forbids it.
6. **Where should untrusted checkpoint conversion run?** In a disposable job with no secrets and no network access, behind a VM boundary or on a dedicated node.

## Related topics

- [Multi-tenant GPU architecture and noisy-neighbour controls](../07-01-multi-tenant-gpu/README.md)
- [Secrets management and secure configuration delivery](../07-06-secrets-management/README.md)
- [Network boundaries, private connectivity and egress controls](../07-07-network-boundaries-egress/README.md)
- [Kubernetes GPU scheduling, device plugins and resource discovery](../04-02-kubernetes-gpu-scheduling/README.md)
- [Sandboxed execution: process, container and microVM isolation](../../applied-ai-and-agent-engineering/08-03-sandboxed-execution/README.md)

## Further reading

- Kubernetes documentation, "Pod Security Standards".
- gVisor documentation, including its notes on GPU support.
- Kata Containers documentation.
- Hugging Face safetensors documentation.
