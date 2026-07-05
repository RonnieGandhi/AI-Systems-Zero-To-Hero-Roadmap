import { AsciiDiagram } from "@/components/ascii-diagram";
import { ingestionAscii, retrievalAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const promptTemplate = `System: You are an expert Q&A system. 
Base your answer SOLELY on the following context. If the context does not contain the answer, say "I don't know."

Context:
[Document: HR_Manual.pdf, Page: 4]
Employees are entitled to 20 days of paid time off per year. 
Unused days roll over to a maximum of 5 days.

[Document: Benefits_2024.pdf, Page: 2]
PTO requests must be submitted at least two weeks in advance.

User Query: How many PTO days do I get, and do they roll over?`;

const ingestApiExample = `POST /api/v1/documents
Content-Type: multipart/form-data

file: <HR_Manual.pdf>
metadata: {"department": "HR", "access_level": "employee"}

Response: 202 Accepted
{
  "document_id": "doc_8899",
  "status": "PROCESSING",
  "job_id": "job_1234"
}`;

const vectorDbSchema = `// Vector Database Schema (e.g., Pinecone, Milvus, pgvector)
// We store chunks, not full documents.

{
  "id": "chunk_998877",             // Unique ID for the chunk
  "vector": [0.014, -0.052, ...],   // 1536-dimensional dense embedding
  "sparse_vector": {                // For BM25 Hybrid Search keyword matching
    "indices": [41, 992, 104],
    "values": [0.8, 0.4, 0.2]
  },
  "metadata": {
    "document_id": "doc_8899",
    "tenant_id": "org_123",         // Mandatory for multi-tenant isolation!
    "access_level": "employee",     // Used for Pre-filtering before vector search
    "page_number": 4,
    "text_content": "Employees are entitled to 20 days..." // The actual text payload
  }
}`;

const capacityRows = [
  { metric: "Enterprise tenants", calculation: "Given", value: "10K" },
  { metric: "Documents per tenant (avg)", calculation: "Given", value: "10K" },
  { metric: "Total documents", calculation: "10K × 10K", value: "100M" },
  { metric: "Chunks (512 tokens each)", calculation: "100M docs × 20 chunks/doc", value: "2B chunks" },
  { metric: "Vector dimensions", calculation: "Given", value: "1536" },
  { metric: "Vector index RAM (HNSW)", calculation: "2B × 1536 × 4B × 1.5 overhead", value: "~18 TB (sharded)" },
  { metric: "Q&A queries/sec (peak)", calculation: "Given", value: "5K QPS" },
  { metric: "Ingestion jobs/day", calculation: "Given", value: "1M new/updated docs" },
];

const rerankBudget = `Re-ranking latency budget (target: retrieval + re-rank < 500ms):

Stage 1 — Hybrid recall (parallel):
  Dense ANN (HNSW):     Top-100 candidates     ~30ms
  BM25 (Elasticsearch): Top-100 candidates     ~40ms
  RRF merge:            Top-50 unified          ~5ms

Stage 2 — Cross-encoder re-rank:
  Model: Cohere Rerank / ms-marco-MiniLM
  Input: 50 pairs × (query + 512-token chunk)
  GPU batch inference:  ~150–250ms (A10G)
  Output: Top-5 chunks for LLM context

Stage 3 — LLM generation:
  5 chunks × 512 tokens + query → stream answer
  TTFT: ~800ms; total Q&A p99 target: < 3s

Cost trade-off: skip re-rank for low-stakes queries (internal FAQ);
  always re-rank for compliance/legal tenants.`;

const evalMetrics = `Offline evaluation (pre-deploy):
  - Recall@K: % of gold passages in top-K retrieved (target Recall@50 > 95%)
  - MRR (Mean Reciprocal Rank): position of first relevant chunk
  - nDCG@5: ranking quality after re-rank (target > 0.85)

Online evaluation (production):
  - Faithfulness / groundedness: LLM-as-judge — answer supported by cited chunks? (target > 90%)
  - Citation accuracy: cited chunk actually contains the claim (human audit sample)
  - Answer relevance: thumbs up/down + implicit signals (copy, follow-up reformulation)
  - Hallucination rate: answers with no supporting chunk (target < 5%)
  - Latency: retrieval p99, re-rank p99, end-to-end p99

Regression gate: block deploy if Recall@10 drops > 2% or faithfulness < 85% on golden set.`;

const commonApiErrors = buildApiErrors([], []);

export const content: ProblemContent = {
  slug: "111-document-qa-platform-rag",
      stars: 4,
  category: "ai-applied-systems",
  difficulty: "hard",
  companies: ["OpenAI","Cohere","Pinecone","Google"],
  seniorDepth: {
  "slug": "111-document-qa-platform-rag",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch25": "Ingest → chunk → embed → vector DB. Query → hybrid retrieve → re-rank → cite in prompt.",
    "arch50": "Focus on the fundamental RAG pipeline: Ingestion, Chunking, Embedding, and Retrieval.",
    "arch75": "Staff angles: Advanced chunking strategies, hybrid search (Sparse + Dense), and mitigating LLM hallucination."
  },
  "preamble": {
    "prompt": "Design an enterprise Document Q&A platform (RAG) for 10K tenants, 100M documents, 2B vector chunks, 5K QPS peak, with tenant ACL enforcement at retrieval time and faithfulness/citation requirements.",
    "clarifyingQuestions": [
      {
        "question": "What types of documents are we ingesting?",
        "why": "PDFs require OCR and complex layout parsing; Markdown/Text is much simpler."
      },
      {
        "question": "How large is the document corpus?",
        "why": "Determines the scale of the Vector Database and the ingestion pipeline."
      },
      {
        "question": "Are there strict data privacy or access control requirements?",
        "why": "Enterprise RAG must respect document permissions during retrieval."
      }
    ],
    "inScope": [
      "Document ingestion and parsing pipeline",
      "Chunking and embedding generation",
      "Vector database retrieval",
      "Prompt orchestration and LLM generation"
    ],
    "outOfScope": [
      "Training the foundational embedding model or LLM",
      "Real-time collaborative document editing"
    ],
    "assumptions": [
      "We will use an external LLM API for embeddings and generation",
      "Accuracy and factual correctness are highly prioritized over raw speed",
      "Users will ask questions that require synthesizing multiple chunks"
    ]
  },
  "probes": [
    {
      "question": "How do you handle updating or deleting a document after it has been ingested?",
      "answer": "We must track metadata. When a document is chunked and embedded, we tag each vector in the Vector DB with the Document ID. On update/delete, we issue a delete command to the Vector DB for that Document ID, then re-process the new version.",
      "level": "senior"
    },
    {
      "question": "Vector similarity search is great for semantic meaning, but terrible for exact keyword matching (like part numbers). How do you solve this?",
      "answer": "Hybrid Search. We use a Vector DB (Dense Retrieval) for semantic meaning, alongside a traditional inverted index like Elasticsearch/BM25 (Sparse Retrieval) for exact keywords. We then use a Cross-Encoder or Reciprocal Rank Fusion (RRF) to re-rank and combine the results before feeding them to the LLM.",
      "level": "staff"
    },
    {
      "question": "If a document is highly confidential, how do you ensure users can't retrieve its contents via a cleverly crafted question?",
      "answer": "Access control must happen at the retrieval stage, not just the UI. When querying the Vector DB, we pass the user's ID or access groups as metadata filters. The DB only searches across vectors the user is authorized to read. The LLM never sees restricted chunks.",
      "level": "staff"
    },
    {
      "question": "What is your re-ranking budget and when do you skip it?",
      "answer": "Hybrid recall (ANN + BM25) → 50 candidates in ~75ms. Cross-encoder re-rank 50→5 in ~200ms on GPU. Total retrieval budget < 500ms before LLM call. Skip re-rank for low-stakes internal FAQ (ANN top-5 direct); always re-rank for legal/compliance tenants. At 5K QPS, re-rank fleet = ~25 GPU nodes (200ms × 5K / batch 40).",
      "level": "staff"
    },
    {
      "question": "How do you measure RAG quality in production?",
      "answer": "Offline: Recall@K, nDCG@5 on golden Q&A set before deploy. Online: faithfulness score (LLM-as-judge: is answer supported by cited chunks?), citation accuracy (human audit), hallucination rate (answers without chunk support < 5%), thumbs down rate. Block deploy if Recall@10 drops > 2% or faithfulness < 85%.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: Basic RAG Script",
      "description": "A synchronous script that reads a text file, splits it by paragraphs, calls an embedding API, and queries a local vector index.",
      "components": [
        "LangChain",
        "Local FAISS index",
        "OpenAI API"
      ],
      "trigger": "Need to handle thousands of users, large PDFs, and persistent data."
    },
    {
      "phase": "Phase 2: Scalable Ingestion & Managed DB",
      "description": "Asynchronous worker queues for parsing PDFs and generating embeddings. A managed Vector DB is introduced.",
      "components": [
        "Kafka / Celery",
        "Managed Vector DB (Pinecone)",
        "Text Extractors (OCR)"
      ],
      "trigger": "Retrieval quality is poor; users complain about missing context or wrong answers."
    },
    {
      "phase": "Phase 3: Advanced Retrieval & Re-ranking",
      "description": "Implement hybrid search, semantic chunking (splitting by section, not just char count), and a re-ranking model.",
      "components": [
        "Elasticsearch (BM25)",
        "Cross-Encoder Re-ranker",
        "Metadata Filtering"
      ],
      "trigger": "Enterprise requirements for strict document access control and high accuracy."
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Q&A Latency",
        "target": "99% < 3s",
        "rationale": "Retrieval + LLM generation is slow; streaming helps perceived latency."
      },
      {
        "metric": "Ingestion Latency",
        "target": "99% < 1 minute",
        "rationale": "Users expect uploaded documents to be searchable quickly."
      },
      {
        "metric": "Vector Search Recall",
        "target": "Top-5 > 90%",
        "rationale": "Retrieval quality directly impacts the LLM's ability to answer correctly."
      }
    ],
    "incidents": [
      {
        "scenario": "API Rate Limits hit for Embedding Service",
        "detection": "Ingestion pipeline throws 429 Too Many Requests errors.",
        "mitigation": "Implement exponential backoff in the ingestion workers. For large backfills, batch embedding requests to maximize API throughput."
      },
      {
        "scenario": "Poor Answer Quality / Hallucination Spike",
        "detection": "User thumbs-down metrics increase; automated evaluation pipelines flag low relevance.",
        "mitigation": "Inspect the retrieved chunks. Often caused by a bad parsing update (e.g., extracting table data as garbled text) or embedding drift. Re-tune chunk sizes and overlap."
      },
      {
        "scenario": "Vector DB Memory Exhaustion",
        "detection": "Vector DB nodes crash; index becomes read-only.",
        "mitigation": "Vector DBs (like HNSW indexes) are highly memory intensive. Scale up RAM on DB nodes or shard the index based on tenant/workspace to distribute the load."
      }
    ],
    "costDrivers": [
      "LLM API Costs (Generation and Embeddings)",
      "Vector DB Hosting (requires significant RAM)",
      "Compute for OCR and document parsing"
    ],
    "multiRegion": "The Vector DB can be replicated across regions for low-latency retrieval. The ingestion pipeline can run in a central region since it is asynchronous."
  }
} as any,
  title: "Design a Document Q&A Platform (RAG System)",
  order: 111,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer what document types you ingest, whether answers must cite sources, and how strict tenant ACL enforcement must be. Hallucination control — grounded answers only — is usually the product constraint that shapes every downstream choice.</p>
          <ul>
          <li><strong>Document Upload</strong>: Users can upload PDFs, Word docs, and text files.</li>
          <li><strong>Q&A Interface</strong>: Users can ask natural language questions about their uploaded documents.</li>
          <li><strong>Citations</strong>: The AI's response must include exact citations (e.g., "Source: Employee_Handbook.pdf, Page 4").</li>
          <li><strong>Access Control</strong>: Users should only be able to query documents they have permission to view.</li>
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
          <p>Your interviewer will stress-test retrieval quality and latency budgets — retrieve first, generate second, and keep end-to-end Q&amp;A under a few seconds. They will also ask how you enforce ACLs at retrieval time, not just in the UI, and how you size vector storage when chunk counts reach billions.</p>
          <ul>
          <li><strong>Low Hallucination Rate</strong>: The system must strictly adhere to the source documents and avoid making up facts.</li>
          <li><strong>Fast Retrieval</strong>: Searching through thousands of documents to find relevant context should take &lt; 500ms.</li>
          <li><strong>Scalable Storage</strong>: The system must efficiently store and search millions of high-dimensional vectors.</li>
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
          <p>Run this math before you pick a vector database vendor. Chunk count drives index RAM; ingest rate drives embedding API cost; QPS drives how much re-ranking you can afford per query.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            2B vectors at 1536 dims requires ~18 TB RAM if held in a single HNSW index — shard by <code>tenant_id</code> across a Pinecone/Milvus cluster.
            Ingestion: 1M docs/day × 20 chunks × embedding API ≈ 20M embed calls/day; batch with 512-chunk requests and async Kafka workers.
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
            Walk your interviewer through two paths: offline ingestion and online query. Documents enter through an async pipeline — parse, chunk, embed, index — while queries take a separate hot path through hybrid retrieval, re-ranking, and LLM generation with citations.
          </p>
          <p>
            RAG bridges private enterprise data and a public LLM. The ingestion layer must handle messy PDFs and enforce tenant metadata on every chunk; the retrieval layer must return the right passages before the model ever sees the user&apos;s question. Splitting these explicitly shows you understand where latency and quality actually live.
          </p>
          <p>
            On the query path, I draw hybrid search (dense ANN + BM25) feeding a cross-encoder re-ranker, then a prompt builder that injects cited chunks. ACL pre-filtering happens inside the vector DB — never post-filter after ANN, or a confidential doc can leak through a clever question.
          </p>

          <h3>1. The Ingestion Pipeline (Offline)</h3>
          <AsciiDiagram diagram={ingestionAscii} />

          <h3>2. The Retrieval & Generation Pipeline (Online)</h3>
          <AsciiDiagram diagram={retrievalAscii} />

          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Say early: &quot;I retrieve first, then generate — and ACL enforcement happens at retrieval, not in the prompt.&quot; If they push on SKUs or legal citations, pivot to hybrid search without redrawing the whole diagram.</p>
          </div>

          <ul>
            <li><strong>API / Gateway Layer</strong>: Exposes the document upload endpoints (handling multi-part form data) and the chat query endpoints (handling SSE streaming for real-time LLM responses).</li>
            <li><strong>Service Layer</strong>: Contains the <em>Ingestion Workers</em> (which run OCR, chunk text, and call Embedding Models) and the <em>RAG Orchestrator</em> (which receives queries, fetches vectors, constructs prompts, and calls the Inference Engine).</li>
            <li><strong>Data / Storage Layer</strong>: The foundation. Uses <em>Amazon S3</em> for raw document storage, <em>PostgreSQL</em> for document metadata and user permissions, and a highly-scalable <em>Vector Database</em> (Pinecone, Milvus) for storing high-dimensional embeddings and executing fast nearest-neighbor searches.</li>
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
          <p>Next we walk through each box on the diagram. Start with chunking and parsing — interviewers probe table extraction and overlap before they care which embedding model you pick.</p>
          <section>
            <p>Chunk quality is the silent killer of RAG — bad parsing upstream means perfect retrieval still fails.</p>
            <h3>1. Document Parsing & Text Chunking</h3>
            <p>
              LLMs have strict context window limits and degrade in reasoning capability when overloaded with text. We cannot feed a 500-page PDF directly into the prompt. The ingestion pipeline must meticulously parse and chunk the document.
            </p>
            <ul>
              <li><strong>Parsing Artifacts</strong>: Extracting text from raw PDFs often destroys tables and spatial layouts. High-end RAG systems use multi-modal models (like GPT-4V) or specialized OCR pipelines (Unstructured.io) to parse tables into Markdown or HTML to preserve relational data.</li>
              <li><strong>Chunk Size</strong>: Usually 512 to 1024 tokens. If chunks are too small, they lose semantic context. If too large, they dilute the relevance of the embedding vector.</li>
              <li><strong>Overlap</strong>: A 10-20% sliding window overlap (e.g., 50 tokens) between chunks ensures that sentences awkwardly cut at the boundary are not taken out of context.</li>
              <li><strong>Semantic Chunking</strong>: Advanced systems chunk by document structure (paragraphs, sections, headers) rather than raw character counts, ensuring cohesive thoughts remain together.</li>
            </ul>
          </section>

          <section>
            <p>Embeddings turn text into geometry — similar meaning should land close in vector space even without shared keywords.</p>
            <h3>2. Vector Embeddings</h3>
            <p>
              An embedding model (like OpenAI's <code>text-embedding-3</code>) converts a chunk of text into a high-dimensional array of floats (e.g., 1536 dimensions). 
              These models are trained via contrastive learning so that semantically similar texts (e.g., "puppy" and "dog") are mapped to points that are geometrically close together in this 1536-dimensional space, even if they share zero exact keywords.
            </p>
          </section>

          <section>
            <p>The vector DB is where tenant isolation and search speed meet — pre-filtering metadata before HNSW traversal is non-negotiable for enterprise ACLs.</p>
            <h3>3. Vector Database (Pinecone / Milvus / pgvector) ⭐</h3>
            <p>
              A Vector Database stores these embeddings and performs Approximate Nearest Neighbor (ANN) search to find the closest vectors to the user's query vector using metrics like Cosine Similarity or Dot Product.
            </p>
            <ul>
              <li><strong>HNSW (Hierarchical Navigable Small World)</strong>: The industry standard ANN algorithm. It builds a multi-layered graph (similar to a skip-list) to quickly navigate to the neighborhood of the target vector, offering sub-millisecond search times over millions of vectors without performing a full table scan.</li>
              <li><strong>Metadata Filtering (Pre/Post-Filtering)</strong>: Crucial for enterprise security. We attach <code>user_id</code>, <code>tenant_id</code>, and <code>document_id</code> as metadata to every vector. During retrieval, we instruct the Vector DB to only search vectors where <code>user_id == current_user</code>. Pre-filtering applies this rule before the vector search; post-filtering applies it after (which risks returning zero results if the top-K vectors belonged to someone else).</li>
            </ul>
          </section>

          <section>
            <p>Prompt construction is how you turn retrieval into verifiable answers — explicit source headers make citations auditable and cut hallucinations.</p>
            <h3>4. Prompt Building & Citations</h3>
            <p>
              Once the Top-K chunks are retrieved, the Context Builder injects them into the LLM's system prompt. To guarantee verifiable citations and reduce hallucinations, we prepend explicit metadata headers to each chunk.
            </p>
            <CodeBlock language="text" code={promptTemplate} />
          </section>

          <section>
            <p>Re-ranking is your precision lever — ANN gives recall, the cross-encoder picks what actually belongs in the LLM context.</p>
            <h3>5. Re-Ranking Budget & Hybrid Retrieval</h3>
            <CodeBlock language="text" code={rerankBudget} />
          </section>

          <section>
            <p>You cannot improve what you do not measure — offline Recall@K gates deploys; online faithfulness catches production drift.</p>
            <h3>6. Evaluation Metrics (Offline & Online)</h3>
            <CodeBlock language="text" code={evalMetrics} />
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
          <p>Ingestion is async by design — say that out loud when you show the API. Clients poll job status; never block on OCR and embedding.</p>
          <section>
            <h3>Ingest Document (Async)</h3>
            <p>Document ingestion (OCR, chunking, embedding) takes too long for a synchronous response, so the API returns a Job ID immediately.</p>
            <CodeBlock language="http" code={ingestApiExample} />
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
          <p>The core of a RAG system is the Vector Database. It stores both dense embeddings (for semantic search) and sparse vectors (for exact keyword match), along with strictly enforced metadata for multi-tenant isolation.</p>
          <CodeBlock language="json" code={vectorDbSchema} />
          <p>
            <strong>Pre-filtering vs Post-filtering</strong>: When a user queries the Vector DB, we must ensure they only search documents they have access to. If we <em>post-filter</em> (search first, then discard unauthorized results), we might end up with 0 results if the top 10 nearest neighbors belonged to the CEO. Production systems use <em>Pre-filtering</em> (applying a strict SQL-like `WHERE tenant_id = 'org_123'` filter inside the Vector DB <em>before</em> calculating Cosine Similarity).
          </p>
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
            headers={["Problem", "Advanced Solution"]}
            rows={[
              { "Problem": "Query is too vague to retrieve good chunks.", "Advanced Solution": "Query Transformation: Use a fast LLM to rewrite, expand with synonyms, or split the user's query into multiple sub-queries before hitting the Vector DB (HyDE - Hypothetical Document Embeddings)." },
              { "Problem": "Vector search retrieves irrelevant chunks.", "Advanced Solution": "Re-ranking: Retrieve Top-50 chunks from the Vector DB (high recall), then use a dedicated Cross-Encoder model (Cohere Rerank) to accurately re-score and select the true Top-5 chunks (high precision)." },
              { "Problem": "The answer requires synthesizing multiple documents.", "Advanced Solution": "Agentic RAG: Instead of a single pass, deploy an Agent that can issue multiple sequential search queries to the Vector DB to gather missing puzzle pieces before synthesizing the final answer." },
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
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Split offline ingestion (parse</li>
                <li>chunk</li>
                <li>embed</li>
                <li>… (5 min)</li>
                <li>Chunking: 512–1024 tokens with 10–20% overlap;… (6 min)</li>
                <li>Hybrid search: dense ANN for meaning + BM25 for exact… (5 min)</li>
                <li>ACL at retrieval: pre-filter by tenant_id/access_level… (5 min)</li>
                <li>Re-rank top-50</li>
                <li>top-5 with cross-encoder (~200ms GPU… (4 min)</li>
              </ul>
            </li>
              <li>Split offline ingestion (parse → chunk → embed → index) from online query (retrieve → re-rank → generate).</li>
              <li>Chunking: 512–1024 tokens with 10–20% overlap; semantic chunking by section beats fixed char splits.</li>
              <li>Hybrid search: dense ANN for meaning + BM25 for exact terms; merge with RRF.</li>
              <li>ACL at retrieval: pre-filter by tenant_id/access_level in vector DB — never post-filter.</li>
              <li>Re-rank top-50 → top-5 with cross-encoder (~200ms GPU budget).</li>
              <li>Eval: Recall@K offline, faithfulness + citation accuracy online; block bad deploys.</li>
              <li>Common pitfall: trusting vector search alone for SKUs/acronyms — hybrid search is mandatory in production.</li>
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
            <h3>Dense Vectors vs Keyword Search (Hybrid Search)</h3>
            <p>
              Dense Vector Search is unparalleled for semantic meaning ("What's the policy on sick leave?"), but terrible for exact keyword matching (e.g., searching for a specific product serial number "XJ-9000", an acronym, or a specific name).
              Production RAG systems rarely use Vector Search alone. They use <strong>Hybrid Search</strong>: executing Vector Search alongside a traditional BM25/TF-IDF keyword search (via Elasticsearch or Postgres), and mathematically merging the two result sets using algorithms like Reciprocal Rank Fusion (RRF) to get the best of both worlds.
            </p>
          </section>
          <section>
            <h3>Chunk Size vs Embedding Density</h3>
            <p>
              Embedding an entire 10-page document into a single vector dilutes its meaning—the vector becomes an average of everything, effectively meaning nothing in search space. Chunking into single sentences gives perfect retrieval precision, but strips the LLM of the surrounding context needed to actually answer the question. A common mitigation is <strong>Parent-Child Retrieval</strong>: embedding small chunks (sentences/paragraphs) for high-precision search, but returning the larger parent chunk (the entire page) to the LLM for generation.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
