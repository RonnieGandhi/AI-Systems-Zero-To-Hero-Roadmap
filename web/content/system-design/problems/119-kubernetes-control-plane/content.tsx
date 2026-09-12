import type { ProblemContent } from "@/content/content-types";
import Link from "@/components/link";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, reconciliationAscii, schedulerPipelineAscii } from "./ascii";

const capacityRows = [
  { metric: "Managed clusters (fleet)", calculation: "Given: GKE-style multi-cluster", value: "1,000" },
  { metric: "Nodes per large cluster", calculation: "Given: design worst-case single cluster", value: "10K" },
  { metric: "Pods per large cluster", calculation: "Given", value: "500K" },
  { metric: "API objects in etcd (large cluster)", calculation: "~500K pods + 10K nodes + services/RS/deployments overhead (~2×)", value: "~1.1M objects" },
  { metric: "etcd size limit (practical)", calculation: "Default 2 GB; production hard limit ~8 GB before compaction pain", value: "2-8 GB" },
  { metric: "etcd read throughput", calculation: "Raft quorum; ~10K-40K reads/sec depending on hardware", value: "~8K sustained writes/sec" },
  { metric: "API server LIST /sec (unpaginated risk)", calculation: "Controllers + kubectl; must paginate", value: "10K+ list calls/min at scale" },
  { metric: "Watch subscribers (large cluster)", calculation: "kubelet + controllers + operators per cluster", value: "~15K concurrent watches" },
  { metric: "Scheduling throughput", calculation: "Burst deploy: 50K pods in 5 min", value: "~170 binds/sec peak" },
  { metric: "Control plane QPS (large cluster)", calculation: "Reads dominate; 80% watch, 15% get, 5% write", value: "~50K read QPS" },
  { metric: "Per-node kubelet sync", calculation: "500K pods ÷ 10K nodes", value: "~50 pods/node avg" },
];

const ftRows = [
  {
    concern: "etcd quorum loss during AZ failure",
    solution:
      "Run 5-member etcd across 3 AZs (2+2+1). Raft requires majority (3/5). Automated snapshot every 15 min to object storage. Restore runbook with RPO < 15 min. Leader election ensures only one leader serves writes while followers catch up via Raft log",
  },
  {
    concern: "API server overload from unpaginated LIST",
    solution:
      "Enforce list pagination (limit=500 default, continue token). APF (API Priority and Fairness) queues by flow schema. etcd watch cache in API server reduces etcd reads. Alert on LIST without limit or > 10K objects returned",
  },
  {
    concern: "Watch fan-out storm after control plane restart",
    solution:
      "kubelet uses watch with resourceVersion bookmark. API server watch cache serves reconnects from memory. Stagger controller resync with jitter. Limit concurrent watches per client identity. Horizontal API server replicas behind an L4 load balancer",
  },
  {
    concern: "Scheduler hotspot where all pods land on few nodes",
    solution:
      "Enable PodTopologySpread + NodeResourcesFit. Balance MostAllocated (bin pack) vs LeastAllocated (spread) via scoring weights. Pod anti-affinity for critical services. Monitor node utilization variance; alert if σ > 20%",
  },
  {
    concern: "Admission webhook timeout blocks all creates",
    solution:
      "Webhook timeout 5s max; failurePolicy=Ignore for non-critical mutating hooks. Run webhooks HA (3 replicas). Async validation for expensive checks (OPA sidecar cache). Circuit breaker: disable webhook after 50% failure rate",
  },
  {
    concern: "Tenant A pod schedules on tenant B node",
    solution:
      "Namespace isolation + ResourceQuota + LimitRange. Node taints/tolerations per tenant pool. NetworkPolicy default-deny between namespaces. RBAC: tenant SA cannot read other namespaces. Optional: virtual clusters (vcluster) or dedicated node pools",
  },
  {
    concern: "Controller reconciliation storm after etcd restore",
    solution:
      "Level-triggered controllers re-queue with rate limit (workqueue). Exponential backoff on errors. Disable auto-sync during restore; enable controllers in order: Node → ReplicaSet → Deployment. Verify resourceVersion monotonicity",
  },
];

const watchFanOutDesign = `Watch architecture at 500K pods / 15K subscribers:

API Server (per replica):
  - In-memory watch cache (indexed by resource type + namespace)
  - Serves LIST from cache when resourceVersion within window
  - New watch: snapshot from cache + stream deltas from etcd

Subscriber breakdown (large cluster):
  - 10K kubelets (pods on node + node object)
  - 2K controllers (Deployment, RS, Node, EndpointSlice, ...)
  - 2K operators (Prometheus, Istio, custom CRDs)
  - 1K kubectl and CI/CD platform long-polls

Reconnect storm mitigation:
  - resourceVersion bookmark every 5 min (no full relist)
  - APF: separate flow for watches vs mutating requests
  - Max inflight watches per user: 500 (quota)

etcd does NOT fan out to 15K clients because the API server serves as the fan-out hub`;

const admissionWebhookFlow = `CREATE Pod request flow through admission:

1. Authentication (x509 client cert / OIDC bearer token)
2. Authorization (RBAC: can user create pods in namespace?)
3. Mutating admission webhooks (order matters):
   - inject sidecar (service mesh)
   - set default resources / labels
   - pod security standards enforcement
4. Object schema validation (OpenAPI)
5. Validating admission webhooks:
   - OPA/Gatekeeper policy (no :latest tag, require limits)
   - image signature verification (cosign)
6. Persist to etcd (optimistic concurrency via resourceVersion)
7. Return 201 to client

failurePolicy:
  - Fail: reject request on webhook error (secure, availability risk)
  - Ignore: proceed if webhook down (available, policy gap)

Timeout: default 10s tuned to 2-5s, with async audit for slow policy checks`;

const multiTenantIsolation = `Multi-tenant isolation layers (shared cluster):

1. Namespace: logical boundary and name uniqueness per cluster
2. ResourceQuota: max pods, CPU, memory, PVCs per namespace
3. LimitRange: default, min, and max per-container resources
4. NetworkPolicy: L3/L4 rules (default deny inter-namespace)
5. RBAC: Role and RoleBinding scoped to namespace
6. PodSecurityAdmission: restricted, baseline, and privileged profiles
7. Node pools: dedicated nodes via taints (tenant=acme:NoSchedule)

Fleet-level (1000 clusters):
  - One cluster per regulated tenant OR shared multi-tenant with above
  - Fleet RBAC maps org → cluster list
  - Hub config sync for policy bundles across fleet`;

const commonApiErrors = buildApiErrors(["auth"], []);

export const content: ProblemContent = {
  slug: "119-kubernetes-control-plane",
  stars: 5,
  category: "infrastructure",
  difficulty: "hard",
  companies: ["Google", "Amazon", "Microsoft", "Red Hat", "HashiCorp"],
  apiErrorDomains: ["auth"],
  relatedConcepts: [
    "14-load-balancing-algorithms",
    "08-replication-failover-and-leader-election",
    "29-observability-and-distributed-tracing",
    "30-microservices-patterns-strangler-saga-outbox",
  ],
  seniorDepth: {
    slug: "119-kubernetes-control-plane",
    targetLevel: "senior",
    sheetGuidance: {
      arch25:
        "API server + etcd store all cluster state. Scheduler binds pods to nodes. Controllers reconcile desired vs actual. kubelet runs containers.",
      arch50:
        "Add admission webhooks, RBAC, watch cache, list pagination. Scheduler filter/score pipeline. Deployment → ReplicaSet → Pod chain.",
      arch75:
        "Staff: GKE-style 1000-cluster fleet, 10K nodes / 500K pods per mega-cluster. etcd limits, watch fan-out, APF, multi-tenant quotas + NetworkPolicy.",
    },
    preamble: {
      prompt:
        "Design the Kubernetes control plane for a managed Kubernetes service (GKE/EKS/AKS style) operating 1,000 customer clusters, with individual clusters scaling to 10,000 nodes and 500,000 pods. Cover API server, etcd, scheduler, controller manager, kubelet, CNI networking, admission webhooks, RBAC, and multi-tenant isolation. Address etcd performance limits, watch fan-out, and list pagination at scale.",
      clarifyingQuestions: [
        {
          question: "Single mega-cluster vs fleet of clusters: which scope?",
          why: "GKE-style managed K8s runs one control plane per cluster (1000 of them) plus a fleet layer. A single 500K-pod cluster stresses etcd and API server differently than 1000 smaller clusters.",
        },
        {
          question: "What is the consistency model for cluster state?",
          why: "etcd provides linearizable reads and writes via Raft. API server is the sole writer to etcd. Controllers and kubelets are eventually consistent watchers, allowing interviewers to probe whether you understand level-triggered reconciliation.",
        },
        {
          question: "Who are the tenants: namespaces in one cluster or separate clusters?",
          why: "SaaS platforms often use namespaces and quotas on shared clusters, whereas regulated enterprises get dedicated clusters. Isolation mechanisms differ accordingly between NetworkPolicies and full cluster boundaries.",
        },
        {
          question: "Build vs operate: design upstream K8s or the managed service layer?",
          why: "Staff interviews at cloud providers want both: core components (scheduler, controllers) AND fleet provisioning, upgrades, and multi-cluster APIs.",
        },
        {
          question: "What breaks first at 10× scale?",
          why: "etcd size and write throughput, unpaginated LIST calls, watch reconnect storms, scheduler bind QPS. Quantify before proposing fixes.",
        },
      ],
      inScope: [
        "API server as gateway to etcd via REST, watch, and admission chain",
        "etcd Raft cluster for strongly consistent cluster state",
        "Scheduler: filtering predicates + scoring priorities + bind",
        "Controller manager reconciliation loops (Deployment, ReplicaSet, Node)",
        "kubelet pod lifecycle + CNI networking overview",
        "Admission webhooks (mutating + validating) and RBAC",
        "Multi-tenant: namespaces, ResourceQuota, LimitRange, NetworkPolicy",
        "Scale: GKE-style 1000-cluster fleet; per-cluster 10K nodes / 500K pods",
        "etcd performance limits, watch fan-out, list pagination, APF",
      ],
      outOfScope: [
        "Implementing container runtime (containerd/CRI internals)",
        "Full service mesh data plane (Service Discovery covers discovery while service mesh is separate)",
        "Building CNI plugin from scratch (Calico/Cilium implementation)",
        "Application CI/CD pipeline design (covered in CI/CD Platform)",
        "Ingress controller and API gateway implementation (covered in API Gateway)",
      ],
      assumptions: [
        "GKE-style: 1000 managed clusters; design deep-dives a single large cluster (10K nodes, 500K pods)",
        "etcd v3 with 5-member Raft quorum across 3 availability zones",
        "Control plane HA: 3+ API server replicas behind an L4 load balancer",
        "99.95% control plane availability SLO; data plane node failures are routine",
        "Kubernetes 1.28+ with API Priority and Fairness (APF) enabled",
      ],
    },
    probes: [
      {
        question: "Why etcd for cluster state? What are its limits?",
        answer:
          "etcd stores all API objects as key-value pairs with Raft consensus, ensuring linearizable writes and strong consistency for control plane decisions. Limits: default 2 GB db size (tunable to 8 GB), practical write throughput of ~8K ops/sec, and latency that grows with DB size and defragmentation needs. At 500K pods (~1.1M objects with overhead), object count is manageable, but watch and list traffic dominates rather than raw storage. Mitigations include compaction, automated defragmentation schedules, event count monitoring, pagination, and the watch cache in the API server. Never bypass the API server to write to etcd directly.",
        level: "senior",
      },
      {
        question: "Explain the scheduler filter → score → bind pipeline.",
        answer:
          schedulerPipelineAscii,
        level: "senior",
      },
      {
        question: "How does a Deployment controller reconcile desired state?",
        answer:
          reconciliationAscii,
        level: "senior",
      },
      {
        question: "How do you handle watch fan-out at 15K subscribers?",
        answer: watchFanOutDesign,
        level: "staff",
      },
      {
        question: "What is level-triggered vs edge-triggered reconciliation?",
        answer:
          "Edge-triggered designs react only to change events and miss transitions if a watcher disconnects. Level-triggered designs (the Kubernetes model) ensure controllers compare desired versus actual state on every synchronization pass. Watch events trigger re-queuing while periodic resync (default 5 min) catches drift. The kubelet follows this same pattern by reconciling the desired pod set from the API server against currently running containers. A common staff-level pitfall is assuming a single watch event guarantees convergence, so always re-list with resourceVersion or trigger a full resync on error.",
        level: "senior",
      },
      {
        question: "Design multi-tenant isolation on a shared cluster.",
        answer: multiTenantIsolation,
        level: "staff",
      },
      {
        question: "Walk through admission webhooks and failure modes.",
        answer: admissionWebhookFlow,
        level: "senior",
      },
      {
        question: "How does kubelet + CNI get a pod on the network?",
        answer:
          "After the scheduler binds a Pod to a NodeName, the kubelet watches its node. The sync loop executes four phases: (1) CRI pulls the image via containerd. (2) CNI ADD is called with the pod network namespace so the plugin allocates an IP and configures routes (Calico BGP or Cilium eBPF). (3) kube-proxy programs Service VIP rules (iptables, IPVS, or eBPF). (4) When the readiness probe passes, EndpointSlice is updated and CoreDNS enables service discovery. Failure modes include CNI timeouts leaving pods in ContainerCreating, which the kubelet retries with exponential backoff.",
        level: "senior",
      },
      {
        question: "What is the first thing that breaks at 10× pod count?",
        answer:
          "Unpaginated LIST calls from controllers or operators: a single LIST pods across 5M objects can cause an out-of-memory crash on the API server and spike etcd latency. Mitigations include mandatory pagination, informer caches with field selectors, and avoiding reflection over unindexed objects. The second bottleneck is etcd database size and defragmentation duration. The third bottleneck is scheduler queue depth, which requires sharding by node pool or increasing parallel scheduling workers.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Single control plane",
        description:
          "Single API server, single-node etcd (dev). kube-scheduler, kube-controller-manager bundled. kubectl apply works. No HA, no admission webhooks.",
        components: ["API Server", "etcd", "Scheduler", "Controller Manager", "kubelet"],
        trigger: "Production HA, multi-tenant workloads, 100+ nodes",
      },
      {
        phase: "Phase 2: HA control plane and policy",
        description:
          "3 API servers behind LB, 5-node etcd Raft. RBAC enabled. Mutating/validating admission webhooks. ResourceQuota per namespace. APF for request queuing. Watch cache enabled.",
        components: [
          "HA API Server + LB",
          "5-member etcd",
          "Admission webhooks",
          "RBAC",
          "API Priority and Fairness",
        ],
        trigger: "500K pods, 1000 managed clusters, fleet APIs",
      },
      {
        phase: "Phase 3: Managed fleet (GKE-style)",
        description:
          "Cluster API / provisioning controller for 1000 clusters. Fleet Hub for multi-cluster RBAC and policy sync. Automated control plane upgrades with surge/unavailable budgets. Per-cluster etcd monitoring, automated backup/restore. Regional control planes for latency.",
        components: [
          "Fleet API / Hub",
          "Cluster provisioning",
          "Upgrade controller",
          "etcd backup automation",
          "Multi-cluster observability (covered in Distributed Tracing)",
        ],
        trigger: "Enterprise tenants require dedicated clusters and compliance isolation",
      },
    ],
    operational: {
      slos: [
        {
          metric: "API server availability",
          target: "99.95%",
          rationale: "Control plane down halts all deploys, scaling, and recovery for the cluster",
        },
        {
          metric: "Pod scheduling latency (p99)",
          target: "< 5s for unconstrained pods",
          rationale: "Burst deploy of 50K pods must complete within minutes, not hours",
        },
        {
          metric: "etcd fsync latency (p99)",
          target: "< 10ms",
          rationale: "Write latency directly bounds API mutating request latency",
        },
        {
          metric: "Watch reconnect time",
          target: "< 2s p99",
          rationale: "Slow reconnects cause kubelet and controller stale state",
        },
        {
          metric: "Control plane upgrade success",
          target: "> 99.5% clusters per wave",
          rationale: "1000-cluster fleet cannot tolerate manual per-cluster surgery",
        },
      ],
      incidents: [
        {
          scenario: "etcd database size exceeds 2 GB with slowing writes",
          detection: "etcd_db_total_size_bytes alert; defrag taking > 30s; API POST latency spike",
          mitigation:
            "Emergency compaction and defrag on follower then rolling leader; increase quota only after root-cause analysis (CRD churn or excessive events); audit operators doing full LIST",
        },
        {
          scenario: "Mutating webhook outage blocks all pod creates",
          detection: "apiserver_admission_webhook_rejection_count; deployment rollout stuck",
          mitigation:
            "Temporarily set failurePolicy=Ignore (break-glass); scale webhook replicas; fix timeout; post-incident: async policy for non-critical checks",
        },
        {
          scenario: "Watch storm after API server rolling restart",
          detection: "apiserver_current_inflight_requests spike; etcd read QPS 10× baseline",
          mitigation:
            "APF throttles list/watch flows; watch cache warm before marking server ready; increase API server replicas temporarily",
        },
        {
          scenario: "Scheduler crash loop leaving pods stuck Pending",
          detection: "pending_pods_count rising; scheduler binding failures in logs",
          mitigation:
            "Check leader election lease; verify scheduler RBAC can patch pods/status; drain scheduling queue; fallback second scheduler instance (HA pair)",
        },
      ],
      costDrivers: [
        "Managed control plane nodes (CPU/memory for API server, etcd on dedicated instances)",
        "etcd storage IOPS (NVMe required at scale)",
        "Cross-AZ etcd replication traffic",
        "Fleet management layer compute (1000 clusters × monitoring + upgrade agents)",
        "Audit log storage (API audit to SIEM and distributed tracing export)",
      ],
      multiRegion:
        "Per-region fleet: clusters are pinned to a region for data residency. etcd members remain in-region without cross-region Raft. The Fleet Hub aggregates read-only metadata across regions. Disaster recovery restores etcd snapshots to a new region with leader election on the new quorum, followed by a DNS and load balancer flip for the API server endpoint while the CI/CD platform retargets the new cluster endpoint.",
    },
  } as any,
  title: "Design the Kubernetes Control Plane",
  order: 119,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer whether you are designing one mega-cluster or a GKE-style fleet of 1,000 clusters. Clarify admission webhooks, multi-tenant namespace isolation, and whether the deep-dive is API server/etcd or kubelet networking.</p>
          <ul>
          <li>
            <strong>Declarative workload management</strong>: Users submit desired state (Deployments, StatefulSets,
            DaemonSets); system converges actual state
          </li>
          <li>
            <strong>API server</strong>: RESTful API for all cluster objects; authentication, authorization, admission,
            validation, persistence to etcd
          </li>
          <li>
            <strong>Scheduling</strong>: Assign pending pods to nodes based on resources, affinity, taints/tolerations,
            and topology constraints
          </li>
          <li>
            <strong>Controller reconciliation</strong>: Deployment to ReplicaSet to Pod chain, Node health, and EndpointSlice
            for Services
          </li>
          <li>
            <strong>Node agent (kubelet)</strong>: Pull images, run containers via CRI, mount volumes, execute probes,
            and report status
          </li>
          <li>
            <strong>Networking</strong>: CNI assigns pod IPs; kube-proxy routes Service traffic; CoreDNS for cluster DNS (<Link prefetch={false} href="/system-design/problems/88-service-discovery" className="content-internal-link">Service Discovery</Link>)
          </li>
          <li>
            <strong>Admission control</strong>: Mutating and validating webhooks enforce policies before persistence
          </li>
          <li>
            <strong>RBAC</strong>: Role-based access scoped to cluster or namespace
          </li>
          <li>
            <strong>Multi-tenancy</strong>: Namespaces, ResourceQuota, LimitRange, and NetworkPolicy for isolation
          </li>
          <li>
            <strong>Fleet management</strong>: Provision, upgrade, and monitor 1,000 managed clusters (GKE-style)
          </li>
        </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will stress-test etcd limits and unpaginated LIST operations. A single <code>GET /api/v1/pods</code> without <code>limit</code> can OOM the API server at 500K pods, while Raft quorum across AZs and API Priority and Fairness (APF) serve as staff-level follow-ups.</p>
          <ul>
          <li>
            <strong>Consistency</strong>: Cluster state strongly consistent via etcd Raft; all writes through API server
          </li>
          <li>
            <strong>Scale</strong>: 10K nodes, 500K pods per large cluster; 1,000 clusters in fleet
          </li>
          <li>
            <strong>Availability</strong>: 99.95% control plane; tolerate AZ failure with etcd quorum
          </li>
          <li>
            <strong>Performance</strong>: Support ~50K API read QPS via watch cache; ~170 pod binds/sec burst
          </li>
          <li>
            <strong>Security</strong>: mTLS for control plane components; RBAC default-deny; pod security standards
          </li>
          <li>
            <strong>Observability</strong>: Control plane metrics, audit logs, and distributed tracing (<Link prefetch={false} href="/system-design/core-concepts/29-observability-and-distributed-tracing" className="content-internal-link">Observability and Distributed Tracing</Link>) on API requests
          </li>
          <li>
            <strong>Upgrade safety</strong>: Rolling control plane upgrades without fleet-wide outage
          </li>
        </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <p>etcd represents the write bottleneck while watch fan-out represents the read bottleneck, requiring properly sized API server replicas and shard counts before configuring node pools. Never allow unpaginated LIST operations at 500K pods.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            etcd is the bottleneck for write-heavy storms, and the API server watch cache is the bottleneck for read and watch
            fan-out. At 500K pods, never allow unpaginated LIST operations because a single{" "}
            <code>GET /api/v1/pods</code> can transfer gigabytes and destabilize the cluster. Size API servers to
            8-16 vCPU and 32 GB RAM each (3+ replicas). etcd nodes require 8 vCPU, 32 GB RAM, and dedicated NVMe storage. The scheduler
            operates with a single leader paired with parallel binding workers for burst throughput.
          </p>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            Walk control plane vs data plane first. Kubernetes separates <strong>decisions</strong> (control plane) from <strong>execution</strong> (kubelet + containers). All cluster state lives in <strong>etcd</strong>; the <strong>API server</strong> is the only component that writes to it.
          </p>
          <p>
            Schedulers and controllers watch the API server and issue writes back through it using level-triggered reconciliation rather than one-shot event handlers. kubelets on each node pull desired pod state and run containers via CRI, while CNI assigns pod IPs and kube-proxy routes Service traffic.
          </p>
          <p>
            For a managed service (GKE-style), a <strong>fleet layer</strong> provisions and operates 1,000 such control planes, avoiding the anti-pattern of a single shared etcd for the entire fleet. The architectural layout places API server and etcd in the center, scheduler and controllers on the left, and kubelets on the right.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Draw the API server connected to etcd first and state that only the API server writes to etcd. If asked what breaks at 10× scale, identify unpaginated LIST calls before scheduler throughput, because controllers exhaust API server memory long before bind QPS saturates.</p>
          </div>
          <section>
            <h3>Reconciliation Loop</h3>
            <AsciiDiagram diagram={reconciliationAscii} />
          </section>
          <section>
            <h3>Scheduler Pipeline</h3>
            <AsciiDiagram diagram={schedulerPipelineAscii} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>Next we examine each control plane component in detail. The API server, etcd, and the scheduler pipeline constitute the interview core, whereas kubelet and CNI provide supporting operational depth unless the discussion focuses specifically on container networking.</p>
          <section>
            <h3>1. API Server + etcd ⭐</h3>
            <p>Watch cache serves hot LIST and WATCH requests without hitting etcd, while APF prevents controller storms from starving kubelets.</p>
            <ul>
              <li>
                <strong>API server</strong>: Validates requests against OpenAPI schema; runs admission chain; encodes
                objects to JSON/Protobuf; reads and writes etcd with optimistic locking (<code>resourceVersion</code>)
              </li>
              <li>
                <strong>etcd</strong>: 5-member Raft cluster storing keys like <code>/registry/pods/default/my-pod</code>.
                Provides linearizable writes while watch streams propagate changes to the API server cache
              </li>
              <li>
                <strong>Watch cache</strong>: In-memory indexer per resource type that serves LIST and WATCH requests without hitting
                etcd on hot paths
              </li>
              <li>
                <strong>List pagination</strong>: <code>limit</code> and <code>continue</code> token parameters are mandatory at scale,
                where <code>resourceVersion=0</code> reads from cache (eventually consistent) while exact reads hit etcd directly
              </li>
              <li>
                <strong>APF</strong>: Classifies requests into flows (mutating, list, and watch) where fair queuing prevents
                controller storms from starving kubelets
              </li>
            </ul>
          </section>

          <section>
            <h3>2. Scheduler (filter + score + bind)</h3>
            <p>Filter infeasible nodes, score the remainder, and bind with optimistic concurrency, recognizing that bin packing versus spread is an intentional tuning trade-off.</p>
            <ul>
              <li>
                <strong>Scheduling queue</strong>: ActiveQ (unscheduled pods), BackoffQ (failed attempts), and UnschedulableQ
              </li>
              <li>
                <strong>Filtering plugins</strong>: NodeResourcesFit, NodeAffinity, TaintToleration, VolumeBinding,
                and InterPodAffinity to eliminate infeasible nodes
              </li>
              <li>
                <strong>Scoring plugins</strong>: NodeResourcesBalancedAllocation, ImageLocality, and PodTopologySpread,
                where a weighted sum selects the best node
              </li>
              <li>
                <strong>Bin packing vs spread</strong>: MostAllocated packs nodes tightly for cost savings, whereas LeastAllocated
                spreads pods for high availability, tuned per workload via plugin weights
              </li>
              <li>
                <strong>Bind</strong>: PATCH pod/status with <code>nodeName</code> using optimistic locking, retrying on concurrent conflicts
              </li>
            </ul>
          </section>

          <section>
            <h3>3. Controller Manager (reconciliation loops)</h3>
            <p>Deployment to ReplicaSet to Pod is the canonical reconciliation chain, driven by informers, workqueues, and rate-limited backoff across every controller.</p>
            <ul>
              <li>
                <strong>Deployment controller</strong>: Manages ReplicaSets, rolling updates (configured via maxSurge and
                maxUnavailable), and revision history
              </li>
              <li>
                <strong>ReplicaSet controller</strong>: Maintains running pod counts matching the replicas specification
              </li>
              <li>
                <strong>Node controller</strong>: Monitors kubelet heartbeats, cordons and drains unhealthy nodes, and evicts pods
                after <code>node-monitor-grace-period</code> expires
              </li>
              <li>
                <strong>EndpointSlice controller</strong>: Populates network endpoints for Services whenever pods pass readiness probes
              </li>
              <li>
                <strong>Reconciliation pattern</strong>: Informers maintain watch streams and local caches, queuing events into workqueues with rate-limited backoff for level-triggered reconciliation
              </li>
            </ul>
          </section>

          <section>
            <h3>4. kubelet + CNI Networking</h3>
            <p>kubelet synchronizes desired versus running state, CNI ADD assigns the pod IP, and readiness probes gate EndpointSlice membership.</p>
            <ul>
              <li>
                <strong>Pod sync loop</strong>: Compares desired pods from the API server against running containers via CRI,
                creating, deleting, or updating state accordingly
              </li>
              <li>
                <strong>CRI</strong>: containerd pulls images and instantiates container runtimes within pod cgroups
              </li>
              <li>
                <strong>CNI</strong>: On pod creation, kubelet calls CNI ADD so the plugin allocates an IP address and configures network interfaces (such as Calico, Cilium, or AWS VPC CNI)
              </li>
              <li>
                <strong>kube-proxy</strong>: Programs Service ClusterIP routing rules via iptables, IPVS, or eBPF mode
              </li>
              <li>
                <strong>DNS</strong>: CoreDNS watches Services and Pods to provide cluster DNS for <Link prefetch={false} href="/system-design/problems/88-service-discovery" className="content-internal-link">Service Discovery</Link>
              </li>
              <li>
                <strong>Probes</strong>: Evaluates liveness for container restarts, readiness for EndpointSlice membership, and startup probes for slow initializations
              </li>
            </ul>
          </section>

          <section>
            <h3>5. Admission Webhooks + RBAC</h3>
            <p>Mutating webhooks inject defaults while validating webhooks enforce security policies, where failurePolicy Fail halts deployments if webhooks become unavailable.</p>
            <CodeBlock language="text" code={admissionWebhookFlow} />
            <CodeBlock
              language="yaml"
              code={`# RBAC example: developer can deploy in namespace
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  namespace: team-payments
  name: deployer
rules:
  - apiGroups: ["apps"]
    resources: ["deployments"]
    verbs: ["get", "list", "create", "update"]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  namespace: team-payments
subjects:
  - kind: User
    name: alice@corp.com
roleRef:
  kind: Role
  name: deployer
  apiGroup: rbac.authorization.k8s.io`}
            />
          </section>

          <section>
            <h3>6. Multi-Tenant Isolation</h3>
            <p>Namespaces alone do not provide multi-tenant isolation; quotas, LimitRange constraints, NetworkPolicy rules, and RBAC collectively define tenant boundaries.</p>
            <CodeBlock language="text" code={multiTenantIsolation} />
          </section>

          <section>
            <h3>7. Watch Fan-Out at Scale</h3>
            <p>etcd fans out updates to the API server watch cache rather than 15K clients directly, while bookmarks prevent relist storms on reconnect.</p>
            <CodeBlock language="text" code={watchFanOutDesign} />
          </section>

          <section>
            <h3>8. GKE-Style Fleet Layer</h3>
            <p>One isolated control plane is dedicated to each customer cluster, while the fleet Hub aggregates inventory and distributes policy bundles at scale.</p>
            <ul>
              <li>
                <strong>Cluster provisioning</strong>: Cluster API or a proprietary operator provisions control plane and node
                pools per tenant
              </li>
              <li>
                <strong>Fleet registration</strong>: Each cluster registers with the Hub, establishing a central inventory of 1,000 clusters
              </li>
              <li>
                <strong>Policy at scale</strong>: Distributes Config Sync bundles (such as OPA and NetworkPolicy templates) across all clusters
              </li>
              <li>
                <strong>Upgrades</strong>: Orchestrates surge upgrades for control plane components while respecting minor version compatibility skew (N-1)
              </li>
              <li>
                <strong>Observability</strong>: Aggregates control plane SLIs across the fleet using <Link prefetch={false} href="/system-design/core-concepts/29-observability-and-distributed-tracing" className="content-internal-link">Observability and Distributed Tracing</Link>, accompanied by per-cluster etcd dashboards
              </li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <p>Kubernetes APIs are declarative: clients submit desired state and controllers converge actual state toward that specification. Below, we illustrate paginated LIST requests with a <code>continue</code> token and a Deployment creation that triggers the reconciliation chain.</p>
          <section>
            <h3>Create Deployment</h3>
            <CodeBlock
              language="http"
              code={`POST /apis/apps/v1/namespaces/payments/deployments
Authorization: Bearer <oidc_token>
Content-Type: application/json

{
  "apiVersion": "apps/v1",
  "kind": "Deployment",
  "metadata": { "name": "checkout-api" },
  "spec": {
    "replicas": 50,
    "selector": { "matchLabels": { "app": "checkout" } },
    "template": {
      "metadata": { "labels": { "app": "checkout" } },
      "spec": {
        "containers": [{
          "name": "api",
          "image": "registry/checkout:v3.2.1",
          "resources": { "requests": { "cpu": "500m", "memory": "512Mi" } }
        }]
      }
    }
  }
}

Response: 201 Created
metadata.resourceVersion: "2847561"`}
            />
          </section>
          <section>
            <h3>List Pods (paginated)</h3>
            <CodeBlock
              language="http"
              code={`GET /api/v1/namespaces/payments/pods?limit=500&continue=<token>
Authorization: Bearer <token>

Response: 200 OK
{
  "items": [ ...500 pods... ],
  "metadata": { "continue": "eyJ2IjoiMiIsImxhc3QiOi..." }
}

# Watch stream (from cache when resourceVersion provided):
GET /api/v1/namespaces/payments/pods?watch=true&resourceVersion=2847561
-> stream of ADDED/MODIFIED/DELETED events`}
            />
          </section>
          <section>
            <h3>Admission Webhook Configuration</h3>
            <CodeBlock
              language="yaml"
              code={`apiVersion: admissionregistration.k8s.io/v1
kind: ValidatingWebhookConfiguration
metadata:
  name: require-resource-limits
webhooks:
  - name: limits.policy.corp.com
    rules:
      - apiGroups: [""]
        apiVersions: ["v1"]
        operations: ["CREATE", "UPDATE"]
        resources: ["pods"]
    clientConfig:
      service:
        name: policy-webhook
        namespace: kube-system
        path: /validate
    failurePolicy: Fail
    timeoutSeconds: 3
    sideEffects: None`}
            />
          </section>
          <section>
            <h3>ResourceQuota (multi-tenant)</h3>
            <CodeBlock
              language="yaml"
              code={`apiVersion: v1
kind: ResourceQuota
metadata:
  namespace: tenant-acme
spec:
  hard:
    pods: "200"
    requests.cpu: "100"
    requests.memory: 200Gi
    persistentvolumeclaims: "10"`}
            />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section>
            <h3>etcd Key Layout (simplified)</h3>
            <CodeBlock
              language="text"
              code={`/registry/pods/{namespace}/{name}           -> Pod spec + status
/registry/deployments/{namespace}/{name}    -> Deployment
/registry/nodes/{name}                      -> Node
/registry/rolebindings/{namespace}/{name}   -> RBAC bindings

Each value: JSON protobuf-encoded API object
metadata.resourceVersion -> etcd mod revision (optimistic concurrency)
metadata.uid            -> globally unique identifier`}
            />
          </section>
          <section>
            <h3>Core Object Relationships</h3>
            <CodeBlock
              language="text"
              code={`Deployment (desired: replicas=50, template)
    └── ReplicaSet (hash abc123, replicas=50)
            └── Pod × 50 (nodeName, phase, conditions)
                    └── bound to Node (allocatable CPU/mem)
                            └── kubelet reports status

Service (selector: app=checkout)
    └── EndpointSlice (IP:port endpoints from ready pods)
            └── kube-proxy + CoreDNS (Service Discovery)`}
            />
          </section>
          <section>
            <h3>Lease Objects (coordination)</h3>
            <CodeBlock
              language="text"
              code={`coordination.k8s.io/v1 Lease:
  - kube-scheduler leader election (Replication and Leader Election)
  - kube-controller-manager leader election
  - Cloud controller manager HA
  - Custom operator leader election

Holder identity + renewTime + leaseDurationSeconds
Only leader runs active reconciliation to avoid duplicate work`}
            />
          </section>
          <section>
            <h3>Fleet Registry (managed service metadata)</h3>
            <CodeBlock
              language="sql"
              code={`CREATE TABLE clusters (
    cluster_id      UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL,
    region          VARCHAR(32) NOT NULL,
    k8s_version     VARCHAR(16) NOT NULL,
    endpoint        VARCHAR(512) NOT NULL,   -- API server URL
    status          VARCHAR(16) NOT NULL,  -- provisioning, running, upgrading, failed
    node_count      INT DEFAULT 0,
    pod_count       INT DEFAULT 0,
    etcd_backup_ref VARCHAR(512),
    created_at      TIMESTAMPTZ NOT NULL,
    upgraded_at     TIMESTAMPTZ
);

CREATE INDEX idx_clusters_tenant ON clusters(tenant_id);
CREATE INDEX idx_clusters_region ON clusters(region, status);`}
            />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <section>
            <h3>Fault Tolerance Scenarios</h3>
            <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Cross-links</h3>
            <ul>
              <li>
                <strong><Link prefetch={false} href="/system-design/problems/88-service-discovery" className="content-internal-link">Service Discovery</Link></strong>: Cluster DNS (CoreDNS) and EndpointSlices provide in-cluster
                discovery, while kube-proxy routes Service VIPs. External discovery integrates via Ingress or an <Link prefetch={false} href="/system-design/problems/110-api-gateway-kong" className="content-internal-link">API Gateway</Link>.
              </li>
              <li>
                <strong><Link prefetch={false} href="/system-design/problems/118-cicd-platform-gitlab-github-actions" className="content-internal-link">CI/CD Platform</Link></strong>: Deploy pipelines call the API server (<code>kubectl apply</code>,
                Helm, or GitOps controllers). The control plane must handle burst admission during rolling deployments; use
                ResourceQuota and APF to isolate CI tenants.
              </li>
              <li>
                <strong><Link prefetch={false} href="/system-design/problems/110-api-gateway-kong" className="content-internal-link">API Gateway</Link></strong>: North-south traffic enters via Ingress and Gateway API, while the control plane
                manages GatewayClass and HTTPRoute CRDs, distinct from internal Service routing.
              </li>
              <li>
                <strong><Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">Replication, Failover, and Leader Election</Link></strong>: Scheduler and controller-manager use Lease-based leader election so
                that only one active instance mutates shared state.
              </li>
              <li>
                <strong><Link prefetch={false} href="/system-design/core-concepts/29-observability-and-distributed-tracing" className="content-internal-link">Observability and Distributed Tracing</Link></strong>: Export apiserver_request_duration, etcd_disk_wal_fsync_duration,
                and scheduler_scheduling_duration histograms, and trace admission webhook latency.
              </li>
            </ul>
          </section>
          <section>
            <h3>Custom Resources (CRDs) at Scale</h3>
            <p>
              Each CRD adds objects to etcd and informer caches. At 500K pods, adding 500K custom objects doubles
              control plane memory. Guidelines include pruning status updates, using the status subresource sparingly, setting
              <code>spec.versions[*].schema</code> for validation, and avoiding high-churn CRDs watched by multiple controllers.
            </p>
          </section>
          <section>
            <h3>Node Lifecycle: Cordon, Drain, Upgrade</h3>
            <p>
              <code>kubectl cordon</code> marks a node unschedulable, and <code>drain</code> evicts pods respecting
              PodDisruptionBudgets. Managed node pools roll OS and kubelet upgrades by replacing nodes as managed by the <Link prefetch={false} href="/system-design/problems/118-cicd-platform-gitlab-github-actions" className="content-internal-link">CI/CD Platform</Link>, requiring the control plane
              to handle burst rescheduling through adequate scheduler queue depth and pre-scaled spare capacity.
            </p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute interview progression</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip deep fleet federation internals unless interviewing for a staff or principal role.</p>
                <ul className="minute-cut-list">
                  <li>API server, etcd, controllers, scheduler, and kubelet architecture overview (5 min)</li>
                  <li>State etcd storage limits early, covering 2 GB default quota, pagination requirements, and watch cache caching (6 min)</li>
                  <li>Explain level-triggered reconciliation with a step-by-step Deployment rollout example (5 min)</li>
                  <li>Scheduler pipeline: filter infeasible nodes, score remainder, and bind with bin-packing versus spread trade-offs (5 min)</li>
                  <li>Multi-tenant isolation: namespace, ResourceQuota, NetworkPolicy, and RBAC governance (4 min)</li>
                </ul>
              </li>
              <li>Draw the core control plane pipeline first: API server and etcd at the center, controllers and scheduler on the left, and node kubelets on the right.</li>
              <li>State etcd limits early, emphasizing the 2 GB default quota, mandatory list pagination with continue tokens, and the essential role of the API server watch cache.</li>
              <li>Explain level-triggered reconciliation using a Deployment to ReplicaSet to Pod rollout example.</li>
              <li>Walk through the scheduler pipeline from filtering infeasible nodes to scoring and binding, highlighting the operational trade-offs between bin packing and high-availability spread.</li>
              <li>Detail multi-tenant isolation by combining namespaces, ResourceQuotas, NetworkPolicies, and RBAC rather than relying on namespaces alone.</li>
              <li>Frame GKE-style architecture as a fleet of 1,000 isolated per-cluster control planes, avoiding the anti-pattern of a monolithic shared etcd across the fleet.</li>
              <li>Avoid the common pitfall of treating the API server as stateless without understanding watch cache hydration and tight etcd coupling.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>Single Mega-Cluster vs Multi-Cluster Fleet</h3>
            <p>
              One 500K-pod cluster maximizes resource utilization but concentrates blast radius, because etcd and API server
              limits cap scale. A GKE-style fleet of 1,000 clusters isolates tenants and failure domains, though operational management
              scales with cluster count. Regulated tenants receive dedicated clusters, whereas cost-sensitive tenants share multi-tenant clusters
              governed by namespace isolation.
            </p>
          </section>
          <section>
            <h3>Bin Packing vs Spread Scheduling</h3>
            <p>
              Bin packing (MostAllocated) reduces node count and cloud infrastructure costs but sacrifices burst headroom and increases noisy-neighbor risk.
              In contrast, spreading pods (PodTopologySpread and LeastAllocated) improves high availability across availability zones but consumes excess capacity.
              Production platforms typically adopt a hybrid approach where critical system daemons spread across failure domains and batch compute workloads bin pack tightly.
            </p>
          </section>
          <section>
            <h3>Admission webhook failurePolicy: Fail vs Ignore</h3>
            <p>
              The Fail policy enforces security and governance strictly, meaning a webhook outage halts all deployments and creates an availability incident.
              Conversely, the Ignore policy keeps the cluster operating during webhook outages but risks admitting non-compliant resources.
              The recommended practice sets Fail for security-critical validating webhooks and Ignore for non-essential mutating defaults, while deploying webhooks in high-availability multi-replica topologies with strict 2-5 second timeouts.
            </p>
          </section>
          <section>
            <h3>etcd Strong Consistency vs Controller Eventual Consistency</h3>
            <p>
              etcd guarantees linearizable writes, but asynchronous controllers observe state changes via watch streams with minor latency skew.
              Designing control systems that assume instant global consistency leads to race conditions. Robust controllers rely on resourceVersion checks, optimistic concurrency, and
              level-triggered reconciliation loops rather than one-shot edge-triggered event handlers, incorporating <Link prefetch={false} href="/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox" className="content-internal-link">Saga and Outbox Patterns</Link> when coordinating operations across clusters.
            </p>
          </section>
          <section>
            <h3>Shared etcd vs etcd per Cluster (fleet)</h3>
            <p>
              Never share a single etcd cluster across customer clusters, as any quorum degradation or corrupt transaction produces a catastrophic blast radius.
              Dedicated per-cluster etcd instances form the industry-standard managed Kubernetes pattern. While running five etcd nodes per cluster across 1,000 clusters incurs substantial infrastructure overhead,
              operators mitigate costs by right-sizing smaller clusters to three-member quorums when node counts remain below 100.
            </p>
          </section>
          <section>
            <h3>Host-Project Network (VPC-native) vs Overlay CNI</h3>
            <p>
              VPC-native networking such as AWS VPC CNI or GCP alias IPs assigns pods directly routable VPC IP addresses, delivering superior packet performance at the expense of IP address consumption within subnet pools.
              Conversely, overlay networks (such as VXLAN or Geneve) provide unlimited pod IP space per node but introduce packet encapsulation overhead and minor latency.
              While the Kubernetes control plane remains agnostic to this distinction, the CNI selection heavily influences subnet capacity planning and NetworkPolicy enforcement efficiency.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
