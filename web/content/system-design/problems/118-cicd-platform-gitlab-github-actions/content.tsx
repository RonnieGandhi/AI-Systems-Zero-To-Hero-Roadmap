import Link from "@/components/link";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList, Formula } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, pipelineDagAscii, runnerLifecycleAscii } from "./ascii";

const capacityRows = [
  { metric: "Pipelines triggered / day", calculation: "Given", value: "5M" },
  { metric: "Avg jobs per pipeline", calculation: "Stages + matrix (~5 jobs typical)", value: "~5" },
  { metric: "Total job executions / day", calculation: "5M x 5", value: "~25M" },
  { metric: "Avg job duration", calculation: "Given", value: "30 min" },
  { metric: "Peak concurrent jobs", calculation: "Planning capacity target", value: "500K" },
  { metric: "Implied average concurrency if 25M jobs/day each run for 30 min", calculation: "(25M ÷ 86400) x 1800s", value: "~521K (consistency check)" },
  { metric: "Peak job completion rate (Little's Law)", calculation: "500K ÷ 1800s", value: "~278 jobs/sec" },
  { metric: "Avg job dispatch rate", calculation: "25M ÷ 86400", value: "~289 jobs/sec" },
  { metric: "Peak dispatch rate (3x avg)", calculation: "289 x 3", value: "~870 jobs/sec" },
  { metric: "Runner fleet at peak", calculation: "1 ephemeral runner per concurrent job", value: "~500K VMs/containers" },
  { metric: "Warm pool (pre provisioned)", calculation: "~10% of peak for latency", value: "~50K idle runners" },
  { metric: "Log volume / day", calculation: "25M jobs x 5 MB avg logs", value: "~125 TB/day" },
  { metric: "Artifact storage (7-day retention)", calculation: "20% jobs x 100 MB x 25M x 7 days", value: "~3.5 PB logical footprint before compression" },
  { metric: "Docker layer cache", calculation: "100K tenants x 500 GB hot per large tenant", value: "~50 PB upper bound" },
  { metric: "Pipeline metadata (PostgreSQL)", calculation: "25M jobs x 2 KB rows + DAG edges", value: "~50 GB/day logical row volume (partitioned, with indexes/WAL adding write amplification)" },
  { metric: "Kafka dispatch payload throughput", calculation: "870 dispatch/sec x 4 KB payload", value: "~3.5 MB/sec peak ingress" },
];

const ftRows = [
  {
    concern: "Runner crash during job",
    solution:
      "Lease based execution follows distributed job scheduler patterns: heartbeats every 60s extend the Redis lease. On expiration, the scheduler creates a new job attempt only after verifying that the prior lease has expired. Each attempt carries a unique lease token, and status transitions are accepted only for the current attempt. Idempotent deployment steps use deduplication keys. Systems cap retries at 3 attempts with exponential backoff, and logs flush incrementally to S3 so partial execution output is preserved.",
  },
  {
    concern: "Noisy neighbor when one tenant floods the queue",
    solution:
      "Fair share scheduling uses weighted admission credits per tenant ID. Concurrency caps limit active jobs per organization, with a default of 500. Priority queues separate P0 merge work, P1 default pushes, and P2 scheduled batch runs. Aging promotes starved P2 jobs after 2 hours, while Kafka partitions key by tenant where ordering affinity is useful. Partitioning alone is not a hard isolation boundary, so concurrency quotas and scheduler policy enforce tenant isolation.",
  },
  {
    concern: "DAG deadlock from circular dependencies",
    solution:
      "The pipeline compiler validates directed acyclic graphs during parsing using topological sorting. At runtime, if a parent fails without an allow_failure flag, all dependent child jobs mark as SKIPPED. Stale RUNNING parents with expired leases transition to FAILED to cascade down the graph, and an admin API provides manual job skip capabilities.",
  },
  {
    concern: "Secret leaked in build logs",
    solution:
      "Secrets are fetched from the secrets manager and injected by the runner agent as masked environment variables. Log scrubbers redact known secret values before upload to S3, but they cannot guarantee that arbitrary job code will not transform or exfiltrate a secret that it can access. Short lived OIDC tokens (15 min) replace long lived cloud keys, and dynamic secret leases are revoked when teardown runs, with TTL based expiry protecting against runner crashes.",
  },
  {
    concern: "Artifact store exhaustion",
    solution:
      "Enforce per repository quotas (100 GB default) with strict time to live policies: 7 days for build artifacts and 30 days for logs. Use zstd compression on upload and transition files to colder object storage tiers after 7 days. Large artifacts (>1 GB) use presigned multipart URLs so runners upload directly to S3 without burdening control plane proxies. Incomplete multipart uploads are aborted by lifecycle cleanup after the configured grace period.",
  },
  {
    concern: "Scheduler control plane outage",
    solution:
      "Stateless API tier is backed by durable PostgreSQL state and a transactional outbox for state change events. In flight jobs continue running until their leases expire, while Kafka preserves undispatched jobs with a replication factor of 3. Standby schedulers elect an active leader via consensus. Recovery targets an RTO under 60 seconds, with at least once dispatch and duplicate side effects prevented by conditional lease claims and idempotency keys.",
  },
  {
    concern: "Malicious pipeline YAML (crypto miner)",
    solution:
      "Runners execute in unprivileged sandboxes with strict CPU and memory limits, seccomp or AppArmor style restrictions, and outbound network allowlists. Runner images are immutable, signed, and verified before launch, with image provenance recorded for incident response. Jobs cannot access a privileged container runtime socket. Untrusted fork pull requests receive zero secret injection and isolated dependency caches. Production deployment stages mandate manual approval gates, and anomaly detectors monitor runner resource utilization across tenants.",
  },
];

const kafkaEventDesign = `pipeline-events:
  partitions: 256
  partition_key: repo_id # ordering per repository
  retention: 30 days
  events:
    - pipeline.created
    - pipeline.started
    - job.queued
    - job.started
    - job.completed
    - job.failed
    - job.cancelled
    - artifact.uploaded
  payload: { event_id, tenant_id, repo_id, pipeline_id, job_id, attempt_id?, status, trace_id }
  producer: transactional outbox publisher from PostgreSQL state changes
  idempotency: event_id is unique for publication and consumers tolerate redelivery
  consumer_groups: lifecycle, webhook fanout, metrics indexer, and audit consumers use independent groups

jobs.dispatch:
  priority_lanes:
    jobs.dispatch.p0: merge queue, protected branch (32 partitions, key=repo_id)
    jobs.dispatch.p1: default push/PR (128 partitions, key=tenant_id)
    jobs.dispatch.p2: scheduled/nightly (64 partitions, key=tenant_id)
  dispatch_envelope: { event_id, job_id, attempt_id?, tenant_id, repo_id, priority, trace_id }
  consumers:
    Runner Fleet Manager: partition consumers share work, while scheduler quotas provide tenant isolation
    Webhook fanout: notify code hosting integrations, Slack, and deployment APIs
    Metrics indexer: track queue wait time and success rate per repo in metrics storage
  dlq: jobs.dispatch.dlq, alert on any message and enable manual replay via console`;

export const content: ProblemContent = {
  slug: "118-cicd-platform-gitlab-github-actions",
  quickCard: {
    kind: "hld",
    archetype: "A webhook-to-DAG pipeline sized by Little's Law on the runner fleet, where at-least-once dispatch is made safe by leases and idempotent deploys.",
    decisions: [
      { choice: "PostgreSQL state with a transactional outbox to Kafka", why: "Pipeline, jobs, webhook dedup record and outbox events commit together, so a retried delivery cannot create a second pipeline." },
      { choice: "Redis `SET NX EX` lease plus a conditional attempt update", why: "Each attempt carries its own lease token, so an expired runner cannot overwrite a newer attempt." },
      { choice: "Redis dependency counters as a derived fast path", why: "`DECR` on parent completion readies children, and a repair job rebuilds counters from PostgreSQL after Redis loss." },
      { choice: "Three Kafka priority lanes with weighted fair share", why: "P0 reserves 20% of runners, tenants cap at 500 concurrent jobs, and aging promotes P2 after 2 hours." },
      { choice: "Ephemeral runners with a 10% warm pool", why: "One sandbox per job stops cross-job leakage, the warm pool hides cold starts, and Kafka lag drives autoscaling." },
    ],
    numbers: [
      { label: "pipelines triggered per day", value: "5M" },
      { label: "peak concurrent jobs", value: "500K" },
      { label: "peak dispatch rate at 3x average", value: "~870 jobs/sec" },
      { label: "webhook to first job queued", value: "< 5s p99" },
    ],
    failures: [
      { what: "Runner crashes mid-job", fix: "Without 60s heartbeats the lease expires, the reaper starts a new attempt, and stale attempts are rejected by token." },
      { what: "Duplicate production deploy from a retried job", fix: "Halt the deploy queue and enforce the idempotency key in the deploy step, since queue delivery is only at least once." },
      { what: "Secrets leaked in a fork pull request build log", fix: "Rotate every secret in scope, purge the log from S3, and disable secrets on fork pull requests globally." },
    ],
    followUps: [
      "Why can runner execution not be exactly once, and how do you still avoid a double deploy?",
      "One tenant submits a huge matrix and floods the queue. What protects other tenants?",
      "Redis loses the dependency counters. How do you recover without rerunning finished jobs?",
    ],
  },
  stars: 5,
  category: "observability-devops",
  difficulty: "hard",
  companies: ["GitLab", "GitHub", "CircleCI", "Jenkins", "Google"],
  apiErrorDomains: ["queue"],
  relatedConcepts: [
    "17-message-queues-fundamentals",
    "18-kafka-architecture-and-guarantees",
    "32-api-contract-and-integration-design",
    "34-idempotency-and-exactly-once-effects",
  ],
  seniorDepth: {
    slug: "118-cicd-platform-gitlab-github-actions",
    targetLevel: "staff",
    sheetGuidance: {
      arch25:
        "A webhook from code hosting starts YAML compilation, which feeds the DAG scheduler and ephemeral runners. The job queue uses Kafka, state lives in PostgreSQL, and artifacts are stored in S3.",
      arch50:
        "Add matrix builds, needs/dependencies, fair share multi tenant scheduling, secrets injection via secrets manager, Docker layer cache, autoscaling runner fleet.",
      arch75:
        "Staff: 500K concurrent jobs sizing, lease recovery, fork security, OIDC-to-cloud, idempotent deploys, compare with workflow orchestration systems for long workflows.",
    },
    preamble: {
      prompt:
        "Design a CI/CD platform (GitLab CI / GitHub Actions style) for 5M pipelines per day, 500K peak concurrent jobs, and 30-minute average job duration. Support pipeline DAGs (stages, jobs, matrix builds, needs/dependencies), an autoscaling ephemeral runner fleet, work queues with fair multi tenant scheduling, artifact storage with Docker layer caching, and secure secrets injection at runtime. Pipelines are triggered by git push/PR webhooks from a code hosting platform.",
      clarifyingQuestions: [
        {
          question: "Is git hosting in scope, or only CI/CD?",
          why: "Code Hosting Platform covers Git storage, push/pull protocols, and pull requests. This problem focuses exclusively on CI/CD architecture, consuming push and pull request events via webhooks rather than redesigning Git storage engines.",
        },
        {
          question: "Hosted runners vs self hosted agents?",
          why: "Hosted ephemeral VMs represent the default scale path for 500K concurrent workloads. Self-hosted agents register long lived connections and poll for jobs, which is simpler but leaves sandboxing and isolation to the customer.",
        },
        {
          question: "Exactly-once or at least once job execution?",
          why: "At least once dispatch is paired with idempotent deployment effects. A runner can crash after performing work but before the scheduler observes completion, so arbitrary runner execution cannot provide true exactly once execution semantics end to end. Exactly once effects can still be achieved for sinks that support transactions or idempotency.",
        },
        {
          question: "How are secrets provided to jobs?",
          why: "Integrate with a dedicated Secrets Manager to issue short lived dynamic credentials and OIDC-to-cloud IAM federated tokens. Secrets must never be stored in pipeline YAML or runner base images.",
        },
        {
          question: "What breaks first at 500K concurrent jobs?",
          why: "Runner fleet capacity and fair share scheduling saturate before the API tier. Sizing the compute pool, queue depth, and autoscaling signals takes precedence over optimizing YAML parsing.",
        },
      ],
      inScope: [
        "Pipeline definition (YAML) compilation into executable DAG",
        "Webhook triggers from push and pull request events",
        "Job scheduling with stages, needs, and matrix fan out",
        "Ephemeral runner fleet with autoscaling and isolation",
        "Work queue (Kafka/Redis) with priority and fair share scheduling",
        "Artifact store (S3) and Docker layer caching",
        "Secrets injection at runtime via secrets management and OIDC to cloud providers",
        "Job leasing, heartbeat, retry, cancellation, and stale attempt protection",
      ],
      outOfScope: [
        "Git object storage and receive-pack internals (Code Hosting Platform serves as the clone source)",
        "Issue tracking, code review UI, and merge conflict resolution (Code Hosting Platform)",
        "Building a custom container orchestrator from scratch (leverage Kubernetes under the hood)",
        "Full secrets manager design (integrate via runtime APIs)",
      ],
      assumptions: [
        "5M pipelines/day, ~25M job executions/day, and 500K peak concurrent jobs",
        "Average job duration is 30 min, with one ephemeral runner per concurrent job",
        "Pipeline config lives in repo (.gitlab-ci.yml / .github/workflows/)",
        "At least once job dispatch with idempotent deploy steps using idempotency keys",
        "Multi tenant SaaS with per organization concurrency limits and fair scheduling",
      ],
    },
    probes: [
      {
        question: "How does a git push in the code hosting platform trigger a pipeline here?",
        answer:
          "When a developer pushes code, the code hosting Git service updates the ref and publishes a push event containing the repository identifier, commit SHA, and actor. The CI/CD webhook ingestor validates the provider HMAC signature, timestamp, and delivery ID before parsing. To ensure idempotent ingestion, the ingestor checks the delivery ID against a PostgreSQL deduplication table, returning the existing pipeline run if a delivery retry occurs. It matches branch rules, fetches the pipeline configuration file from the repository at that exact commit SHA via internal VCS APIs, and compiles the YAML into an executable DAG. Within a single ACID transaction, PostgreSQL records the pipeline run, job definitions, dependency edges, the webhook deduplication key, and transactional outbox records. The outbox publisher then emits root jobs with zero unmet dependencies into prioritized Kafka dispatch topics, while status callback workers report pending check runs back to the code hosting commit status API.",
        level: "senior",
      },
      {
        question: "Explain pipeline DAG execution with stages, needs, and matrix builds.",
        answer:
          "The compiler parses YAML into a DAG. Stages provide default sequential barriers for jobs that do not declare explicit cross stage needs. The needs keyword creates explicit directed edges, allowing job B to depend on job A across stages without waiting for the full stage barrier. Matrix definitions expand a single job into N parallel executions across runtime axes. The scheduler maintains per-job states: PENDING, READY, QUEUED, RUNNING, and terminal states. A job transitions to READY when all parent dependency counters reach zero via Redis atomic decrements. Matrix expansion generates unique job IDs at compile time, and fail-fast configurations automatically cancel sibling executions upon the first failure.",
        level: "senior",
      },
      {
        question: "How do you size and autoscale the runner fleet for 500K concurrent jobs?",
        answer:
          "Applying Little's Law, an average duration of 30 minutes with 500K concurrent jobs produces approximately 278 job starts per second at peak. Because each concurrent job requires an isolated sandbox, the peak fleet comprises 500K ephemeral runners. A warm pool pre provisions roughly 50K idle runners (10%) to absorb burst traffic without 90-second cold start delays. The autoscaler monitors Kafka consumer lag and priority queue depths, scaling out Kubernetes runner nodes when lag exceeds threshold for 2 minutes. Idle runners drain after 15 minutes without interrupting active jobs. Cost optimizations utilize spot instances for low priority batch jobs and on-demand instances for critical merge queues, while self hosted runners utilize customer provided compute.",
        level: "staff",
      },
      {
        question: "How does job leasing prevent duplicate execution?",
        answer:
          "Upon dispatch, the runner claims the job with an atomic Redis command equivalent to SET job:lease:{id} <unique_token> NX EX 1800. The scheduler records that lease against the authoritative attempt with a conditional PostgreSQL update before the runner executes the job. Heartbeat patches arrive every 60 seconds, and each renewal verifies the current token before extending the lease. Job completion is a conditional state transition keyed by the same attempt token, so an expired runner cannot overwrite a newer attempt. If a runner crashes, the lease expires and a background reaper creates a new attempt or fails the job according to retry policy. Deploy jobs include unique idempotency keys so repeated executions safely skip already applied changes. Kafka rebalances can redeliver work, but only one current lease holder can claim a job at a time.",
        level: "senior",
      },
      {
        question: "How are secrets injected without leaking to logs or forks?",
        answer:
          "Secrets are securely injected at runner startup using short-lived OpenID Connect (OIDC) federation rather than static credentials baked into images or YAML. Before executing user scripts, the runner requests a cryptographically signed OIDC token and presents it to the control plane. The control plane validates the token claims, such as repository, branch, environment, and approval gates, before fetching authorized secrets from Secrets Manager. Cloud access uses OIDC to assume temporary IAM roles via STS, issuing 15-minute ephemeral tokens with zero stored cloud keys. Secrets are injected directly into the isolated runner process namespace in memory and are never written to persistent disk. A streaming log scrubber registers secret strings to redact them in memory before log chunks flush to S3. When the job finishes, dynamic secret leases are immediately revoked during sandbox destruction. Crucially, pull requests originating from untrusted forks are assigned an empty secret scope, isolated build caches, and read-only repository tokens to prevent credential exfiltration through malicious pipeline code.",
        level: "staff",
      },
      {
        question: "Design fair share scheduling across 100K tenants.",
        answer:
          "Fair share scheduling prevents high-volume tenants from monopolizing the runner fleet while guaranteeing responsive turnaround for critical merge queues. Work is divided into three priority lanes: P0 for protected branch merges, P1 for pull requests, and P2 for scheduled nightly runs. P0 reserves a dedicated 20% slice of runner capacity so merge blockers resolve rapidly, though idle reserved capacity may be loaned to P1. Across active tenants, admission follows a weighted deficit round-robin algorithm where each tenant receives scheduling credits proportional to their subscription tier, such as weight 1 for free, 10 for paid, and 100 for enterprise. A global coordinator iterates across active tenants rather than scanning all 100K organizations, converting fractional credits into integer runner allocations and capping active executions at per-tenant concurrency ceilings like 500 concurrent jobs. Within each tenant lane, jobs are ordered in Redis sorted sets by virtual service time. To eliminate starvation, an aging mechanism automatically promotes low-priority P2 batch jobs to P1 when queue wait times exceed two hours.",
        level: "staff",
      },
      {
        question: "How does Docker layer caching work across ephemeral runners?",
        answer:
          "Cache keys compute as a deterministic hash of base images, package lockfiles, and designated cache paths. When a job initializes, the runner downloads the corresponding cache archive from object storage scoped by organization and trust boundary. Upon successful job completion, newly generated layers upload if designated paths changed. Content addressable blobs deduplicate layers across repositories within the same trusted organization boundary. Caches maintain a 7-day time to live with branch specific suffixes for pull request isolation. Untrusted fork caches are isolated from trusted branch caches and are never restored into trusted jobs. Restoring cache adds 10 to 30 seconds of setup time but saves over 5 minutes on package installation, with cache eviction managed by least recently used policies against organization quotas.",
        level: "senior",
      },
      {
        question: "What is the relationship to a Distributed Job Scheduler?",
        answer:
          "A Distributed Job Scheduler provides generic scheduling primitives including cron triggers, priority queues, DAG dependency counters, and lease management. A CI/CD platform operates as a specialized product layer on top of these primitives, incorporating YAML pipeline compilers, VCS webhook triggers, ephemeral runner fleet management, artifact stores, and secrets injection. CI/CD adds matrix fan out, environment deployment gates, branch protection enforcement, and per repository concurrency locks while reusing core distributed scheduling patterns.",
        level: "staff",
      },
      {
        question: "What is the first thing that breaks at 10x traffic?",
        answer:
          "If traffic grows 10x while the 30-minute duration and job shape remain roughly unchanged, the implied concurrent workload moves toward roughly 5M jobs. Runner compute becomes the primary scaling pressure, causing queue depth to rise before the control plane necessarily saturates. Mitigations include multi region runner pools, aggressive queue-lag autoscaling, batch job deferrals, and strict per-tenant concurrency limits. The second bottleneck is artifact storage bandwidth during concurrent multi-gigabyte uploads, mitigated by presigned direct-upload URLs to S3. The third bottleneck is database contention on hot repositories, solved by sharding pipeline state by repository ID.",
        level: "senior",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Single queue Jenkins style",
        description:
          "Centralized master with static build agents, storing jobs in a PostgreSQL queue. Polling runners execute sequential freestyle jobs without DAG dependencies, triggered by VCS webhooks.",
        components: ["Jenkins master", "Static agents", "PostgreSQL queue", "S3 artifacts"],
        trigger: "Queue backlog is hours long, isolation is weak, and the static fleet cannot reach 500K concurrent jobs",
      },
      {
        phase: "Phase 2: DAG scheduler with ephemeral runners",
        description:
          "YAML pipeline compiler with Kafka priority queues, ephemeral Kubernetes pods per job, lease based dispatch, secrets injection via runtime APIs, and fair share scheduling per tenant.",
        components: [
          "Pipeline compiler",
          "DAG scheduler",
          "Kafka dispatch",
          "K8s runner fleet",
          "S3 artifacts + cache",
        ],
        trigger: "500K concurrent jobs, multi region execution, and enterprise isolation requirements",
      },
      {
        phase: "Phase 3: Global CI/CD platform",
        description:
          "Regional control planes with a global queue coordinator, warm runner pools per region, OIDC federation to cloud providers, GPU runner pools, merge queues for protected branches, and workflow engine integration for multi hour release pipelines.",
        components: [
          "Multi-region schedulers",
          "Merge queue",
          "OIDC cloud federation",
          "Temporal for long workflows",
          "Self-hosted + hosted hybrid",
        ],
        trigger: "Enterprise demands dedicated runner isolation and compliance-bound artifact retention",
      },
    ],
    operational: {
      slos: [
        {
          metric: "P0 job queue wait (merge queue)",
          target: "< 60s p99 to runner assignment",
          rationale: "Developers blocked on CI feedback for protected branch merges",
        },
        {
          metric: "Pipeline trigger latency (webhook to first job queued)",
          target: "< 5s p99",
          rationale: "Push to CI feedback loop must feel instant",
        },
        {
          metric: "Job dispatch correctness",
          target: "No duplicate side-effect deploys attributable to retried execution, as an operational design target",
          rationale: "Double deploy to production is a P0 incident, so deployment handlers must enforce idempotency rather than relying on queue delivery semantics",
        },
        {
          metric: "Runner fleet availability",
          target: "99.9% availability without jobs stuck > 15 min waiting for runners",
          rationale: "CI unavailable halts all engineering velocity",
        },
        {
          metric: "Artifact durability",
          target: "Object store durability target of 99.999999999% (11 nines), with service level durability designed separately",
          rationale: "Release binaries and test reports must not be lost, while application durability also depends on retention, deletion, replication, and upload completion policies",
        },
      ],
      incidents: [
        {
          scenario: "Kafka dispatch lag with 50K jobs queued and 2-hour wait times",
          detection: "Consumer lag alert, p99 queue_wait > 30 min, and developer complaints",
          mitigation:
            "Scale the runner fleet 2x, defer P2 scheduled jobs, enable the spot burst pool, communicate ETA per tenant, and temporarily raise concurrency caps for paying customers",
        },
        {
          scenario: "Secrets leaked in public fork pull request build log",
          detection: "Automated secret scanner on log upload and user report",
          mitigation:
            "Rotate all secrets in scope immediately via Secrets Manager, purge the log from S3, disable secrets on fork pull requests globally, and perform a post mortem on the scrubber gap",
        },
        {
          scenario: "Runner pool exhaustion with autoscaler stalled",
          detection: "queue_depth is rising while runner_available remains 0 for 10 minutes",
          mitigation:
            "Manually scale up, release unused reserved P0 capacity, cancel the lowest priority P2 jobs, page infrastructure, and check cloud quota limits",
        },
        {
          scenario: "Duplicate production deploy from retried job",
          detection: "Two deploy records with the same commit SHA and an idempotency reconciliation alert",
          mitigation:
            "Halt the deploy queue, verify the idempotency key on the deploy step, audit lease and retry logs, and fix the worker that skipped the idempotency check",
        },
      ],
      costDrivers: [
        "Runner compute: at peak, 500K runners x ~$0.01/min is ~$5K per minute, or ~$150K for a 30-minute full-capacity interval before discounts and utilization effects",
        "S3 artifact and log storage: 125 TB/day of logical logs before compression, with lifecycle to cold tier critical",
        "Docker layer cache storage and egress bandwidth, with ~50 PB representing an upper bound if 100K tenants each reach the 500 GB hot-cache assumption",
        "Kafka cluster for durable queueing, partitioned priority lanes, replication, and burst absorption",
        "Warm pool idle runners (10% pre provisioned capacity)",
      ],
      multiRegion:
        "Control plane is active-active per region. Each pipeline has a home region, and PostgreSQL remains the authoritative state store for that pipeline. Runner execution can spill to another region only through an explicit execution-region lease transition recorded in the pipeline's home-region state, while repository affinity is preserved when possible to minimize clone latency. A global queue coordinator handles spillover when regional pools saturate. Artifacts are stored in regional S3 buckets with cross-region replication for disaster recovery.",
    },
  },
  title: "Design a CI/CD Platform (GitLab CI / GitHub Actions)",
  order: 118,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Start by asking your interviewer whether git hosting is in scope, pointing to <Link prefetch={false} href="/system-design/problems/107-code-hosting-platform-github" className="content-internal-link">Code Hosting Platform (GitHub)</Link> as the boundary. Clarify ephemeral runner isolation, DAG scheduling with <code>needs:</code> dependencies, secrets injection via <Link prefetch={false} href="/system-design/problems/116-secrets-manager-kms" className="content-internal-link">Secrets Manager & KMS</Link>, and fair share scheduling across tenants.
          </p>
          <ul>
            <li>
              <strong>Pipeline definition</strong>: Parse <code>.gitlab-ci.yml</code> or GitHub Actions workflow YAML into an executable DAG of jobs with stages, <code>needs:</code> dependencies, and <code>if:</code> conditions.
            </li>
            <li>
              <strong>Triggers</strong>: Start pipelines on git push, pull request, tag, schedule (cron), and manual API triggers by consuming webhook events from <Link prefetch={false} href="/system-design/problems/107-code-hosting-platform-github" className="content-internal-link">Code Hosting Platform (GitHub)</Link>.
            </li>
            <li>
              <strong>Matrix builds</strong>: Fan out one job definition across an axis (OS, language version, shard index).
            </li>
            <li>
              <strong>Job execution</strong>: Dispatch jobs to ephemeral runners, stream logs, and support cancellation, retry, and timeout policies.
            </li>
            <li>
              <strong>Runner fleet</strong>: Hosted ephemeral VMs and containers with autoscaling, alongside optional self hosted agent registration.
            </li>
            <li>
              <strong>Artifacts</strong>: Upload and download build outputs between jobs and after pipeline completion backed by object storage.
            </li>
            <li>
              <strong>Cache</strong>: Docker layer and dependency caches (npm, Maven) shared across runs per repository and organization.
            </li>
            <li>
              <strong>Secrets and variables</strong>: Inject runtime secrets via <Link prefetch={false} href="/system-design/problems/116-secrets-manager-kms" className="content-internal-link">Secrets Manager & KMS</Link>, supporting OIDC federation to cloud IAM without stored long lived keys.
            </li>
            <li>
              <strong>Status reporting</strong>: Report commit check status back to <Link prefetch={false} href="/system-design/problems/107-code-hosting-platform-github" className="content-internal-link">Code Hosting Platform (GitHub)</Link> with pass or fail outcomes per job and pipeline.
            </li>
            <li>
              <strong>Multi-tenant fair scheduling</strong>: Per-organization concurrency limits, priority lanes, and queue fairness across tenants.
            </li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Nonfunctional Requirements",
      icon: "◈",
      content: (
        <>
          <p>
            Your interviewer will stress-test runner fleet sizing using Little&apos;s Law, since 500K concurrent jobs at a 30-minute average duration represents the dominant cost line rather than the control plane. In addition, handling secrets in pull requests from forks and enforcing idempotent deployments represent primary security and operational concerns.
          </p>
          <ul>
            <li>
              <strong>Scale</strong>: 5M pipelines/day, ~25M job runs/day, and 500K peak concurrent jobs.
            </li>
            <li>
              <strong>Isolation</strong>: Each job executes within an isolated, single use sandbox designed to prevent cross job filesystem, network, or credential leakage.
            </li>
            <li>
              <strong>Reliability</strong>: At least once dispatch paired with idempotent side effects following <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link>.
            </li>
            <li>
              <strong>Latency</strong>: Webhook to first job queued latency &lt; 5s p99, and P0 queue wait time &lt; 60s p99.
            </li>
            <li>
              <strong>Availability</strong>: 99.9% uptime for the job dispatch path, since CI/CD outages block deployment releases across the organization.
            </li>
            <li>
              <strong>Security</strong>: Zero secret injection into fork pull requests from untrusted contributors, automated log masking, short lived OIDC federated cloud credentials, and environment scoped secret policy for trusted jobs.
            </li>
            <li>
              <strong>Observability</strong>: Distributed tracing per pipeline via <Link prefetch={false} href="/system-design/core-concepts/29-observability-and-distributed-tracing" className="content-internal-link">Observability and Distributed Tracing</Link>, combined with metrics for queue depth, runner utilization, and success rates per repository.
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
          <p>
            Runner fleet RAM-hours dominate infrastructure costs, where Little&apos;s Law connects concurrent jobs, duration, and dispatch throughput. A log volume of 125 TB per day must stream directly to object storage, ensuring the control plane never proxies heavy log payloads.
          </p>
          <CapacityTable rows={capacityRows} />
          <p>
            The planning inputs are intentionally conservative rather than a mathematically self-consistent steady-state model. At 25M jobs per day and a 30-minute average duration, Little&apos;s Law implies roughly 521K concurrent jobs under a steady-state assumption, slightly above the stated 500K planning peak. Treat 500K as the operational fleet target and size burst capacity and effective average duration accordingly. The daily volume, average duration, and peak concurrency are therefore planning inputs rather than a claim that the system remains in steady state at every moment.
          </p>
          <p>
            The runner fleet represents the dominant cost driver at 500K concurrent executions across a 30-minute average duration. The stated ~870 jobs/sec dispatch rate is modest relative to the runner workload, and the dispatch design spans 224 Kafka partitions across P0, P1, and P2 lanes. Actual Kafka and PostgreSQL limits still require benchmarking and sharding as state transitions grow. Log ingestion at 125 TB/day streams directly to S3 through runner held presigned URLs so control plane instances do not proxy log payloads. Artifact storage applies a 7-day hot retention tier followed by Glacier lifecycle transitions to manage the ~3.5 PB logical retained footprint.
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
            Establish the system boundary with <Link prefetch={false} href="/system-design/problems/107-code-hosting-platform-github" className="content-internal-link">Code Hosting Platform (GitHub)</Link> early: code hosting publishes <code>git.push_event</code> notifications, and this platform consumes them. The webhook ingestor compiles pipeline YAML into an execution DAG and passes ready jobs to a scheduler designed around <Link prefetch={false} href="/system-design/problems/28-distributed-job-scheduler" className="content-internal-link">Distributed Job Scheduler</Link> patterns.
          </p>
          <p>
            Runners are strictly ephemeral, allocating one isolated VM or container per job that terminates completely upon teardown. Use hardened VM or microVM isolation for untrusted multi tenant execution when stronger isolation than a shared kernel provides is required. Runners fetch scoped credentials from <Link prefetch={false} href="/system-design/problems/116-secrets-manager-kms" className="content-internal-link">Secrets Manager & KMS</Link> at initialization via OIDC tokens, stream logs and upload artifacts directly to <Link prefetch={false} href="/system-design/problems/87-blob-storage-s3" className="content-internal-link">Blob Storage (S3)</Link> using presigned URLs, and report terminal status back so the code hosting platform can update commit check statuses.
          </p>
          <p>
            The platform operates across four decoupled stages: webhook ingestion and YAML compilation, DAG scheduling with PostgreSQL authoritative state plus Redis dependency counters, prioritized Kafka queues with multi tenant fair sharing, and an autoscaling runner fleet with atomic lease management. Durable state changes flow through the PostgreSQL outbox before asynchronous publication. While job dispatch follows at least once semantics, externally visible deployment effects require strict deduplication keys as described in <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link>.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">
              Size runner capacity before discussing YAML syntax: &quot;500K concurrent runners at a 30-minute average duration defines the infrastructure fleet, not PostgreSQL.&quot; If the interviewer probes duplicate deployments, explain atomic lease acquisition via Redis SETNX combined with idempotent execution tokens on deployment steps.
            </p>
          </div>
          <section>
            <h3>Pipeline DAG Execution</h3>
            <AsciiDiagram diagram={pipelineDagAscii} />
          </section>
          <section>
            <h3>Runner Job Lifecycle</h3>
            <AsciiDiagram diagram={runnerLifecycleAscii} />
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
            <h3>1. Webhook Ingestor and VCS Integration</h3>
            <p>
              The pipeline spanning webhook ingestion, compilation, DAG scheduling, and runner execution forms the primary backbone. Matrix fan out and multi tenant fair sharing provide the deeper staff level scheduling discussion.
            </p>
            <p>
              Push events from <Link prefetch={false} href="/system-design/problems/107-code-hosting-platform-github" className="content-internal-link">Code Hosting Platform (GitHub)</Link> are processed idempotently, ensuring duplicate webhook deliveries never create duplicate pipeline runs.
            </p>
            <FlowList items={[
              { title: "Push", children: <><code>git push origin feature-branch</code>.</> },
              { title: "Update the ref", children: "The code hosting Git service, Gitaly for GitLab, uses receive-pack to update the ref and trigger the repository hook." },
              { title: "Publish the event", children: <>The code hosting event bus, Kafka in this design, publishes <code>git.push_event {'{ repo_id, ref, sha, actor, event_type }'}</code>.</> },
              { title: "Validate and deduplicate", children: "The CI/CD Webhook Ingestor validates the provider signature, issuer metadata, timestamp, and delivery ID before parsing. It rejects duplicate delivery IDs using the durable webhook deduplication record, or returns the existing pipeline ID for an already processed delivery." },
              { title: "Match and load configuration", children: <>Match branch filters such as <code>refs/heads/main</code> and <code>refs/heads/feature/*</code>, then load <code>.gitlab-ci.yml</code> or <code>.github/workflows/ci.yaml</code> from the repository.</> },
              { title: "Compile and persist", children: <>Compile YAML into a DAG of jobs using stages, <code>needs</code>, matrix, and <code>if:</code> conditions. In one PostgreSQL transaction, insert <code>pipeline_run</code>, job rows, dependency rows, the webhook delivery dedup record, and outbox events.</> },
              { title: "Dispatch root jobs", children: "The outbox publisher emits each root job as a durable dispatch event to the priority lane selected by trigger and job priority." },
              { title: "Schedule", children: "The scheduler dispatches when a runner is available and dependencies are satisfied." },
              { title: "Report status", children: "The outbox publisher emits durable pipeline and job events to Kafka, while status callbacks PATCH pipeline status back to the VCS commit checks API." },
            ]} />
            <p><code>pull_request.opened</code> and <code>pull_request.synchronize</code> trigger the same flow with the merge commit SHA. A manual <code>POST /repos/{'{id}'}/pipelines {'{ ref, variables }'}</code> bypasses webhook ingestion but enters the same compiler, persistence, and scheduling path.</p>
            <p>
              Idempotent ingestion uses the provider delivery ID as the webhook deduplication key and persists that record in the same PostgreSQL transaction that creates the pipeline. This prevents retries from creating a second pipeline. The transactional outbox then publishes the resulting events to Kafka without requiring the database write and Kafka publish to be one distributed transaction.
            </p>
          </section>

          <section>
            <h3>2. Pipeline Compiler (YAML to DAG)</h3>
            <p>
              The compiler translates pipeline YAML into an executable directed acyclic graph at trigger time, verifying that all <code>needs:</code> dependencies form a valid acyclic structure before enqueueing jobs.
            </p>
            <ul>
              <li>
                <strong>Parse</strong>: Loads configuration from the repository at the trigger commit SHA via internal VCS APIs rather than public git clone operations.
              </li>
              <li>
                <strong>Validate</strong>: Confirms acyclic <code>needs:</code> graph structures, resolves registered runner labels, and verifies that requested secret paths exist in the configured secret scope.
              </li>
              <li>
                <strong>Expand</strong>: Evaluates matrix build axes, expands included configuration templates, and computes environment variable inheritance.
              </li>
              <li>
                <strong>Persist</strong>: Records <code>pipeline_runs</code>, <code>jobs</code>, dependency rows, and webhook deduplication state in PostgreSQL before emitting durable outbox events.
              </li>
              <li>
                <strong>Enqueue</strong>: Moves jobs with zero unsatisfied prerequisites to the READY state and publishes them to the Kafka dispatch topic.
              </li>
            </ul>
          </section>

          <section>
            <h3>3. DAG Scheduler Patterns ⭐</h3>
            <p>
              PostgreSQL stores the authoritative DAG state, while Redis dependency counters act as a derived fast path. Parent completion decrements a child counter atomically, and repair jobs can rebuild counters from persisted dependencies after Redis loss. Pipeline stages enforce sequential synchronization barriers between execution tiers.
            </p>
            <ul>
              <li>
                <strong>State machine</strong>: Manages transitions through PENDING, READY, QUEUED, RUNNING, and terminal states (SUCCEEDED, FAILED, SKIPPED, CANCELLED).
              </li>
              <li>
                <strong>Dependency resolution</strong>: Executes a guarded Redis <code>DECR deps:{"{child}"}</code> after an idempotent parent completion event, automatically enqueueing the child when the counter reaches zero. Durable job state remains authoritative for recovery and reconciliation.
              </li>
              <li>
                <strong>Stage barriers</strong>: Applies implicit dependencies across stages for jobs without explicit cross stage needs, ensuring those jobs wait for the preceding stage before becoming eligible.
              </li>
              <li>
                <strong>Failure propagation</strong>: Marks dependent children as SKIPPED when a parent fails, unless the job explicitly sets <code>allow_failure: true</code>.
              </li>
              <li>
                <strong>Concurrency groups</strong>: Enforces <code>concurrency: deploy-prod</code> rules to guarantee only one active job runs per group per branch, managed through distributed locking.
              </li>
            </ul>
          </section>

          <section>
            <h3>4. Work Queue and Job Leasing ⭐</h3>
            <p>
              Priority lanes and lease based execution limit duplicate work by using durable dispatch records, a Redis duplicate publication guard, and atomic leases on worker claims, leveraging principles from <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues Fundamentals</Link>. The design still assumes at least once delivery, so externally visible side effects require idempotency.
            </p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
            <ul>
              <li>
                <strong>Dispatch guard</strong>: Uses <code>SET job:dispatch:{"{id}"} NX EX 60</code> only as a duplicate publication guard. The PostgreSQL outbox record remains authoritative and is retried until Kafka acknowledges publication, so a scheduler crash after acquiring the Redis guard but before Kafka publication does not lose the dispatch.
              </li>
              <li>
                <strong>Execution lease</strong>: Runners claim jobs via atomic <code>SET job:lease:{"{id}"} NX EX 1800</code> commands, then record the claim against the authoritative attempt using a conditional database update. If the database claim fails, the runner releases or abandons the Redis lease and does not execute the job. Every heartbeat and terminal status update includes the current attempt and lease token, and the scheduler accepts the update only when those values still match the authoritative attempt. The durable terminal state is committed before lease cleanup is attempted.
              </li>
              <li>
                <strong>Reaper daemon</strong>: Scans active jobs with expired leases every 30 seconds. Before creating a replacement attempt, it checks the authoritative PostgreSQL state. A CANCEL_REQUESTED job becomes CANCELLED instead of being retried. Other expired attempts are requeued or failed according to retry policy.
              </li>
            </ul>
          </section>

          <section>
            <h3>5. Fair Share Queue Manager ⭐</h3>
            <p>
              Weighted fair share scheduling prevents high volume tenants from monopolizing the runner pool, while dedicated merge queue lanes reserve capacity for time sensitive integration checks.
            </p>
            <CodeBlock
              language="yaml"
              code={`# PostgreSQL policy + Redis counters
max_concurrent_jobs: 500 # enterprise: 5000
max_queue_depth: 2000
weight: 1 # free; paid: 10; enterprise: 100`}
            />
            <p>Separate priority lanes select P0, P1, or P2 first. Within each tenant lane, virtual service time, <code>enqueue_time</code>, and <code>job_id</code> form a deterministic Redis ZSET score. Aging reduces effective virtual service time as wait time increases.</p>
            <p>The global coordinator runs every 1s over the active tenant set rather than scanning all 100K tenants:</p>
            <FlowList items={[
              { title: "Compute credits", children: "Compute fair share credits from active tenant weights." },
              { title: "Calculate the slot share", children: <>Use <Formula inline>{String.raw`\mathrm{fair\_share\_slot} = \frac{\mathrm{total\_available\_runners}}{\sum \mathrm{active\_tenant\_weights}}`}</Formula>.</> },
              { title: "Allocate runners", children: "Carry fractional credits across rounds, convert them into integer admissions, and redistribute unused slots among eligible tenants." },
              { title: "Enforce tenant limits", children: "Admit jobs up to each tenant's concurrency and queue limits." },
              { title: "Protect P0", children: "P0 jobs use a reserved 20% runner capacity budget, though idle reserved capacity may be loaned to P1/P2." },
              { title: "Reconcile", children: "Reconcile Redis running counters against authoritative PostgreSQL job states after failover." },
            ]} />
            <p>If <code>job.wait_time &gt; 2h</code> and <code>priority=P2</code>, promote the job to P1 to prevent starvation.</p>
          </section>

          <section>
            <h3>6. Runner Fleet Manager</h3>
            <p>
              Autoscaling policies track Kafka consumer lag, while pre provisioned warm pools eliminate cold start delays for latency-critical feedback loops.
            </p>
            <ul>
              <li>
                <strong>Ephemeral sandboxes</strong>: Provisions dedicated, single use Kubernetes pods or virtual machines per job that are destroyed immediately upon task completion.
              </li>
              <li>
                <strong>Warm pool</strong>: Maintains approximately 10% of peak capacity pre warmed to absorb burst traffic without container initialization latency.
              </li>
              <li>
                <strong>Autoscaling</strong>: Drives horizontal pod autoscaling on runner deployments based on Kafka consumer lag and queue depth.
              </li>
              <li>
                <strong>Self-hosted agents</strong>: Enables long lived customer hosted agents to register via secure tokens and poll <code>POST /v1/runners/claim</code>, delegating compute costs and network isolation to the user.
              </li>
              <li>
                <strong>Target labels</strong>: Matches job requirements such as <code>runs-on: [linux, gpu, large]</code> against appropriate runner pools.
              </li>
            </ul>
          </section>

          <section>
            <h3>7. Runtime Secrets Injection ⭐</h3>
            <p>
              Secrets are never baked into runner images or stored in repository YAML. Runners obtain short lived credentials from <Link prefetch={false} href="/system-design/problems/116-secrets-manager-kms" className="content-internal-link">Secrets Manager & KMS</Link> via OIDC federation. The runner agent performs best effort process cleanup on job completion, while withholding secret access on fork pull requests.
            </p>
            <p>Before any user script runs, the runner starts the Secrets Manager and KMS integration:</p>
            <FlowList items={[
              { title: "Present identity", children: <>The runner presents an OIDC JWT: <code>{'{ sub: "repo:org/app:ref:refs/heads/main", aud: "cicd" }'}</code>.</> },
              { title: "Validate and scope", children: <>The control plane validates the JWT signature, issuer, audience, subject, and expiry, then maps it to secret scope <code>repo/org/app/env:production</code>.</> },
              { title: "Fetch credentials", children: <>Batch fetch from Secrets Manager with <code>GET /v1/secrets/runtime?scope=...&ttl=1800</code>. This includes a database password with a dynamic 30 min lease, a rotated and masked <code>NPM_TOKEN</code>, and <code>AWS_ROLE_ARN</code> to exchange OIDC for STS credentials with no stored AWS keys. Refresh short lived cloud credentials before expiry while the job remains authorized.</> },
              { title: "Inject in memory", children: "Inject secrets into the runner process namespace without writing them to persistent disk." },
              { title: "Register redaction", children: "The log scrubber registers secret values for runtime redaction." },
              { title: "Tear down", children: "On job termination through success, failure, or cancellation, revoke dynamic leases and perform best effort process cleanup." },
            ]} />
            <p>Environment variables can be inherited by child processes, so masking and sandboxing are defense in depth. Secret scope is based on the trusted repository, ref, environment, and approval policy rather than repository membership alone. Trusted job code must still be treated as able to exfiltrate any secret it is authorized to receive.</p>
            <p>Fork PRs from untrusted contributors receive an empty secrets scope, caches isolated from trusted branches, and only read only repository tokens.</p>
          </section>

          <section>
            <h3>8. Artifact Store and Layer Cache</h3>
            <p>
              Artifact and log streaming bypasses the central control plane, using direct presigned uploads to <Link prefetch={false} href="/system-design/problems/87-blob-storage-s3" className="content-internal-link">Blob Storage (S3)</Link> with incremental chunk flushes to survive runner crashes.
            </p>
            <ul>
              <li>
                <strong>Artifact storage</strong>: Runners upload build outputs directly via short lived, job scoped presigned PUT requests to <code>s3://artifacts/{"{tenant}"}/{"{pipeline_id}"}/{"{job_id}"}/</code>, with content length and checksum validation before completion is recorded. Finalized artifacts are immutable and referenced by an artifact manifest in PostgreSQL.
              </li>
              <li>
                <strong>Cross-job passing</strong>: Dependent jobs download upstream artifacts using the pipeline ID and upstream job identifier.
              </li>
              <li>
                <strong>Layer caching</strong>: Restores content addressable cache archives at job initialization and persists updated layers on success when cache paths change.
              </li>
              <li>
                <strong>Log streaming</strong>: Flushes logical log checkpoints every 5 seconds during execution, batches them into larger ordered object-storage segments, and uses job and chunk sequence metadata so missing or duplicate chunks can be detected during assembly. Partial output therefore survives unexpected runner terminations without requiring one object-storage request per 5-second checkpoint.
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
            <h3>Domain Types and Service Contracts</h3>
            <p>
              Keep the public API model separate from internal database rows. Lease and attempt identifiers make runner updates conditional, while idempotency keys make retried triggers safe to process more than once.
            </p>
            <CodeBlock
              language="typescript"
              code={`type RepoId = string;
type PipelineId = string;
type JobId = string;
type AttemptId = string;
type LeaseToken = string;
type PipelineRef = string;
type PipelineSha = string;
type RunnerLabel = string;
type IdempotencyKey = string;

type JobStatus =
  | "PENDING"
  | "READY"
  | "QUEUED"
  | "RUNNING"
  | "SUCCEEDED"
  | "FAILED"
  | "SKIPPED"
  | "CANCEL_REQUESTED"
  | "CANCELLED";

type RunnerStatusUpdate = "RUNNING" | "SUCCEEDED" | "FAILED" | "CANCELLED";

interface TriggerPipelineRequest {
  ref: PipelineRef;
  sha?: PipelineSha;
  variables?: Record<string, string>;
  idempotencyKey: IdempotencyKey;
}

interface IdempotencyRecord {
  key: IdempotencyKey;
  requestHash: string;
  pipelineId: PipelineId | null;
}

interface ClaimJobResponse {
  jobId: JobId;
  pipelineId: PipelineId;
  attemptId: AttemptId;
  leaseToken: LeaseToken;
  labels: RunnerLabel[];
  timeoutSeconds: number;
}

interface JobStatusUpdate {
  status: RunnerStatusUpdate;
  attemptId: AttemptId;
  durationMs?: number;
  conclusion?: "PASSED" | "FAILED" | "CANCELLED";
}

type JobStatusResult = "ACCEPTED";

interface CIPlatform {
  triggerPipeline(request: TriggerPipelineRequest): Promise<{ pipelineId: PipelineId; status: "PENDING" }>;
  claimJob(labels: RunnerLabel[]): Promise<ClaimJobResponse | null>;
  reportJobStatus(jobId: JobId, update: JobStatusUpdate): Promise<JobStatusResult>;
}`}
            />
          </section>
          <section>
            <h3>Trigger Pipeline (Manual)</h3>
            <p>
              Manual pipeline triggers and internal webhook ingestion share the same compiler pipeline. Manual requests persist a tenant scoped idempotency record with a request hash before creating a pipeline. Runners claim jobs using atomic lease tokens, extend leases through periodic heartbeat patches, and release them through conditional state transitions. Idempotency keys deduplicate retried events, while attempt IDs prevent stale runners from updating a newer retry. Reusing an idempotency key with a different request hash returns 409 Conflict.
            </p>
            <CodeBlock
              language="http"
              code={`POST /v1/repos/{repo_id}/pipelines
Authorization: Bearer <token>
Idempotency-Key: idem-uuid-12345
Content-Type: application/json

{
  "ref": "refs/heads/main",
  "sha": "abc123...",
  "variables": { "DEPLOY_ENV": "staging" }
}

Response: 202 Accepted
{
  "pipeline_id": "pipe_uuid",
  "status": "PENDING",
  "web_url": "https://ci.example.com/org/app/pipelines/pipe_uuid"
}`}
            />
          </section>
          <section>
            <h3>Runner Claim Job</h3>
            <CodeBlock
              language="http"
              code={`POST /v1/runners/claim
Authorization: Bearer <runner_registration_token>
X-Runner-Labels: linux,large

Response: 200 OK (job available)
{
  "job_id": "job_uuid",
  "pipeline_id": "pipe_uuid",
  "attempt_id": "attempt_uuid",
  "lease_token": "lease_secret",
  "steps": [
    { "name": "checkout", "script": "git clone ..." },
    { "name": "test", "script": "npm test" }
  ],
  "secrets_endpoint": "/v1/jobs/job_uuid/secrets",
  "artifact_upload_url": "https://s3.../job-scoped-presigned",
  "timeout_seconds": 1800
}

Response: 204 No Content (no jobs: poll again in 3s)`}
            />
          </section>
          <section>
            <h3>Report Job Status</h3>
            <CodeBlock
              language="http"
              code={`PATCH /v1/jobs/{job_id}
Authorization: Bearer <lease_token>

{
  "status": "SUCCEEDED",
  "conclusion": "PASSED",
  "duration_ms": 342000,
  "attempt_id": "attempt_uuid",
  "outputs": { "image_tag": "app:v1.2.3" }
}

# Heartbeat (extends lease only for the current attempt):
PATCH /v1/jobs/{job_id}/heartbeat
Authorization: Bearer <lease_token>
X-Job-Attempt-Id: attempt_uuid

# Request a direct log upload URL:
POST /v1/jobs/{job_id}/logs/presign
Authorization: Bearer <lease_token>

# Runner uploads the log chunk directly to object storage using the returned URL:
PUT https://s3.../presigned-log-chunk
Content-Type: application/octet-stream
X-Log-Offset: 65536`}
            />
          </section>
          <section>
            <h3>Cancel Job</h3>
            <CodeBlock
              language="http"
              code={`POST /v1/jobs/{job_id}/cancel
Authorization: Bearer <token>

Response: 202 Accepted
{
  "job_id": "job_uuid",
  "status": "CANCEL_REQUESTED"
}

The scheduler performs a conditional state transition to CANCEL_REQUESTED. The runner stops on the next control heartbeat, and the terminal cancellation update is accepted only for the current attempt. If the lease expires first, the reaper checks CANCEL_REQUESTED before creating a replacement attempt and marks the job CANCELLED.`}
            />
          </section>
          <section>
            <h3>Webhook Ingestion (Internal VCS Callback)</h3>
            <CodeBlock
              language="http"
              code={`POST /v1/internal/git-events
X-Git-Event-Delivery: delivery_uuid
X-Git-Event-Type: push
X-Git-Event-Timestamp: 2026-09-12T19:40:00Z
X-Git-Signature: sha256=<hmac>

{
  "repo_id": "repo_uuid",
  "ref": "refs/heads/feature/auth",
  "sha": "def456...",
  "pusher": "developer@example.com",
  "commits": [...]
}

Response: 202 Accepted
{ "pipeline_id": "pipe_uuid", "jobs_created": 8 }`}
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
            <h3>PostgreSQL: Pipelines and Jobs</h3>
            <CodeBlock
              language="sql"
              code={`CREATE TABLE pipeline_runs (
    pipeline_id     UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL,
    repo_id         UUID NOT NULL,
    ref             VARCHAR(512) NOT NULL,
    sha             VARCHAR(64) NOT NULL,  -- supports SHA-1 and SHA-256 object IDs
    status          VARCHAR(16) NOT NULL,  -- PENDING, RUNNING, SUCCEEDED, FAILED, CANCEL_REQUESTED, CANCELLED
    trigger_type    VARCHAR(32) NOT NULL,  -- push, pull_request, schedule, manual
    created_at      TIMESTAMPTZ NOT NULL,
    started_at      TIMESTAMPTZ,
    finished_at     TIMESTAMPTZ
);

CREATE INDEX idx_repo_status ON pipeline_runs (repo_id, created_at DESC);

CREATE TABLE jobs (
    job_id              UUID PRIMARY KEY,
    pipeline_id         UUID NOT NULL REFERENCES pipeline_runs(pipeline_id),
    tenant_id           UUID NOT NULL,
    name                VARCHAR(256) NOT NULL,
    matrix_instance_key VARCHAR(512) NOT NULL DEFAULT '',
    stage                VARCHAR(128),
    status               VARCHAR(16) NOT NULL,
    runner_labels       JSONB NOT NULL DEFAULT '[]'::jsonb,
    idempotency_key     VARCHAR(256),       -- deploy deduplication key
    attempt_id          UUID,
    lease_runner_id     UUID,
    lease_token_hash    VARCHAR(128),
    lease_expires       TIMESTAMPTZ,
    retry_count         INT NOT NULL DEFAULT 0,
    started_at          TIMESTAMPTZ,
    finished_at         TIMESTAMPTZ,
    UNIQUE (pipeline_id, name, matrix_instance_key)
);

CREATE TABLE job_attempts (
    attempt_id          UUID PRIMARY KEY,
    job_id              UUID NOT NULL REFERENCES jobs(job_id),
    runner_id           UUID,
    lease_token_hash    VARCHAR(128),
    status               VARCHAR(16) NOT NULL,
    started_at          TIMESTAMPTZ,
    finished_at         TIMESTAMPTZ,
    retry_number       INT NOT NULL,
    failure_reason     TEXT
);

CREATE UNIQUE INDEX uq_job_attempt_retry ON job_attempts (job_id, retry_number);
CREATE INDEX idx_job_attempts_job ON job_attempts (job_id, retry_number DESC);

CREATE TABLE webhook_deliveries (
    delivery_id      VARCHAR(256) NOT NULL,
    source           VARCHAR(64) NOT NULL,
    repo_id          UUID NOT NULL,
    received_at      TIMESTAMPTZ NOT NULL,
    pipeline_id      UUID,
    PRIMARY KEY (source, delivery_id)
);

CREATE TABLE idempotency_records (
    tenant_id       UUID NOT NULL,
    idempotency_key VARCHAR(256) NOT NULL,
    request_hash    VARCHAR(128) NOT NULL,
    pipeline_id     UUID,
    created_at      TIMESTAMPTZ NOT NULL,
    expires_at      TIMESTAMPTZ,
    PRIMARY KEY (tenant_id, idempotency_key)
);

CREATE INDEX idx_idempotency_expiry ON idempotency_records (expires_at);

CREATE TABLE artifacts (
    artifact_id     UUID PRIMARY KEY,
    job_id          UUID NOT NULL REFERENCES jobs(job_id),
    object_key      VARCHAR(1024) NOT NULL,
    sha256          CHAR(64) NOT NULL,
    size_bytes      BIGINT NOT NULL,
    content_type    VARCHAR(256),
    status          VARCHAR(16) NOT NULL, -- UPLOADING, FINALIZED, DELETED
    created_at      TIMESTAMPTZ NOT NULL,
    finalized_at    TIMESTAMPTZ,
    UNIQUE (job_id, object_key)
);

CREATE INDEX idx_artifacts_job ON artifacts (job_id);

CREATE TABLE outbox_events (
    event_id         UUID PRIMARY KEY,
    aggregate_type   VARCHAR(64) NOT NULL,
    aggregate_id     UUID NOT NULL,
    event_type       VARCHAR(64) NOT NULL,
    payload          JSONB NOT NULL,
    created_at       TIMESTAMPTZ NOT NULL,
    published_at     TIMESTAMPTZ
);

CREATE TABLE job_dependencies (
    child_job_id    UUID NOT NULL REFERENCES jobs(job_id),
    parent_job_id   UUID NOT NULL REFERENCES jobs(job_id),
    PRIMARY KEY (child_job_id, parent_job_id)
);

CREATE TABLE tenant_quotas (
    tenant_id               UUID PRIMARY KEY,
    max_concurrent_jobs     INT NOT NULL DEFAULT 500,
    max_queue_depth         INT NOT NULL DEFAULT 2000,
    scheduling_weight       INT NOT NULL DEFAULT 1,
    artifact_quota_gb       INT NOT NULL DEFAULT 100
);`}
            />
          </section>
          <section>
            <h3>Redis: Leases and Fair Share Queues</h3>
            <CodeBlock
              language="redis"
              code={`job:lease:{job_id}           -> { attempt_id, runner_id, token }, TTL = job_timeout + buffer
job:dispatch:{job_id}        -> scheduler_id, TTL 60s (duplicate publication guard only, as outbox remains authoritative)
deps:{child_job_id}          -> int counter (derived unsatisfied parent count)
queue:{priority}:{tenant_id} -> ZSET of job_ids (within-lane fair share ordering)
tenant:running:{tenant_id}   -> int concurrent job count
concurrency:{group_key}      -> distributed lock for mutex groups
idempotency:{tenant_id}:{key} -> optional cached result / request hash for manual triggers
repair: rebuild derived counters from PostgreSQL after Redis loss
Durable dispatch source of truth: PostgreSQL outbox_events`}
            />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
            <h3>Relationship to Code Hosting Platforms</h3>
            <p>
              <Link prefetch={false} href="/system-design/problems/107-code-hosting-platform-github" className="content-internal-link">Code Hosting Platform (GitHub)</Link> manages Git object storage, push and pull protocols, pull request reviews, and branch protections, explicitly treating CI/CD execution as external. This platform provides that dedicated CI/CD depth by consuming webhook events from the code hosting Kafka bus, fetching commit trees through internal APIs, and reporting commit status results back to update pull request checks.
            </p>
          </section>
          <section>
            <h3>Relationship to Distributed Job Schedulers</h3>
            <p>
              <Link prefetch={false} href="/system-design/problems/28-distributed-job-scheduler" className="content-internal-link">Distributed Job Scheduler</Link> establishes the core primitives: priority queuing, DAG dependency counters, lease based execution, and deduplication. This CI/CD architecture applies those primitives to developer workflows, adding YAML compilation, matrix expansion, ephemeral runner lifecycle management, and artifact caching. For long running, multi hour deployment workflows with compensation logic, compare this with <Link prefetch={false} href="/system-design/problems/103-workflow-orchestration-temporal" className="content-internal-link">Workflow Orchestration (Temporal)</Link>.
            </p>
          </section>
          <section>
            <h3>Relationship to Secrets Management and KMS</h3>
            <p>
              Runners never embed credentials in container images or repository configuration. At job startup, the control plane retrieves scoped secrets from <Link prefetch={false} href="/system-design/problems/116-secrets-manager-kms" className="content-internal-link">Secrets Manager & KMS</Link> alongside short lived cloud credentials exchanged through OIDC. All dynamic leases terminate automatically during runner teardown, and fork pull requests from external contributors receive an empty secret scope to prevent exfiltration.
            </p>
          </section>
          <section>
            <h3>Merge Queue (Staff Extension)</h3>
            <p>
              High traffic repositories serialize merges targeting main branches: pull requests enter a merge queue where pipelines run against speculative merge commits, automatically merging upon success. This prevents scenarios where individually green pull requests break the main branch due to concurrent merges. Merge queues operate as high priority concurrency groups. Each queued merge is tested against a speculative merge commit and must be revalidated if the target branch advances before the final merge.
            </p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute interview structure</strong>
                <ul className="minute-cut-list">
                  <li>Clarify system boundary with code hosting platforms (5 min)</li>
                  <li>Architecture flow: webhooks, compiler, DAG scheduler, queues, and runners (6 min)</li>
                  <li>Fleet capacity estimation using Little&apos;s Law: 500K concurrent across 30 minutes (5 min)</li>
                  <li>Lease management and idempotent deployment steps (5 min)</li>
                  <li>Runtime secrets injection via OIDC and fork security protections (4 min)</li>
                </ul>
              </li>
              <li>Explain the boundary separating Git repository hosting from CI/CD execution engines.</li>
              <li>Illustrate the core pipeline progression from webhook trigger to ephemeral runner execution.</li>
              <li>Size the runner fleet using Little&apos;s Law, emphasizing compute fleet scale over database volume.</li>
              <li>Detail lease renewal mechanics, stale attempt protection, and stable idempotency keys for deployment side effects.</li>
              <li>Describe runtime secret injection through OIDC federation, highlighting untrusted fork safeguards.</li>
              <li>Address multi tenant fairness algorithms to prevent noisy neighbors from starving queue capacity.</li>
              <li>Highlight the architectural necessity of isolated ephemeral sandboxes rather than persistent shared hosts.</li>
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
            <h3>Ephemeral vs Reusable Runners</h3>
            <p>
              Ephemeral runners destroy the virtual machine or container immediately after job completion, providing strong isolation, reducing cross job credential leakage, and preventing dirty workspace state at the expense of higher cold start provisioning latency. Reusable persistent runners eliminate provisioning delays but introduce substantial risks of leftover filesystem state and credential residue, making them acceptable only for single tenant self hosted deployments with rigorous cleanup automation. Managed CI/CD platforms commonly use ephemeral sandboxes for hosted tiers.
            </p>
          </section>
          <section>
            <h3>Warm Pool Sizing</h3>
            <p>
              Maintaining a larger warm pool of pre started runner instances minimizes queue wait times and enhances developer feedback, but incurs continuous idle compute costs. Sizing warm pools to approximately 10% of peak concurrency provides a balanced baseline, with dynamic tuning based on regional provisioning latency. Platforms optimize cost by using spot or preemptible instances for low priority batch workloads while reserving reliable on-demand instances for critical merge queues.
            </p>
          </section>
          <section>
            <h3>Centralized vs Distributed Schedulers</h3>
            <p>
              A centralized leader elected scheduler simplifies DAG state consistency and atomic dependency decrements. Sharding scheduler workers by repository ID scales throughput past 25M jobs per day, but complicates cross repository dependency tracking in large monorepos. Best practice begins with centralized leader elected scheduling and transitions to repository partitioned scheduling when database write throughput on job state transitions reaches limits, following <Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">Replication, Failover, and Leader Election</Link>.
            </p>
          </section>
          <section>
            <h3>Artifact Retention vs Storage Cost</h3>
            <p>
              Retaining build outputs for 90 days assists historical debugging and compliance audits, but drives petabyte-scale storage costs. Enforcing a 7-day retention period for build artifacts and 30 days for execution logs balances operational needs with storage budgets. Issuing presigned URLs for direct uploads to <Link prefetch={false} href="/system-design/problems/87-blob-storage-s3" className="content-internal-link">Blob Storage (S3)</Link> avoids saturating control plane network bandwidth.
            </p>
          </section>
          <section>
            <h3>Matrix Fan-Out Limits</h3>
            <p>
              Unconstrained matrix declarations can generate thousands of job combinations, overwhelming tenant concurrency quotas and queue capacity. Production systems enforce compile time thresholds on the Cartesian product (such as a maximum of 256 generated jobs per pipeline run) while offering dynamic matrix generation from script outputs protected by approval gates.
            </p>
          </section>
          <section>
            <h3>Self Hosted vs Hosted Runners</h3>
            <p>
              Hosted runners grant the platform complete control over sandboxing, security enforcement, and elasticity, but require the provider to absorb compute expenses. For untrusted multi tenant workloads, hardened VM or microVM isolation is preferred when stronger isolation than a shared kernel can provide is required. Self-hosted runners offload infrastructure costs to customers while reducing provider visibility into environment security. Hybrid architectures represent the standard for enterprise workloads, where public tests execute on hosted runners and sensitive production deployments run on self hosted agents within private virtual networks.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
