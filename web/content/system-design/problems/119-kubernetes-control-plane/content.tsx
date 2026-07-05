import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, reconciliationAscii, schedulerPipelineAscii } from "./ascii";

const capacityRows = [
  { metric: "Managed clusters (fleet)", calculation: "Given — GKE-style multi-cluster", value: "1,000" },
  { metric: "Nodes per large cluster", calculation: "Given — design worst-case single cluster", value: "10K" },
  { metric: "Pods per large cluster", calculation: "Given", value: "500K" },
  { metric: "API objects in etcd (large cluster)", calculation: "~500K pods + 10K nodes + services/RS/deployments overhead (~2×)", value: "~1.1M objects" },
  { metric: "etcd size limit (practical)", calculation: "Default 2 GB; production hard limit ~8 GB before compaction pain", value: "2–8 GB" },
  { metric: "etcd read throughput", calculation: "Raft quorum; ~10K–40K reads/sec depending on hardware", value: "~8K sustained writes/sec" },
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
      "Run 5-member etcd across 3 AZs (2+2+1). Raft requires majority (3/5). Automated snapshot every 15 min to object storage. Restore runbook with RPO < 15 min. Leader election (#08) — only one leader serves writes; followers catch up via Raft log",
  },
  {
    concern: "API server overload from unpaginated LIST",
    solution:
      "Enforce list pagination (limit=500 default, continue token). APF (API Priority and Fairness) queues by flow schema. etcd watch cache in API server reduces etcd reads. Alert on LIST without limit or > 10K objects returned",
  },
  {
    concern: "Watch fan-out storm after control plane restart",
    solution:
      "kubelet uses watch with resourceVersion bookmark. API server watch cache serves reconnects from memory. Stagger controller resync (jitter). Limit concurrent watches per client identity. Horizontal API server replicas behind LB (#14)",
  },
  {
    concern: "Scheduler hotspot — all pods land on few nodes",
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
  - 1K kubectl / CI (#118) long-polls

Reconnect storm mitigation:
  - resourceVersion bookmark every 5 min (no full relist)
  - APF: separate flow for watches vs mutating requests
  - Max inflight watches per user: 500 (quota)

etcd does NOT fan out to 15K clients — API server is the fan-out hub`;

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

Timeout: default 10s → tune to 2–5s; async audit for slow policy checks`;

const multiTenantIsolation = `Multi-tenant isolation layers (shared cluster):

1. Namespace — logical boundary; name uniqueness per cluster
2. ResourceQuota — max pods, CPU, memory, PVCs per namespace
3. LimitRange — default/min/max per-container resources
4. NetworkPolicy — L3/L4 rules (default deny inter-namespace)
5. RBAC — Role/RoleBinding scoped to namespace
6. PodSecurityAdmission — restricted / baseline / privileged profiles
7. Node pools — dedicated nodes via taints (tenant=acme:NoSchedule)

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
          question: "Single mega-cluster vs fleet of clusters — which scope?",
          why: "GKE-style managed K8s runs one control plane per cluster (1000 of them) plus a fleet layer. A single 500K-pod cluster stresses etcd and API server differently than 1000 smaller clusters.",
        },
        {
          question: "What is the consistency model for cluster state?",
          why: "etcd provides linearizable reads/writes via Raft. API server is the sole writer to etcd. Controllers and kubelets are eventually consistent watchers — interviewers probe whether you understand level-triggered reconciliation.",
        },
        {
          question: "Who are the tenants — namespaces in one cluster or separate clusters?",
          why: "SaaS platforms often use namespaces + quotas on shared clusters; regulated enterprises get dedicated clusters. Isolation mechanisms differ: NetworkPolicy vs cluster boundary.",
        },
        {
          question: "Build vs operate — design upstream K8s or the managed service layer?",
          why: "Staff interviews at cloud providers want both: core components (scheduler, controllers) AND fleet provisioning, upgrades, and multi-cluster APIs.",
        },
        {
          question: "What breaks first at 10× scale?",
          why: "etcd size and write throughput, unpaginated LIST calls, watch reconnect storms, scheduler bind QPS. Quantify before proposing fixes.",
        },
      ],
      inScope: [
        "API server as gateway to etcd — REST, watch, admission chain",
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
        "Full service mesh data plane (#88 covers discovery; mesh is separate)",
        "Building CNI plugin from scratch (Calico/Cilium implementation)",
        "Application CI/CD pipeline design (#118 — cross-link only)",
        "Ingress controller / API gateway implementation (#110)",
      ],
      assumptions: [
        "GKE-style: 1000 managed clusters; design deep-dives a single large cluster (10K nodes, 500K pods)",
        "etcd v3 with 5-member Raft quorum across 3 availability zones",
        "Control plane HA: 3+ API server replicas behind L4 LB (#14)",
        "99.95% control plane availability SLO; data plane node failures are routine",
        "Kubernetes 1.28+ with API Priority and Fairness (APF) enabled",
      ],
    },
    probes: [
      {
        question: "Why etcd for cluster state? What are its limits?",
        answer:
          "etcd stores all API objects as key-value pairs with Raft consensus — linearizable writes, strong consistency for control plane decisions. Limits: default 2 GB db size (tunable to 8 GB); practical write throughput ~8K ops/sec; latency grows with DB size and defragmentation needs. At 500K pods (~1.1M objects with overhead), object count is fine but watch + list traffic dominates — not raw storage. Mitigations: compaction, defrag schedule, event count monitoring, pagination, watch cache in API server. Never bypass API server to write etcd directly.",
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
          "Edge-triggered: react only to change events — miss events if watcher disconnects. Level-triggered (K8s model): controllers always compare desired vs actual state on every sync; watch events trigger re-queue but periodic resync (default 5 min) catches drift. kubelet same pattern: desired pod set from API server vs running containers. Staff pitfall: assuming a single watch event guarantees convergence — always re-list with resourceVersion or full resync on error.",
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
          "After scheduler binds Pod to NodeName, kubelet watches its node. Sync loop: (1) CRI pulls image via containerd. (2) CNI ADD called with pod netns — plugin allocates IP, configures routes (Calico BGP / Cilium eBPF). (3) kube-proxy programs Service VIP rules (iptables/IPVS/eBPF). (4) Readiness probe passes → EndpointSlice updated → #88 service discovery via DNS (CoreDNS). Failure: CNI timeout leaves pod ContainerCreating; kubelet retries with backoff.",
        level: "senior",
      },
      {
        question: "What is the first thing that breaks at 10× pod count?",
        answer:
          "Unpaginated LIST from controllers or operators — a single LIST pods across 5M objects can OOM the API server and spike etcd. Fix: pagination, informer caches with field selectors, avoid reflection over all objects. Second: etcd db size and defrag duration. Third: scheduler queue depth — shard by node or increase parallel scheduling workers.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1 — Single control plane",
        description:
          "Single API server, single-node etcd (dev). kube-scheduler, kube-controller-manager bundled. kubectl apply works. No HA, no admission webhooks.",
        components: ["API Server", "etcd", "Scheduler", "Controller Manager", "kubelet"],
        trigger: "Production HA, multi-tenant workloads, 100+ nodes",
      },
      {
        phase: "Phase 2 — HA control plane + policy",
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
        phase: "Phase 3 — Managed fleet (GKE-style)",
        description:
          "Cluster API / provisioning controller for 1000 clusters. Fleet Hub for multi-cluster RBAC and policy sync. Automated control plane upgrades with surge/unavailable budgets. Per-cluster etcd monitoring, automated backup/restore. Regional control planes for latency.",
        components: [
          "Fleet API / Hub",
          "Cluster provisioning",
          "Upgrade controller",
          "etcd backup automation",
          "Multi-cluster observability (#29)",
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
          scenario: "etcd database size exceeds 2 GB — writes slow",
          detection: "etcd_db_total_size_bytes alert; defrag taking > 30s; API POST latency spike",
          mitigation:
            "Emergency compaction + defrag on follower then rolling leader; increase quota only after root-cause (CRD churn? excessive events?); audit operators doing full LIST",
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
          scenario: "Scheduler crash loop — pods stuck Pending",
          detection: "pending_pods_count rising; scheduler binding failures in logs",
          mitigation:
            "Check leader election lease (#08); verify scheduler RBAC can patch pods/status; drain scheduling queue; fallback second scheduler instance (HA pair)",
        },
      ],
      costDrivers: [
        "Managed control plane nodes (CPU/memory for API server, etcd on dedicated instances)",
        "etcd storage IOPS (NVMe required at scale)",
        "Cross-AZ etcd replication traffic",
        "Fleet management layer compute (1000 clusters × monitoring + upgrade agents)",
        "Audit log storage (API audit → SIEM, #29 tracing export)",
      ],
      multiRegion:
        "Per-region fleet: clusters pinned to region for data residency. etcd members stay in-region (no cross-region Raft). Fleet Hub aggregates read-only metadata cross-region. DR: restore etcd snapshot to new region (#08 leader election on new quorum); DNS/load balancer flip for API server endpoint. CI/CD (#118) retargets cluster endpoint.",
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
            <strong>Controller reconciliation</strong>: Deployment → ReplicaSet → Pod chain; Node health; EndpointSlice
            for Services
          </li>
          <li>
            <strong>Node agent (kubelet)</strong>: Pull images, run containers via CRI, mount volumes, execute probes,
            report status
          </li>
          <li>
            <strong>Networking</strong>: CNI assigns pod IPs; kube-proxy routes Service traffic; CoreDNS for cluster DNS
            (#88)
          </li>
          <li>
            <strong>Admission control</strong>: Mutating and validating webhooks enforce policies before persistence
          </li>
          <li>
            <strong>RBAC</strong>: Role-based access scoped to cluster or namespace
          </li>
          <li>
            <strong>Multi-tenancy</strong>: Namespaces, ResourceQuota, LimitRange, NetworkPolicy for isolation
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
          <p>Your interviewer will stress-test etcd limits and unpaginated LIST — a single <code>GET /api/v1/pods</code> without <code>limit</code> can OOM the API server at 500K pods. Raft quorum across AZs and APF (API Priority and Fairness) are staff-level follow-ups.</p>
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
            <strong>Observability</strong>: Control plane metrics, audit logs, distributed tracing (#29) on API requests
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
          <p>etcd is the write bottleneck; watch fan-out is the read bottleneck — size API server replicas and shard count before node pools. Never allow unpaginated LIST at 500K pods.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            etcd is the bottleneck for write-heavy storms; API server watch cache is the bottleneck for read/watch
            fan-out. At 500K pods, never allow unpaginated LIST — a single{" "}
            <code>GET /api/v1/pods</code> can transfer gigabytes and destabilize the cluster. Size API servers to
            8–16 vCPU / 32 GB RAM each (3+ replicas). etcd nodes: 8 vCPU, 32 GB RAM, dedicated NVMe. Scheduler:
            single leader but parallel binding workers for burst throughput.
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
            Schedulers and controllers watch the API server and issue writes back through it — level-triggered reconciliation, not one-shot event handlers. kubelets on each node pull desired pod state and run containers via CRI; CNI assigns pod IPs and kube-proxy routes Service traffic.
          </p>
          <p>
            For a managed service (GKE-style), a <strong>fleet layer</strong> provisions and operates 1,000 such control planes — do not design one etcd for the entire fleet. I draw API server → etcd in the center, scheduler and controllers on the left, kubelets on the right.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Draw API server → etcd first and say &quot;only the API server writes etcd.&quot; If they ask what breaks at 10×, answer unpaginated LIST before scheduler — controllers OOM the API server long before bind QPS saturates.</p>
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
          <p>Next we walk through each box. API server + etcd and the scheduler pipeline are the interview core — kubelet/CNI is supporting depth unless they steer networking.</p>
          <section>
            <p>Watch cache serves hot LIST/WATCH without hitting etcd — APF prevents controller storms from starving kubelets.</p>
            <h3>1. API Server + etcd ⭐</h3>
            <ul>
              <li>
                <strong>API server</strong>: Validates requests against OpenAPI schema; runs admission chain; encodes
                objects to JSON/Protobuf; reads/writes etcd with optimistic locking (<code>resourceVersion</code>)
              </li>
              <li>
                <strong>etcd</strong>: 5-member Raft cluster; keys like <code>/registry/pods/default/my-pod</code>.
                Linearizable writes. Watch streams propagate changes to API server cache
              </li>
              <li>
                <strong>Watch cache</strong>: In-memory indexer per resource type — serves LIST/WATCH without hitting
                etcd on hot paths
              </li>
              <li>
                <strong>List pagination</strong>: <code>limit</code> + <code>continue</code> token mandatory at scale;
                <code>resourceVersion=0</code> reads from cache (eventually consistent); exact reads hit etcd
              </li>
              <li>
                <strong>APF</strong>: Classify requests into flows (mutating, list, watch); fair queuing prevents
                controller storms from starving kubelets
              </li>
            </ul>
          </section>

          <section>
            <p>Filter infeasible nodes, score the remainder, bind with optimistic concurrency — bin packing vs spread is a tuning choice, not a default.</p>
            <h3>2. Scheduler (filter + score + bind)</h3>
            <ul>
              <li>
                <strong>Scheduling queue</strong>: ActiveQ (unscheduled pods), BackoffQ (failed), UnschedulableQ
              </li>
              <li>
                <strong>Filtering plugins</strong>: NodeResourcesFit, NodeAffinity, TaintToleration, VolumeBinding,
                InterPodAffinity — eliminate infeasible nodes
              </li>
              <li>
                <strong>Scoring plugins</strong>: NodeResourcesBalancedAllocation, ImageLocality, PodTopologySpread —
                weighted sum selects best node
              </li>
              <li>
                <strong>Bin packing vs spread</strong>: MostAllocated packs nodes tightly (cost savings); LeastAllocated
                spreads for HA — tune per workload via plugin weights
              </li>
              <li>
                <strong>Bind</strong>: PATCH pod/status with <code>nodeName</code> — optimistic; conflicts retried
              </li>
            </ul>
          </section>

          <section>
            <p>Deployment → ReplicaSet → Pod is the canonical chain — informers, workqueues, and rate-limited backoff on every controller.</p>
            <h3>3. Controller Manager (reconciliation loops)</h3>
            <ul>
              <li>
                <strong>Deployment controller</strong>: Manages ReplicaSets; rollout rolling update (maxSurge /
                maxUnavailable); revision history
              </li>
              <li>
                <strong>ReplicaSet controller</strong>: Maintains pod count matching replicas field
              </li>
              <li>
                <strong>Node controller</strong>: Monitors kubelet heartbeats; cordon/drain unhealthy nodes; evict pods
                after <code>node-monitor-grace-period</code>
              </li>
              <li>
                <strong>EndpointSlice controller</strong>: Populates endpoints for Services when pods pass readiness
              </li>
              <li>
                <strong>Pattern</strong>: Informer (watch + local cache) → workqueue → reconcile → write desired change
                via API server. Level-triggered, rate-limited backoff
              </li>
            </ul>
          </section>

          <section>
            <p>kubelet syncs desired vs running; CNI ADD assigns the pod IP; probes gate EndpointSlice membership.</p>
            <h3>4. kubelet + CNI Networking</h3>
            <ul>
              <li>
                <strong>Pod sync loop</strong>: Compare desired pods (from API server) vs running containers (CRI).
                Create/delete/mirror accordingly
              </li>
              <li>
                <strong>CRI</strong>: containerd pulls images, creates containers in pod cgroups
              </li>
              <li>
                <strong>CNI</strong>: On pod create, kubelet calls CNI ADD — plugin allocates IP, configures interfaces
                (Calico, Cilium, AWS VPC CNI)
              </li>
              <li>
                <strong>kube-proxy</strong>: Programs Service ClusterIP routing (iptables/IPVS/eBPF mode)
              </li>
              <li>
                <strong>DNS</strong>: CoreDNS watches Services/Pods — cluster DNS for service discovery (#88)
              </li>
              <li>
                <strong>Probes</strong>: Liveness (restart), readiness (EndpointSlice), startup (slow containers)
              </li>
            </ul>
          </section>

          <section>
            <p>Mutating hooks inject defaults; validating hooks enforce policy — failurePolicy Fail halts deploys when webhooks are down.</p>
            <h3>5. Admission Webhooks + RBAC</h3>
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
            <p>Namespace alone is not isolation — quota, LimitRange, NetworkPolicy, and RBAC together define tenant boundaries.</p>
            <h3>6. Multi-Tenant Isolation</h3>
            <CodeBlock language="text" code={multiTenantIsolation} />
          </section>

          <section>
            <p>etcd fans out to API server watch cache, not to 15K clients directly — bookmarks prevent relist storms on reconnect.</p>
            <h3>7. Watch Fan-Out at Scale</h3>
            <CodeBlock language="text" code={watchFanOutDesign} />
          </section>

          <section>
            <p>One control plane per customer cluster — fleet Hub aggregates inventory and pushes policy bundles at scale.</p>
            <h3>8. GKE-Style Fleet Layer</h3>
            <ul>
              <li>
                <strong>Cluster provisioning</strong>: Cluster API or proprietary operator creates control plane + node
                pools per tenant
              </li>
              <li>
                <strong>Fleet registration</strong>: Each cluster registers with Hub; central inventory of 1000 clusters
              </li>
              <li>
                <strong>Policy at scale</strong>: Push Config Sync bundles (OPA, NetworkPolicy templates) to all clusters
              </li>
              <li>
                <strong>Upgrades</strong>: Surge upgrade control plane components; compatibility skew policy (minor
                version N-1)
              </li>
              <li>
                <strong>Observability</strong>: Aggregate control plane SLIs across fleet (#29); per-cluster etcd
                dashboards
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
          <p>Kubernetes APIs are declarative — clients submit desired state; controllers converge actual state. Show paginated LIST with <code>continue</code> token and a Deployment create that triggers the reconciliation chain.</p>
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
→ stream of ADDED/MODIFIED/DELETED events`}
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
              code={`/registry/pods/{namespace}/{name}           → Pod spec + status
/registry/deployments/{namespace}/{name}    → Deployment
/registry/nodes/{name}                      → Node
/registry/rolebindings/{namespace}/{name}     → RBAC bindings

Each value: JSON protobuf-encoded API object
metadata.resourceVersion → etcd mod revision (optimistic concurrency)
metadata.uid            → globally unique identifier`}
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
            └── kube-proxy + CoreDNS (#88 discovery)`}
            />
          </section>
          <section>
            <h3>Lease Objects (coordination)</h3>
            <CodeBlock
              language="text"
              code={`coordination.k8s.io/v1 Lease:
  - kube-scheduler leader election (#08)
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
                <strong>#88 Service Discovery</strong>: Cluster DNS (CoreDNS) and EndpointSlices provide in-cluster
                discovery; kube-proxy routes Service VIPs. External discovery integrates via Ingress or #110 API Gateway
              </li>
              <li>
                <strong>#118 CI/CD to Kubernetes</strong>: Deploy pipelines call API server (<code>kubectl apply</code>,
                Helm, GitOps controllers). Control plane must handle burst admission from rolling deploys; use
                ResourceQuota and APF to isolate CI tenants
              </li>
              <li>
                <strong>#110 API Gateway</strong>: North-south traffic enters via Ingress/Gateway API; control plane
                manages GatewayClass and HTTPRoute CRDs. Distinct from internal Service routing
              </li>
              <li>
                <strong>#08 Leader Election</strong>: Scheduler and controller-manager use Lease-based leader election —
                only one active instance mutates shared state
              </li>
              <li>
                <strong>#29 Observability</strong>: Export apiserver_request_duration, etcd_disk_wal_fsync_duration,
                scheduler_scheduling_duration histograms; trace admission webhook latency
              </li>
            </ul>
          </section>
          <section>
            <h3>Custom Resources (CRDs) at Scale</h3>
            <p>
              Each CRD adds objects to etcd and informer caches. At 500K pods, adding 500K custom objects doubles
              control plane memory. Guidelines: prune status updates; use status subresource sparingly; set
              <code>spec.versions[*].schema</code> for validation; avoid high-churn CRDs watched by many controllers.
            </p>
          </section>
          <section>
            <h3>Node Lifecycle: Cordon, Drain, Upgrade</h3>
            <p>
              <code>kubectl cordon</code> marks node unschedulable. <code>drain</code> evicts pods respecting
              PodDisruptionBudgets. Managed node pools (#118) roll OS/kubelet upgrades by replacing nodes — control plane
              must handle burst rescheduling (scheduler queue depth, pre-scaled spare capacity).
            </p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>API server</li>
                <li>etcd</li>
                <li>controllers</li>
                <li>scheduler</li>
                <li>kubelet… (5 min)</li>
                <li>etcd limits early: 2 GB default, pagination mandatory,… (6 min)</li>
                <li>level-triggered reconciliation with Deployment example (5 min)</li>
                <li>Scheduler: filter infeasible nodes, score remainder,… (5 min)</li>
                <li>Multi-tenant: namespace + quota + NetworkPolicy + RBAC (4 min)</li>
              </ul>
            </li>
              <li>Draw API server → etcd → controllers → scheduler → kubelet flow first.</li>
              <li>State etcd limits early: 2 GB default, pagination mandatory, watch cache essential.</li>
              <li>Explain level-triggered reconciliation with Deployment example.</li>
              <li>Scheduler: filter infeasible nodes, score remainder, bind — mention bin packing vs spread.</li>
              <li>Multi-tenant: namespace + quota + NetworkPolicy + RBAC — not just namespaces alone.</li>
              <li>GKE-style: fleet of 1000 control planes; don&apos;t design one etcd for entire fleet.</li>
              <li>Common pitfall: treating API server as stateless without understanding watch cache and etcd coupling.</li>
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
              One 500K-pod cluster maximizes resource utilization but concentrates blast radius — etcd and API server
              limits cap size. GKE-style 1000 clusters isolate tenants and failure domains; operational overhead scales
              linearly. Regulated tenants get dedicated clusters; cost-sensitive tenants share multi-tenant clusters with
              namespace isolation.
            </p>
          </section>
          <section>
            <h3>Bin Packing vs Spread Scheduling</h3>
            <p>
              Bin packing (MostAllocated) reduces node count and cost but loses burst headroom — noisy neighbor risk.
              Spread (PodTopologySpread, LeastAllocated) improves HA across AZs but wastes capacity. Production mixes:
              system pods spread, batch workloads packed.
            </p>
          </section>
          <section>
            <h3>Admission webhook failurePolicy: Fail vs Ignore</h3>
            <p>
              Fail enforces policy strictly — webhook outage halts deploys (availability hit). Ignore keeps cluster
              operating during outages (security gap). Best practice: Fail for security-critical validating hooks; Ignore
              for cosmetic mutating hooks; always run webhooks HA with low timeouts.
            </p>
          </section>
          <section>
            <h3>etcd Strong Consistency vs Controller Eventual Consistency</h3>
            <p>
              etcd guarantees linearizable writes, but controllers see changes via watch with seconds of skew. Designing
              apps that assume instant global consistency fails. Use resourceVersion checks, optimistic concurrency, and
              level-triggered loops — not one-shot event handlers (#30 saga patterns for cross-cluster coordination).
            </p>
          </section>
          <section>
            <h3>Shared etcd vs etcd per Cluster (fleet)</h3>
            <p>
              Never share one etcd across customer clusters — blast radius is catastrophic. Per-cluster etcd (5 nodes)
              is the managed K8s model. Cost: 1000 clusters × 5 etcd VMs — mitigate with right-sizing small clusters to
              fewer etcd members (3 for &lt; 100 nodes) where SLA allows.
            </p>
          </section>
          <section>
            <h3>Host-Project Network (VPC-native) vs Overlay CNI</h3>
            <p>
              AWS VPC CNI / GCP alias IPs: pods get routable IPs — better performance, limited IP consumption. Overlay
              (VXLAN): unlimited pods per node, extra encapsulation latency. Control plane agnostic; CNI choice affects
              node IP planning and NetworkPolicy implementation.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
