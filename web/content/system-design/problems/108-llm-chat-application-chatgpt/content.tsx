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

const commonApiErrors = buildApiErrorsForProblem("108-llm-chat");

export const content: ProblemContent = {
  slug: "108-llm-chat-application-chatgpt",
  category: "ai-applied-systems",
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
            An LLM Chat application combines standard web architecture (databases for chat history, rate limiters) with specialized ML inference infrastructure. We can structure this into three distinct layers:
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <ul>
            <li><strong>API / Gateway Layer</strong>: Terminates SSL and handles user authentication and rate limiting. It maintains long-lived Server-Sent Event (SSE) connections to stream generated tokens directly back to the user's browser.</li>
            <li><strong>Service Layer</strong>: The <em>Context Manager</em> fetches conversation history from the DB to build the full prompt, and the <em>Inference Engine Fleet</em> (vLLM / TensorRT-LLM) manages massive GPU clusters, performing Continuous Batching and KV-Caching to generate tokens.</li>
            <li><strong>Data / Storage Layer</strong>: Relies on an ultra-fast NoSQL store (DynamoDB or Cassandra) for O(1) retrieval of chat histories, and distributed blob storage (S3) for persisting multi-gigabyte open-weights LLM model files.</li>
          </ul>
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
              We use <strong>Server-Sent Events (SSE)</strong> (or WebSockets) to stream chunks to the client as soon as the GPU outputs them. SSE is preferred over WebSockets here because it is strictly unidirectional (Server to Client) and leverages standard HTTP/1.1 multiplexing without connection hijacking overhead.
            </p>
            <CodeBlock language="text" code={sseExample} />
          </section>

          <section>
            <h3>2. Context Manager & Prompt Builder</h3>
            <p>
              LLMs are strictly stateless mathematical functions. To give the illusion of memory, the server must fetch the recent chat history from the database and prepend it to the user's prompt before sending it to the model.
            </p>
            <CodeBlock language="json" code={promptConstruction} />
            <p>
              If the history exceeds the model's context window (e.g., 8K or 128K tokens), the Context Manager must intervene:
              <br/>1. <strong>Truncation (Sliding Window)</strong>: Simply drop the oldest messages.
              <br/>2. <strong>Summarization</strong>: Use a background worker to summarize older blocks of conversation into a dense paragraph and inject that as a system prompt.
              <br/>3. <strong>RAG (Retrieval-Augmented Generation)</strong>: Vectorize past messages into a VectorDB and retrieve only semantically relevant past messages.
            </p>
          </section>

          <section>
            <h3>3. The Inference Engine & GPU Optimization ⭐</h3>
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
              The <strong>KV Cache</strong> stores the internal self-attention state tensors (Keys and Values) for previously generated tokens so they don't have to be recomputed for every new token. However, KV cache memory is highly dynamic, leading to extreme memory fragmentation on the GPU.
              <strong>PagedAttention</strong> (introduced by vLLM) solves this by managing GPU memory exactly like an OS manages CPU RAM: using virtual memory pages. This allows KV cache blocks to be non-contiguous in physical VRAM, virtually eliminating memory fragmentation and allowing 2-4x larger batch sizes without OOM crashes.
            </p>
          </section>

          <section>
            <h3>4. Model Router & Prefix Caching</h3>
            <p>
              A specialized L7 load balancer routes requests to Inference Nodes. 
              Advanced routers implement <strong>Prefix-Aware Routing</strong>: if a user asks a follow-up question regarding a massive 10,000-word document, the router hashes the document (the prefix) and ensures the request is routed to the exact GPU node that already holds that document's KV cache in its memory. This skips the incredibly expensive "prefill" phase, saving massive amounts of compute.
            </p>
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design (Streaming)",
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
