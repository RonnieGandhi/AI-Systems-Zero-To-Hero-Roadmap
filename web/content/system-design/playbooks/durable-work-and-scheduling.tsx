import Link from "@/components/link";
import { ContentTable, FlowList } from "@/content/components";
import { registerCurriculumGuide } from "@/content/system-design/guide-registry";

registerCurriculumGuide({
  kind: "playbooks",
  slug: "durable-work-and-scheduling",
  title: "Make Long Work Recoverable, Not Just Asynchronous",
  summary: "Persist the job and its attempt, let workers claim with a lease, and recover with idempotent execution. A queue moves work; it does not define completion or prevent duplicate effects.",
  order: 5,
  sections: [
    {
      type: "state",
      title: "Model the lifecycle before the worker pool",
      icon: "◫",
      content: <div className="stack-md">
        <p>A request that takes minutes needs a durable job record, a way to observe progress, and an execution state machine. The response that accepted the work is not the response that completed it. Keep those states and their timestamps separate.</p>
        <ContentTable headers={["State", "Meaning", "Safe next action"]} rows={[
          { state: "ACCEPTED", meaning: "The durable request and deduplication identity exist", next: "Publish or schedule an attempt; the caller can poll or receive a callback" },
          { state: "RUNNING(attempt, lease)", meaning: "One worker currently owns this attempt", next: "Heartbeat and checkpoint useful progress; stale attempts cannot finish" },
          { state: "SUCCEEDED", meaning: "Required output and final transition are durable", next: "Return the same result to duplicate claims or client retries" },
          { state: "RETRYABLE / UNKNOWN", meaning: "The current attempt failed or its outcome is not established", next: "Reconcile outputs/effects, then retry with bounded backoff if safe" },
          { state: "FAILED / CANCELLED", meaning: "No more automatic attempts should run", next: "Expose diagnostics or partial output; do not let a reaper resurrect the job" },
        ]} />
      </div>,
    },
    {
      type: "claim",
      title: "Fence the attempt and make execution idempotent",
      icon: "⛨",
      content: <div className="stack-md">
        <FlowList items={[
          { title: "Persist before dispatch.", children: "Commit the job, inputs, dedup key, and publication intent. An outbox avoids losing the job between the database and queue." },
          { title: "Claim with an attempt token.", children: "The worker receives a lease, then conditionally records that attempt at the authority before performing side effects." },
          { title: "Bound resources.", children: "Limit concurrency per tenant and dependency, apply deadlines, and use backpressure when workers cannot keep up." },
          { title: "Checkpoint useful progress.", children: "A retry should not redo an hour of completed chunks. Deterministic output keys and idempotent status transitions prevent duplicate publication." },
          { title: "Reap with an epoch.", children: "A new attempt gets a new token. The old worker cannot overwrite its result after lease expiry." },
        ]} />
        <p>At-least-once dispatch is normal. Exactly-once business effects require a stable idempotency boundary in the handler or downstream system. When an external effect has an unknown outcome, query or reconcile before retrying it.</p>
      </div>,
    },
    {
      type: "timing",
      title: "A timer index is not the execution record",
      icon: "⏱️",
      content: <div className="stack-md">
        <p>A scheduler can scan due time buckets or maintain a timer heap, but the job store decides whether a run has already been claimed, completed, cancelled, or superseded. A leader lease prevents two schedulers from publishing the same due run, yet a worker still needs its own attempt fence.</p>
        <p>Size both arrival and service rates. If 10K jobs/s arrive while 8K/s complete, the backlog grows by 7.2M/hour. Add worker capacity or shed lower-priority work; a larger queue only delays the reckoning. Preserve fairness with tenant quotas, priority reserves, and aging so urgent work does not create permanent starvation.</p>
      </div>,
    },
    {
      type: "applications",
      title: "Choose how much orchestration the work deserves",
      icon: "⇆",
      content: <div className="stack-md">
        <p>A simple email job may need only a database record and a worker queue. <Link prefetch={false} href="/system-design/problems/60-video-transcoding-pipeline" className="content-internal-link">Video transcoding</Link> benefits from a workflow engine because many segment tasks converge at packaging. <Link prefetch={false} href="/system-design/problems/118-cicd-platform-gitlab-github-actions" className="content-internal-link">CI/CD</Link> needs per-attempt fencing, untrusted-code isolation, and fair scheduling. <Link prefetch={false} href="/system-design/problems/103-workflow-orchestration-temporal" className="content-internal-link">Durable workflows</Link> add recoverable orchestration history, but external side effects still need idempotency.</p>
      </div>,
    },
  ],
});
