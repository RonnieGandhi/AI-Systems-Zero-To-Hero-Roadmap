import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii, continuousBatchingAscii, kvCacheAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const sseExample = `HTTP/1.1 200 OK
Content-Type: text/event-stream
Cache-Control: no-cache
Connection: keep-alive

data: {"id": "msg_1", "object": "chat.completion.chunk", "choices": [{"delta": {"content": "The"}}]}

data: {"id": "msg_1", "object": "chat.completion.chunk", "choices": [{"delta": {"content": " capital"}}]}

data: {"id": "msg_1", "object": "chat.completion.chunk", "choices": [{"delta": {"content": " of"}}]}

data: [DONE]`;

const promptConstruction = `User: "What's the capital of France?"

System internally builds the array:
[
  {"role": "system", "content": "You are a helpful AI assistant. Limit answers to 1 sentence."},
  {"role": "user", "content": "Hi"},
  {"role": "assistant", "content": "Hello! How can I help?"},
  {"role": "user", "content": "What's the capital of France?"}
]

Tokenized and sent to Inference Engine.`;

const nosqlDataModel = `// DynamoDB / Cassandra Table Schema
// Partition Key: session_id
// Sort Key: message_id (or timestamp)

{
  "session_id": "sess_12345",         // PK
  "message_id": "msg_001",            // SK
  "user_id": "usr_987",               // GSI (Global Secondary Index)
  "role": "user",                     // 'user', 'assistant', 'system'
  "content": "What's the capital?",
  "created_at": "2023-10-01T12:00:00Z",
  "tokens": 6
}`;

const capacityRows = [
  { metric: "Daily Active Users (DAU)", calculation: "Given", value: "100M" },
  { metric: "Peak concurrent chat sessions", calculation: "DAU × 5%", value: "5M" },
  { metric: "Messages / sec (peak)", calculation: "5M × 0.1 msg/min", value: "~8K msg/s" },
  { metric: "Avg prompt tokens", calculation: "Given (history + system)", value: "~2K tokens" },
  { metric: "Avg completion tokens", calculation: "Given", value: "~500 tokens" },
  { metric: "Total tokens/sec (peak)", calculation: "8K × 2.5K tokens", value: "~20M tokens/s" },
  { metric: "GPU inference nodes (A100 80GB)", calculation: "~500 tokens/s/GPU × batching", value: "~4K nodes" },
  { metric: "Chat history storage", calculation: "100M DAU × 50 msgs × 1KB", value: "~5 TB/day" },
];

const commonApiErrors = buildApiErrors(["realtime"], []);

export const content: ProblemContent = {
  slug: "108-llm-chat-application-chatgpt",
      stars: 5,
  category: "ai-applied-systems",
  difficulty: "hard",
  companies: ["OpenAI","Anthropic","Google","Meta"],
  apiErrorDomains: ["realtime"],
  seniorDepth: {
  "slug": "108-llm-chat-application-chatgpt",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch25": "SSE token stream. Context manager builds prompt from history. KV-cache affinity routes follow-ups to same GPU.",
    "arch50": "Focus on WebSocket connections, chat history storage, and streaming LLM responses.",
    "arch75": "Staff angles: Context window management, GPU orchestration, and KV cache scaling."
  },
  "preamble": {
    "prompt": "Design ChatGPT for 100M DAU, ~8K messages/sec peak, ~20M tokens/sec inference throughput, TTFT p99 < 1.5s, and 500+ tokens/sec generation, with a self-hosted GPU fleet and chat history at billion-message scale.",
    "clarifyingQuestions": [
      {
        "question": "Are we hosting our own LLM models or using a third-party API?",
        "why": "Hosting own models requires deep GPU cluster management and inference routing. Using APIs shifts the focus entirely to state management and UI streaming."
      },
      {
        "question": "Do we need to retain chat history indefinitely?",
        "why": "Impacts database choice (e.g., Cassandra for massive write-heavy logs)."
      },
      {
        "question": "What is the expected latency for the first token?",
        "why": "Time To First Token (TTFT) is the most critical UX metric for LLM apps."
      }
    ],
    "inScope": [
      "Real-time streaming of tokens to the client",
      "Chat session and history management",
      "Context window truncation and summarization",
      "Orchestration of inference requests (if hosting models)"
    ],
    "outOfScope": [
      "Training or fine-tuning the foundational models",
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
      "answer": "Server-Sent Events (SSE) or WebSockets. SSE is often preferred because it leverages standard HTTP/2 multiplexing, works easily through standard load balancers, and fits the unidirectional nature of token streaming perfectly.",
      "level": "senior"
    },
    {
      "question": "When a conversation gets too long, how do you manage the LLM's context window limit?",
      "answer": "The orchestrator must selectively truncate history. Strategies include: dropping the oldest messages (sliding window), keeping the system prompt + recent messages, or periodically running a background task to summarize older messages into a dense context block.",
      "level": "staff"
    },
    {
      "question": "If we host our own models, how do we efficiently route inference requests to a cluster of GPUs?",
      "answer": "LLM inference is memory-bound (specifically the KV cache). Requests for the same chat session should be routed to the same GPU node if possible to reuse the KV cache, significantly reducing latency and compute overhead. If the node is busy, we fallback to another node and recompute the prompt cache.",
      "level": "staff"
    },
    {
      "question": "How do you budget TTFT vs TPOT under continuous batching?",
      "answer": "Time to first token (TTFT) consists of prefill latency (processing the prompt) plus scheduler queue wait time, whereas time per output token (TPOT) measures each decode step (approximately 20 to 50ms per token when batched). Larger batches increase throughput but add 200 to 500ms of queue wait to TTFT. For responsive chat UX, cap batch size at 32 to 64 for interactive sessions, while batching offline jobs at 256 or more. Target TTFT p99 under 1.5s and TPOT around 30 to 50ms (20 to 30 tokens/sec), raising alerts if TTFT p99 exceeds 2s or TPOT exceeds 80ms.",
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
      "trigger": "Users complain about 10-second wait times; TTFT is too high."
    },
    {
      "phase": "Phase 2: Streaming & History",
      "description": "Implement SSE for streaming tokens. Introduce a database to store conversation history and manage context windows.",
      "components": [
        "Server-Sent Events (SSE)",
        "PostgreSQL / DynamoDB for Chat History",
        "Redis for rate limiting"
      ],
      "trigger": "Costs explode due to sending massive, unmanaged context arrays; need in-house model hosting."
    },
    {
      "phase": "Phase 3: Custom Inference & KV Routing",
      "description": "Deploy open-source models on a managed GPU cluster. Implement intelligent routing to optimize KV cache hits.",
      "components": [
        "GPU Inference Cluster (vLLM / TGI)",
        "Context-aware Load Balancer",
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
        "target": "> 20 tokens/sec",
        "rationale": "Must be faster than human reading speed."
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
        "detection": "Inference servers crash with CUDA out of memory errors; 500 errors spike.",
        "mitigation": "Implement continuous batching and strict KV cache memory limits (e.g., PagedAttention). Gracefully degrade by rejecting new requests rather than crashing."
      },
      {
        "scenario": "Safety Filter False Positives",
        "detection": "High volume of user reports that benign queries are blocked.",
        "mitigation": "Allow users to contest flags. Implement a fast, secondary fallback classifier, or adjust the moderation threshold dynamically."
      },
      {
        "scenario": "Thundering Herd on a specific model tier",
        "detection": "GPT-4 endpoint latency spikes while GPT-3.5 is idle.",
        "mitigation": "Implement dynamic pricing or hard queue limits. Surface wait times in the UI to manage expectations."
      }
    ],
    "costDrivers": [
      "GPU Compute (A100s / H100s) for inference",
      "API costs (if using third-party providers, token costs dominate)",
      "Database storage for billions of chat messages"
    ],
    "multiRegion": "Users can be routed to the nearest regional GPU cluster to minimize TTFT. Chat history can be replicated asynchronously since users rarely access the same chat session from two different continents simultaneously."
  }
} as any,
  title: "Design an LLM Chat Application (ChatGPT)",
  order: 108,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer whether you host your own models or call a third-party API, because that single answer shifts the design from GPU fleet management to session storage and streaming UX. Confirm context window size, chat history retention, and whether multi-turn memory is in scope.</p>
          <ul>
          <li><strong>Conversational UI</strong>: Users can send text prompts and receive text responses from an AI.</li>
          <li><strong>Streaming Responses</strong>: Responses must be streamed back to the user token-by-token in real-time.</li>
          <li><strong>Context/History</strong>: The AI must remember the context of the current conversation session.</li>
          <li><strong>Chat History</strong>: Users can view, resume, and delete past conversation threads.</li>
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
          <p>Your interviewer will stress-test TTFT (time to first token) versus TPOT (time per output token) as separate tuning knobs, because users feel latency until the first token arrives and then care about ongoing generation speed. They will also probe context window overflow and how history is truncated or summarized without losing coherence.</p>
          <ul>
          <li><strong>Low TTFT (Time To First Token)</strong>: The user should see the first word within 500ms to feel the system is responsive.</li>
          <li><strong>High Throughput (Tokens per Second)</strong>: Generation speed should match or exceed human reading speed (~20-30 tokens/sec).</li>
          <li><strong>Scalability</strong>: GPU resources are extremely expensive and limited; the system must maximize GPU utilization via batching.</li>
          <li><strong>Context Window Limits</strong>: The system must gracefully handle truncating or summarizing history when the context window is exceeded.</li>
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
          <p>Size the GPU fleet from peak tokens per second rather than raw messages per second, because each message carries approximately 2.5K tokens on average when conversation history and system prompts are included.</p>
          <CapacityTable rows={capacityRows} />
          <h4>Latency Budget: TTFT vs TPOT</h4>
          <ContentTable
            headers={["Phase", "Component", "Budget", "Notes"]}
            rows={[
              { Phase: "Prefill", Component: "Context fetch (DynamoDB)", Budget: "50ms", Notes: "O(1) by session_id; cache hot sessions in Redis" },
              { Phase: "Prefill", Component: "Prompt tokenization", Budget: "20ms", Notes: "2K tokens on CPU" },
              { Phase: "Prefill", Component: "GPU prefill (attention over prompt)", Budget: "400 to 800ms", Notes: "Dominates TTFT; KV cache written here" },
              { Phase: "Prefill", Component: "Scheduler queue wait", Budget: "0 to 500ms", Notes: "Grows with batch size; tune for chat vs batch jobs" },
              { Phase: "Decode", Component: "TPOT per token (batched decode)", Budget: "30 to 50ms", Notes: "≈20 to 30 tokens/sec perceived speed" },
              { Phase: "Decode", Component: "SSE flush to client", Budget: "5ms", Notes: "Per chunk; HTTP/2 multiplexed" },
            ]}
          />
          <p>
            <strong>TTFT target</strong>: sum of prefill rows ≈ 1.5s p99.
            <strong> TPOT target</strong>: 30 to 50ms keeps generation ahead of reading speed (~250 WPM).
            Prefix-aware routing to a GPU with warm KV cache can cut prefill by 60% on follow-up messages in the same session.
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
            Walk your interviewer through a split that mirrors every production chat app: familiar web patterns on the left, covering session storage, rate limiting, and authentication, and GPU-bound inference on the right where TTFT and token throughput dominate user experience. We keep a long-lived SSE connection from the API, the Context Manager assembles prompt history within the model window on every turn, and the inference fleet runs continuous batching with KV-cache affinity so follow-up messages in the same session skip expensive prefill.
          </p>
          <p>
            With capacity requirements of approximately 8K messages/sec peak and 20M tokens/sec aggregate throughput, prefix-aware routing to GPUs with warm KV caches can cut prefill latency by 60% on multi-turn conversations. Chat history lands in a write-optimized NoSQL store partitioned by session_id for O(1) retrieval on every turn.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Budget TTFT (prefill over the full context window) separately from TPOT (decode per token), as they rely on different tuning knobs. Larger continuous-batching batch sizes raise throughput but add queue wait times that inflate TTFT. Ask how context window overflow is handled before exploring summarization, sliding window policies, or retrieval-augmented generation.</p>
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
            The synchronous chat path fetches conversation history, builds the prompt within the context budget, routes to a GPU with KV-cache affinity, and streams tokens over SSE. Everything else, including summarization of older turns, safety filtering, and model experimentation, stays off the hot path or runs asynchronously after the first token ships.
          </p>
          <section>
            <h3>1. Streaming via Server-Sent Events (SSE)</h3>
            <p>
              Never wait for a full completion before responding to the user. Server-Sent Events stream tokens incrementally as the GPU generates them, keeping perceived latency minimal even when full generation takes 10 seconds or longer. For underlying transport considerations, see <Link prefetch={false} href="/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns" className="content-internal-link">Network Protocols (HTTP, gRPC, WebSocket)</Link>.
            </p>
            <p>
              Waiting for a 500-word response to fully generate on the GPU before sending it to the client takes 10+ seconds, creating an unacceptable user experience.
              We use <strong>Server-Sent Events (SSE)</strong> (or WebSockets) to stream chunks to the client as soon as the GPU outputs them. SSE is preferred over WebSockets here because it is strictly unidirectional (Server to Client) and leverages standard HTTP/2 multiplexing without connection hijacking overhead.
            </p>
            <CodeBlock language="text" code={sseExample} />
          </section>

          <section>
            <h3>2. Context Manager & Prompt Builder</h3>
            <p>
              The language model is strictly stateless, so the Context Manager rebuilds the full prompt array from database history on every turn and enforces the model context window budget.
            </p>
            <p>
              LLMs are strictly stateless mathematical functions. To give the illusion of memory, the server must fetch the recent chat history from the database and prepend it to the user&apos;s prompt before sending it to the model.
            </p>
            <CodeBlock language="json" code={promptConstruction} />
            <p>
              If the history exceeds the model context window (such as 8K or 128K tokens), the Context Manager must intervene:
              <br/>1. <strong>Truncation (Sliding Window)</strong>: Simply drop the oldest messages.
              <br/>2. <strong>Summarization</strong>: Use a background worker to summarize older blocks of conversation into a dense paragraph and inject that as a system prompt.
              <br/>3. <strong>RAG (Retrieval-Augmented Generation)</strong>: Vectorize past messages into a VectorDB and retrieve only semantically relevant past messages using techniques covered in <Link prefetch={false} href="/system-design/core-concepts/35-vector-embeddings-and-ann-search" className="content-internal-link">Vector Embeddings and Approximate Nearest Neighbor Search</Link>.
            </p>
          </section>

          <section>
            <h3>3. The Inference Engine & GPU Optimization ⭐</h3>
            <p>
              Production inference requires specialized runtimes like vLLM or TensorRT-LLM rather than raw PyTorch scripts. Continuous batching and PagedAttention are critical to maximize GPU utilization and prevent out-of-memory crashes.
            </p>
            <p>
              Running an LLM in production requires specialized, highly optimized inference engines (like <strong>vLLM</strong> or <strong>TensorRT-LLM</strong>), not just a raw PyTorch script.
            </p>

            <h4>Continuous Batching (Iteration-Level Scheduling)</h4>
            <AsciiDiagram diagram={continuousBatchingAscii} />
            <p>
              In traditional request-level batching, the GPU waits for the longest request in the batch to finish before accepting new requests. 
              <strong>Continuous Batching</strong> ejects finished requests at the exact token iteration they finish and inserts new requests instantly. This dramatically increases GPU utilization and throughput.
            </p>

            <h4>KV Cache & PagedAttention</h4>
            <AsciiDiagram diagram={kvCacheAscii} />
            <p>
              The <strong>KV Cache</strong> stores the internal self-attention state tensors (Keys and Values) for previously generated tokens so they do not have to be recomputed for every new token. However, KV cache memory is highly dynamic, leading to extreme memory fragmentation on the GPU.
              <strong>PagedAttention</strong> (introduced by vLLM) solves this by managing GPU memory exactly like an operating system manages RAM using virtual memory pages. This allows KV cache blocks to be non-contiguous in physical VRAM, virtually eliminating memory fragmentation and allowing 2-4x larger batch sizes without out-of-memory crashes.
            </p>
          </section>

          <section>
            <h3>4. Model Router & Prefix Caching</h3>
            <p>
              Prefix-aware routing directs follow-up messages in the same session to a GPU worker that already holds the warm KV cache in VRAM, cutting prefill latency by up to 60% on multi-turn dialogues. Similar local context caching patterns power advanced code agents such as our <Link prefetch={false} href="/system-design/problems/109-ai-coding-assistant-cursor" className="content-internal-link">AI Coding Assistant (Cursor)</Link>.
            </p>
            <p>
              A specialized L7 load balancer routes requests to Inference Nodes. 
              Advanced routers implement <strong>Prefix-Aware Routing</strong>: if a user asks a follow-up question regarding a massive 10,000-word document, the router hashes the document (the prefix) and ensures the request is routed to the exact GPU node that already holds that document&apos;s KV cache in its memory. This skips the expensive &quot;prefill&quot; phase, saving massive amounts of compute.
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
          <p>Standard REST requests would timeout waiting for an LLM to generate 1000 words. We must use <strong>Server-Sent Events (SSE)</strong>.</p>
          <section>
            <h3>Chat Completion Stream</h3>
            <CodeBlock language="http" code={sseExample} />
          </section>
          <section>
            <h3>Prompt Construction</h3>
            <p>The API server dynamically constructs the full context window before querying the LLM Engine.</p>
            <CodeBlock language="text" code={promptConstruction} />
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
          <p>Because the LLM engine is stateless, the API Gateway must fetch the entire conversation history from the database on every request to construct the prompt array. We use a highly scalable <strong>NoSQL database</strong> (like DynamoDB or Cassandra) for O(1) history retrieval by <code>session_id</code>.</p>
          <CodeBlock language="json" code={nosqlDataModel} />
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
              { "Failure Case": "GPU Node OOM (Out of Memory)", "System Solution Design": "Inference engine strictly monitors KV cache allocation and queues requests if VRAM is full. Node auto-restarts on crash." },
              { "Failure Case": "High Traffic Spikes", "System Solution Design": "Scale-out takes minutes due to large model weights (10-100GB). We must use a dynamic queue and inform users of wait times, plus keep pre-warmed standby nodes." },
              { "Failure Case": "Database Slowdown", "System Solution Design": "Use a highly scalable NoSQL database (DynamoDB / Cassandra) keyed by SessionID for O(1) history retrieval." },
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
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip deep architectural variants unless targeting staff level.</p>
                <ul className="minute-cut-list">
                  <li>Server-Sent Events streaming protocol (8 min)</li>
                  <li>Context manager and prompt assembly from database history (9 min)</li>
                  <li>GPU continuous batching and KV-cache affinity routing (8 min)</li>
                </ul>
              </li>
              <li>The language model is stateless; the server rebuilds the prompt array from database history on every turn.</li>
              <li>Stream tokens via SSE due to its unidirectional, HTTP-friendly model, and never wait for full completion.</li>
              <li>Split TTFT (prefill plus queue wait) from TPOT (token decode), as they represent distinct tuning knobs.</li>
              <li>GPU optimization: use continuous batching and PagedAttention for KV cache management, combined with prefix routing for follow-up turns.</li>
              <li>Handle context window overflow with sliding window truncation, periodic summarization, or RAG over past messages.</li>
              <li>Enforce rate limits based on token counts rather than request counts, and maintain a strict maximum token cap per response.</li>
              <li>Common pitfall: building a synchronous full-response API where a 10-second wait degrades user experience; always stream output incrementally.</li>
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
              Using OpenAI/Anthropic APIs is easy and requires zero GPU infrastructure, but costs scale linearly per token and data privacy is a major concern for enterprise customers.
              Hosting open-weights models (Llama 3, Mistral) on AWS EC2/GCP GPUs requires heavy MLOps engineering and high upfront fixed costs, but provides absolute data privacy, no vendor lock-in, and can be dramatically cheaper at massive scale.
            </p>
          </section>
          <section>
            <h3>Latency (TTFT) vs. Throughput (Batch Size)</h3>
            <p>
              To process requests efficiently, the inference engine batches multiple users' prompts together. A larger batch size drastically increases total tokens/sec (throughput), but increases the Time-To-First-Token (TTFT) latency because the GPU must process everyone's prompt simultaneously before emitting the first word. You must tune the max batch size based on whether you are optimizing for real-time human chat (optimize for low TTFT) or offline background summarization (optimize for max throughput).
            </p>
          </section>
        </div>
      ),
    },
  ],
};
