export const ingestionAscii = `
--- Data Ingestion & Indexing Pipeline ---

  ┌─────────────────┐       ┌─────────────────┐       ┌─────────────────┐
  │                 │       │                 │       │                 │
  │ PDF / Doc Upload├──────►│ Document Parser │──────►│  Text Chunker   │
  │  (S3 Storage)   │       │ (OCR, Markdown) │       │(Semantic splits,│
  │                 │       │                 │       │ Overlap = 10%)  │
  └─────────────────┘       └─────────────────┘       └────────┬────────┘
                                                               │
                                                               │
  ┌─────────────────┐       ┌─────────────────┐       ┌────────▼────────┐
  │                 │       │                 │       │                 │
  │   Vector DB     │◄──────┤ Embedding Model │◄──────┤  Message Queue  │
  │ (Pinecone/Milvus│       │(text-embedding-3│       │ (Kafka / SQS)   │
  │  + HNSW Index)  │       │  1536 dims)     │       │                 │
  └─────────────────┘       └─────────────────┘       └─────────────────┘
`;

export const retrievalAscii = `
--- Retrieval Augmented Generation (RAG) Flow ---

  ┌─────────────────┐
  │  User Query     │ ("What is the specific refund policy for laptops?")
  └────────┬────────┘
           │
  ┌────────▼────────┐
  │ Query Rewriter  │ (Optimizes user query for Vector DB search: 
  │  (Optional LLM) │  e.g., handles typos, coreference resolution)
  └────────┬────────┘
           │
  ┌────────▼────────┐
  │ Embedding Model │ (Converts rewritten query to 1536-dim vector)
  └────────┬────────┘
           │
  ┌────────▼────────┐
  │   Vector DB     │ (Approximate Nearest Neighbor search via HNSW)
  │                 │ -> Returns Top-K (e.g., 5) most relevant chunks.
  └────────┬────────┘
           │
  ┌────────▼────────┐
  │    Re-Ranker    │ (Cross-Encoder model ranks the 5 chunks for 
  │ (Cohere / BGE)  │  exact relevance, drops irrelevant ones)
  └────────┬────────┘
           │
  ┌────────▼────────┐
  │ Context Builder │ (Injects top 3 chunks into a strict System Prompt:
  │                 │ "Answer the question ONLY using this context...")
  └────────┬────────┘
           │
  ┌────────▼────────┐
  │      LLM        │ (Generates final answer with citations)
  └─────────────────┘
`;
