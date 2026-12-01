import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii, continuousBatchingAscii, kvCacheAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";

const chatApiTypes = `export type ChatRole = "system" | "user" | "assistant";

export interface ChatCompletionRequest {
  generation_id: string;
  conversation_id: string;
  message: {
    role: "user";
    content: string;
  };
  stream: true;
  max_output_tokens: number;
}

export interface ChatCompletionStreamEvent {
  id: string;
  choices: Array<{
    delta: { content?: string };
    finish_reason?: "stop" | "length" | "cancelled" | "error" | null;
  }>;
}

export interface ChatCompletionCancelRequest {
  generation_id: string;
}`;

const sseExample = `HTTP/1.1 200 OK
Content-Type: text/event-stream
Cache-Control: no-cache
Connection: keep-alive
X-Accel-Buffering: no

id: chunk_1
data: {"id": "msg_1", "object": "chat.completion.chunk", "choices": [{"delta": {"content": "The"}}]}

id: chunk_2
data: {"id": "msg_1", "object": "chat.completion.chunk", "choices": [{"delta": {"content": " capital"}}]}

id: chunk_3
data: {"id": "msg_1", "object": "chat.completion.chunk", "choices": [{"delta": {"content": " of"}}]}

id: chunk_4
data: [DONE]`;

const promptConstruction = `[
  {"role": "system", "content": "You are a helpful AI assistant. Limit answers to 1 sentence."},
  {"role": "user", "content": "Hi"},
  {"role": "assistant", "content": "Hello! How can I help?"},
  {"role": "user", "content": "What's the capital of France?"}
]`;

const nosqlDataModel = `{
  "conversation_id": "conv_12345",
  "message_seq": 1842,
  "message_id": "msg_001",
  "generation_id": "gen_001",
  "user_id": "usr_987",
  "role": "user",
  "content": "What's the capital?",
  "created_at": "2023-10-01T12:00:00Z",
  "tokens": 6,
  "status": "complete"
}`;

const capacityRows = [
  { metric: "Daily Active Users (DAU)", calculation: "Given", value: "100M" },
  { metric: "Peak concurrent chat sessions", calculation: "DAU x 5%", value: "5M" },
  { metric: "Messages / sec (peak)", calculation: "5M x 0.1 msg/min", value: "~8K msg/s" },
  { metric: "Avg prompt tokens", calculation: "Given (history + system)", value: "~2K tokens" },
  { metric: "Avg completion tokens", calculation: "Given", value: "~500 tokens" },
  { metric: "Peak input tokens/sec", calculation: "8K x 2K tokens", value: "~16M input tokens/s" },
  { metric: "Peak output tokens/sec", calculation: "8K x 500 tokens", value: "~4M output tokens/s" },
  { metric: "Total tokens/sec (peak)", calculation: "8K x 2.5K tokens", value: "~20M tokens/s" },
  { metric: "GPU decode capacity (A100 80GB equivalents)", calculation: "4M output tokens/s ÷ ~500 tokens/s/GPU effective generation rate", value: "~8K GPUs for decode" },
  { metric: "Naive all-token sizing check", calculation: "20M total tokens/s ÷ ~500 tokens/s/GPU = 40K", value: "40K is a naive upper bound, not a valid fleet count because 500 tokens/s is a decode assumption. Prefill requires a separate benchmark." },
  { metric: "Chat history storage", calculation: "100M DAU x 50 msgs x 1KB", value: "~5 TB/day logical payload before replication and index overhead" },
];

export const content: ProblemContent = {
  slug: "108-llm-chat-application-chatgpt",
  quickCard: {
    kind: "hld",
    archetype: "A stateless LLM behind an SSE token stream, where the server rebuilds each prompt from stored history and the GPU tier wins on batching and prefix aware routing.",
    decisions: [
      { choice: "SSE for token streaming", why: "The stream is mostly server to client over ordinary HTTP, and event IDs with a short replay buffer let `Last-Event-ID` resume it." },
      { choice: "Context Manager rebuilds the prompt every turn", why: "The model keeps no memory, so it fetches the recent slice plus a summary and keeps prompt and output tokens under the context limit." },
      { choice: "NoSQL history partitioned by `conversation_id`", why: "Bounded range reads by `message_seq` fetch the context slice, and writes keyed by `generation_id` stay idempotent under retries." },
      { choice: "Continuous batching with paged KV cache in vLLM", why: "Finished requests leave at the token iteration they end, and PagedAttention reduces VRAM fragmentation." },
      { choice: "Prefix aware routing to the worker holding the KV prefix", why: "It cuts prefill work by up to 60% on favorable follow ups, with load aware fallback so a hot prefix cannot swamp one worker." },
    ],
    numbers: [
      { label: "daily active users", value: "100M" },
      { label: "peak messages per second", value: "~8K msg/s" },
      { label: "peak total token throughput", value: "~20M tokens/s" },
      { label: "TTFT SLO", value: "99% < 1.5s" },
    ],
    failures: [
      { what: "GPU out of memory from KV cache growth", fix: "Admission control on KV cache allocation queues or rejects requests before VRAM runs out, and failed nodes leave routing." },
      { what: "Client drops mid generation", fix: "Detect the disconnect, cancel GPU work when safe, and keep a replay buffer keyed by stream event ID so a reconnect recovers chunks." },
      { what: "Traffic spike while scale out takes minutes", fix: "Model weights are large, so use dynamic queues, admission control, prewarmed standby capacity and visible wait states." },
    ],
    followUps: [
      "A conversation outgrows the context window. Compare sliding window, summarization and retrieval.",
      "Why size decode and prefill separately, and what sets the batch size cap?",
      "After a reconnect, how do you avoid a duplicate assistant turn?",
    ],
  },
  stars: 5,
  category: "ai-applied-systems",
  difficulty: "hard",
  companies: ["OpenAI", "Anthropic", "Google", "Meta"],
  apiErrorDomains: ["realtime"],
  seniorDepth: {
    "slug": "108-llm-chat-application-chatgpt",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "SSE token stream. Context Manager builds the required prompt from persisted state. Prefix aware routing favors a worker with the reusable prefix.",
      "arch50": "Focus on streaming connections, chat history storage, and streaming LLM responses.",
      "arch75": "Staff angles: Context window management, GPU orchestration, and KV cache scaling."
    },
    "preamble": {
      "prompt": "Design ChatGPT for 100M DAU, ~8K messages/sec peak, ~20M tokens/sec inference throughput, TTFT p99 < 1.5s, and 500+ tokens/sec effective GPU generation throughput at the inference tier as a planning assumption. Assume self-hosted GPU inference is in scope and chat history operates at billion-message scale.",
      "clarifyingQuestions": [
        {
          "question": "Are we hosting our own LLM models or using a third party API?",
          "why": "Hosting own models requires deep GPU cluster management and inference routing. Using APIs shifts the focus entirely to state management and UI streaming."
        },
        {
          "question": "Do we need to retain chat history indefinitely?",
          "why": "Impacts database choice (e.g., Cassandra for massive write heavy logs)."
        },
        {
          "question": "What is the expected latency for the first token?",
          "why": "Time To First Token (TTFT) is the most critical UX metric for LLM apps."
        }
      ],
      "inScope": [
        "Real time streaming of tokens to the client",
        "Chat session and history management",
        "Context window truncation and summarization",
        "Orchestration of inference requests (if hosting models)"
      ],
      "outOfScope": [
        "Training or fine tuning the foundational models",
        "Detailed implementation of the transformer architecture"
      ],
      "assumptions": [
        "The system handles millions of concurrent users",
        "Responses are generated via an autoregressive language model",
        "Users expect immediate streaming feedback"
      ]
    },
    "probes": [
      {
        "question": "How do you stream tokens from the server to the client efficiently?",
        "answer": "Server-Sent Events (SSE) or WebSockets. SSE is often preferred for server to client token streaming because it uses ordinary HTTP, works naturally with standard HTTP load balancers, and avoids requiring a bidirectional protocol for a mostly unidirectional stream. Add disconnect detection and resumable delivery where practical by using event IDs and a short replay buffer.",
        "level": "senior"
      },
      {
        "question": "When a conversation gets too long, how do you manage the LLM's context window limit?",
        "answer": "The orchestrator must fit conversation state into the model context budget. It can drop the oldest messages with a sliding window, keep the system prompt plus recent messages and a compact summary, or summarize older blocks into a dense memory block. Retrieval can supplement this when the user needs older specific facts rather than the entire history.",
        "level": "staff"
      },
      {
        "question": "If we host our own models, how do we efficiently route inference requests to a cluster of GPUs?",
        "answer": "LLM decode is often constrained by GPU memory bandwidth and KV cache capacity, while prefill is typically more compute intensive. Requests with the same reusable prompt prefix should be routed to a worker that still holds that prefix when practical. This can reduce prefill work and latency, but it does not eliminate prefill for tokens that changed. If the preferred worker is unavailable, fall back to another worker and recompute the missing prefix state.",
        "level": "staff"
      },
      {
        "question": "How do you budget TTFT vs TPOT under continuous batching?",
        "answer": "Time to first token (TTFT) consists of prefill latency plus scheduler queue wait, while time per output token (TPOT) measures the decode interval between generated tokens. A 30 to 50ms TPOT corresponds to roughly 20 to 33 tokens/sec. Larger continuous batching batches can improve throughput but can also increase queue wait and memory pressure, which raises TTFT. For responsive chat UX, cap batch size at 32 to 64 for interactive sessions, while batching offline jobs at 256 or more. Target TTFT p99 under 1.5s and TPOT around 30 to 50ms, raising alerts if TTFT p99 exceeds 2s or TPOT exceeds 80ms.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: Stateless API Wrapper",
        "description": "A simple web app that accepts a prompt and waits synchronously for the full response from an external API (like OpenAI).",
        "components": [
          "React SPA",
          "Node.js API",
          "External LLM API"
        ],
        "trigger": "Users complain about 10 second wait times. TTFT is too high."
      },
      {
        "phase": "Phase 2: Streaming & History",
        "description": "Implement SSE for streaming tokens. Introduce a database to store conversation history and manage context windows.",
        "components": [
          "Server-Sent Events (SSE)",
          "PostgreSQL / DynamoDB for Chat History",
          "Redis for rate limiting"
        ],
        "trigger": "Costs rise because of massive unmanaged context arrays. Move model hosting in house when the cost and control benefits justify GPU fleet complexity."
      },
      {
        "phase": "Phase 3: Custom Inference & KV Routing",
        "description": "Deploy open source models on a managed GPU cluster. Implement intelligent routing to optimize KV cache hits.",
        "components": [
          "GPU Inference Cluster (vLLM / TGI)",
          "Context aware Load Balancer",
          "Vector DB for RAG capabilities"
        ],
        "trigger": "Inference costs require deep hardware optimization."
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Time To First Token (TTFT)",
          "target": "99% < 1.5s",
          "rationale": "Crucial for perceived performance and UX."
        },
        {
          "metric": "Token Generation Rate",
          "target": "> 20 tokens/sec per active stream",
          "rationale": "Keeps interactive generation around or above human reading speed."
        },
        {
          "metric": "Availability",
          "target": "99.9%",
          "rationale": "Standard consumer application availability."
        }
      ],
      "incidents": [
        {
          "scenario": "GPU Out of Memory (OOM)",
          "detection": "Inference servers report CUDA out of memory errors, and 500 errors spike.",
          "mitigation": "Enforce KV cache admission limits and queue or reject requests before VRAM exhaustion. Remove failed nodes from routing and restart or replace them."
        },
        {
          "scenario": "Safety Filter False Positives",
          "detection": "High volume of user reports that benign queries are blocked.",
          "mitigation": "Allow users to contest flags. Implement a fast secondary classifier or adjust the moderation threshold through a controlled policy change. Track false positive and false negative rates separately."
        },
        {
          "scenario": "Thundering Herd on a specific model tier",
          "detection": "A premium model tier shows a sharp latency spike while a smaller model tier is underutilized.",
          "mitigation": "Use load aware routing, hard queue limits, alternate model tiers when policy allows, and user visible wait states when demand exceeds warm capacity."
        },
        {
          "scenario": "Inference Timeout or Stalled Stream",
          "detection": "A generation exceeds its deadline or stops producing tokens while the stream remains open.",
          "mitigation": "Apply per generation deadlines and heartbeat monitoring. Cancel stalled work, release KV cache state, and retry only when the generation is safe to repeat idempotently."
        }
      ],
      "costDrivers": [
        "GPU Compute (A100s / H100s) for inference",
        "API costs (if using third party providers, token costs dominate)",
        "Database storage for billions of chat messages"
      ],
      "multiRegion": "Route each session to a home region with regional GPU inference and session affinity. Replicate durable chat history asynchronously to a secondary region for disaster recovery, fail over when the home region is unavailable, and rebuild transient KV cache state after failover because the cache is an optimization rather than durable state. Replication lag defines the disaster recovery RPO, while stricter RPO requires stronger cross region write guarantees at higher latency and cost."
    }
  },
  title: "Design an LLM Chat Application (ChatGPT)",
  order: 108,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer whether you host your own models or call a third party API, because that single answer shifts the design from GPU fleet management to session storage and streaming UX. Confirm context window size, chat history retention, and whether multi turn memory is in scope.</p>
          <ul>
            <li><strong>Conversational UI</strong>: Users can send text prompts and receive text responses from an AI.</li>
            <li><strong>Streaming Responses</strong>: Responses must be streamed back to the user token by token in real time.</li>
            <li><strong>Context/History</strong>: The AI must remember the context of the current conversation session.</li>
            <li><strong>Chat History</strong>: Users can view, resume, and delete past conversation threads.</li>
            <li><strong>Identity &amp; Access Control</strong>: Each request is authenticated and authorized against the conversation owner, with strict isolation between users and conversations.</li>
            <li><strong>Generation Control</strong>: Users can stop an in flight generation, and the service cancels unnecessary inference work when safe while preserving partial response state.</li>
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
          <p>Your interviewer will stress-test TTFT (time to first token) vs TPOT (time per output token) as separate tuning knobs, because users feel latency until the first token arrives and then care about ongoing generation speed. They will also probe context window overflow and how history is truncated or summarized without losing coherence.</p>
          <ul>
            <li><strong>Low TTFT (Time To First Token)</strong>: Treat 500ms as the user experience stretch target for the first visible token, while the engineering SLO targets TTFT p99 below 1.5s.</li>
            <li><strong>High Throughput (Tokens per Second)</strong>: Generation speed should match or exceed human reading speed (~20-30 tokens/sec).</li>
            <li><strong>Scalability</strong>: GPU resources are extremely expensive and limited. The system must maximize GPU utilization via batching.</li>
            <li><strong>Context Window Limits</strong>: The system must gracefully handle truncating or summarizing history when the context window is exceeded.</li>
            <li><strong>Safety and Abuse Controls</strong>: Required input and output policy checks, token based rate limits, and abuse controls must protect the service without making normal streaming unnecessarily slow.</li>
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
          <p>Size the GPU fleet from separate prefill and decode workloads rather than raw messages per second. Each request carries approximately 2.5K total tokens on average, producing ~20M total tokens/sec at peak. The stated ~500 tokens/sec/GPU figure is an effective generation rate, so it sizes the ~4M output tokens/sec decode workload at roughly 8K GPUs before headroom. Prefill capacity requires its own model and hardware benchmark.</p>
          <CapacityTable rows={capacityRows} />
          <h4>Latency Budget: TTFT vs TPOT</h4>
          <ContentTable
            headers={["Phase", "Component", "Budget", "Notes"]}
            rows={[
              { Phase: "Request", Component: "Auth + rate limits + required input safety checks", Budget: "50ms", Notes: "Runs before model scheduling. Keep checks bounded so they do not consume the full TTFT budget." },
              { Phase: "Prefill", Component: "Context fetch (DynamoDB / Cassandra)", Budget: "50ms", Notes: "Partition lookup by conversation_id plus bounded range read for the required context slice. Cache hot sessions in Redis." },
              { Phase: "Prefill", Component: "Prompt tokenization", Budget: "20ms", Notes: "2K tokens on CPU. Tokenizer choice and language mix affect this budget" },
              { Phase: "Prefill", Component: "GPU prefill (attention over prompt)", Budget: "400 to 800ms", Notes: "Dominates TTFT. KV cache is written here." },
              { Phase: "Prefill", Component: "Scheduler queue wait", Budget: "0 to 500ms", Notes: "Grows with batch size. Tune separately for chat and batch jobs." },
              { Phase: "Decode", Component: "TPOT per token (batched decode)", Budget: "30 to 50ms", Notes: "≈20 to 30 tokens/sec perceived speed" },
              { Phase: "Decode", Component: "SSE flush to client", Budget: "5ms", Notes: "Per chunk target. Transport and client buffering can add jitter." },
            ]}
          />
          <p>
            <strong>TTFT target</strong>: context fetch + tokenization + GPU prefill + scheduler queue wait should fit the stated 1.5s p99 target.
            <strong> TPOT target</strong>: 30 to 50ms keeps generation ahead of reading speed (~250 WPM).
            Prefix aware routing to a GPU with a warm reusable prefix can reduce prefill work by up to 60% in favorable follow up cases.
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
            Walk your interviewer through a split that mirrors a production chat system. The application side handles authentication, rate limiting, session state, and streaming. The inference side handles model routing, continuous batching, and KV cache locality. The API keeps a long lived SSE stream, the Context Manager assembles only the context needed for the model window, and prefix aware routing reuses cached prompt prefixes when they remain available.
          </p>
          <p>
            With capacity requirements of approximately 8K messages/sec peak and 20M tokens/sec aggregate throughput, prefix aware routing to GPUs with warm KV caches can reduce prefill work by up to 60% in favorable multi turn cases. Chat history lands in a write optimized NoSQL store partitioned by conversation_id, with bounded range reads for the context slice needed on each turn.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Budget TTFT (prefill over the full context window) separately from TPOT (decode per token), as they rely on different tuning knobs. Larger continuous-batching batch sizes raise throughput but add queue wait times that inflate TTFT. Ask how context window overflow is handled before exploring summarization, sliding window policies, or retrieval augmented generation.</p>
          </div>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            The synchronous chat path authenticates the request, enforces request and token limits, applies required input safety checks, fetches the needed conversation state, builds the prompt within the context budget, routes to a GPU with prefix affinity when useful, and streams tokens over SSE. The assistant turn is committed idempotently using conversation_id and message_seq, and the final response state is marked complete only after generation terminates normally or is cancelled. Summarization, analytics, model experimentation, and other noncritical work stay asynchronous. Streaming output safety checks that are required by policy remain on the generation path.
          </p>
          <section>
            <h3>1. Streaming via Server-Sent Events (SSE)</h3>
            <p>
              Never wait for a full completion before responding to the user. Server-Sent Events stream tokens incrementally as the GPU generates them, reducing perceived latency even when full generation takes 10 seconds or longer. For transport details, see <Link prefetch={false} href="/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns" className="content-internal-link">Network Protocols (HTTP, gRPC, WebSocket)</Link>.
            </p>
            <p>
              Waiting for a 500-word response to fully generate on the GPU before sending it to the client takes 10+ seconds, creating an unacceptable user experience.
              We use <strong>Server-Sent Events (SSE)</strong> (or WebSockets) to stream chunks to the client as soon as the GPU produces them. SSE fits this server to client stream because it uses ordinary HTTP and does not require a bidirectional protocol. The client should detect disconnects, and the server can support resumable streams with event IDs plus a short replay buffer.
            </p>
            <CodeBlock language="http" code={sseExample} />
          </section>

          <section>
            <h3>2. Context Manager & Prompt Builder</h3>
            <p>
              The inference model is stateless between requests, so the Context Manager reconstructs the prompt from persisted conversation state on each turn and enforces the model context window budget. It should fetch the required recent messages plus any compact summary or retrieved older context rather than blindly replaying the entire history.
            </p>
            <p>
              The model computes each request from the tokens supplied in that request and does not persist conversation memory by itself. To provide conversational memory, the server fetches the recent message slice, system instructions, and any retained summary or retrieved context, then assembles that state into the prompt before sending it to the model.
            </p>
            <CodeBlock language="json" code={promptConstruction} />
            <p>
              If the history exceeds the model context window (such as 8K or 128K tokens), the Context Manager must intervene.
              It can apply truncation with a sliding window, summarize older blocks into a dense memory block, or use retrieval augmented generation to fetch only semantically relevant past messages using techniques covered in <Link prefetch={false} href="/system-design/core-concepts/35-vector-embeddings-and-ann-search" className="content-internal-link">Vector Embeddings and Approximate Nearest Neighbor Search</Link>. A strong production design can combine these techniques by retaining a compact summary while retrieving specific older turns only when needed. Summarization can run asynchronously, with a synchronous fallback to recent history when a fresh summary is unavailable. The invariant is <code>prompt_tokens + max_output_tokens ≤ model_context_limit</code>, with explicit headroom for system instructions, tool metadata, and other request overhead.
            </p>
          </section>

          <section>
            <h3>3. The Inference Engine & GPU Optimization ⭐</h3>
            <p>
              Production inference requires specialized runtimes such as vLLM or TensorRT-LLM rather than raw PyTorch scripts. Continuous batching and paged KV cache management improve GPU utilization and reduce memory fragmentation.
            </p>


            <h4>Continuous Batching (Iteration-Level Scheduling)</h4>
            <AsciiDiagram diagram={continuousBatchingAscii} />
            <p>
              In traditional request level batching, the GPU waits for the longest request in the batch to finish before accepting new requests.
              <strong>Continuous Batching</strong> ejects finished requests at the exact token iteration they finish and inserts new requests instantly. This generally improves GPU utilization and throughput by keeping the scheduler supplied with runnable work.
            </p>

            <h4>KV Cache & PagedAttention</h4>
            <AsciiDiagram diagram={kvCacheAscii} />
            <p>
              The <strong>KV Cache</strong> stores the internal self attention state tensors, Keys and Values, for previously generated tokens so they do not have to be recomputed for every new token. However, KV cache memory is highly dynamic and can fragment physical VRAM.
              <strong>PagedAttention</strong>, as implemented by vLLM, manages KV cache blocks in pages so logical blocks need not occupy one contiguous physical VRAM region. This reduces fragmentation and can increase effective batching capacity, with the actual gain depending on model architecture, sequence lengths, memory budget, and workload.
            </p>
          </section>

          <section>
            <h3>4. Model Router & Prefix Caching</h3>
            <p>
              Prefix aware routing directs follow up messages to a GPU worker that still holds the reusable prompt prefix in VRAM, reducing prefill work by up to 60% in favorable multi turn cases. Similar local context caching patterns power advanced code agents such as our <Link prefetch={false} href="/system-design/problems/109-ai-coding-assistant-cursor" className="content-internal-link">AI Coding Assistant (Cursor)</Link>.
            </p>
            <p>
              A specialized L7 router sends requests to inference workers. Advanced routers implement <strong>prefix aware routing</strong>: when a large reusable prefix, such as a 10,000 word document, is known to be cached, the router prefers the worker holding that prefix KV state. The unchanged prefix can avoid repeated prefill work, but newly appended user turns still require their own prefill and decode steps. Load aware fallback prevents a hot prefix from concentrating traffic on one worker.
            </p>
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
          <p>A non-streaming request would force the client to wait for the full model response. We therefore use <strong>Server-Sent Events (SSE)</strong> for incremental token delivery. The API authenticates the request, applies token and request limits, assigns an idempotent generation identifier, and keeps the conversation state durable.</p>
          <CodeBlock language="typescript" code={chatApiTypes} />
          <section>
            <h3>Chat Completion Stream</h3>
            <CodeBlock language="http" code={sseExample} />
          </section>
          <section>
            <h3>Prompt Construction</h3>
            <p>The API server authenticates and authorizes the request, applies request and token limits, assigns or validates generation_id, constructs the required context window, and then queries the LLM Engine.</p>
            <CodeBlock language="json" code={promptConstruction} />
          </section>
          <section>
            <h3>Stream Resume</h3>
            <p>Each streamed chunk carries a stable SSE event ID. A reconnecting EventSource client can send the last received event ID through the Last-Event-ID header so the service can replay missing buffered chunks when available. If the replay window has expired, the service reconciles the reconnect against the same <code>generation_id</code> and persisted partial response state rather than creating a duplicate assistant turn. It should not silently start a new model generation unless the client explicitly requests a retry.</p>
          </section>
          <section>
            <h3>Generation Control</h3>
            <p>Clients can stop an in flight generation through a cancellation request keyed by <code>generation_id</code>. The inference scheduler should cancel queued work immediately and stop active decoding at a safe token boundary, while the conversation store preserves the partial assistant response with a cancellation finish reason. Repeated cancellation requests are idempotent.</p>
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
          <p>Because the inference model is stateless between requests, the Context Manager must fetch the required conversation state for each turn and construct the prompt within the model context budget. We use a highly scalable <strong>NoSQL database</strong> such as DynamoDB or Cassandra, partitioned by <code>conversation_id</code> with ordered message ranges for efficient bounded reads. The server assigns a monotonic <code>message_seq</code> per conversation for stable ordering. Idempotent writes keyed by <code>generation_id</code> protect against client retries.</p>
          <CodeBlock language="json" code={nosqlDataModel} />
          <p>Partition by <code>conversation_id</code> and order by the monotonic <code>message_seq</code>. Avoid a global user index on the hot chat path. If user wide history listing is required, maintain a separate user_conversations access pattern keyed by user_id and ordered by last_activity_at rather than a global message index.</p>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Failure Case", "System Solution Design"]}
            rows={[
              { "Failure Case": "GPU Node OOM (Out of Memory)", "System Solution Design": "Inference engine monitors KV cache allocation, enforces admission control before VRAM exhaustion, and queues or rejects requests when capacity is constrained. Failed nodes are removed from routing and restarted or replaced." },
              { "Failure Case": "High Traffic Spikes", "System Solution Design": "Scale-out can take minutes because model weights are large (10-100GB). Use dynamic queues, admission control, prewarmed standby capacity, and user visible wait states when demand exceeds warm capacity." },
              { "Failure Case": "Database Slowdown", "System Solution Design": "Use a highly scalable NoSQL database (DynamoDB / Cassandra) partitioned by conversation_id with bounded range reads for the required context slice." },
              { "Failure Case": "Client Disconnect During Generation", "System Solution Design": "Detect stream disconnects, cancel unnecessary GPU work when safe, and retain a short replay buffer keyed by stream event ID so reconnecting clients can recover missing chunks." },
              { "Failure Case": "Inference Timeout or Stalled Stream", "System Solution Design": "Apply per generation deadlines and heartbeat monitoring. Cancel stalled work, release KV cache state, and retry only when the generation is safe to repeat idempotently." },
            ]}
          />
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
            <h3>Observability and Capacity Signals</h3>
            <p>Track TTFT p50 and p99, TPOT p50 and p99, scheduler queue wait, active generation count, GPU utilization, KV cache occupancy, prefix cache hit rate, cancellation rate, stream reconnect rate, context truncation frequency, safety decision latency, and tokens generated per dollar. Alert separately on user visible latency and infrastructure saturation so queue growth is detected before it becomes an outage.</p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25 minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip deep architectural variants unless targeting staff level.</p>
                <ul className="minute-cut-list">
                  <li>Server-Sent Events streaming protocol (8 min)</li>
                  <li>Context manager and prompt assembly from database history (9 min)</li>
                  <li>GPU continuous batching and KV cache affinity routing (8 min)</li>
                </ul>
              </li>
              <li>The inference model is stateless between requests. The server reconstructs the required prompt from persisted conversation state on every turn.</li>
              <li>Stream tokens via SSE because the response is primarily server to client and fits ordinary HTTP. Never wait for full completion before sending output.</li>
              <li>Split TTFT into queue wait plus prefill and track TPOT separately because they represent distinct tuning knobs.</li>
              <li>GPU optimization: use continuous batching and paged KV cache management, combined with prefix routing for reusable follow up prefixes.</li>
              <li>Handle context window overflow with sliding window truncation, periodic summarization, or RAG over past messages.</li>
              <li>Enforce rate limits based on token counts rather than request counts, and maintain a strict maximum token cap per response.</li>
              <li>Common pitfall: building a synchronous full response API where a 10 second wait degrades user experience. Always stream output incrementally.</li>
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
            <h3>Open Weights vs Managed API</h3>
            <p>
              Using managed model APIs is easy and requires no GPU fleet operations, but token costs scale with usage and enterprise requirements may impose additional privacy, residency, and governance constraints.
              Hosting open weight models such as Llama 3 or Mistral on AWS or GCP GPUs requires substantial MLOps engineering and upfront capacity investment, but it provides more control over data handling, model placement, and cost at sufficiently high utilization.
            </p>
          </section>
          <section>
            <h3>Latency (TTFT) vs. Throughput (Batch Size)</h3>
            <p>
              To process requests efficiently, the inference engine batches decode steps and can combine prefill work where the runtime permits. Larger batches generally improve throughput but can increase queueing and memory pressure, which raises TTFT. Tune the maximum batch size and scheduler policy based on whether the workload prioritizes interactive chat latency or offline throughput.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
