export const architectureAscii = `
  ┌───────────────┐        ┌───────────────────┐        ┌─────────────────────┐
  │   User (UI)   ├───────►│    API Gateway    ├───────►│    Chat Service     │
  │  (SSE Stream) │        │  (Rate Limiting)  │        │ (Session & History) │
  └───────────────┘        └─────────┬─────────┘        └──────────┬──────────┘
                                     │                             │
                           ┌─────────▼─────────┐        ┌──────────▼──────────┐
                           │   Token Bucket    │        │  History Database   │
                           │    (Redis)        │        │   (Cassandra/Dynamo)│
                           └───────────────────┘        └──────────┬──────────┘
                                                                   │
                                                        ┌──────────▼──────────┐
                                                        │   Prompt Builder    │
                                                        │ (Injects context)   │
                                                        └──────────┬──────────┘
                                                                   │
                                                        ┌──────────▼──────────┐
                                                        │    Model Router     │
                                                        │  (Load Balancer)    │
                                                        └──────────┬──────────┘
                                                                   │
                                                        ┌──────────▼──────────┐
                                                        │  Inference Cluster  │
                                                        │ (vLLM / TensorRT)   │
                                                        └─────────────────────┘
`;

export const continuousBatchingAscii = `
Traditional Batching:
Req 1: ██████████ (Done)
Req 2: ██████████████████ (Done) -> Everyone waits for Req 2 to finish.
Req 3: ████ (Finished early, but GPU is locked)

Continuous Batching (Orca/vLLM):
Req 1: ██████████ (Done) -> Instantly eject, insert Req 4
Req 2: ██████████████████
Req 3: ████ (Done) -> Instantly eject, insert Req 5
Req 4:      ██████
Req 5:      █████████
-> GPU Utilization remains at 99%.
`;

export const kvCacheAscii = `
The Transformer KV Cache Problem:
Prompt: "Explain black holes" (3 tokens)
Generation step 1: "A" (Calculates K,V for "Explain black holes". Saves to RAM)
Generation step 2: "black" (Calculates K,V for "A". Uses saved K,V for previous tokens)
Generation step 3: "hole" (Uses saved K,V for all previous tokens)

* Memory required grows linearly with context length.
* PagedAttention (vLLM) allocates non-contiguous memory blocks (pages) for the KV cache to prevent memory fragmentation and OOM crashes.
`;
