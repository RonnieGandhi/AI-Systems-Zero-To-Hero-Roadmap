import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, continuousBatchingAscii, kvCacheAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";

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

const commonApiErrors = buildApiErrorsForProblem("108-llm-chat");

export const content: ProblemContent = {
  slug: "108-llm-chat-application-chatgpt",
  category: "ai-systems",
  difficulty: "hard",
  stars: 5,
  title: "Design an LLM Chat Application (ChatGPT)",
  order: 108,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Conversational UI</strong>: Users can send text prompts and receive text responses from an AI.</li>
          <li><strong>Streaming Responses</strong>: Responses must be streamed back to the user token-by-token in real-time.</li>
          <li><strong>Context/History</strong>: The AI must remember the context of the current conversation session.</li>
          <li><strong>Chat History</strong>: Users can view, resume, and delete past conversation threads.</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low TTFT (Time To First Token)</strong>: The user should see the first word within 500ms to feel the system is responsive.</li>
          <li><strong>High Throughput (Tokens per Second)</strong>: Generation speed should match or exceed human reading speed (~20-30 tokens/sec).</li>
          <li><strong>Scalability</strong>: GPU resources are extremely expensive and limited; the system must maximize GPU utilization via batching.</li>
          <li><strong>Context Window Limits</strong>: The system must gracefully handle truncating or summarizing history when the context window is exceeded.</li>
        </ul>
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Architecture",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            An LLM Chat application combines standard web architecture (databases for chat history, rate limiters) with specialized ML inference infrastructure.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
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
            <h3>1. Streaming via Server-Sent Events (SSE)</h3>
            <p>
              Waiting for a 500-word response to fully generate on the GPU before sending it to the client takes 10+ seconds. This is unacceptable UX.
              We use <strong>Server-Sent Events (SSE)</strong> (or WebSockets) to stream chunks to the client as soon as the GPU outputs them.
            </p>
            <CodeBlock language="text" code={sseExample} />
          </section>

          <section>
            <h3>2. Context Manager & Prompt Builder</h3>
            <p>
              LLMs are strictly stateless. To give the illusion of memory, the server must fetch the recent chat history from the database and prepend it to the user's prompt.
            </p>
            <CodeBlock language="json" code={promptConstruction} />
            <p>
              If the history exceeds the model's context window (e.g., 8K tokens), the Context Manager must either:
              <br/>1. Truncate older messages (sliding window).
              <br/>2. Use an asynchronous process to generate a summary of the older messages and inject the summary.
            </p>
          </section>

          <section>
            <h3>3. The Inference Engine & GPU Optimization ⭐</h3>
            <p>
              Running an LLM in production requires specialized inference engines (like <strong>vLLM</strong> or <strong>TensorRT-LLM</strong>), not just a raw PyTorch script.
            </p>

            <h4>Continuous Batching</h4>
            <AsciiDiagram diagram={continuousBatchingAscii} />
            <p>
              In traditional batching, the GPU waits for the longest request in the batch to finish before accepting new requests. 
              <strong>Continuous Batching</strong> ejects finished requests at the iteration level and inserts new ones instantly, dramatically increasing GPU throughput.
            </p>

            <h4>KV Cache & PagedAttention</h4>
            <AsciiDiagram diagram={kvCacheAscii} />
            <p>
              The <strong>KV Cache</strong> stores the internal self-attention states for previously generated tokens so they don't have to be recomputed. However, KV cache memory is highly dynamic and unpredictable, leading to memory fragmentation on the GPU.
              <strong>PagedAttention</strong> (introduced by vLLM) solves this by managing GPU memory like an OS manages RAM: using virtual memory pages. This allows KV cache blocks to be non-contiguous, virtually eliminating memory fragmentation and allowing 2-4x larger batch sizes.
            </p>
          </section>

          <section>
            <h3>4. Model Router</h3>
            <p>
              A specialized load balancer that routes requests to Inference Nodes. 
              Advanced routers implement <strong>Prefix Caching</strong> routing: if a user is asking a follow-up question in a long document, the router attempts to send the request to the specific GPU node that already holds the document's KV cache in its memory, skipping the expensive "prefill" phase.
            </p>
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance & Scaling",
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
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>Open Weights vs Managed API</h3>
            <p>
              Using OpenAI/Anthropic APIs is easy and requires no GPU infrastructure, but costs scale linearly and data privacy is a concern.
              Hosting open-weights models (Llama 3, Mistral) on AWS EC2/GCP GPUs requires heavy MLOps engineering but provides absolute data privacy and can be cheaper at massive scale.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
