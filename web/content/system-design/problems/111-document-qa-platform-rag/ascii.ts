export const ingestionAscii = `
  ┌─────────────────┐       ┌─────────────────┐       ┌─────────────────┐
  │                 │       │                 │       │                 │
  │ PDF / Doc Upload├──────►│ Document Parser │──────►│  Text Chunker   │
  │                 │       │ (OCR, Markdown) │       │ (Overlap = 10%) │
  └─────────────────┘       └─────────────────┘       └────────┬────────┘
                                                               │
                                                               │
  ┌─────────────────┐       ┌─────────────────┐       ┌────────▼────────┐
  │                 │       │                 │       │                 │
  │   Vector DB     │◄──────┤ Embedding Model │◄──────┤  Batch Queue    │
  │ (Pinecone/Milvus│       │(text-embedding-3│       │                 │
  └─────────────────┘       └─────────────────┘       └─────────────────┘
`;

export const retrievalAscii = `
  ┌─────────────────┐
  │  User Query     │ ("What is the refund policy?")
  └────────┬────────┘
           │
  ┌────────▼────────┐
  │ Embedding Model │ (Converts query to 1536-dim vector)
  └────────┬────────┘
           │
  ┌────────▼────────┐
  │   Vector DB     │ (Cosine Similarity Search)
  │ (Top-K = 5)     │ -> Returns 5 most relevant text chunks.
  └────────┬────────┘
           │
  ┌────────▼────────┐
  │ Context Builder │ (Injects chunks into System Prompt)
  └────────┬────────┘
           │
  ┌────────▼────────┐
  │      LLM        │ (Generates final answer)
  └─────────────────┘
`;
