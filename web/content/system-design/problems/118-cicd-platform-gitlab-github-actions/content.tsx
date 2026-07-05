import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, pipelineDagAscii, runnerLifecycleAscii } from "./ascii";

const capacityRows = [
  { metric: "Pipelines triggered / day", calculation: "Given", value: "5M" },
  { metric: "Avg jobs per pipeline", calculation: "Stages + matrix (~5 jobs typical)", value: "~5" },
  { metric: "Total job executions / day", calculation: "5M × 5", value: "~25M" },
  { metric: "Avg job duration", calculation: "Given", value: "30 min" },
  { metric: "Peak concurrent jobs", calculation: "Given", value: "500K" },
  { metric: "Peak job completion rate (Little's Law)", calculation: "500K ÷ 1800s", value: "~278 jobs/sec" },
  { metric: "Avg job dispatch rate", calculation: "25M ÷ 86400", value: "~289 jobs/sec" },
  { metric: "Peak dispatch rate (3× avg)", calculation: "289 × 3", value: "~870 jobs/sec" },
  { metric: "Runner fleet at peak", calculation: "1 ephemeral runner per concurrent job", value: "~500K VMs/containers" },
  { metric: "Warm pool (pre-provisioned)", calculation: "~10% of peak for latency", value: "~50K idle runners" },
  { metric: "Log volume / day", calculation: "25M jobs × 5 MB avg logs", value: "~125 TB/day" },
  { metric: "Artifact storage (7-day retention)", calculation: "20% jobs × 100 MB × 25M × 7/1", value: "~3.5 PB (tiered to cold)" },
  { metric: "Docker layer cache", calculation: "Shared per org; ~500 GB hot per large tenant", value: "~50 PB aggregate" },
  { metric: "Pipeline metadata (PostgreSQL)", calculation: "25M jobs × 2 KB rows + DAG edges", value: "~50 GB/day (partitioned)" },
  { metric: "Kafka queue throughput", calculation: "870 dispatch/sec × 4 KB payload", value: "~3.5 MB/sec peak ingress" },
];

const ftRows = [
  {
    concern: "Runner crash mid-job",
    solution:
      "Lease-based execution (#28): heartbeat every 60s extends Redis lease. On expiry, job → queued with retry_count++. Idempotent deploy steps use idempotency_key (#34). Max 3 retries with exponential backoff. Logs flushed incrementally to S3 so partial output is preserved.",
  },
  {
    concern: "Noisy neighbor — one tenant floods queue",
    solution:
      "Fair-share scheduling: weighted token bucket per tenant_id. Max concurrent jobs per org (default 500). Priority lanes: P0 (merge queue) > P1 (default) > P2 (scheduled). Aging promotes starved P2 jobs after 2h wait. Kafka partitions keyed by tenant for isolation.",
  },
  {
    concern: "DAG deadlock — circular needs: dependency",
    solution:
      "Pipeline compiler validates acyclic graph at parse time (topological sort). Runtime: if parent FAILED and !allow_failure, mark dependents SKIPPED. Stale RUNNING parent with expired lease → FAILED → cascade. Admin API to force-skip blocked job.",
  },
  {
    concern: "Secret leaked in build logs",
    solution:
      "Secrets from #116 injected as masked env vars — log scrubber redacts patterns before S3 upload. Never echo $SECRET in scripts (document in runner SDK). Short-lived OIDC tokens (15 min) instead of long-lived cloud keys. Revoke lease on job teardown regardless of outcome.",
  },
  {
    concern: "Artifact store exhaustion",
    solution:
      "Per-repo quota (100 GB default). TTL policies: artifacts 7 days, logs 30 days. Compression (zstd) on upload. Lifecycle rules move to Glacier after 7 days. Large artifacts (>1 GB) use multipart presigned URLs — runner uploads direct to S3, bypass control plane.",
  },
  {
    concern: "Scheduler control plane outage",
    solution:
      "Stateless API + durable PostgreSQL (#23 WAL). In-flight jobs on runners continue until lease expires. Kafka retains undispatched jobs (RF=3). Standby scheduler via leader election (#08). RTO < 60s; no duplicate dispatch via dispatch lock + idempotency key (#34).",
  },
  {
    concern: "Malicious pipeline YAML (crypto miner)",
    solution:
      "Sandbox: no privileged containers, egress allowlist per job label, CPU/memory limits. Untrusted forks: secrets not injected on pull_request from fork. Manual approval gate for deploy stages. Resource quotas per tenant; anomaly detection on runner CPU/network.",
  },
];

const kafkaEventDesign = `Topic: pipeline-events
  Partitions: 256 (partition by repo_id — ordering per repo)
  Retention: 30 days
  Events: pipeline.created, pipeline.started, job.queued, job.started, job.completed,
          job.failed, job.cancelled, artifact.uploaded
  Payload: { event_id, tenant_id, repo_id, pipeline_id, job_id, status, trace_id (#29) }

Topic: jobs.dispatch (priority lanes)
  jobs.dispatch.p0  — merge queue, protected branch (32 partitions)
  jobs.dispatch.p1  — default push/PR (128 partitions, key=tenant_id)
  jobs.dispatch.p2  — scheduled/nightly (64 partitions)

Consumer: Runner Fleet Manager — scales pool per queue depth
Consumer: Webhook fanout — notify #107 integrations, Slack, deployment APIs
Consumer: Metrics indexer — queue wait time, success rate per repo (#33)

DLQ: jobs.dispatch.dlq — alert on any message; manual replay console`;

const webhookTriggerFlow = `Git push triggers pipeline (#107 → #118 boundary):

  1. Developer: git push origin feature-branch
  2. #107 Gitaly: receive-pack updates ref → post-receive hook
  3. #107 Kafka: publish git.push_event { repo_id, ref, sha, actor, event_type }
  4. #118 Webhook Ingestor consumes push_event:
     a. Match branch filter (e.g. refs/heads/main, refs/heads/feature/*)
     b. Load pipeline config from repo (.gitlab-ci.yml / .github/workflows/ci.yaml)
     c. Compile YAML → DAG of jobs (stages, needs, matrix, if: conditions)
     d. INSERT pipeline_run + job rows (status=PENDING)
     e. Enqueue root jobs (no needs) to jobs.dispatch.p1
  5. Scheduler dispatches when runner available + deps satisfied
  6. Status callbacks: PATCH pipeline status back to #107 commit checks API

PR events: pull_request.opened/synchronize → same flow with merge ref SHA
Manual: POST /repos/{id}/pipelines { ref, variables } — skips webhook`;

const secretsInjectionFlow = `Runtime secrets injection (#116 integration):

  Runner startup (before any user script):
  1. Runner presents OIDC JWT: { sub: "repo:org/app:ref:refs/heads/main", aud: "cicd" }
  2. Control plane validates JWT → maps to secret scope: repo/org/app/env:production
  3. Batch fetch from #116: GET /v1/secrets/runtime?scope=...&ttl=1800
     - DB password (dynamic lease 30 min)
     - NPM_TOKEN (static, masked)
     - AWS_ROLE_ARN → exchange OIDC for STS creds (no stored AWS keys)
  4. Inject as env vars in runner process namespace (memfd, never written to disk)
  5. Log scrubber registers secret values for redaction
  6. On job end (success/fail/cancel): DELETE /v1/dynamic/leases/* + zeroize env

Fork PRs from untrusted contributors: secrets scope = empty; only GITHUB_TOKEN read-only`;

const fairShareScheduling = `Multi-tenant fair scheduling:

Per-tenant limits (PostgreSQL + Redis counters):
  max_concurrent_jobs: 500 (enterprise: 5000)
  max_queue_depth: 2000
  weight: 1 (free) | 10 (paid) | 100 (enterprise)

Dispatch score (Redis ZSET queue:tenant:{id}):
  score = priority × 1e15 + (now - enqueue_time) × weight + job_id
  → higher priority first; within priority, weighted FIFO with aging

Global coordinator (every 1s):
  1. For each tenant with queued jobs: pop up to (weight × fair_share_slot) jobs
  2. fair_share_slot = total_available_runners / sum(active_tenant_weights)
  3. P0 jobs bypass fair-share (reserved 20% runner capacity)

Starvation: if job.wait_time > 2h and priority=P2 → promote to P1`;

const commonApiErrors = buildApiErrors(["queue"], [
  "403 Forbidden: pipeline blocked — fork from untrusted contributor or branch protection",
  "410 Gone: pipeline run cancelled or job lease expired",
  "422 Unprocessable Entity: invalid pipeline YAML — cyclic needs: dependency detected",
]);

export const content: ProblemContent = {
  slug: "118-cicd-platform-gitlab-github-actions",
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
        "Webhook from #107 → compile YAML → DAG scheduler (#28) → ephemeral runners. Job queue in Kafka, state in PostgreSQL, artifacts in S3.",
      arch50:
        "Add matrix builds, needs/dependencies, fair-share multi-tenant scheduling, secrets injection via #116, Docker layer cache, autoscaling runner fleet.",
      arch75:
        "Staff: 500K concurrent jobs sizing, lease recovery, fork security, OIDC-to-cloud, idempotent deploys (#34), compare with #103 Temporal for long workflows.",
    },
    preamble: {
      prompt:
        "Design a CI/CD platform (GitLab CI / GitHub Actions style) for 5M pipelines per day, 500K peak concurrent jobs, and 30-minute average job duration. Support pipeline DAGs (stages, jobs, matrix builds, needs/dependencies), an autoscaling ephemeral runner fleet, work queues with fair multi-tenant scheduling, artifact storage with Docker layer caching, and secure secrets injection at runtime. Pipelines are triggered by git push/PR webhooks from #107.",
      clarifyingQuestions: [
        {
          question: "Is git hosting in scope, or only CI/CD?",
          why: "#107 covers Git storage, push/pull, and PRs. This problem is CI/CD depth only — you consume push/PR events via webhooks, not redesign Gitaly.",
        },
        {
          question: "Hosted runners vs self-hosted agents?",
          why: "Hosted ephemeral VMs are the default scale path (500K concurrent). Self-hosted agents register long-lived and poll for jobs — simpler but customer manages isolation.",
        },
        {
          question: "Exactly-once or at-least-once job execution?",
          why: "At-least-once dispatch with idempotent deploy steps (#34) is the production model. True exactly-once is impossible across runner crashes.",
        },
        {
          question: "How are secrets provided to jobs?",
          why: "Integrate #116 — short-lived dynamic creds and OIDC-to-cloud IAM. Never store secrets in pipeline YAML or runner images.",
        },
        {
          question: "What breaks first at 500K concurrent jobs?",
          why: "Runner fleet capacity and fair-share scheduling — not the API. Size compute pool, queue depth, and autoscaling signals before optimizing YAML parsing.",
        },
      ],
      inScope: [
        "Pipeline definition (YAML) compilation into executable DAG",
        "Webhook triggers from #107 push/PR events",
        "Job scheduling with stages, needs, matrix fan-out",
        "Ephemeral runner fleet with autoscaling and isolation",
        "Work queue (Kafka/Redis) with priority and fair-share scheduling",
        "Artifact store (S3) and Docker layer caching",
        "Secrets injection at runtime via #116 and OIDC to cloud providers",
        "Job leasing, heartbeat, retry, and cancellation",
      ],
      outOfScope: [
        "Git object storage and receive-pack (#107 — reference for clone source)",
        "Issue tracking, code review UI, and merge conflict resolution (#107)",
        "Building a container orchestrator (use Kubernetes/EKS under the hood)",
        "Full secrets manager design (#116 — integrate via runtime API)",
      ],
      assumptions: [
        "5M pipelines/day, ~25M job executions/day, 500K peak concurrent jobs",
        "Average job duration 30 min; ephemeral runner per concurrent job",
        "Pipeline config lives in repo (.gitlab-ci.yml / .github/workflows/)",
        "At-least-once job dispatch; idempotent deploy steps via idempotency keys (#34)",
        "Multi-tenant SaaS with per-org concurrency limits and fair scheduling",
      ],
    },
    probes: [
      {
        question: "How does a git push in #107 trigger a pipeline here?",
        answer: webhookTriggerFlow,
        level: "senior",
      },
      {
        question: "Explain pipeline DAG execution with stages, needs, and matrix builds.",
        answer:
          "Compiler parses YAML into a DAG. Stages impose sequential barriers (all jobs in stage N complete before stage N+1 is eligible). needs: creates explicit edges — job B waits for job A even across stages. Matrix: one job definition expands to N parallel jobs (e.g., node 18/20/22). Scheduler maintains per-job state: PENDING → READY → QUEUED → RUNNING → SUCCEEDED/FAILED/SKIPPED. READY when all needs: parents SUCCEEDED. Redis dep counter pattern from #28: SET deps:job_B 2; parent completion DECR; at 0 enqueue. Matrix fan-out at compile time creates job IDs like test:node18. fail_fast: first matrix failure cancels siblings.",
        level: "senior",
      },
      {
        question: "How do you size and autoscale the runner fleet for 500K concurrent jobs?",
        answer:
          "Little's Law: at 30 min avg duration, 500K concurrent ≈ 278 job starts/sec sustained at peak. Each concurrent job needs an isolated runner (1:1 for security). Peak fleet: 500K VMs. Warm pool: pre-provision ~50K runners (10%) to absorb burst without 90s cold start. Autoscaler watches Kafka consumer lag (jobs.dispatch.*) and queue depth per priority. Scale-up: add nodes to K8s runner namespace when lag > 1000 for 2 min. Scale-down: drain idle runners after 15 min (never kill RUNNING). Cost control: spot/preemptible instances for P2 batch jobs; on-demand for P0 merge queue. Self-hosted runners are customer capacity — do not count toward hosted pool.",
        level: "staff",
      },
      {
        question: "How does job leasing prevent duplicate execution?",
        answer:
          "Dispatch: scheduler SET job:lease:{job_id} {runner_id} NX EX 1800. Only winner runs. Runner PATCH heartbeat every 60s → EXPIRE extends lease. On complete: DEL lease, UPDATE status=SUCCEEDED. Crash: lease expires → reaper marks RUNNING→RETRY, re-enqueues with idempotency_key (#34) so deploy step skips if already applied. Compare #28 fencing tokens for deploy jobs that call external APIs. Duplicate dispatch from Kafka rebalance prevented by lease NX — second runner gets 409 on claim.",
        level: "senior",
      },
      {
        question: "How are secrets injected without leaking to logs or forks?",
        answer: secretsInjectionFlow,
        level: "staff",
      },
      {
        question: "Design fair-share scheduling across 100K tenants.",
        answer: fairShareScheduling,
        level: "staff",
      },
      {
        question: "How does Docker layer caching work across ephemeral runners?",
        answer:
          "Cache key = hash(base_image + lockfiles + cache:paths config). On job start: runner downloads cache archive from S3 (org-scoped prefix). On success: upload new layers if cache:paths changed. Content-addressable blobs — dedupe across repos in same org. Stale cache: max 7-day TTL; branch-specific key suffix for PR isolation. Trade-off: cache restore adds 10–30s but saves 5+ min on npm install. Large monorepos: scoped cache per service directory. Eviction: LRU per org quota (500 GB hot).",
        level: "senior",
      },
      {
        question: "What is the relationship to #28 Distributed Job Scheduler?",
        answer:
          "#28 is the generic scheduler primitive (cron, priority queues, DAG counters, leases). #118 is the CI/CD product layer on top: YAML compiler, git-aware triggers from #107, runner fleet, artifacts, and secrets. Reuse #28 patterns — do not rebuild a scheduler from scratch. CI-specific additions: matrix fan-out, environment gates (staging→prod), branch protection integration, and per-repo concurrency groups.",
        level: "staff",
      },
      {
        question: "What is the first thing that breaks at 10× traffic?",
        answer:
          "Runner compute capacity — 5M concurrent jobs is 10× current peak. Queue depth explodes before PostgreSQL or Kafka fail. Fix: regional runner pools, aggressive autoscaling on lag, P2 job deferral, and per-tenant hard caps. Second bottleneck: artifact S3 egress during parallel uploads — presigned direct upload bypasses control plane. Third: scheduler hot spots on popular repos — shard pipeline state by repo_id.",
        level: "senior",
      },
    ],
    evolution: [
      {
        phase: "Phase 1 — Single-queue Jenkins-style",
        description:
          "Jenkins masters with static agents. Jobs in PostgreSQL queue. Polling runners. No DAG — sequential freestyle jobs. Webhook from #107 triggers build.",
        components: ["Jenkins master", "Static agents", "PostgreSQL queue", "S3 artifacts"],
        trigger: "Queue backlog hours long; no isolation; static fleet cannot reach 500K concurrent",
      },
      {
        phase: "Phase 2 — DAG scheduler + ephemeral runners",
        description:
          "YAML pipeline compiler. Kafka priority queues (#17). Ephemeral K8s pods per job. Lease-based dispatch (#28). Secrets via #116 runtime API. Fair-share per tenant.",
        components: [
          "Pipeline compiler",
          "DAG scheduler",
          "Kafka dispatch",
          "K8s runner fleet",
          "S3 artifacts + cache",
        ],
        trigger: "500K concurrent jobs; multi-region; enterprise isolation requirements",
      },
      {
        phase: "Phase 3 — Global CI/CD platform",
        description:
          "Regional control planes with global queue coordinator. Warm runner pools per region. OIDC federation to AWS/GCP/Azure. GPU runner pools. Merge queue (serializes PRs to main). Integration with #103 Temporal for multi-hour release workflows.",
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
          metric: "Pipeline trigger latency (webhook → first job queued)",
          target: "< 5s p99",
          rationale: "Push-to-CI feedback loop must feel instant",
        },
        {
          metric: "Job dispatch correctness",
          target: "Zero duplicate side-effect deploys (#34)",
          rationale: "Double deploy to production is a P0 incident",
        },
        {
          metric: "Runner fleet availability",
          target: "99.9% — jobs not stuck > 15 min waiting for runner",
          rationale: "CI unavailable halts all engineering velocity",
        },
        {
          metric: "Artifact durability",
          target: "99.999999999% (11 nines) — S3 standard",
          rationale: "Release binaries and test reports must not be lost",
        },
      ],
      incidents: [
        {
          scenario: "Kafka dispatch lag — 50K jobs queued, 2h wait",
          detection: "Consumer lag alert; p99 queue_wait > 30 min; developer complaints",
          mitigation:
            "Scale runner fleet 2×; defer P2 scheduled jobs; enable spot burst pool; communicate ETA per tenant; temporary raise concurrency caps for paying customers",
        },
        {
          scenario: "Secrets leaked in public fork PR build log",
          detection: "Automated secret scanner on log upload; user report",
          mitigation:
            "Rotate all secrets in scope immediately (#116); purge log from S3; disable secrets on fork PRs globally; post-mortem on scrubber gap",
        },
        {
          scenario: "Runner pool exhaustion — autoscaler stuck",
          detection: "queue_depth rising; runner_available = 0 for 10 min",
          mitigation:
            "Manual scale-up; fail open warm pool reserve; cancel lowest-priority P2 jobs; page infra; check cloud quota limits",
        },
        {
          scenario: "Duplicate production deploy from retried job",
          detection: "Two deploy records with same commit SHA; #34 reconciliation alert",
          mitigation:
            "Halt deploy queue; verify idempotency_key on deploy step; audit lease/retry logs; fix worker that skipped idempotency check",
        },
      ],
      costDrivers: [
        "Runner compute (500K concurrent VMs — dominant cost at ~$0.01/min × 30 min × volume)",
        "S3 artifact + log storage (125 TB/day logs — lifecycle to cold tier critical)",
        "Docker layer cache storage and egress",
        "Kafka cluster for dispatch topics",
        "Warm pool idle runners (10% pre-provisioned capacity)",
      ],
      multiRegion:
        "Control plane active-active per region. Pipeline state in regional PostgreSQL with repo_id affinity — run jobs in same region as #107 git shard when possible (clone latency). Global queue coordinator for cross-region spillover when regional pool saturated. Artifacts in regional S3 with optional cross-region replication for DR.",
    },
  } as any,
  title: "Design a CI/CD Platform (GitLab CI / GitHub Actions)",
  order: 118,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer whether git hosting (#107) is in scope — it is not. Clarify ephemeral runner isolation, DAG scheduling with <code>needs:</code> dependencies, secrets injection via #116, and fair-share scheduling across tenants.</p>
          <ul>
          <li>
            <strong>Pipeline definition</strong>: Parse <code>.gitlab-ci.yml</code> / GitHub Actions workflow
            YAML into an executable DAG of jobs with stages, <code>needs:</code> dependencies, and{" "}
            <code>if:</code> conditions
          </li>
          <li>
            <strong>Triggers</strong>: Start pipelines on git push, pull request, tag, schedule (cron), and
            manual API — consuming webhook events from <strong>#107</strong>
          </li>
          <li>
            <strong>Matrix builds</strong>: Fan out one job definition across an axis (OS, language version,
            shard index)
          </li>
          <li>
            <strong>Job execution</strong>: Dispatch jobs to ephemeral runners; stream logs; support cancel,
            retry, and timeout
          </li>
          <li>
            <strong>Runner fleet</strong>: Hosted ephemeral VMs/containers with autoscaling; optional
            self-hosted agent registration
          </li>
          <li>
            <strong>Artifacts</strong>: Upload/download build outputs between jobs and after pipeline
            completion (S3-backed)
          </li>
          <li>
            <strong>Cache</strong>: Docker layer and dependency cache (npm, Maven) shared across runs per
            repository/org
          </li>
          <li>
            <strong>Secrets & variables</strong>: Inject runtime secrets via <strong>#116</strong>; support
            OIDC federation to cloud IAM without stored long-lived keys
          </li>
          <li>
            <strong>Status reporting</strong>: Report commit check status back to <strong>#107</strong> (pass/fail
            per job and pipeline)
          </li>
          <li>
            <strong>Multi-tenant fair scheduling</strong>: Per-org concurrency limits, priority lanes, and
            queue fairness across tenants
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
          <p>Your interviewer will stress-test runner fleet sizing with Little&apos;s Law — 500K concurrent jobs at 30-minute average duration is the dominant cost line, not the control plane. Fork PR secret handling and idempotent deploys (#34) are security probes they raise immediately.</p>
          <ul>
          <li>
            <strong>Scale</strong>: 5M pipelines/day, ~25M job runs/day, 500K peak concurrent jobs
          </li>
          <li>
            <strong>Isolation</strong>: Each job runs in a fresh sandbox — no cross-job filesystem, network, or
            secret leakage
          </li>
          <li>
            <strong>Reliability</strong>: At-least-once dispatch with idempotent side effects (#34); no lost
            pipeline definitions
          </li>
          <li>
            <strong>Latency</strong>: Webhook-to-first-job-queued &lt; 5s p99; P0 queue wait &lt; 60s p99
          </li>
          <li>
            <strong>Availability</strong>: 99.9% for job dispatch path — CI outage blocks all releases
          </li>
          <li>
            <strong>Security</strong>: No secrets on fork PRs from untrusted contributors; log masking; OIDC
            short-lived cloud credentials
          </li>
          <li>
            <strong>Observability</strong>: Distributed tracing per pipeline (#29); metrics on queue depth, runner
            utilization, success rate per repo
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
          <p>Runner fleet RAM-hours dominate cost — Little&apos;s Law links concurrent jobs, duration, and dispatch rate. Log volume (125 TB/day) must stream direct to S3; the control plane never proxies log bytes.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            Runner fleet dominates cost: 500K concurrent × 30 min avg × ephemeral pricing. Control plane
            (PostgreSQL + Kafka) is comparatively small — ~870 jobs/sec peak dispatch fits 128 Kafka partitions
            with headroom. Log ingestion (125 TB/day) streams direct to S3 via runner presigned URLs; control
            plane never proxies log bytes. Artifact storage uses 7-day hot tier + Glacier lifecycle to control the
            ~3.5 PB retained footprint.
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
            Draw the boundary with <strong>#107</strong> first: git hosting publishes <code>git.push_event</code>; this system consumes it. The webhook ingestor compiles pipeline YAML into a DAG and hands ready jobs to a scheduler built on <strong>#28</strong> patterns.
          </p>
          <p>
            Runners are ephemeral — one isolated VM or container per job, destroyed on teardown. They fetch secrets from <strong>#116</strong> at runtime via OIDC-scoped tokens, upload artifacts and logs direct to <strong>S3</strong> via presigned URLs, and report status back so #107 can update commit checks.
          </p>
          <p>
            I draw four stages: trigger and compile, DAG scheduler with dependency counters, priority Kafka queues with fair-share across tenants, and an autoscaling runner fleet with lease-based dispatch. At-least-once is fine; idempotent deploy steps (#34) are not optional.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Size runners before YAML details: &quot;500K concurrent × 30 min average — that is the fleet, not PostgreSQL.&quot; If they ask double deploy, walk lease NX plus idempotency_key on the deploy step.</p>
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
          <p>Next we walk through each box. Webhook → compiler → scheduler → runner is the spine — matrix fan-out and fair-share are where staff depth lives.</p>
          <section>
            <p>Push events from #107 are idempotent — duplicate webhooks must not create duplicate pipeline runs.</p>
            <h3>1. Webhook Ingestor (#107 integration)</h3>
            <CodeBlock language="text" code={webhookTriggerFlow} />
            <p>
              Idempotent ingest: dedup key = <code>repo_id + event_type + delivery_id</code> (#34). Duplicate
              webhooks from #107 do not create duplicate pipeline runs.
            </p>
          </section>

          <section>
            <p>YAML compiles to a DAG at trigger time — validate acyclic <code>needs:</code> before any job enqueues.</p>
            <h3>2. Pipeline Compiler (YAML → DAG)</h3>
            <ul>
              <li>
                <strong>Parse</strong>: Load config from repo at trigger SHA (via #107 internal API — not
                public git clone)
              </li>
              <li>
                <strong>Validate</strong>: Acyclic <code>needs:</code> graph; known image/runner labels; secret
                references exist in #116 scope
              </li>
              <li>
                <strong>Expand</strong>: Matrix fan-out, <code>include:</code> templates, environment inheritance
              </li>
              <li>
                <strong>Persist</strong>: <code>pipeline_runs</code> + <code>jobs</code> rows with adjacency
                edges in <code>job_dependencies</code>
              </li>
              <li>
                <strong>Enqueue</strong>: Jobs with zero unsatisfied deps → READY → Kafka dispatch topic
              </li>
            </ul>
          </section>

          <section>
            <p>Redis dependency counters (#28) decide when a job becomes READY — stages impose implicit barriers between groups.</p>
            <h3>3. DAG Scheduler (#28 patterns) ⭐</h3>
            <ul>
              <li>
                <strong>State machine</strong>: PENDING → READY → QUEUED → RUNNING → SUCCEEDED | FAILED |
                SKIPPED | CANCELLED
              </li>
              <li>
                <strong>Dependency resolution</strong>: Redis <code>DECR deps:{"{child}"}</code> on parent
                success; enqueue at 0
              </li>
              <li>
                <strong>Stage barriers</strong>: Implicit deps between stages — all stage N jobs must complete
                before stage N+1 jobs become eligible
              </li>
              <li>
                <strong>Failure propagation</strong>: Parent FAILED → children SKIPPED unless{" "}
                <code>allow_failure: true</code>
              </li>
              <li>
                <strong>Concurrency groups</strong>: <code>concurrency: deploy-prod</code> — only one active job
                per group per branch (mutex via #29 distributed lock)
              </li>
            </ul>
          </section>

          <section>
            <p>Priority lanes and execution leases prevent duplicate side effects — dispatch lock before Kafka publish, lease NX on claim.</p>
            <h3>4. Work Queue & Job Leasing (#17) ⭐</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
            <ul>
              <li>
                <strong>Dispatch lock</strong>: <code>SET job:dispatch:{"{id}"} NX EX 60</code> before Kafka
                publish — prevents double enqueue on scheduler failover
              </li>
              <li>
                <strong>Execution lease</strong>: Runner claims with <code>SET job:lease:{"{id}"} NX EX 1800</code>
                ; heartbeat extends
              </li>
              <li>
                <strong>Reaper</strong>: Scans RUNNING jobs with expired lease every 30s → requeue or fail per
                retry policy
              </li>
            </ul>
          </section>

          <section>
            <p>Weighted fair-share stops one tenant from starving the queue — P0 merge jobs reserve dedicated runner capacity.</p>
            <h3>5. Fair-Share Queue Manager ⭐</h3>
            <CodeBlock language="text" code={fairShareScheduling} />
          </section>

          <section>
            <p>Autoscaling follows Kafka consumer lag — warm pool hides provision latency for P0 feedback loops.</p>
            <h3>6. Runner Fleet Manager</h3>
            <ul>
              <li>
                <strong>Ephemeral model</strong>: One K8s pod / VM per job — destroyed after teardown (GitHub
                Actions model)
              </li>
              <li>
                <strong>Warm pool</strong>: ~10% of peak capacity pre-started to hide provisioning latency
              </li>
              <li>
                <strong>Autoscaling</strong>: HPA on runner Deployment sized by Kafka consumer lag
              </li>
              <li>
                <strong>Self-hosted</strong>: Long-lived agent registers with token; polls{" "}
                <code>GET /jobs/claim</code> — customer provides compute and network isolation
              </li>
              <li>
                <strong>Labels</strong>: <code>runs-on: [linux, gpu, large]</code> — scheduler matches job
                requirements to runner pool
              </li>
            </ul>
          </section>

          <section>
            <p>Secrets never live in images or YAML — OIDC-scoped fetch from #116, zeroized on job teardown; fork PRs get empty scope.</p>
            <h3>7. Secrets Injection (#116) ⭐</h3>
            <CodeBlock language="text" code={secretsInjectionFlow} />
          </section>

          <section>
            <p>Artifacts and logs bypass the control plane — presigned S3 upload with chunked log flush survives runner crash.</p>
            <h3>8. Artifact Store & Docker Cache (#87)</h3>
            <ul>
              <li>
                <strong>Artifacts</strong>: Runner uploads via presigned PUT to{" "}
                <code>s3://artifacts/{"{tenant}"}/{"{pipeline_id}"}/{"{job_id}"}/</code>
              </li>
              <li>
                <strong>Inter-job pass</strong>: Downstream job downloads upstream artifacts by pipeline_id +
                job name
              </li>
              <li>
                <strong>Cache</strong>: Content-keyed blobs; restore at job start, save on success if paths
                changed
              </li>
              <li>
                <strong>Logs</strong>: Chunked upload every 5s during execution — survives runner crash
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
          <p>Runners claim work with a lease token — heartbeat extends the lease; status PATCH releases it. Manual pipeline trigger and internal #107 webhook ingest share the same compiler path; idempotency keys dedup duplicate events.</p>
          <section>
            <h3>Trigger Pipeline (manual)</h3>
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
  "status": "pending",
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
  "lease_token": "lease_secret",
  "steps": [
    { "name": "checkout", "script": "git clone ..." },
    { "name": "test", "script": "npm test" }
  ],
  "secrets_endpoint": "/v1/jobs/job_uuid/secrets",
  "artifact_upload_url": "https://s3.../presigned",
  "timeout_seconds": 1800
}

Response: 204 No Content (no jobs — poll again in 3s)`}
            />
          </section>
          <section>
            <h3>Report Job Status</h3>
            <CodeBlock
              language="http"
              code={`PATCH /v1/jobs/{job_id}
Authorization: Bearer <lease_token>

{
  "status": "success",
  "conclusion": "passed",
  "duration_ms": 342000,
  "outputs": { "image_tag": "app:v1.2.3" }
}

# Heartbeat (extends lease):
PATCH /v1/jobs/{job_id}/heartbeat

# Stream logs (chunked):
PUT /v1/jobs/{job_id}/logs
Content-Type: application/octet-stream
X-Log-Offset: 65536`}
            />
          </section>
          <section>
            <h3>Webhook Ingest (internal, from #107)</h3>
            <CodeBlock
              language="http"
              code={`POST /v1/internal/git-events
X-Git-Event-Delivery: delivery_uuid
X-Git-Event-Type: push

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
            <h3>PostgreSQL: Pipelines & Jobs</h3>
            <CodeBlock
              language="sql"
              code={`CREATE TABLE pipeline_runs (
    pipeline_id     UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL,
    repo_id         UUID NOT NULL,
    ref             VARCHAR(512) NOT NULL,
    sha             CHAR(40) NOT NULL,
    status          VARCHAR(16) NOT NULL,  -- pending, running, success, failed, cancelled
    trigger_type    VARCHAR(32) NOT NULL, -- push, pull_request, schedule, manual
    created_at      TIMESTAMPTZ NOT NULL,
    started_at      TIMESTAMPTZ,
    finished_at     TIMESTAMPTZ,
    INDEX idx_repo_status (repo_id, created_at DESC)
);

CREATE TABLE jobs (
    job_id          UUID PRIMARY KEY,
    pipeline_id     UUID NOT NULL REFERENCES pipeline_runs(pipeline_id),
    tenant_id       UUID NOT NULL,
    name            VARCHAR(256) NOT NULL,
    stage           VARCHAR(128),
    status          VARCHAR(16) NOT NULL,
    runner_label    VARCHAR(64),
    idempotency_key VARCHAR(256),          -- #34 deploy dedup
    lease_runner_id UUID,
    lease_expires   TIMESTAMPTZ,
    retry_count     INT DEFAULT 0,
    started_at      TIMESTAMPTZ,
    finished_at     TIMESTAMPTZ,
    UNIQUE (pipeline_id, name)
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
            <h3>Redis: Leases & Fair-Share Queues</h3>
            <CodeBlock
              language="text"
              code={`job:lease:{job_id}           -> runner_id, TTL = job_timeout + buffer
job:dispatch:{job_id}        -> scheduler_id, TTL 60s (dedup dispatch)
deps:{child_job_id}          -> int counter (unsatisfied parent count)
queue:tenant:{tenant_id}     -> ZSET of job_ids (fair-share ordering)
tenant:running:{tenant_id}   -> int concurrent job count
concurrency:{group_key}      -> distributed lock (#29) for mutex groups`}
            />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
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
            <h3>Relationship to #107 Code Hosting</h3>
            <p>
              <strong>#107</strong> owns git storage, push/pull RPC, PRs, and branch protection. It explicitly
              lists CI/CD as <em>out of scope</em>. This problem (#118) is the dedicated CI/CD depth: you
              consume <code>git.push_event</code> / <code>pull_request</code> webhooks from #107&apos;s Kafka
              bus, clone source via #107&apos;s internal API, and report commit check status back. Do not
              redesign Gitaly or receive-pack here.
            </p>
          </section>
          <section>
            <h3>Relationship to #28 Job Scheduler</h3>
            <p>
              <strong>#28</strong> provides the foundational patterns: priority queues, DAG dependency counters,
              lease-based execution, deduplication, and cron scheduling. #118 applies these to CI/CD semantics —
              YAML compilation, matrix fan-out, runner fleet, artifacts, and git-aware triggers. For multi-hour
              release orchestration with compensation, compare <strong>#103 Temporal</strong>.
            </p>
          </section>
          <section>
            <h3>Relationship to #116 Secrets Manager</h3>
            <p>
              Runners never embed secrets in images or YAML. At job start, the control plane fetches scoped
              secrets from #116 (static + dynamic leases) and OIDC-exchanged cloud credentials. Leases revoked on
              teardown. Fork PRs from untrusted contributors get empty secret scope.
            </p>
          </section>
          <section>
            <h3>Merge Queue (Staff Extension)</h3>
            <p>
              High-traffic repos serialize merges to <code>main</code>: PR enters merge queue → pipeline runs on
              merge commit → auto-merge if green. Prevents &quot;green PR breaks main because another merge
              landed first.&quot; Implemented as a P0 concurrency group with rebase-on-queue semantics.
            </p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>boundary with #107 (5 min)</li>
                <li>webhook</li>
                <li>compiler</li>
                <li>DAG scheduler</li>
                <li>queue</li>
                <li>runner… (6 min)</li>
                <li>Size runners with Little's Law: 500K concurrent × 30… (5 min)</li>
                <li>Leasing + idempotency (#34) for deploy jobs (5 min)</li>
                <li>Secrets via #116 + OIDC; never on fork PRs (4 min)</li>
              </ul>
            </li>
              <li>Clarify boundary with #107 — git hosting vs CI/CD.</li>
              <li>Draw webhook → compiler → DAG scheduler → queue → runner flow.</li>
              <li>Size runners with Little&apos;s Law: 500K concurrent × 30 min.</li>
              <li>Leasing + idempotency (#34) for deploy jobs — at-least-once is fine.</li>
              <li>Secrets via #116 + OIDC; never on fork PRs.</li>
              <li>Fair-share scheduling — one tenant cannot starve others.</li>
              <li>Common pitfall: treating CI as a single queue without DAG or isolation.</li>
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
              Ephemeral (destroy after job): strongest isolation, no credential bleed between jobs, higher cold-start
              cost. Reusable (persistent VM): faster (no provision), risk of filesystem and secret residue —
              acceptable only for single-tenant self-hosted with strict cleanup scripts. GitHub Actions and GitLab
              SaaS use ephemeral for hosted tiers.
            </p>
          </section>
          <section>
            <h3>Warm Pool Size</h3>
            <p>
              Larger warm pool reduces queue wait (good UX) but burns idle compute cost. 10% of peak is a typical
              starting point; tune per region based on p99 provision latency. Spot instances for warm pool on P2
              lanes; on-demand for P0 merge queue.
            </p>
          </section>
          <section>
            <h3>Centralized vs Distributed Scheduler</h3>
            <p>
              Single leader scheduler (#08 election) is simpler for DAG consistency. Sharded schedulers by{" "}
              <code>repo_id</code> scale to 25M jobs/day but require cross-shard dependency handling for monorepo
              pipelines. Start centralized; shard when PostgreSQL write rate on job state updates becomes hot.
            </p>
          </section>
          <section>
            <h3>Artifact Retention vs Storage Cost</h3>
            <p>
              Long retention (90 days) aids debugging and compliance but drives PB-scale storage. Default 7 days
              for build artifacts, 30 days for logs; enterprise configurable. Direct-to-S3 upload avoids control
              plane bandwidth tax.
            </p>
          </section>
          <section>
            <h3>Matrix Fan-out Limits</h3>
            <p>
              Unbounded matrix (1000 combinations) can explode job count and exhaust tenant quota. Cap matrix
              Cartesian product (e.g., max 256 jobs per pipeline) at compile time. Offer dynamic matrix from
              script output with approval gate.
            </p>
          </section>
          <section>
            <h3>Self-Hosted vs Hosted Runners</h3>
            <p>
              Hosted: you control isolation and scale, pay compute cost. Self-hosted: customer pays compute, you
              lose visibility into sandbox quality — document security requirements (ephemeral workers, network
              segmentation). Hybrid common for regulated workloads (deploy jobs self-hosted in VPC).
            </p>
          </section>
        </div>
      ),
    },
  ],
};
