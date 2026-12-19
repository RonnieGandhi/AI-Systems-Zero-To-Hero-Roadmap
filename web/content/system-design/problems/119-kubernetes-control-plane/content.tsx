import type { ProblemContent } from "@/content/content-types";
import Link from "@/components/link";
import { ContentTable, CodeBlock, CapacityTable, FlowList } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, reconciliationAscii, schedulerPipelineAscii } from "./ascii";

const capacityRows = [
  { metric: "Managed clusters (fleet)", calculation: "Given: GKE style multi cluster", value: "1,000" },
  { metric: "Nodes per large cluster", calculation: "Given: design worst case single cluster", value: "10K" },
  { metric: "Pods per large cluster", calculation: "Given", value: "500K" },
  { metric: "API objects in etcd (large cluster)", calculation: "~500K Pods + 10K Nodes = 510K core objects, plus Services/ReplicaSets/Deployments and other overhead", value: "~1.1M objects" },
  { metric: "etcd size limit (practical)", calculation: "Default 2 GB. 8 GB is a suggested maximum for normal environments", value: "2-8 GB" },
  { metric: "etcd read throughput", calculation: "Illustrative planning range, depending on hardware and read mode", value: "~10K-40K reads/sec" },
  { metric: "etcd write throughput", calculation: "Illustrative planning assumption", value: "~8K sustained writes/sec" },
  { metric: "API server LIST rate (unpaginated risk)", calculation: "Controllers + kubectl. Platform policy requires pagination", value: "10K+ LIST calls/min at scale" },
  { metric: "Watch subscribers (large cluster)", calculation: "Scenario estimate: kubelet + controllers + operators per cluster", value: "~15K logical watch streams" },
  { metric: "Scheduling throughput", calculation: "Burst deploy: 50K pods in 5 min", value: "~170 binds/sec peak" },
  { metric: "Control plane request mix (large cluster)", calculation: "Scenario traffic mix. 80% watch, 15% get, 5% write", value: "~50K aggregate read/watch demand" },
  { metric: "Per-node kubelet sync", calculation: "500K pods ÷ 10K nodes", value: "~50 pods/node avg" },
];

const ftRows = [
  {
    concern: "etcd quorum loss during AZ failure",
    solution:
      "Run 5 member etcd across 3 AZs (2+2+1). Raft requires majority (3/5). Take automated snapshots every 15 min to object storage and target RPO < 15 min when snapshot upload completes within that interval. Use a restore runbook and verify recovered cluster state. Leader election ensures only one leader serves writes while followers catch up via the Raft log",
  },
  {
    concern: "API server overload from unpaginated LIST",
    solution:
      "Enforce list pagination (limit=500 default, continue token). APF (API Priority and Fairness) queues requests by flow schema. The API server watch cache reduces etcd reads for cache eligible LIST and WATCH requests. Alert on unpaginated LIST requests or responses returning > 10K objects",
  },
  {
    concern: "Watch fan out storm after control plane restart",
    solution:
      "Request watch bookmarks and use the returned resourceVersion to reduce relist work on reconnect. A 5 min target is illustrative because bookmark delivery is not guaranteed at a fixed interval. Stagger controller resync with jitter when resync is configured. Limit concurrent watches per client identity. Horizontal API server replicas behind an L4 load balancer",
  },
  {
    concern: "Scheduler hotspot where all pods land on few nodes",
    solution:
      "Enable PodTopologySpread + NodeResourcesFit. Balance MostAllocated (bin pack) vs LeastAllocated (spread) through scoring weights. Use Pod anti affinity for critical services. Monitor node utilization variance and alert if σ > 20%",
  },
  {
    concern: "Admission webhook timeout blocks all creates",
    solution:
      "Use a 5s scenario timeout target. Kubernetes allows an admission webhook timeout from 1 to 30 seconds. Set failurePolicy=Ignore for non critical mutating hooks where policy risk is acceptable. Run webhooks HA with 3 replicas. Use asynchronous validation for expensive checks such as an OPA sidecar cache. If an external circuit breaker disables the webhook after a 50% failure rate, treat that as a platform runbook decision rather than native admission behavior",
  },
  {
    concern: "Tenant A Pod schedules on a tenant B Node",
    solution:
      "Namespace isolation + ResourceQuota + LimitRange. Use Node taints and tolerations for tenant pools, with admission policy restricting arbitrary tolerations. Create default deny NetworkPolicies and add explicit allows for required traffic. Use RBAC to grant tenant service accounts access only to intended namespaces. Optional: virtual clusters (vcluster) or dedicated node pools",
  },
  {
    concern: "Controller reconciliation storm after etcd restore",
    solution:
      "Level triggered controllers re queue with rate limiting through the workqueue. Use exponential backoff on errors. Disable automatic synchronization during restore, then stage controllers according to the restore runbook, starting with foundational controllers before dependent controllers. Verify that watches can relist and controllers converge after restore",
  },
];

export const content: ProblemContent = {
  slug: "119-kubernetes-control-plane",
  quickCard: {
    kind: "hld",
    archetype: "State lives in etcd behind the API server while controllers, scheduler and kubelets reconcile by watching. The watch cache and list pagination decide whether it scales.",
    decisions: [
      { choice: "5-member etcd Raft quorum across 3 AZs", why: "Majority is 3 of 5, so losing one AZ in a 2+2+1 layout keeps quorum and linearizable writes." },
      { choice: "Only the API server talks to etcd", why: "It owns admission, resourceVersion concurrency and the watch cache, and fans out to 15K watch streams so etcd never does." },
      { choice: "Mandatory list pagination with limit and a continue token", why: "An unpaginated pod GET at 500K pods can OOM the API server. A 410 Gone means relist." },
      { choice: "Level-triggered controllers on informers and workqueues", why: "Each sync compares desired with actual state, so a missed watch event loses nothing." },
      { choice: "Filter, score, bind scheduler", why: "Weights trade bin packing (MostAllocated) against spread, and a bind conflict requeues the pod." },
    ],
    numbers: [
      { label: "pods per large cluster", value: "500K" },
      { label: "nodes per large cluster", value: "10K" },
      { label: "etcd default quota to practical max", value: "2-8 GB" },
      { label: "control plane availability SLO", value: "99.95%" },
    ],
    failures: [
      { what: "etcd database passes 2 GB and writes slow down", fix: "Confirm quorum, defragment followers then the leader. Find CRD churn or event floods and audit full LIST callers before raising quota." },
      { what: "Watch storm after an API server rolling restart", fix: "APF throttles list and watch flows, the watch cache is warmed before the server is marked ready, and clients use bookmarks to skip relists." },
      { what: "Mutating webhook outage blocks every pod create", fix: "Run 3 webhook replicas with 2 to 5 second timeouts, set failurePolicy Ignore on non critical mutating hooks, and move slow checks to async." },
    ],
    followUps: [
      "What breaks first at 10x pod count, and what do you change?",
      "How do you isolate tenants on a shared cluster beyond namespaces?",
      "A watch resourceVersion expires with 410 Gone. How does a controller recover?",
    ],
  },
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
        "The API server and etcd store cluster state. The scheduler binds Pods to Nodes. Controllers reconcile desired and actual state. The kubelet runs containers.",
      arch50:
        "Add admission webhooks, RBAC, watch cache, and list pagination. Explain the scheduler filter and score pipeline, then walk through the Deployment to ReplicaSet to Pod chain.",
      arch75:
        "Staff: GKE style 1000 cluster fleet, 10K Nodes and 500K Pods per mega cluster. Cover etcd limits, watch fan out, APF, multi tenant quotas, and NetworkPolicy.",
    },
    preamble: {
      prompt:
        "Design the Kubernetes control plane for a managed Kubernetes service (GKE/EKS/AKS style) operating 1,000 customer clusters, with individual clusters scaling to 10,000 nodes and 500,000 pods. Cover API server, etcd, scheduler, controller manager, kubelet, CNI networking, admission webhooks, RBAC, and multi tenant isolation. Address etcd performance limits, watch fan out, and list pagination at scale.",
      clarifyingQuestions: [
        {
          question: "Single mega cluster or fleet of clusters? Which scope?",
          why: "GKE style managed Kubernetes runs one control plane per cluster, with 1000 clusters plus a fleet layer. A single 500K Pod cluster stresses etcd and the API server differently from 1000 smaller clusters.",
        },
        {
          question: "What is the consistency model for cluster state?",
          why: "etcd provides linearizable reads and writes via Raft. Kubernetes API object writes are persisted through the API server into etcd. Controllers and kubelets are eventually consistent watchers, allowing interviewers to probe whether you understand level triggered reconciliation.",
        },
        {
          question: "Who are the tenants: namespaces in one cluster or separate clusters?",
          why: "SaaS platforms often use namespaces and quotas on shared clusters, whereas regulated enterprises get dedicated clusters. The isolation mechanisms therefore differ between namespace controls and full cluster boundaries.",
        },
        {
          question: "Build vs operate: design upstream Kubernetes or the managed service layer?",
          why: "Staff interviews at cloud providers often expect both the core components, such as the scheduler and controllers, and the fleet layer for provisioning, upgrades, and multi cluster APIs.",
        },
        {
          question: "What breaks first at 10x scale?",
          why: "Database size and write throughput, unpaginated LIST calls, watch reconnect storms, and scheduler bind QPS. Quantify before proposing fixes.",
        },
      ],
      inScope: [
        "API server as gateway to etcd via REST, watch, and admission chain",
        "etcd Raft cluster for strongly consistent cluster state",
        "Scheduler: filtering predicates + scoring priorities + bind",
        "Controller manager reconciliation loops (Deployment, ReplicaSet, Node)",
        "Optional cloud controller manager integration for provider specific resources",
        "kubelet pod lifecycle + CNI networking overview",
        "Admission webhooks (mutating + validating) and RBAC",
        "Multi-tenant: namespaces, ResourceQuota, LimitRange, NetworkPolicy",
        "Scale: GKE style 1000 cluster fleet. Each large cluster has 10K nodes and 500K Pods",
        "etcd performance limits, watch fan out, list pagination, and APF",
      ],
      outOfScope: [
        "Implementing container runtime (containerd/CRI internals)",
        "Full service mesh data plane (Service Discovery covers discovery while service mesh is separate)",
        "Building CNI plugin from scratch (Calico/Cilium implementation)",
        "Application CI/CD pipeline design (covered in CI/CD Platform)",
        "Ingress controller and API gateway implementation (covered in API Gateway)",
      ],
      assumptions: [
        "GKE style: 1000 managed clusters. Design deep dive focuses on a single large cluster with 10K Nodes and 500K Pods",
        "etcd v3 with 5 member Raft quorum across 3 availability zones",
        "Control plane HA: 3+ API server replicas behind an L4 load balancer",
        "99.95% control plane availability SLO. Data plane node failures are routine",
        "Kubernetes 1.28+ with API Priority and Fairness (APF) enabled",
        "Large cluster figures are a stress design scenario. Validate provider and release specific scale limits before treating them as production capacity targets",
      ],
    },
    probes: [
      {
        question: "Why etcd for cluster state? What are its limits?",
        answer:
          "etcd stores API objects as key value pairs under Raft based consensus. The scenario assumes a default 2 GB database quota, with 8 GB as a suggested maximum for normal environments, plus a practical planning assumption of ~8K writes/sec. Latency grows with database size, storage performance, and defragmentation work. At 500K Pods (~1.1M objects with overhead), object count alone does not prove that storage is manageable because object size, event retention, and revision history also matter. Watch and LIST traffic can dominate API server and etcd load. Mitigations include compaction, automated defragmentation, event count monitoring, pagination, and the API server watch cache. Never bypass the API server to write to etcd directly.",
        level: "senior",
      },
      {
        question: "Explain the scheduler filter → score → bind pipeline.",
        answer:
          "The Kubernetes scheduler executes a multi-phase pipeline to assign pending pods to worker nodes. When an unscheduled pod enters the scheduling queue, it is drawn from the active priority queue. The scheduler first runs the filtering phase, evaluating predicates such as NodeResourcesFit, NodeAffinity, TaintToleration, and InterPodAffinity concurrently across nodes to eliminate any node lacking sufficient CPU, memory, or matching placement criteria. If no nodes qualify, the pod is relegated to the unschedulable queue. For all feasible candidate nodes, the scoring phase executes priority plugins such as ImageLocality, NodeResourcesBalancedAllocation, and PodTopologySpread, computing a weighted aggregate score between 0 and 100 to balance bin-packing efficiency against high-availability distribution across failure domains. The highest-scoring node is selected, and an optimistic reservation updates the scheduler in-memory cache. Finally, the bind phase issues a binding subresource request to the API server setting spec.nodeName. If optimistic concurrency detects a conflict, the bind aborts and the pod returns to the backoff queue for retry.",
        level: "senior",
      },
      {
        question: "How does a Deployment controller reconcile desired state?",
        answer:
          "The Deployment controller operates as a level-triggered control loop driven by informer events and a rate-limited workqueue. Rather than reacting to single change events, it inspects current cluster state against desired specification on every synchronization cycle. To execute a rolling update, the controller computes the pod template hash and creates or identifies the target ReplicaSet. It then orchestrates step-wise scaling between old and new ReplicaSets while strictly honoring maxSurge and maxUnavailable constraints. The Deployment controller does not create pods directly. Instead, it adjusts the replica counts on the respective ReplicaSets, allowing individual ReplicaSet controllers to issue pod creation and deletion calls to the API server. As kubelets start the new pods and readiness probes pass, EndpointSlice updates register active traffic endpoints. The Deployment controller observes pod readiness conditions, scales down older ReplicaSets incrementally, and retains superseded ReplicaSets according to revisionHistoryLimit to enable instantaneous rollbacks.",
        level: "senior",
      },
      {
        question: "How do you handle watch fan out at 15K subscribers?",
        answer:
          "At a scale of 15,000 watch streams across 10,000 kubelets and thousands of controllers, etcd must never fan out directly to subscribers. Instead, etcd streams updates exclusively to API server replicas over an internal gRPC connection. Each API server maintains an in-memory watch cache that acts as a fan-out hub, indexing recent revisions by resource type and namespace. When clients initiate a watch or execute a list with resourceVersion within the cache window, the API server serves the request directly from memory without reading etcd. To mitigate reconnect storms when control plane replicas restart, clients request watch bookmarks using allowWatchBookmarks=true, which periodically yields progress markers that keep client resource versions fresh and eliminate expensive full relist calls upon reconnecting. Furthermore, API Priority and Fairness categorizes watch traffic into dedicated priority levels and fair queues, preventing controller synchronization floods from exhausting connections or starving critical kubelet node heartbeats.",
        level: "staff",
      },
      {
        question: "What is level triggered vs edge triggered reconciliation?",
        answer:
          "Edge triggered designs react only to change events and can miss transitions if a watcher disconnects. Level triggered controllers compare desired vs actual state on every synchronization pass. Watch events trigger re queuing, and a periodic resync can catch drift when the controller configures one. The previously cited 5 min interval is a scenario setting, not a universal Kubernetes default. The kubelet follows the same reconciliation principle by comparing desired Pod state from the API server with running containers. A common staff level pitfall is assuming that one watch event guarantees convergence. Controllers must handle watch expiry or HTTP 410 Gone by relisting and then resuming the watch from an appropriate resourceVersion.",
        level: "senior",
      },
      {
        question: "Design multi tenant isolation on a shared cluster.",
        answer:
          "Multi-tenant isolation on a shared Kubernetes cluster requires a defense-in-depth architecture across compute, network, access control, and hardware layers. Namespaces establish basic logical boundaries and naming uniqueness, but must be paired with ResourceQuota to cap total CPU, memory, and pod counts, alongside LimitRange to enforce mandatory request and limit defaults on every container. Role-Based Access Control confines tenant service accounts and human operators strictly to their designated namespaces. Network isolation is enforced through default-deny NetworkPolicies that block cross-namespace east-west traffic unless explicit ingress and egress allow rules exist. Pod Security Admission enforces the restricted profile, barring privileged containers, root execution, and host namespace sharing. Finally, physical node isolation is achieved using dedicated node pools configured with taints such as tenant=acme:NoSchedule, while mutating admission policies prevent tenants from injecting unauthorized tolerations to schedule workloads onto foreign tenant hardware.",
        level: "staff",
      },
      {
        question: "Walk through admission webhooks and failure modes.",
        answer:
          "Admission control executes immediately after authentication and authorization, serving as the gatekeeper before any object is persisted to etcd. The pipeline first runs mutating admission webhooks in sequence, allowing external controllers to inject defaults, labels, or service mesh sidecars into the resource specification. After schema validation confirms OpenAPI compliance, validating admission webhooks execute in parallel to enforce organizational governance, such as verifying image signatures, validating resource limits, and enforcing Pod Security Standards, where any single rejection aborts the entire request. If a webhook times out or crashes, its behavior is governed by the failurePolicy setting. A Fail policy upholds strict security but causes cluster-wide deployment outages when the webhook endpoint is unreachable, whereas an Ignore policy prioritizes availability at the risk of admitting non-compliant workloads. To prevent circular deadlocks where a webhook pod cannot start because the webhook itself is offline, webhooks must configure namespaceSelector exemptions for system namespaces, run with multiple replicas, and enforce strict two-to-five second timeouts.",
        level: "senior",
      },
      {
        question: "How does kubelet + CNI get a pod on the network?",
        answer:
          "After the scheduler binds a Pod to a NodeName, the kubelet observes that assignment and reconciles the Pod locally. The sync loop executes four phases: (1) the container runtime pulls the image via containerd. (2) The runtime invokes the CNI plugin for the Pod network namespace so the plugin allocates an IP and configures routes (Calico BGP or Cilium eBPF). (3) kube-proxy, or an alternative service proxy, programs Service VIP routing rules. (4) EndpointSlice reflects Pod readiness and serving state, and CoreDNS provides service discovery. Failure modes include CNI timeouts leaving Pods in ContainerCreating, which the kubelet retries with exponential backoff.",
        level: "senior",
      },
      {
        question: "What is the first thing that breaks at 10x pod count?",
        answer:
          "In this 10x scenario, unpaginated LIST calls from controllers or operators become a primary risk. A single LIST of Pods across 5M objects can cause an out of memory condition on the API server and spike etcd latency. Mitigations include mandatory pagination, informer caches with selective watches or field selectors where appropriate, and avoiding reflection over unindexed objects. The second bottleneck is etcd database size and defragmentation duration. The third bottleneck in this scenario is scheduler queue depth. Mitigations include increasing parallel scheduling work and, where the platform architecture permits it, partitioning workloads across independent scheduling domains rather than assuming that one scheduler instance can absorb unlimited queue growth.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Single control plane",
        description:
          "Single API server, single node etcd (dev). kube-scheduler, kube-controller manager bundled. kubectl apply works. No HA, no admission webhooks.",
        components: ["API Server", "etcd", "Scheduler", "Controller Manager", "Cloud Controller Manager (optional)", "kubelet"],
        trigger: "Production HA, multi tenant workloads, 100+ nodes",
      },
      {
        phase: "Phase 2: HA control plane and policy",
        description:
          "3 API servers behind LB, 5-node etcd Raft. RBAC enabled. Mutating/validating admission webhooks. ResourceQuota per namespace. APF for request queuing. Watch cache enabled.",
        components: [
          "HA API Server + LB",
          "5 member etcd",
          "Admission webhooks",
          "RBAC",
          "API Priority and Fairness",
        ],
        trigger: "500K pods, 1000 managed clusters, fleet APIs",
      },
      {
        phase: "Phase 3: Managed fleet (GKE style)",
        description:
          "Cluster API / provisioning controller for 1000 clusters. Fleet Hub for multi cluster RBAC and policy sync. Automated control plane upgrades with surge and unavailable budgets. Per-cluster etcd monitoring, automated backup/restore. Regional control planes for latency.",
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
          rationale: "A 1000 cluster fleet cannot tolerate manual per cluster surgery",
        },
      ],
      incidents: [
        {
          scenario: "etcd database size exceeds 2 GB with slowing writes",
          detection: "Alert on etcd_mvcc_db_total_size_in_bytes, defrag duration > 30s, or a spike in API POST latency",
          mitigation:
            "After confirming quorum health, compact and defragment followers first, then follow the provider runbook for the leader. Increase quota only after root cause analysis such as CRD churn or excessive events. Audit operators doing full LIST",
        },
        {
          scenario: "Mutating webhook outage blocks all pod creates",
          detection: "Admission webhook rejection or timeout metrics increase while a deployment rollout is stuck",
          mitigation:
            "Use a break glass policy change only when required, scale webhook replicas, fix webhook latency, and move non critical checks to asynchronous policy evaluation after the incident",
        },
        {
          scenario: "Watch storm after API server rolling restart",
          detection: "apiserver_current_inflight_requests spikes while etcd read QPS reaches 10x baseline",
          mitigation:
            "Use APF to throttle list and watch flows. Warm the watch cache before marking a server ready and increase API server replicas temporarily",
        },
        {
          scenario: "Scheduler crash loop leaving pods stuck Pending",
          detection: "Alert when pending_pods_count rises or scheduler binding failures appear in logs",
          mitigation:
            "Check the leader election Lease. Verify scheduler RBAC for Pod binding, drain the scheduling queue if needed, and fall back to the second scheduler instance in the HA pair",
        },
      ],
      costDrivers: [
        "Managed control plane nodes for API server and etcd CPU and memory",
        "etcd storage IOPS (NVMe required at scale)",
        "Cross AZ etcd replication traffic",
        "Fleet management layer compute for 1000 clusters, monitoring, and upgrade agents",
        "Audit log storage for API audit, SIEM export, and distributed tracing export",
      ],
      multiRegion:
        "Per region fleet: clusters are pinned to a region for data residency. etcd members remain in region without cross region Raft. The Fleet Hub aggregates read only metadata across regions. Disaster recovery restores an etcd snapshot into a separately provisioned quorum in the target region, validates the recovered cluster state, then flips the API endpoint through DNS or load balancer configuration while the CI/CD platform retargets the new cluster endpoint. The restore workflow is tested against the stated RPO rather than assuming snapshot restore alone guarantees it.",
    },
  },
  title: "Design the Kubernetes Control Plane",
  order: 119,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer whether you are designing one mega cluster or a GKE style fleet of 1,000 clusters. Clarify admission webhooks, multi tenant namespace isolation, and whether the deep dive is API server and etcd or kubelet networking.</p>
          <ul>
            <li>
              <strong>Declarative workload management</strong>: Users submit desired state through Deployments, StatefulSets, and
              DaemonSets. Controllers then converge actual state toward that desired state
            </li>
            <li>
              <strong>API server</strong>: RESTful API for cluster objects, with authentication, authorization, admission,
              validation, and persistence to etcd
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
              <strong>Cloud integration</strong>: Optional cloud controller manager reconciles provider resources such as Node metadata,
              load balancers, routes, and persistent cloud identities
            </li>
            <li>
              <strong>Node agent (kubelet)</strong>: Pull images, run containers via CRI, mount volumes, execute probes,
              and report status
            </li>
            <li>
              <strong>Networking</strong>: The container runtime invokes CNI to assign Pod IPs, kube-proxy or an eBPF based service proxy routes Service traffic, and CoreDNS provides cluster DNS (<Link prefetch={false} href="/system-design/problems/88-service-discovery" className="content-internal-link">Service Discovery</Link>)
            </li>
            <li>
              <strong>Admission control</strong>: Mutating and validating webhooks enforce policies before persistence
            </li>
            <li>
              <strong>RBAC</strong>: Role based access scoped to the cluster or namespace
            </li>
            <li>
              <strong>Multi tenancy</strong>: Namespaces, ResourceQuota, LimitRange, and NetworkPolicy for isolation
            </li>
            <li>
              <strong>Fleet management</strong>: Provision, upgrade, and monitor 1,000 managed clusters using a GKE style control model
            </li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will stress test etcd limits and unpaginated LIST operations. A single <code>GET /api/v1/pods</code> without <code>limit</code> can OOM the API server at 500K pods, while Raft quorum across AZs and API Priority and Fairness (APF) serve as staff-level follow-ups.</p>
          <ul>
            <li>
              <strong>Consistency</strong>: Cluster state is strongly consistent through etcd Raft, and all writes go through the API server
            </li>
            <li>
              <strong>Scale</strong>: 10K Nodes and 500K Pods per large cluster, with 1,000 clusters in the fleet
            </li>
            <li>
              <strong>Availability</strong>: 99.95% control plane availability, with the scenario tolerating one AZ failure while quorum remains available
            </li>
            <li>
              <strong>Performance</strong>: Support ~50K aggregate API read and watch demand through the watch cache and ~170 Pod binds/sec burst
            </li>
            <li>
              <strong>Security</strong>: Use TLS and authenticated control plane communication, encryption at rest for Secrets, RBAC least privilege, and Pod Security Standards
            </li>
            <li>
              <strong>Observability</strong>: Control plane metrics, audit logs, and distributed tracing (<Link prefetch={false} href="/system-design/core-concepts/29-observability-and-distributed-tracing" className="content-internal-link">Observability and Distributed Tracing</Link>) for API requests
            </li>
            <li>
              <strong>Upgrade safety</strong>: Perform rolling control plane upgrades without a fleet wide outage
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
          <p>etcd represents the write bottleneck while watch fan out and large LIST responses represent the read and memory bottlenecks. Watch streams are long lived, so request QPS alone is not enough to size the API server. Size API server replicas, watch cache capacity, and concurrent request limits together. Never allow unpaginated LIST operations at 500K pods.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            etcd is the bottleneck for write heavy storms, while the API server watch cache plus large LIST responses are major read and memory bottlenecks for
            watch fan out. At 500K pods, never allow unpaginated LIST operations because a single{" "}
            <code>GET /api/v1/pods</code> can transfer gigabytes and destabilize the cluster. For this scenario, use 8 to 16 vCPU and 32 GB RAM as a starting point for each API server (3+ replicas), then benchmark and autosize from actual request and watch load. For etcd, use 8 vCPU, 32 GB RAM, and dedicated NVMe as an illustrative starting point, then size from fsync latency and workload measurements. The scheduler operates with a single active leader and can use parallel scheduling work to improve burst throughput.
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
            Walk control plane vs data plane first. Kubernetes separates <strong>decisions</strong> in the control plane from <strong>execution</strong> on kubelets and containers. Cluster state is stored in <strong>etcd</strong>, and the <strong>API server</strong> is the component through which cluster API writes are made.
          </p>
          <p>
            Schedulers and controllers watch the API server and issue writes back through it using level triggered reconciliation rather than one shot event handlers. kubelets on each node pull desired pod state and run containers via CRI, while CNI assigns pod IPs and kube-proxy routes Service traffic.
          </p>
          <p>
            For a managed service (GKE style), a <strong>fleet layer</strong> provisions and operates 1,000 such control planes, avoiding the anti-pattern of a single shared etcd for the entire fleet. The architectural layout places the API server and etcd in the center, the scheduler and controllers on the left, and kubelets on the right.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Draw the API server connected to etcd first and state that Kubernetes control plane components persist cluster API state through the API server rather than writing to etcd directly. If asked what breaks at 10x scale, identify unpaginated LIST calls before scheduler throughput, because large object responses and controller concurrency can exhaust API server memory long before bind QPS saturates.</p>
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
          <section>
            <h3>1. API Server + etcd ⭐</h3>
            <p>The API server, etcd, and scheduler pipeline form the interview core, while kubelet and CNI provide supporting operational depth unless the discussion focuses specifically on container networking.</p>
            <p>Watch cache can serve cache eligible LIST and WATCH requests without reading etcd on the hot path, while APF prevents controller storms from starving kubelets.</p>
            <ul>
              <li>
                <strong>API server</strong>: Validates requests against the OpenAPI schema, runs the admission chain, encodes objects to JSON or Protobuf, and reads or writes etcd. Optimistic concurrency for applicable updates uses <code>resourceVersion</code>
              </li>
              <li>
                <strong>etcd</strong>: 5 member Raft cluster storing keys like <code>/registry/pods/default/my-pod</code>.
                Provides linearizable writes while watch streams propagate changes to the API server cache. Sensitive objects such as Secrets can be encrypted before persistence
              </li>
              <li>
                <strong>Watch cache</strong>: In memory index per resource type that can serve cache eligible LIST and WATCH requests without hitting
                etcd on hot paths
              </li>
              <li>
                <strong>List pagination</strong>: <code>limit</code> and <code>continue</code> token parameters are mandatory at scale by platform policy.
                <code>resourceVersion=0</code> requests the &quot;Any&quot; consistency semantic for GET or LIST and can be served from the watch cache. A GET with no resourceVersion requests the most recent state, while LIST consistency depends on the <code>resourceVersion</code> and <code>resourceVersionMatch</code> combination. Clients must handle an expired continue token or stale watch <code>resourceVersion</code> by handling HTTP 410 Gone. For a stale watch, relist and then resume from the returned resourceVersion. For an expired paginated LIST token, follow the API server&apos;s 410 response semantics or restart the LIST when appropriate.
              </li>
              <li>
                <strong>APF</strong>: Classifies requests into configured priority levels and flow schemas, with fair queuing preventing
                controller or batch traffic from starving latency sensitive requests
              </li>
            </ul>
          </section>

          <section>
            <h3>2. Scheduler (filter + score + bind)</h3>
            <p>Filter infeasible nodes, score the remainder, and bind with optimistic concurrency, recognizing that bin packing vs spread is an intentional tuning trade off.</p>
            <ul>
              <li>
                <strong>Scheduling queue</strong>: ActiveQ for unscheduled pods, BackoffQ for failed attempts, and UnschedulableQ for pods that cannot currently be scheduled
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
                <strong>Bin packing vs utilization spreading</strong>: MostAllocated packs workloads tightly for cost savings, whereas LeastAllocated favors lower node utilization. High availability across failure domains comes from topology spread constraints and related placement rules, with scheduler plugin weights tuned per workload
              </li>
              <li>
                <strong>Bind</strong>: Calls the Pod binding subresource to bind the Pod to the selected Node, with conflict handling when concurrent updates race with the decision
              </li>
            </ul>
          </section>

          <section>
            <h3>3. Controller Manager (reconciliation loops)</h3>
            <p>Deployment to ReplicaSet to Pod is the canonical reconciliation chain, driven by informers, workqueues, and rate limited backoff across every controller.</p>
            <ul>
              <li>
                <strong>Deployment controller</strong>: Manages ReplicaSets, rolling updates (configured via maxSurge and
                maxUnavailable), and revision history
              </li>
              <li>
                <strong>ReplicaSet controller</strong>: Maintains running pod counts matching the replicas specification
              </li>
              <li>
                <strong>Node controller</strong>: Monitors node heartbeats and conditions. After the node monitor grace period it can mark an unreachable Node unhealthy and add taints. Taint based eviction and related controller behavior then determine when Pods are evicted according to tolerations, eviction settings, and rate controls
              </li>
              <li>
                <strong>EndpointSlice controller</strong>: Maintains EndpointSlices from Service selectors and Pod state, including ready, serving, and terminating conditions
              </li>
              <li>
                <strong>Reconciliation pattern</strong>: Informers maintain watch streams and local caches, queuing events into workqueues with rate limited backoff for level triggered reconciliation
              </li>
            </ul>
          </section>

          <section>
            <h3>4. kubelet + CNI Networking</h3>
            <p>The kubelet synchronizes desired and running state. During Pod sandbox creation, the container runtime invokes CNI ADD, and EndpointSlice conditions reflect Pod readiness, serving, and termination state.</p>
            <ul>
              <li>
                <strong>Pod sync loop</strong>: Compares desired pods from the API server against running containers via CRI,
                creating, deleting, or updating state accordingly
              </li>
              <li>
                <strong>CRI</strong>: containerd pulls images and instantiates container runtimes within pod cgroups
              </li>
              <li>
                <strong>CNI</strong>: During Pod sandbox creation, the container runtime invokes CNI ADD so the plugin allocates an IP address and configures the network interfaces, with plugins such as Calico, Cilium, or AWS VPC CNI
              </li>
              <li>
                <strong>Service proxying</strong>: kube-proxy programs Service ClusterIP routing rules using iptables, IPVS, or nftables. eBPF based service proxying can instead be provided by an alternative such as Cilium
              </li>
              <li>
                <strong>DNS</strong>: CoreDNS uses Kubernetes Service and EndpointSlice state, plus related namespace and Pod state when configured for Pod records, to provide cluster DNS through the <Link prefetch={false} href="/system-design/problems/88-service-discovery" className="content-internal-link">Service Discovery</Link> path
              </li>
              <li>
                <strong>Probes</strong>: Evaluates liveness for container restarts, readiness for EndpointSlice membership, and startup probes for slow initializations
              </li>
            </ul>
          </section>

          <section>
            <h3>5. Admission Webhooks + RBAC</h3>
            <p>Mutating webhooks can inject defaults or sidecars, while validating webhooks and admission policies enforce security requirements. With failurePolicy set to Fail, a webhook communication error can reject matching API requests until the dependency recovers.</p>
            <FlowList items={[
              { title: "Authenticate", children: "Authenticate the client with an x509 client certificate or OIDC bearer token." },
              { title: "Authorize", children: "Use RBAC to check whether the user can create Pods in the namespace." },
              { title: "Run mutating admission", children: "Matching mutating webhooks run serially to inject a service mesh sidecar, set default resources and labels, and apply other configured mutations." },
              { title: "Validate the object", children: "Perform OpenAPI based API field and schema validation." },
              { title: "Run validating admission", children: "Matching validating webhooks are called in parallel, and any rejection rejects the request. Checks include PodSecurity namespace security standards, OPA/Gatekeeper policy such as no :latest tag and required limits, image signature verification with cosign, and other configured validating webhooks or admission policies." },
              { title: "Persist", children: <>Persist through the API server into etcd. <code>resourceVersion</code> is used for optimistic concurrency on applicable updates, not for ordinary object creation.</> },
              { title: "Return", children: "Return 201 to the client." },
            ]} />
            <ContentTable
              headers={["failurePolicy", "Behavior", "Trade-off"]}
              rows={[
                { failurePolicy: "Fail", behavior: "Reject the request on webhook error", tradeOff: "Secure, with availability risk" },
                { failurePolicy: "Ignore", behavior: "Proceed if the webhook is down", tradeOff: "Available, with a policy gap" },
              ]}
            />
            <p>Kubernetes allows a timeout from 1 to 30 seconds. This scenario tunes webhooks to 2 to 5 seconds, with asynchronous audit for slow policy checks.</p>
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
            <h3>6. Multi Tenant Isolation</h3>
            <p>Namespaces alone do not provide multi tenant isolation. ResourceQuota, LimitRange, NetworkPolicy, Pod Security Admission, and RBAC collectively define the tenant boundary.</p>
            <ContentTable
              headers={["Isolation Layer", "Control"]}
              rows={[
                { isolationLayer: "Namespace", control: "Logical boundary and name uniqueness per cluster" },
                { isolationLayer: "ResourceQuota", control: "Maximum pods, CPU, memory, and PVCs per namespace" },
                { isolationLayer: "LimitRange", control: "Default, minimum, and maximum per-container resources" },
                { isolationLayer: "NetworkPolicy", control: "L3/L4 rules with default deny ingress and egress policies, followed by explicit allows" },
                { isolationLayer: "RBAC", control: "Role and RoleBinding scoped to the namespace" },
                { isolationLayer: "PodSecurityAdmission", control: "Restricted, baseline, and privileged levels" },
                { isolationLayer: "Node pools", control: "Dedicated nodes via taints such as tenant=acme:NoSchedule. Admission policy prevents tenants from selecting another tenant pool by granting arbitrary tolerations" },
              ]}
            />
            <p>At fleet level across 1,000 clusters:</p>
            <ul>
              <li>Use one cluster per regulated tenant or shared multi tenant clusters with the controls above.</li>
              <li>Fleet RBAC maps each organization to its cluster list.</li>
              <li>Hub config sync distributes policy bundles across the fleet.</li>
            </ul>
          </section>

          <section>
            <h3>7. Watch Fan Out at Scale</h3>
            <p>etcd delivers changes to the API server, which fans them out through its watch cache and watch path rather than sending updates directly to 15K clients. Bookmarks can reduce relist work on reconnect but are sent at server discretion.</p>
            <p>Each API server replica uses an in memory watch cache indexed by resource type and namespace. It serves LIST from cache when the resourceVersion is within the window. A new watch initializes from the API server watch cache when possible, then streams subsequent changes through the API server watch path.</p>
            <ContentTable
              headers={["Subscriber Source", "Scenario Count"]}
              rows={[
                { subscriberSource: "kubelets", scenarioCount: "10K" },
                { subscriberSource: "Controllers: Deployment, RS, Node, EndpointSlice, and others", scenarioCount: "2K" },
                { subscriberSource: "Operators: Prometheus, Istio, and custom CRDs", scenarioCount: "2K" },
                { subscriberSource: "kubectl and CI/CD platform long polls", scenarioCount: "1K" },
              ]}
            />
            <p>One process can maintain multiple watch streams, so 15K is a scenario scale for logical watch streams, not a universal Kubernetes limit.</p>
            <ul>
              <li>Request <code>resourceVersion</code> bookmarks. A 5 min target is illustrative because bookmark delivery is not guaranteed at a fixed interval.</li>
              <li>APF provides separate flow treatment for watch and mutating request traffic.</li>
              <li>The scenario quota allows at most 500 inflight watches per user identity.</li>
            </ul>
            <p>etcd does not fan out to 15K clients because the API server serves as the fan out hub.</p>
          </section>

          <section>
            <h3>8. GKE Style Fleet Layer</h3>
            <p>One isolated control plane is dedicated to each customer cluster. The fleet Hub aggregates inventory and distributes policy bundles at scale.</p>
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
                <strong>Upgrades</strong>: Orchestrates surge upgrades while respecting the release-specific Kubernetes version skew policy. Control plane components normally match the kube-apiserver minor version and may be one minor version older. Kubelet and kube-proxy must not be newer than kube-apiserver and may be up to three minor versions older under the current policy. The exact supported range narrows when HA API servers themselves have version skew
              </li>
              <li>
                <strong>Observability</strong>: Aggregates control plane SLIs across the fleet using <Link prefetch={false} href="/system-design/core-concepts/29-observability-and-distributed-tracing" className="content-internal-link">Observability and Distributed Tracing</Link>, accompanied by per cluster etcd dashboards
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
          <section>
            <h3>Create Deployment</h3>
            <p>Kubernetes APIs are declarative. Clients submit desired state, and controllers converge actual state toward that specification. This section illustrates Deployment creation and paginated LIST requests using a <code>continue</code> token.</p>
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
  "metadata": {
    "resourceVersion": "2847561",
    "continue": "eyJ2IjoiMiIsImxhc3QiOi..."
  }
}

# Watch stream, starting from the LIST resourceVersion and requesting bookmarks:
GET /api/v1/namespaces/payments/pods?watch=true&resourceVersion=2847561&allowWatchBookmarks=true
-> stream of ADDED/MODIFIED/DELETED events with optional BOOKMARK progress events

# On supported releases, streaming lists can combine initial state and watch:
GET /api/v1/namespaces/payments/pods?watch=true&sendInitialEvents=true&allowWatchBookmarks=true&resourceVersion=&resourceVersionMatch=NotOlderThan
-> synthetic ADDED events, an initial BOOKMARK, then regular watch events`}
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
      caBundle: <BASE64_ENCODED_CA_BUNDLE>
    admissionReviewVersions: ["v1"]
    failurePolicy: Fail
    timeoutSeconds: 3
    sideEffects: None`}
            />
          </section>
          <section>
            <h3>ResourceQuota (multi tenant)</h3>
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
              language="yaml"
              code={`/registry/pods/{namespace}/{name}: Pod spec + status
/registry/deployments/{namespace}/{name}: Deployment
/registry/nodes/{name}: Node
/registry/rolebindings/{namespace}/{name}: RBAC bindings`}
            />
            <p>Each value is a serialized API object, typically using protobuf for storage. <code>metadata.resourceVersion</code> is the storage revision used for optimistic concurrency, and <code>metadata.uid</code> is the globally unique identifier.</p>
          </section>
          <section>
            <h3>Core Object Relationships</h3>
            <AsciiDiagram diagram={`Deployment (desired: replicas=50, template)
    └── ReplicaSet (hash abc123, replicas=50)
            └── Pod x 50 (nodeName, phase, conditions)
                    └── bound to Node (allocatable CPU/mem)
                            └── kubelet reports status

Service (selector: app=checkout)
    └── EndpointSlice (IP:port endpoints from ready pods)
            └── kube-proxy + CoreDNS (Service Discovery)`} />
          </section>
          <section>
            <h3>Lease Objects (coordination)</h3>
            <CodeBlock
              language="yaml"
              code={`apiVersion: coordination.k8s.io/v1
kind: Lease
uses:
  - kube-scheduler leader election (Replication and Leader Election)
  - kube-controller manager leader election
  - Cloud controller manager HA
  - Custom operator leader election
fields: [holder identity, renewTime, leaseDurationSeconds]`}
            />
            <p>Only the leader runs active reconciliation to avoid duplicate work.</p>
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
            <h3>Cross Links</h3>
            <ul>
              <li>
                <strong><Link prefetch={false} href="/system-design/problems/88-service-discovery" className="content-internal-link">Service Discovery</Link></strong>: Cluster DNS (CoreDNS) and EndpointSlices provide in cluster
                discovery, while kube-proxy routes Service VIPs. External discovery integrates via Ingress or an <Link prefetch={false} href="/system-design/problems/110-api-gateway-kong" className="content-internal-link">API Gateway</Link>.
              </li>
              <li>
                <strong><Link prefetch={false} href="/system-design/problems/118-cicd-platform-gitlab-github-actions" className="content-internal-link">CI/CD Platform</Link></strong>: Deploy pipelines call the API server through <code>kubectl apply</code>, Helm, or GitOps controllers. The control plane must handle burst admission during rolling deployments, using ResourceQuota and APF to isolate CI tenants.
              </li>
              <li>
                <strong><Link prefetch={false} href="/system-design/problems/110-api-gateway-kong" className="content-internal-link">API Gateway</Link></strong>: North-south traffic enters via Ingress and Gateway API, while the control plane
                manages GatewayClass and HTTPRoute CRDs, distinct from internal Service routing.
              </li>
              <li>
                <strong><Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">Replication, Failover, and Leader Election</Link></strong>: Scheduler and controller manager use Lease-based leader election so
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
              Each CRD instance adds API objects to etcd and can increase memory pressure in informer caches. At 500K pods, adding 500K custom objects can substantially increase control plane memory, but the exact impact depends on object size, watch fan out, and cache scope. Guidelines include pruning status updates, using the status subresource intentionally, setting <code>spec.versions[*].schema</code> for validation, and avoiding high churn CRDs watched by multiple controllers.
            </p>
          </section>
          <section>
            <h3>Node Lifecycle: Cordon, Drain, Upgrade</h3>
            <p>
              <code>kubectl cordon</code> marks a node unschedulable, and <code>drain</code> evicts pods respecting
              PodDisruptionBudgets. Managed node pools roll OS and kubelet upgrades by replacing nodes as managed by the <Link prefetch={false} href="/system-design/problems/118-cicd-platform-gitlab-github-actions" className="content-internal-link">CI/CD Platform</Link>, requiring the control plane
              to handle burst rescheduling through adequate scheduler queue depth and pre scaled spare capacity.
            </p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute interview progression</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip deep fleet federation internals unless the interview is for a staff or principal role.</p>
                <ul className="minute-cut-list">
                  <li>API server, etcd, controllers, scheduler, and kubelet architecture overview (5 min)</li>
                  <li>State etcd storage limits early, covering 2 GB default quota, pagination requirements, and watch cache caching (6 min)</li>
                  <li>Explain level triggered reconciliation with a step by step Deployment rollout example (5 min)</li>
                  <li>Scheduler pipeline: filter infeasible nodes, score remainder, and bind with bin packing vs spread trade offs (5 min)</li>
                  <li>Multi tenant isolation: namespace, ResourceQuota, NetworkPolicy, and RBAC governance (4 min)</li>
                </ul>
              </li>
              <li>Draw the core control plane pipeline first: API server and etcd at the center, controllers and scheduler on the left, and node kubelets on the right.</li>
              <li>State etcd limits early, emphasizing the 2 GB default quota, mandatory list pagination with continue tokens, and the essential role of the API server watch cache.</li>
              <li>Explain level triggered reconciliation using a Deployment to ReplicaSet to Pod rollout example.</li>
              <li>Walk through the scheduler pipeline from filtering infeasible nodes to scoring and binding, highlighting the operational trade offs between bin packing and high availability spread.</li>
              <li>Detail multi tenant isolation by combining namespaces, ResourceQuotas, NetworkPolicies, and RBAC rather than relying on namespaces alone.</li>
              <li>Frame GKE style architecture as a fleet of 1,000 isolated per cluster control planes, avoiding a monolithic shared etcd across the fleet.</li>
              <li>Avoid the common pitfall of treating the API server as stateless without understanding watch cache hydration and tight etcd coupling.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>Single Mega Cluster vs Multi Cluster Fleet</h3>
            <p>
              One 500K pod cluster maximizes resource utilization but concentrates blast radius, because etcd and API server
              limits cap scale. A GKE style fleet of 1,000 clusters isolates tenants and failure domains, though operational management
              scales with cluster count. Regulated tenants receive dedicated clusters, whereas cost-sensitive tenants share multi tenant clusters
              governed by namespace isolation.
            </p>
          </section>
          <section>
            <h3>Bin Packing vs Spread Scheduling</h3>
            <p>
              Bin packing (MostAllocated) reduces node count and cloud infrastructure costs but sacrifices burst headroom and increases noisy-neighbor risk.
              In contrast, PodTopologySpread improves placement across failure domains, while LeastAllocated favors lower node utilization. Together with other placement constraints, these choices can improve resilience while consuming more capacity.
              Production platforms typically adopt a hybrid approach where critical system daemons spread across failure domains and batch compute workloads bin pack tightly.
            </p>
          </section>
          <section>
            <h3>Admission webhook failurePolicy: Fail vs Ignore</h3>
            <p>
              The Fail policy enforces security and governance strictly, meaning a webhook outage can halt requests handled by that webhook and create an availability incident.
              Conversely, the Ignore policy keeps the cluster operating during webhook outages but risks admitting non compliant resources.
              The recommended practice sets Fail for security critical validating webhooks and Ignore for non essential mutating defaults, while deploying webhooks in high availability multi replica topologies with strict 2 to 5 second timeout targets.
            </p>
          </section>
          <section>
            <h3>etcd Strong Consistency vs Controller Eventual Consistency</h3>
            <p>
              etcd guarantees linearizable writes, but asynchronous controllers observe state changes via watch streams with minor latency skew.
              Designing control systems that assume instant global consistency leads to race conditions. Robust controllers rely on resourceVersion checks, optimistic concurrency, and
              level triggered reconciliation loops rather than one shot edge triggered event handlers, incorporating <Link prefetch={false} href="/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox" className="content-internal-link">Saga and Outbox Patterns</Link> when coordinating operations across clusters.
            </p>
          </section>
          <section>
            <h3>Shared etcd vs etcd per Cluster (Fleet)</h3>
            <p>
              In this managed service design, keep etcd scoped to each customer cluster rather than sharing one etcd quorum across the fleet, because quorum degradation or a storage incident would otherwise expand the blast radius across tenants.
              Dedicated per cluster etcd instances are the standard topology for isolated Kubernetes control planes. While running five etcd nodes per cluster across 1,000 clusters incurs substantial infrastructure overhead,
              operators can right size smaller clusters to three member quorums when their failure domains and availability requirements permit it. The node count threshold is a scenario planning choice, not a Kubernetes requirement.
            </p>
          </section>
          <section>
            <h3>Host Project Network (VPC native) vs Overlay CNI</h3>
            <p>
              VPC native networking such as AWS VPC CNI or GCP alias IPs assigns pods directly routable VPC IP addresses, which can improve packet performance at the expense of IP address consumption within subnet pools.
              Conversely, overlay networks such as VXLAN or Geneve decouple pod addressing from VPC subnet capacity but introduce packet encapsulation overhead and possible latency.
              While the Kubernetes control plane remains agnostic to this distinction, the CNI selection heavily influences subnet capacity planning and NetworkPolicy enforcement efficiency.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
