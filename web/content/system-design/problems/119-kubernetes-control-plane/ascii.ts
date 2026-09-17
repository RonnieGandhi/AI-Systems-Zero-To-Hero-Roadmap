export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────────┐
│              GKE Style Fleet Control Plane  (1000 clusters)              │
│                                                                          │
│  ┌────────────────┐  ┌───────────────────┐  ┌─────────────────────────┐  │
│  │ Fleet API /    │  │ Cluster           │  │ Upgrade / Rollout       │  │
│  │ Hub Registry   │  │ Provisioning      │  │ Controller              │  │
│  │                │  │ (Cluster API /    │  │ • version skew          │  │
│  │ Fleet RBAC +   │  │ proprietary op)   │  │ • surge rollouts        │  │
│  │ policy sync    │  │                   │  │ • backup / restore      │  │
│  └───────┬────────┘  └─────────┬─────────┘  └────────────┬────────────┘  │
│          │                     │                         │               │
└──────────┼─────────────────────┼─────────────────────────┼───────────────┘
           │                     │                         │
           │        one isolated control plane per cluster │
           └─────────────────────┬─────────────────────────┘
                                 │
┌────────────────────────────────▼─────────────────────────────────────────┐
│                    KUBERNETES CONTROL PLANE                              │
│                                                                          │
│  ┌────────────────────────────────────────────────────────────────────┐  │
│  │ API Server  ×3+  behind L4 Load Balancer                           │  │
│  │                                                                    │  │
│  │ AuthN → AuthZ → Mutating Admission → Schema Validation             │  │
│  │       → Validating Admission → persistence / reads / watches       │  │
│  │                                                                    │  │
│  │ Watch Cache + LIST pagination + APF + RBAC + Pod Security          │  │
│  └───────┬───────────────┬──────────────────────┬─────────────────────┘  │
│          │               │                      │                        │
│          │ watch/read    │ watch/read/write     │ admission callbacks    │
│          │               │ via API server       │                        │
│  ┌───────▼──────┐  ┌─────▼──────────────┐   ┌───▼──────────────────────┐ │
│  │ kube-        │  │ Scheduler          │   │ Admission Webhooks       │ │
│  │ controller   │  │ • filter           │   │ • mutating               │ │
│  │ manager      │  │ • score            │   │ • validating             │ │
│  │ • reconcile  │  │ • bind subresource │   │ • failurePolicy + timeout│ │
│  │   loops      │  └──────────┬─────────┘   └──────────────────────────┘ │
│  │ • cloud      │             │                                          │
│  │   controller │             │ bind request through API server          │
│  │   manager    │             │                                          │
│  │ • leader via │             │                                          │
│  │   Lease      │             │                                          │
│  └──────────────┘             │                                          │
│                               ▼                                          │
│                 ┌──────────────────────────────────┐                     │
│                 │ etcd  • 5 member Raft quorum     │                     │
│                 │   2 + 2 + 1 across 3 AZs         │                     │
│                 │ Strongly consistent cluster      │                     │
│                 │ state: Pods, Nodes, Deployments, │                     │
│                 │ Services, RBAC, Leases, CRDs     │                     │
│                 │ Snapshots → object storage       │                     │
│                 └──────────────────────────────────┘                     │
│                                                                          │
│  API server is the persistence gateway: control plane components do not  │
│  write directly to etcd.                                                 │
└────────────────────────────────┬─────────────────────────────────────────┘
                                 │
                    watch / LIST / status via API server
                                 │
┌────────────────────────────────▼─────────────────────────────────────────┐
│                         DATA PLANE  (per cluster)                        │
│                                                                          │
│  ┌────────────┐  ┌────────────┐  ┌────────────┐       ┌───────────────┐  │
│  │ kubelet    │  │ kubelet    │  │ kubelet    │  ...  │ kube-proxy /  │  │
│  │ node 1     │  │ node 2     │  │ node 10K   │       │ eBPF service  │  │
│  │            │  │            │  │            │       │ proxy         │  │
│  │ Pod sync   │  │ Pod sync   │  │ Pod sync   │       │ Service VIPs  │  │
│  │ API + CRI  │  │ API + CRI  │  │ API + CRI  │       └───────────────┘  │
│  └─────┬──────┘  └─────┬──────┘  └─────┬──────┘                          │
│        │               │               │                                 │
│        │ container runtime creates Pod sandbox and invokes CNI ADD       │
│        └───────────────┼───────────────┘                                 │
│                        ▼                                                 │
│                ┌───────────────────┐      ┌────────────────────────────┐ │
│                │ CNI plugin        │      │ CoreDNS                    │ │
│                │ • Pod IP          │      │ • cluster DNS              │ │
│                │ • interfaces      │      │ • Service discovery        │ │
│                │ • routes / policy │      │                            │ │
│                └───────────────────┘      └────────────────────────────┘ │
│                                                                          │
│                ┌───────────────────────────────────────────────────┐     │
│                │ Pods  (500K max on 10K nodes)                     │     │
│                │ scheduled by scheduler, and executed by kubelet   │     │
│                └───────────────────────────────────────────────────┘     │
└──────────────────────────────────────────────────────────────────────────┘
`;

export const reconciliationAscii = `
DEPLOYMENT RECONCILIATION (level triggered):

  User: kubectl apply Deployment(replicas=10, image=v2)
         │
         ▼
  ┌────────────────┐
  │   API Server   │
  │ AuthN/AuthZ +  │
  │ admission +    │
  │ schema validate│
  └───────┬────────┘
          │ persist via API server
          ▼
  ┌────────────────┐
  │      etcd      │
  │ Deployment spec│
  └───────┬────────┘
          │ watch event through API server
          ▼
  ┌─────────────────────────────┐
  │ Deployment Controller       │
  │                             │
  │ desired=10                  │
  │ actual ReplicaSet/Pod state │
  │                             │
  │ enqueue → reconcile → write │
  └──────────────┬──────────────┘
                 │ create/update ReplicaSet via API Server
                 ▼
          ┌───────────────┐
          │   API Server  │
          └───────┬───────┘
                  │ persist object state
                  ▼
              ┌─────────┐
              │  etcd   │
              └────┬────┘
                   │ watch through API server
                   ▼
          ┌─────────────────┐
          │   Scheduler     │
          │ filter → score  │
          │ bind subresource│
          └───────┬─────────┘
                  │ bind request through API Server
                  ▼
          ┌────────────────┐
          │   API Server   │
          └───────┬────────┘
                  │ persist Pod binding
                  ▼
              ┌─────────┐
              │  etcd   │
              └────┬────┘
                   │ watch through API server
                   ▼
          ┌────────────────┐
          │    kubelet     │
          │ CRI → runtime  │
          │ runtime → CNI  │
          │ start Pod      │
          └───────┬────────┘
                  │ status update through API server
                  ▼
          ┌────────────────┐
          │   API Server   │
          └───────┬────────┘
                  │ persist status
                  ▼
              ┌─────────┐
              │  etcd   │
              └─────────┘

  Controllers continuously compare desired vs actual state.
  Watch events trigger work, while resync/relist recovers from missed events.
`;

export const schedulerPipelineAscii = `
SCHEDULER PIPELINE (per unscheduled Pod):

  ┌──────────────────────┐
  │ Pending Pod          │
  │ spec + scheduling    │
  │ constraints          │
  └──────────┬───────────┘
             │
             ▼
  ┌──────────────────────────────────────────────┐
  │ FILTERING PLUGINS                            │
  │ • NodeResourcesFit                           │
  │ • NodeAffinity                               │
  │ • TaintToleration                            │
  │ • VolumeBinding                              │
  │ • InterPodAffinity                           │
  └──────────────────────┬───────────────────────┘
                         │
                         ▼
              ┌───────────────────────┐
              │ Feasible nodes        │
              │ e.g. 800 / 10K        │
              └───────────┬───────────┘
                          │
                          ▼
  ┌──────────────────────────────────────────────┐
  │ SCORING PLUGINS                              │
  │ • NodeResourcesBalancedAllocation            │
  │ • ImageLocality                              │
  │ • PodTopologySpread                          │
  │ • weighted score per policy                  │
  └──────────────────────┬───────────────────────┘
                         │
                         ▼
              ┌────────────────────────┐
              │ Select highest score   │
              │ • MostAllocated: pack  │
              │ • LeastAllocated:      │
              │   lower utilization    │
              │ • topology constraints │
              │   protect failure      │
              │   domains              │
              └────────────┬───────────┘
                           │
                           │ bind through API Server
                           ▼
                ┌─────────────────────┐
                │ Pod binding         │
                │ subresource         │
                └──────────┬──────────┘
                           │
                           ▼
                     ┌────────────┐
                     │    etcd    │
                     │ Pod state  │
                     │ persisted  │
                     └─────┬──────┘
                           │
                           │ watch through API server
                           ▼
                     ┌────────────┐
                     │  kubelet   │
                     │ starts Pod │
                     └────────────┘

  Scheduler uses filtering + scoring. High availability comes from
  topology constraints and placement rules, not from LeastAllocated alone.
`;
