import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "111-document-qa-platform-rag",
  targetLevel: "staff",
  sheetGuidance: {
      "arch50": "Focus on the fundamental RAG pipeline: Ingestion, Chunking, Embedding, and Retrieval.",
      "arch75": "Staff angles: Advanced chunking strategies, hybrid search (Sparse + Dense), and mitigating LLM hallucination."
  },
  preamble: {
    prompt: "Design a Document Q&A Platform using RAG (Retrieval-Augmented Generation).",
    clarifyingQuestions: [
      { question: "What types of documents are we ingesting?", why: "PDFs require OCR and complex layout parsing; Markdown/Text is much simpler." },
      { question: "How large is the document corpus?", why: "Determines the scale of the Vector Database and the ingestion pipeline." },
      { question: "Are there strict data privacy or access control requirements?", why: "Enterprise RAG must respect document permissions during retrieval." },
    ],
    inScope: [
      "Document ingestion and parsing pipeline",
      "Chunking and embedding generation",
      "Vector database retrieval",
      "Prompt orchestration and LLM generation",
    ],
    outOfScope: [
      "Training the foundational embedding model or LLM",
      "Real-time collaborative document editing",
    ],
    assumptions: [
      "We will use an external LLM API for embeddings and generation",
      "Accuracy and factual correctness are highly prioritized over raw speed",
      "Users will ask questions that require synthesizing multiple chunks",
    ],
  },
  probes: [
    {
      question: "How do you handle updating or deleting a document after it has been ingested?",
      answer: "We must track metadata. When a document is chunked and embedded, we tag each vector in the Vector DB with the Document ID. On update/delete, we issue a delete command to the Vector DB for that Document ID, then re-process the new version.",
      level: "senior",
    },
    {
      question: "Vector similarity search is great for semantic meaning, but terrible for exact keyword matching (like part numbers). How do you solve this?",
      answer: "Hybrid Search. We use a Vector DB (Dense Retrieval) for semantic meaning, alongside a traditional inverted index like Elasticsearch/BM25 (Sparse Retrieval) for exact keywords. We then use a Cross-Encoder or Reciprocal Rank Fusion (RRF) to re-rank and combine the results before feeding them to the LLM.",
      level: "staff",
    },
    {
      question: "If a document is highly confidential, how do you ensure users can't retrieve its contents via a cleverly crafted question?",
      answer: "Access control must happen at the retrieval stage, not just the UI. When querying the Vector DB, we pass the user's ID or access groups as metadata filters. The DB only searches across vectors the user is authorized to read. The LLM never sees restricted chunks.",
      level: "staff",
    },
    {
      question: "How do you prevent the LLM from hallucinating when it doesn't find the answer in the retrieved chunks?",
      answer: "Prompt Engineering. We explicitly instruct the LLM: 'Answer ONLY using the provided context. If the context does not contain the answer, say 'I don't know'. We also ask the LLM to cite its sources (chunk IDs) so the UI can highlight the original text for the user to verify.",
      level: "senior",
    }
  ],
  evolution: [
    {
      phase: "Phase 1: Basic RAG Script",
      description: "A synchronous script that reads a text file, splits it by paragraphs, calls an embedding API, and queries a local vector index.",
      components: ["LangChain", "Local FAISS index", "OpenAI API"],
      trigger: "Need to handle thousands of users, large PDFs, and persistent data.",
    },
    {
      phase: "Phase 2: Scalable Ingestion & Managed DB",
      description: "Asynchronous worker queues for parsing PDFs and generating embeddings. A managed Vector DB is introduced.",
      components: ["Kafka / Celery", "Managed Vector DB (Pinecone)", "Text Extractors (OCR)"],
      trigger: "Retrieval quality is poor; users complain about missing context or wrong answers.",
    },
    {
      phase: "Phase 3: Advanced Retrieval & Re-ranking",
      description: "Implement hybrid search, semantic chunking (splitting by section, not just char count), and a re-ranking model.",
      components: ["Elasticsearch (BM25)", "Cross-Encoder Re-ranker", "Metadata Filtering"],
      trigger: "Enterprise requirements for strict document access control and high accuracy.",
    },
  ],
  operational: {
    slos: [
            { metric: "Q&A Latency", target: "99% < 3s", rationale: "Retrieval + LLM generation is slow; streaming helps perceived latency." },
      { metric: "Ingestion Latency", target: "99% < 1 minute", rationale: "Users expect uploaded documents to be searchable quickly." },
      { metric: "Vector Search Recall", target: "Top-5 > 90%", rationale: "Retrieval quality directly impacts the LLM's ability to answer correctly." },
    ],
    incidents: [
      {
        scenario: "API Rate Limits hit for Embedding Service",
        detection: "Ingestion pipeline throws 429 Too Many Requests errors.",
        mitigation: "Implement exponential backoff in the ingestion workers. For large backfills, batch embedding requests to maximize API throughput.",
      },
      {
        scenario: "Poor Answer Quality / Hallucination Spike",
        detection: "User thumbs-down metrics increase; automated evaluation pipelines flag low relevance.",
        mitigation: "Inspect the retrieved chunks. Often caused by a bad parsing update (e.g., extracting table data as garbled text) or embedding drift. Re-tune chunk sizes and overlap.",
      },
      {
        scenario: "Vector DB Memory Exhaustion",
        detection: "Vector DB nodes crash; index becomes read-only.",
        mitigation: "Vector DBs (like HNSW indexes) are highly memory intensive. Scale up RAM on DB nodes or shard the index based on tenant/workspace to distribute the load.",
      },
    ],
    costDrivers: [
      "LLM API Costs (Generation and Embeddings)",
      "Vector DB Hosting (requires significant RAM)",
      "Compute for OCR and document parsing",
    ],
    multiRegion: "The Vector DB can be replicated across regions for low-latency retrieval. The ingestion pipeline can run in a central region since it is asynchronous.",
  },
};
