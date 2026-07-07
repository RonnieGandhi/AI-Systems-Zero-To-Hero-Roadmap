export const architectureAscii = `
┌───────────────────────────────────────────────────────────────────────────┐
│              GKE-Style Fleet Control Plane (1000 managed clusters)        │
│  ┌────────────────┐  ┌────────────────┐  ┌────────────────────────────┐   │
│  │ Fleet API /    │  │ Cluster        │  │ Upgrade & Rollout          │   │
│  │ Hub Registry   │  │ Provisioning   │  │ Controller (version skew)  │   │
│  │ (multi-cluster)│  │ (Terraform/    │  │                            │   │
│  └───────┬────────┘  │  Cluster API)  │  └──────────────┬─────────────┘   │
│          │           └────────────────┘                 │                 │
└──────────┼──────────────────────────────────────────────┼─────────────────┘
           │                                              │
           │         Per-Cluster Control Plane (×1000)    │
┌──────────▼──────────────────────────────────────────────▼───────────────────┐
│                         Kubernetes Control Plane                            │
│  ┌─────────────┐  ┌──────────────┐  ┌──────────────┐   ┌──────────────────┐ │
│  │ API Server  │  │ Scheduler    │  │ Controller   │   │ Admission        │ │
│  │ (REST +     │  │ (filter +    │  │ Manager      │   │ Webhooks         │ │
│  │  watch)     │  │  score +     │  │ (reconcile   │   │ (mutating +      │ │
│  │             │  │  bind)       │  │  loops)      │   │  validating)     │ │
│  └──────┬──────┘  └──────┬───────┘  └──────┬───────┘   └────────┬─────────┘ │
│         │                │                 │                    │           │
│  ┌──────▼────────────────▼─────────────────▼────────────────────▼─────────┐ │
│  │                    etcd Cluster (Raft, strong consistency)             │ │
│  │   cluster state: nodes, pods, deployments, services, RBAC, leases      │ │
│  └────────────────────────────────────────────────────────────────────────┘ │
└──────────────────────────────────┬──────────────────────────────────────────┘
                                   │ watch + list (paginated) + patch
┌──────────────────────────────────▼───────────────────────────────────────────┐
│                            Data Plane (per cluster)                          │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌───────────────┐   │
│  │ kubelet  │  │ kubelet  │  │ kubelet  │  │ kube-    │  │ CNI plugin    │   │
│  │ (node 1) │  │ (node 2) │  │ (node N) │  │ proxy    │  │ (Calico/Cilium│   │
│  │          │  │          │  │          │  │ (Service │  │  pod network) │   │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘  │  VIPs)   │  └───────────────┘   │
│       │             │             │        └──────────┘                      │
│  ┌────▼─────────────▼─────────────▼──────────────────────────────────────┐   │
│  │  Pods (500K max) — containers scheduled via bin packing on 10K nodes  │   │
│  └───────────────────────────────────────────────────────────────────────┘   │
└──────────────────────────────────────────────────────────────────────────────┘
`;

export const reconciliationAscii = `
DEPLOYMENT CONTROLLER (desired state reconciliation):

  User: kubectl apply Deployment(replicas=10, image=v2)
         │
         ▼
  ┌───────────────┐     write      ┌─────────────┐
  │  API Server   │───────────────►│    etcd     │
  │  (validate +  │                │ Deployment  │
  │   admission)  │                │ spec stored │
  └───────┬───────┘                └──────┬──────┘
          │ watch event                   │
          ▼                               │
  ┌───────────────┐                       │
  │ Deployment    │◄──────────────────────┘
  │ Controller    │  compare: desired(10) vs actual(7 ReplicaSets/Pods)
  └───────┬───────┘
          │ create/update ReplicaSet, scale pods
          ▼
  ┌───────────────┐     bind      ┌─────────────┐
  │  Scheduler    │──────────────►│  Node with  │
  │  filter:      │               │  free CPU/  │
  │  - nodeReady  │               │  memory     │
  │  - taints     │               └──────┬──────┘
  │  score:       │                      │
  │  - bin pack   │                      ▼
  │  - spread     │               ┌─────────────┐
  └───────────────┘               │   kubelet   │
                                  │ pull image, │
                                  │ start pod   │
                                  └─────────────┘

Loop continues until actual == desired (level-triggered, not edge-triggered)
`;

export const schedulerPipelineAscii = `
SCHEDULER PIPELINE (per unscheduled pod):

  ┌─────────┐   Filtering (Predicates)      ┌───────────────────────────────┐
  │ Pending │ ────────────────────────────► │ Feasible nodes (e.g. 800/10K) │
  │   Pod   │   - NodeResourcesFit          └───────────────┬───────────────┘
  └─────────┘   - NodeAffinity / Taints                     │
              - PodAffinity / InterPodAffinity              ▼
              - VolumeBinding / PVC topology      Scoring (Priorities)
                                                        │
              ┌─────────────────────────────────────────▼──────────────┐
              │ Node scores (0–100 weighted sum):                      │
              │  • LeastAllocated (spread) vs MostAllocated (bin pack) │
              │  • Pod topology spread constraints                     │
              │  • Image locality (already pulled on node)             │
              └─────────────────────────┬──────────────────────────────┘
                                        ▼
                              Select highest-score node
                                        │
                                        ▼
                              Bind pod → NodeName in etcd
                                        │
                                        ▼
                              kubelet watches → starts containers
`;
