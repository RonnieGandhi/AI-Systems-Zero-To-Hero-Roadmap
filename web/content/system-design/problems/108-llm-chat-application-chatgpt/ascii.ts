export const architectureAscii = `
                              ┌─────────────────────────┐
                              │         Clients         │
                              │  Web / iOS / Android    │
                              │                         │
                              │  HTTPS + SSE streaming  │
                              └────────────┬────────────┘
                                           │
                              ┌────────────▼─────────────┐
                              │       API Gateway        │
                              │                          │
                              │ • Authentication / JWT   │
                              │ • Request + token limits │
                              │ • Required input safety  │
                              │   checks                 │
                              │ • generation_id          │
                              │ • SSE stream + resume    │
                              │   via event IDs          │
                              │ • Cancel generation      │
                              └────────────┬─────────────┘
                                           │
                              ┌────────────▼─────────────┐
                              │ Context Manager / Chat   │
                              │ Service                  │
                              │                          │
                              │ • Authorize conversation │
                              │ • Fetch bounded history  │
                              │ • Build context window   │
                              │ • Summary / retrieval    │
                              │ • Idempotent assistant   │
                              │   turn persistence       │
                              └───────┬──────────┬───────┘
                                      │          │
                         ┌────────────▼───┐  ┌───▼──────────────┐
                         │ NoSQL Store    │  │ Redis            │
                         │                │  │                  │
                         │ DynamoDB /     │  │ • Rate limits    │
                         │ Cassandra      │  │ • Hot context    │
                         │                │  │   cache          │
                         │ PK:            │  │ • Short SSE      │
                         │ conversation_id│  │   replay buffer  │
                         │ SK: message_seq│  │                  │
                         │                │  └──────────────────┘
                         │ Separate       │
                         │ user_          │
                         │ conversations  │
                         │ access pattern │
                         └────────┬───────┘
                                  │
                         ┌────────▼─────────────┐
                         │    Prompt Builder    │
                         │                      │
                         │ • System prompt      │
                         │ • Recent messages    │
                         │ • Summary / RAG      │
                         │ • Prompt tokenization│
                         │   + token accounting │
                         │ • prompt_tokens +    │
                         │   max_output_tokens  │
                         │   ≤ context limit    │
                         └──────────┬───────────┘
                                    │
                         ┌──────────▼────────────┐
                         │     Model Router      │
                         │                       │
                         │ • Model / tier select │
                         │ • Load aware routing  │
                         │ • Prefix aware route  │
                         │ • Prefer warm prefix  │
                         │   KV cache            │
                         │ • Load aware fallback │
                         └──────────┬────────────┘
                                    │
                         ┌──────────▼────────────┐
                         │     Inference Fleet   │
                         │                       │
                         │ • NVIDIA GPU cluster  │
                         │ • vLLM / TensorRT-LLM │
                         │ • Continuous batching │
                         │ • Paged KV cache      │
                         │ • Per generation      │
                         │   deadlines           │
                         └──────────┬────────────┘
                                    │
                                    │ token chunks / completion
                                    ▼
                         ┌─────────────────────────┐
                         │   Response Handling     │
                         │                         │
                         │ • Required output       │
                         │   safety checks         │
                         │ • Stream chunks to API  │
                         │   Gateway over SSE      │
                         │ • Replay by event ID    │
                         │   / Last-Event-ID       │
                         │ • Persist partial and   │
                         │   final assistant turn  │
                         │ • Cancellation state    │
                         │ • Idempotent completion │
                         └────────────┬────────────┘
                                      │
                                      ├──────────────► SSE to Clients
                                      │
                                      └──────────────► NoSQL Store

                     ┌──────────────────────────────────────────┐
                     │       MULTI REGION / DISASTER RECOVERY   │
                     │                                          │
                     │ • Session affinity to a home region      │
                     │ • Durable history async replicated       │
                     │   to secondary region                    │
                     │ • Fail over when home region is down     │
                     │ • Rebuild transient KV cache after DR    │
                     │ • Replication lag defines DR RPO         │
                     └──────────────────────────────────────────┘

                     ┌──────────────────────────────────────────┐
                     │             SYSTEM TARGETS               │
                     │                                          │
                     │ • TTFT p99 < 1.5s                        │
                     │ • Token generation > 20 tokens/sec       │
                     │ • Availability: 99.9%                    │
                     │ • Peak: ~8K messages/sec                 │
                     │ • Peak: ~20M total tokens/sec            │
                     │ • Decode planning: ~4M output tokens/s   │
                     └──────────────────────────────────────────┘
`;

export const continuousBatchingAscii = `
--- Traditional Static Batching ---
Req 1 (short):   ████ (done)
Req 2 (long) :   ████████████████
Req 3 (medium): ████████ (done)
                 └──────── Batch slot remains occupied
Result: completed requests wait for the batch scheduling boundary
        before new work can replace them.

--- Continuous Batching ---
Req 1 (short):   ████ (done) ──► Eject at token iteration, admit Req 4
Req 2 (long) :   ████████████████
Req 3 (medium): ████████ (done) ──► Eject at token iteration, admit Req 5
Req 4 (new)  :         ████████
Req 5 (new)  :                 ██████
Result: iteration level scheduling keeps runnable decode work available,
        improving GPU utilization and throughput.
`;

export const kvCacheAscii = `
--- KV Cache During Autoregressive Generation ---
Prompt tokens ──► Prefill ──► compute and store K/V state in GPU memory

Decode token 1 ──► reuse prior K/V + compute K/V for the new token
Decode token 2 ──► reuse prior K/V + compute K/V for the new token
Decode token N ──► reuse K/V for all prior tokens + compute the new token

* KV cache memory grows with active sequence length.
* The cache is dynamic because concurrent requests have different lengths.
* Large contiguous allocations can increase fragmentation and reduce the
  VRAM available for useful concurrent requests.

--- Paged KV Cache / PagedAttention ---
Logical KV blocks ──► page table ──► non contiguous physical GPU blocks

* Pages let logical cache blocks use non contiguous physical memory.
* Completed requests release their pages for reuse by new requests.
* This reduces fragmentation and can increase effective batching capacity.
* Actual gains depend on model architecture, sequence length, workload,
  and available GPU memory.
`;
