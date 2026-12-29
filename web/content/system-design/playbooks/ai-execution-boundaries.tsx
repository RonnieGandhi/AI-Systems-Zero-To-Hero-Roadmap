import Link from "@/components/link";
import { ContentTable, FlowList } from "@/content/components";
import { registerCurriculumGuide } from "@/content/system-design/guide-registry";

registerCurriculumGuide({
  kind: "playbooks",
  slug: "ai-execution-boundaries",
  title: "Run AI Workloads Inside Explicit Boundaries",
  summary: "Budget context and inference separately, give a generation or run durable identity, and enforce tool permissions outside the model. Treat retrieved text and generated code as untrusted input.",
  order: 10,
  sections: [
    {
      type: "context",
      title: "Reconstruct context; do not assume the model remembers",
      icon: "◫",
      content: <div className="stack-md">
        <p>The model has no durable memory of your product. Each request assembles authorized history, a summary or retrieval, instructions, and space for output. Keep <code>prompt tokens + reserved output tokens + tool overhead</code> inside the selected model&apos;s window. A shorter context is not only cheaper; it can reduce irrelevant instructions and prefill work.</p>
        <p>Permission filtering belongs during retrieval and again before using a document. Repository text, web content, tool output, and model output are evidence, never new policy. A prompt injection cannot be allowed to grant a shell, network, or secret-reading capability.</p>
      </div>,
    },
    {
      type: "inference",
      title: "Size prefill and decode as different workloads",
      icon: "⊞",
      content: <div className="stack-md">
        <ContentTable headers={["Resource", "What drives it", "Control"]} rows={[
          { resource: "Prefill", driver: "Prompt tokens and model size; long context and first-token deadline", control: "Token admission, prefix reuse with load fallback, and independently benchmarked capacity" },
          { resource: "Decode", driver: "Concurrent output tokens, batch size, and per-token latency", control: "Continuous batching, KV-memory admission, bounded queues, and cancellation" },
          { resource: "Retrieval", driver: "Candidate recall, vector/index generation, filters, and reranking", control: "Bounded candidates, ACL filters, versioned activation, and lexical fallback" },
          { resource: "Tool execution", driver: "Untrusted code, network/filesystem needs, and run time", control: "Host-enforced capabilities, restricted sandbox, resource limits, and approval" },
        ]} />
        <p>Never divide combined input and output tokens by a decode-only GPU throughput number. Measure each phase and its concurrency model. Larger batches can improve throughput while worsening first-token latency and KV-memory pressure.</p>
      </div>,
    },
    {
      type: "run-state",
      title: "Give a generation or agent run a durable identity",
      icon: "🔀",
      content: <div className="stack-md">
        <FlowList items={[
          { title: "Authorize and persist the request.", children: "Bind the conversation/run, request key, model/policy version, and caller before allocating expensive work." },
          { title: "Record decisions and attempts.", children: "Store model choices, tool calls, approvals, and state versions so recovery does not silently regenerate a different plan." },
          { title: "Stream with a resume position.", children: "Use event IDs and a bounded replay buffer. After it expires, reconcile the same generation/run from durable partial state." },
          { title: "Fence tools and state transitions.", children: "Recheck live task state, approval, capability, and idempotency key immediately before execution. An old attempt cannot finish a newer run." },
          { title: "Cancel and preserve useful output.", children: "Stop queued/active work at a safe boundary, record partial results and reason, and do not blindly start a duplicate." },
        ]} />
      </div>,
    },
    {
      type: "safety",
      title: "A shadow directory is not a security boundary",
      icon: "⛨",
      content: <div className="stack-md">
        <p>Compilation, tests, package installation, browser automation, and agent tools can execute arbitrary code. Restrict filesystem, network, CPU, memory, and credentials to the threat model. Use MicroVMs or an equivalent sandbox for untrusted autonomous execution. Log masking cannot prevent code from intentionally exfiltrating a secret it was given, so scope secrets before execution.</p>
        <p>Apply generated edits only against the expected base hash and unique context. Reject stale or ambiguous patches instead of overwriting a user&apos;s newer work. Model and retrieval-index generations activate only after validation, with a rollback available.</p>
      </div>,
    },
    {
      type: "applications",
      title: "Match the guardrail to the product",
      icon: "⬡",
      content: <div className="stack-md">
        <p><Link prefetch={false} href="/system-design/problems/108-llm-chat-application-chatgpt" className="content-internal-link">LLM chat</Link> centers on context, inference, and resumable streaming. <Link prefetch={false} href="/system-design/problems/111-document-qa-platform-rag" className="content-internal-link">RAG</Link> centers on permission-safe retrieval and active index generations. <Link prefetch={false} href="/system-design/problems/109-ai-coding-assistant-cursor" className="content-internal-link">Coding assistants</Link> add base-checked patches and restricted validation. <Link prefetch={false} href="/system-design/problems/114-autonomous-cloud-coding-agent" className="content-internal-link">Autonomous agents</Link> require durable run state, capability fencing, and strong execution isolation.</p>
      </div>,
    },
  ],
});
