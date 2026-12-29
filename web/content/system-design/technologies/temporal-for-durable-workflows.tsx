import Link from "@/components/link";
import { ContentTable } from "@/content/components";
import { registerCurriculumGuide } from "@/content/system-design/guide-registry";

registerCurriculumGuide({
  kind: "technologies",
  slug: "temporal-for-durable-workflows",
  title: "Temporal: Recover the Workflow, Still Guard the Effect",
  summary: "Use durable execution for long, branching work with retries and compensation. Keep workflow code deterministic, activities idempotent, and external outcomes explicitly reconciled.",
  order: 7,
  sections: [
    {
      type: "fit",
      title: "Use a workflow when the coordination itself is valuable",
      icon: "◈",
      content: <div className="stack-md">
        <p>Temporal fits work with many steps, long waits, child workflows, retries, and compensation: transcoding, order fulfillment, provisioning, and approval-driven processes. A single email job does not need this control-plane complexity.</p>
        <ContentTable headers={["Responsibility", "Workflow owns", "Activity or external system owns"]} rows={[
          { responsibility: "Sequencing", workflow: "Deterministic step order, timers, branching, and recovery history", external: "Actual resource transition and its current state" },
          { responsibility: "Retry", workflow: "Backoff, limits, timeout policy, and scheduling another attempt", external: "Idempotency key, attempt identity, and whether an earlier effect happened" },
          { responsibility: "Compensation", workflow: "Calling the right inverse action after a known failure", external: "Refund/release semantics and whether compensation is safe or possible" },
          { responsibility: "Visibility", workflow: "Run/attempt state and durable progress", external: "Output manifest, provider status, and user-facing freshness" },
        ]} />
      </div>,
    },
    {
      type: "determinism",
      title: "Replay must reconstruct the same decisions",
      icon: "🔀",
      content: <div className="stack-md">
        <p>Workflow replay uses history to reconstruct orchestration state. Keep random values, wall-clock reads, environment-dependent branches, and external I/O out of workflow code; put them in activities or workflow-supported deterministic APIs. Version orchestration changes so old histories can finish or migrate deliberately.</p>
        <p>Long histories need child workflows, batching, or continued-as-new boundaries. An orchestration log is not a substitute for artifact storage or a provider&apos;s state. Keep references to large payloads and their immutable processing generations.</p>
      </div>,
    },
    {
      type: "effects",
      title: "A timeout is not proof that compensation is safe",
      icon: "⛨",
      content: <div className="stack-md">
        <p>If a payment request times out, the provider may have completed it. Reconcile with the stable command ID before deciding to retry or refund. Compensation is appropriate after a known business failure, not merely because an activity took longer than expected.</p>
        <p>Activities need bounded attempts, idempotency, and heartbeat/cancellation behavior. A worker that loses its lease cannot be allowed to publish a stale final result. The <Link prefetch={false} href="/system-design/playbooks/durable-work-and-scheduling" className="content-internal-link">durable-work playbook</Link> gives the attempt lifecycle; <Link prefetch={false} href="/system-design/problems/103-workflow-orchestration-temporal" className="content-internal-link">Temporal orchestration</Link> applies it directly.</p>
      </div>,
    },
    {
      type: "alternatives",
      title: "Choose less orchestration when the process is small",
      icon: "⇆",
      content: <div className="stack-md">
        <p>Use a job queue for independent short tasks, a database state machine for a few transitions, or a managed workflow service when its semantics fit. Temporal is valuable when recovery of a complex decision tree justifies operating its history and worker model.</p>
        <p><Link prefetch={false} href="/system-design/problems/60-video-transcoding-pipeline" className="content-internal-link">Transcoding</Link> uses many independently retryable activities before packaging. <Link prefetch={false} href="/system-design/problems/69-order-management-system" className="content-internal-link">Order management</Link> adds business compensation and provider reconciliation.</p>
      </div>,
    },
  ],
});
