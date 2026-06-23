export const architectureAscii = `
               ┌───────────────────────┐          ┌───────────────────────┐
               │      Web Client       │          │     Mobile Client     │
               │  (React/Next.js UI)   │          │     (iOS/Android)     │
               └───────────┬───────────┘          └───────────┬───────────┘
                           │ (HTTPS / Server-Sent Events)     │
               ┌───────────▼──────────────────────────────────▼───────────┐
               │                    API Gateway / WAF                     │
               │         (Rate Limiting, JWT Auth, SSL Termination)       │
               └───────────┬──────────────────────────────────┬───────────┘
                           │                                  │
           ┌───────────────▼───────────────┐          ┌───────▼───────────┐
           │     Chat Session Service      │          │   User Service    │
           │  (Manages Conversations & UI) │          │(Profile, Billing) │
           └───────────────┬───────────────┘          └───────┬───────────┘
                           │                                  │
           ┌───────────────┼──────────────────────────────────┘
           │               │
   ┌───────▼───────┐ ┌─────▼─────┐
   │ Redis Cluster │ │ Cassandra │
   │ (Rate Limits, │ │ (Chat log │
   │  Active WS/SSE) │  History) │
   └───────────────┘ └─────┬─────┘
                           │
           ┌───────────────▼───────────────┐
           │        Prompt Builder         │  ← Fetches last N messages from Cassandra
           │   (Injects System Prompts,    │    Calculates token limits (tiktoken)
           │    Context Window Management) │
           └───────────────┬───────────────┘
                           │
           ┌───────────────▼───────────────┐
           │         Model Router          │  ← Routes based on model type (GPT-3.5/4)
           │    (L7 gRPC Load Balancer)    │    and node health / GPU availability
           └───────────────┬───────────────┘
                           │
           ┌───────────────▼───────────────┐
           │      Inference Fleet          │  ← NVIDIA H100 GPU Cluster
           │    (vLLM / TensorRT-LLM)      │    Streams tokens back via gRPC -> SSE
           └───────────────────────────────┘
`;

export const continuousBatchingAscii = `
--- Traditional Static Batching (Inefficient) ---
Req 1 (short): ████ (Done, GPU waits)
Req 2 (long) : ████████████████ (Done)
Req 3 (med)  : ████████ (Done, GPU waits)
Result: GPU is idle waiting for Req 2 to finish before taking new requests.

--- Continuous Batching (vLLM / Orca) ---
Req 1 (short): ████ (Done) ──► Eject instantly, Insert Req 4
Req 2 (long) : ████████████████
Req 3 (med)  : ████████ (Done) ──► Eject instantly, Insert Req 5
Req 4 (new)  :     ████████
Req 5 (new)  :         ██████
Result: Iteration-level scheduling. GPU Utilization remains near 99%.
`;

export const kvCacheAscii = `
The Transformer KV Cache Memory Problem:
Prompt: "Explain black holes" (3 tokens)
Step 1: Predict "A" (Calculates Key/Value tensors for "Explain black holes". Saves to GPU VRAM)
Step 2: Predict "black" (Calculates K,V for "A". Uses saved K,V for previous tokens)
Step 3: Predict "hole" (Uses saved K,V for all previous tokens)

* Memory required grows linearly with context length.
* Naive allocation pre-allocates contiguous VRAM for max_seq_len (e.g. 4096 tokens). Causes massive fragmentation.

--- PagedAttention (vLLM) ---
Instead of contiguous blocks, VRAM is divided into fixed-size "Pages" (e.g. 16 tokens).
Logical KV blocks are mapped to non-contiguous Physical GPU blocks (like an OS Virtual Memory Page Table).
Result: Fragmentation drops from 60% to <4%, allowing 2x-4x larger batch sizes!
`;
