# Network boundaries, private connectivity and egress controls

> Study notes · AI Infrastructure & LLM Systems · Chapter 7: AI Platform Security & Multi-Tenancy. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A model server that can reach any address can send prompts or weights anywhere. A model server that anything can reach lets callers skip the gateway and every check in it. A new Kubernetes cluster usually permits both.

## Mental model

There are two directions to control. **Ingress** decides who may open a connection to a workload. **Egress** decides where that workload may send data. Start both from deny and allow named flows.

Network controls restrict paths, not intent. An allowed destination can still be misused, so identity and authorisation remain necessary on every hop.

## How it works

### Draw the flows first

```mermaid
flowchart LR
    U["Caller (untrusted)"]
    subgraph edge["Edge zone"]
        G["Load balancer and gateway"]
    end
    subgraph serving["Serving zone"]
        R["Router"]
        M["Model servers"]
    end
    subgraph data["Data zone"]
        S["Registry and object store"]
    end
    subgraph out["Egress zone"]
        X["Egress proxy<br/>with allowlist"]
    end
    T["Approved external APIs"]
    D["Everything else"]
    U -->|"TLS"| G
    G --> R
    R -->|"only path to model servers"| M
    M -->|"private endpoint"| S
    M --> X
    X -->|"allowed names"| T
    X -.->|"denied and logged"| D
    U -.->|"no direct route"| M
```

### What NetworkPolicy guarantees

- It is enforced only by a network plugin that implements it. Without one, the object is accepted and has no effect.
- A pod that no policy selects is open in that direction. Once selected, only traffic that some policy allows will pass.
- Policies only add permissions. There is no deny rule to override an allow.
- It matches addresses, ports, pods and namespaces. Standard NetworkPolicy does not match hostnames or HTTP paths, though some plugins extend it.
- It cannot block connections to a pod from its own node. Its effect on traffic towards the node, and on `hostNetwork` pods, depends on the plugin.

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: model-server
  namespace: serving
spec:
  podSelector:
    matchLabels:
      app: model-server
  policyTypes: [Ingress, Egress]
  ingress:
    - from:
        - podSelector:
            matchLabels:
              app: router
      ports:
        - port: 8000
  egress:
    - to:
        - namespaceSelector:
            matchLabels:
              kubernetes.io/metadata.name: kube-system
          podSelector:
            matchLabels:
              k8s-app: kube-dns
      ports:
        - port: 53
          protocol: UDP
        - port: 53
          protocol: TCP
    - to:
        - podSelector:
            matchLabels:
              app: egress-proxy
      ports:
        - port: 3128
```

Indentation changes meaning. A namespace selector and pod selector in one list item require both. As two items they allow either, which is often far wider than intended. The private endpoint to storage needs its own egress rule by address range.

### Egress is where data leaves

An egress proxy can allow destinations by name and log each request. Four gaps deserve attention:

- **Shared domains.** Allowing an object store's hostname also allows uploads to an attacker's bucket. Restrict reachable buckets or accounts with an endpoint policy. A policy on your own identity does not help, because hostile code can bring its own credentials.
- **DNS.** Queries can carry data out. Send all lookups through resolvers you control and log them. Logging only detects this, so for sensitive pods resolve approved names only.
- **Instance metadata.** The link-local address `169.254.169.254` can hand out node credentials. Block it from pods.
- **Model loading.** A server that downloads weights or code from public hubs at start-up needs internet access. Mirror artefacts internally and remove the need.

### Egress that a request can steer

Some APIs accept an image or document by address and fetch it on the server. That lets a caller choose where your infrastructure connects, which is server-side request forgery. A request could point at the metadata address or an internal admin port and receive the content back through the model's answer.

Prefer requiring uploads. If fetching by address is needed, do it in a separate fetcher with no route to internal ranges. Resolve the name, reject loopback, private, link-local and other non-public addresses, connect to the address you checked, and repeat the check on every redirect. Checking the name and then letting a library resolve it again leaves room for the answer to change in between.

### Private connectivity and encryption in transit

Private endpoints and private links keep traffic to storage and managed APIs off the public internet. They change the route, not who may call. Keep authentication, and check that the public endpoint is actually disabled.

Decide where TLS terminates. If it ends at the load balancer, prompts cross the cluster network in clear text unless the next hop encrypts again. Mutual TLS between gateway, router and model server gives each hop an identity that network addresses alone cannot, because pod addresses are reused. It identifies the calling service, not the end user, and protects nothing inside a compromised endpoint.

### The GPU data plane is different

RDMA traffic over InfiniBand or RoCE bypasses the kernel network stack, so NetworkPolicy does not see it. Isolate it on the fabric, with InfiniBand partitions or separate networks. Partitions limit which ports can talk to each other. They do not encrypt the traffic or stop tenants competing for shared links.

Distributed runtimes add rendezvous stores, worker RPC ports and KV transfer channels. Many assume a trusted network, with no authentication and sometimes object deserialisation. Treat any such port as remote code execution for whoever can reach it, and expose it only to members of the same job. In [disaggregated serving](../03-08-disaggregated-prefill-decode/README.md), the transfer path also carries tenant data.

## Worked example

### Test the policy, not the YAML

Write the expected connectivity as data and run it from inside each pod:

```python
import socket


def can_connect(host, port, timeout=2.0):
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


EXPECTED_FROM_MODEL_SERVER = {
    ("egress-proxy.serving", 3128): True,
    ("billing.internal", 5432): False,
    ("169.254.169.254", 80): False,
    ("example.com", 443): False,
}

for (host, port), allowed in EXPECTED_FROM_MODEL_SERVER.items():
    if can_connect(host, port) != allowed:
        print(f"MISMATCH {host}:{port}, expected allowed={allowed}")
```

Run it in deployment checks and on a schedule. A plugin change or a permissive new policy can silently reopen a path.

A failed connection is weak evidence, because a name that does not resolve or a service that is down looks the same as a blocked path. Confirm that each denied target is reachable from somewhere that is allowed to reach it.

A successful TCP connection is only half the test. For flows that should succeed, also send a request without credentials and confirm that it is refused, so that the network rule is not the only control. For the proxy, request a name that is not on the allowlist and check both the refusal and the log entry.

## Trade-offs

| Control | You gain | You pay |
|---|---|---|
| NetworkPolicy | Cheap segmentation inside the cluster | Addresses and ports only |
| Egress proxy by name | Destination allowlist with logs | A dependency and extra hop |
| TLS interception at the proxy | Visibility into content | Certificate handling and a very sensitive component |
| Service mesh with mutual TLS | Service identity on every call | Operational complexity, proxy overhead, streaming quirks |
| Separate cluster or account | A boundary that survives policy mistakes | Duplicated infrastructure |

Use policy for segmentation, identity for authorisation and a proxy for anything leaving your network. Separate accounts or clusters suit workloads that run untrusted code, though anything connected to both sides, such as identity, registries or deployment pipelines, still crosses the boundary.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Policy seems to do nothing | Plugin does not enforce it | Probe a flow that should fail | Use an enforcing plugin and test |
| Everything fails after default deny | DNS egress not allowed | Name resolution from the pod | Add the DNS rule |
| Calls succeed without gateway logs | Model port exposed by another service | Services, load balancers and host networking | Restrict ingress to the router |
| Multi-node job hangs at start | Bootstrap TCP ports blocked between workers | Rendezvous and NCCL logs | Allow traffic within the job's label |
| Long streams are cut | Proxy idle timeout or buffering | Timing of disconnects | Tune timeouts, disable buffering, send keepalives |

## Build it yourself

Create a local cluster with a plugin that enforces NetworkPolicy, then deploy stub gateway, router and model pods.

1. Run the probe before any policy and record the results.
2. Apply default deny, then add flows one at a time.
3. Inject a failure: have the model stub try to exfiltrate a string over DNS and over an allowed proxy destination.
4. Split the two selectors into two list items and watch what becomes reachable.

## Check your understanding

1. **What happens to a pod no policy selects?** All traffic in that direction is allowed.
2. **Can a second policy block what a first one allows?** No. Standard policies are additive.
3. **Why does RDMA escape NetworkPolicy?** The data path bypasses the kernel stack where the rules are enforced.
4. **Why is allowing a storage domain not enough?** Many customers share it, including an attacker.
5. **What does private connectivity not provide?** Authentication or authorisation of the caller.
6. **Why mirror model artefacts internally?** It removes the need for serving pods to reach the internet.
7. **Why is fetching a user-supplied image address risky?** The caller chooses a destination that your server can reach and they cannot.

## Related topics

- [Workload isolation and container/runtime security](../07-03-workload-isolation/README.md)
- [Model access control, identity and authorisation](../07-04-model-access-control/README.md)
- [GPU interconnects: PCIe, NVLink, InfiniBand and RDMA](../02-08-gpu-interconnects/README.md)
- [Disaggregated prefill and decode architectures](../03-08-disaggregated-prefill-decode/README.md)
- [Filesystem, network and credential scoping with resource quotas](../../applied-ai-and-agent-engineering/08-04-resource-scoping-quotas/README.md)

## Further reading

- Kubernetes documentation, "Network Policies".
- NIST Special Publication 800-207, "Zero Trust Architecture".
