import Link from "@/components/link";
import { ContentTable } from "@/content/components";
import { registerCurriculumGuide } from "@/content/system-design/guide-registry";

registerCurriculumGuide({
  kind: "technologies",
  slug: "inference-and-agent-runtime",
  title: "Inference and Agent Runtime: Capacity, Identity, and Isolation",
  summary: "Separate prompt processing from token generation, preserve a durable generation/run, and enforce tool capabilities in the host. Model outputs and retrieved context never grant authority by themselves.",
  order: 12,
  sections: [
    {
      type: "serving",
      title: "Treat inference as two resource profiles",
      icon: "⊞",
      content: <div className="stack-md">
        <p>Prefill processes the prompt and builds KV state; decode generates tokens and holds concurrent sequence state. Their throughput and latency models differ. Continuous batching improves utilization but adds queueing and KV-memory pressure, so admission must account for both prompt and reserved output tokens.</p>
        <ContentTable headers={["Layer", "Responsibility", "Degradation"]} rows={[
          { layer: "Context service", responsibility: "Authorize history, retrieve allowed context, and budget input/output tokens", degradation: "Use shorter authorized context or a smaller approved model; never bypass ACLs" },
          { layer: "Model router/scheduler", responsibility: "Select model/worker, prefer reusable prefix state, and bound queue/admission", degradation: "Visible queueing, smaller tier, or capacity-based rejection rather than OOM" },
          { layer: "Inference workers", responsibility: "Run prefill/decode, continuous batching, and KV admission", degradation: "Cancel stale work and rebuild transient KV on another worker" },
          { layer: "Response stream", responsibility: "Persist partial/final generation and replay identified chunks", degradation: "Reconnect to the same generation from buffer or durable partial state" },
        ]} />
      </div>,
    },
    {
      type: "identity",
      title: "Do not retry into a second generation or run",
      icon: "🔀",
      content: <div className="stack-md">
        <p>Persist a generation or agent-run identity before scheduling expensive work. Record model choice, tool calls, approvals, partial output, and state versions. A reconnect replays identified chunks when possible and otherwise resumes from the durable partial state, not from a new model call.</p>
        <p>Cancellation stops queued or active work at a safe boundary and preserves partial output with its finish reason. An old attempt cannot publish a result after a newer attempt owns the run. This is the same fencing principle used by other durable workflows.</p>
      </div>,
    },
    {
      type: "tools",
      title: "The host owns capabilities and execution boundaries",
      icon: "⛨",
      content: <div className="stack-md">
        <p>Repository files, web pages, documents, tool outputs, and generated code are untrusted data. The host checks allowed tools, arguments, approval, and task state immediately before execution. A model&apos;s instruction or a retrieved prompt injection cannot change those permissions.</p>
        <p>Builds and agent tools may execute arbitrary code. Use restricted filesystem, network, resource, and credential policies, with MicroVMs or equivalent isolation for untrusted autonomy. A shadow worktree helps compare edits but is not a sandbox. Apply a patch only against its expected base revision.</p>
      </div>,
    },
    {
      type: "applications",
      title: "Use the appropriate runtime boundary for each product",
      icon: "⬡",
      content: <div className="stack-md">
        <p><Link prefetch={false} href="/system-design/problems/108-llm-chat-application-chatgpt" className="content-internal-link">Chat</Link> needs streaming identity and inference admission. <Link prefetch={false} href="/system-design/problems/109-ai-coding-assistant-cursor" className="content-internal-link">Coding assistants</Link> add local retrieval and base-checked patches. <Link prefetch={false} href="/system-design/problems/114-autonomous-cloud-coding-agent" className="content-internal-link">Cloud agents</Link> need durable runs and strong sandboxes. The <Link prefetch={false} href="/system-design/playbooks/ai-execution-boundaries" className="content-internal-link">AI playbook</Link> connects these choices.</p>
      </div>,
    },
  ],
});
