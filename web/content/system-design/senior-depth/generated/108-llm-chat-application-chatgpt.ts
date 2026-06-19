import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "108-llm-chat-application-chatgpt",
  targetLevel: "staff",
  sheetGuidance: {
      "arch50": "Focus on WebSocket connections, chat history storage, and streaming LLM responses.",
      "arch75": "Staff angles: Context window management, GPU orchestration, and KV cache scaling."
  },
  preamble: {
    prompt: "Design an LLM Chat Application (like ChatGPT or Claude).",
    clarifyingQuestions: [
      { question: "Are we hosting our own LLM models or using a third-party API?", why: "Hosting own models requires deep GPU cluster management and inference routing. Using APIs shifts the focus entirely to state management and UI streaming." },
      { question: "Do we need to retain chat history indefinitely?", why: "Impacts database choice (e.g., Cassandra for massive write-heavy logs)." },
      { question: "What is the expected latency for the first token?", why: "Time To First Token (TTFT) is the most critical UX metric for LLM apps." },
    ],
    inScope: [
      "Real-time streaming of tokens to the client",
      "Chat session and history management",
      "Context window truncation and summarization",
      "Orchestration of inference requests (if hosting models)",
    ],
    outOfScope: [
      "Training or fine-tuning the foundational models",
      "Detailed implementation of the transformer architecture",
    ],
    assumptions: [
      "The system handles millions of concurrent users",
      "Responses are generated via an autoregressive language model",
      "Users expect immediate streaming feedback",
    ],
  },
  probes: [
    {
      question: "How do you stream tokens from the server to the client efficiently?",
      answer: "Server-Sent Events (SSE) or WebSockets. SSE is often preferred because it leverages standard HTTP/2 multiplexing, works easily through standard load balancers, and fits the unidirectional nature of token streaming perfectly.",
      level: "senior",
    },
    {
      question: "When a conversation gets too long, how do you manage the LLM's context window limit?",
      answer: "The orchestrator must selectively truncate history. Strategies include: dropping the oldest messages (sliding window), keeping the system prompt + recent messages, or periodically running a background task to summarize older messages into a dense context block.",
      level: "staff",
    },
    {
      question: "If we host our own models, how do we efficiently route inference requests to a cluster of GPUs?",
      answer: "LLM inference is memory-bound (specifically the KV cache). Requests for the same chat session should be routed to the same GPU node if possible to reuse the KV cache, significantly reducing latency and compute overhead. If the node is busy, we fallback to another node and recompute the prompt cache.",
      level: "staff",
    },
    {
      question: "How do you protect the system from abusive users generating infinite text?",
      answer: "Strict rate limiting (Token bucket) at the API Gateway based on token count, not just request count. Set a maximum generation limit (max_tokens). Monitor output continuously, and cut off connections that exceed thresholds or violate safety classifiers.",
      level: "senior",
    }
  ],
  evolution: [
    {
      phase: "Phase 1: Stateless API Wrapper",
      description: "A simple web app that accepts a prompt and waits synchronously for the full response from an external API (like OpenAI).",
      components: ["React SPA", "Node.js API", "External LLM API"],
      trigger: "Users complain about 10-second wait times; TTFT is too high.",
    },
    {
      phase: "Phase 2: Streaming & History",
      description: "Implement SSE for streaming tokens. Introduce a database to store conversation history and manage context windows.",
      components: ["Server-Sent Events (SSE)", "PostgreSQL / DynamoDB for Chat History", "Redis for rate limiting"],
      trigger: "Costs explode due to sending massive, unmanaged context arrays; need in-house model hosting.",
    },
    {
      phase: "Phase 3: Custom Inference & KV Routing",
      description: "Deploy open-source models on a managed GPU cluster. Implement intelligent routing to optimize KV cache hits.",
      components: ["GPU Inference Cluster (vLLM / TGI)", "Context-aware Load Balancer", "Vector DB for RAG capabilities"],
      trigger: "Inference costs require deep hardware optimization.",
    },
  ],
  operational: {
    slos: [
      { metric: "Time To First Token (TTFT)", target: "99% < 1.5s", rationale: "Crucial for perceived performance and UX." },
      { metric: "Token Generation Rate", target: "> 20 tokens/sec", rationale: "Must be faster than human reading speed." },
      { metric: "Availability", target: "99.9%", rationale: "Standard consumer application availability." },
    ],
    incidents: [
      {
        scenario: "GPU Out of Memory (OOM)",
        detection: "Inference servers crash with CUDA out of memory errors; 500 errors spike.",
        mitigation: "Implement continuous batching and strict KV cache memory limits (e.g., PagedAttention). Gracefully degrade by rejecting new requests rather than crashing.",
      },
      {
        scenario: "Safety Filter False Positives",
        detection: "High volume of user reports that benign queries are blocked.",
        mitigation: "Allow users to contest flags. Implement a fast, secondary fallback classifier, or adjust the moderation threshold dynamically.",
      },
      {
        scenario: "Thundering Herd on a specific model tier",
        detection: "GPT-4 endpoint latency spikes while GPT-3.5 is idle.",
        mitigation: "Implement dynamic pricing or hard queue limits. Surface wait times in the UI to manage expectations.",
      },
    ],
    costDrivers: [
      "GPU Compute (A100s / H100s) for inference",
      "API costs (if using third-party providers, token costs dominate)",
      "Database storage for billions of chat messages",
    ],
    multiRegion: "Users can be routed to the nearest regional GPU cluster to minimize TTFT. Chat history can be replicated asynchronously since users rarely access the same chat session from two different continents simultaneously.",
  },
};
