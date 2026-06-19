import { AsciiDiagram } from "@/components/ascii-diagram";
import { ingestionAscii, retrievalAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";

const promptTemplate = `System: You are an expert Q&A system. 
Base your answer SOLELY on the following context. If the context does not contain the answer, say "I don't know."

Context:
[Document: HR_Manual.pdf, Page: 4]
Employees are entitled to 20 days of paid time off per year. 
Unused days roll over to a maximum of 5 days.

[Document: Benefits_2024.pdf, Page: 2]
PTO requests must be submitted at least two weeks in advance.

User Query: How many PTO days do I get, and do they roll over?`;

const commonApiErrors = buildApiErrorsForProblem("111-document-qa-platform");

export const content: ProblemContent = {
  slug: "111-document-qa-platform-rag",
  category: "ai-systems",
  difficulty: "hard",
  stars: 4,
  title: "Design a Document Q&A Platform (RAG System)",
  order: 111,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Document Upload</strong>: Users can upload PDFs, Word docs, and text files.</li>
          <li><strong>Q&A Interface</strong>: Users can ask natural language questions about their uploaded documents.</li>
          <li><strong>Citations</strong>: The AI's response must include exact citations (e.g., "Source: Employee_Handbook.pdf, Page 4").</li>
          <li><strong>Access Control</strong>: Users should only be able to query documents they have permission to view.</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Hallucination Rate</strong>: The system must strictly adhere to the source documents and avoid making up facts.</li>
          <li><strong>Fast Retrieval</strong>: Searching through thousands of documents to find relevant context should take &lt; 500ms.</li>
          <li><strong>Scalable Storage</strong>: The system must efficiently store and search millions of high-dimensional vectors.</li>
        </ul>
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Architecture (RAG)",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            Retrieval-Augmented Generation (RAG) bridges the gap between a user's private data and a public LLM. It consists of two distinct pipelines: Ingestion (Offline) and Retrieval (Online).
          </p>
          
          <h3>1. The Ingestion Pipeline (Offline)</h3>
          <AsciiDiagram diagram={ingestionAscii} />

          <h3>2. The Retrieval & Generation Pipeline (Online)</h3>
          <AsciiDiagram diagram={retrievalAscii} />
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
            <h3>1. Document Parsing & Text Chunking</h3>
            <p>
              LLMs have limited context windows, so we cannot feed a 500-page PDF into the prompt. We must split it into chunks.
            </p>
            <ul>
              <li><strong>Chunk Size</strong>: Usually 512 to 1024 tokens. If chunks are too small, they lose context. If too large, they dilute the relevance of the embedding.</li>
              <li><strong>Overlap</strong>: A 10-20% overlap (e.g., 50 tokens) between chunks ensures that sentences cut at the boundary are not taken out of context.</li>
              <li><strong>Semantic Chunking</strong>: Advanced systems split by document structure (paragraphs, headers) rather than raw character counts.</li>
            </ul>
          </section>

          <section>
            <h3>2. Vector Embeddings</h3>
            <p>
              An embedding model (like OpenAI's <code>text-embedding-3-small</code>) converts a chunk of text into a high-dimensional array of floats (e.g., 1536 dimensions). 
              Semantically similar texts are mapped to points that are close together in this 1536-dimensional space.
            </p>
          </section>

          <section>
            <h3>3. Vector Database (Pinecone / Milvus / pgvector) ⭐</h3>
            <p>
              A Vector Database stores these embeddings and performs Approximate Nearest Neighbor (ANN) search to find the closest vectors to the user's query vector.
            </p>
            <ul>
              <li><strong>HNSW (Hierarchical Navigable Small World)</strong>: The most popular ANN algorithm. It builds a multi-layered graph to quickly navigate to the neighborhood of the target vector, offering sub-millisecond search times over millions of vectors.</li>
              <li><strong>Metadata Filtering</strong>: Crucial for security. We attach <code>user_id</code> and <code>document_id</code> as metadata to every vector. During retrieval, we instruct the Vector DB to only search vectors where <code>user_id == current_user</code>.</li>
            </ul>
          </section>

          <section>
            <h3>4. Prompt Building & Citations</h3>
            <p>
              Once the Top-K chunks are retrieved, they are injected into the LLM's system prompt. To guarantee citations, we prepend the metadata to each chunk.
            </p>
            <CodeBlock language="text" code={promptTemplate} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Advanced RAG Techniques",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Problem", "Advanced Solution"]}
            rows={[
              { "Problem": "Query is too vague to retrieve good chunks.", "Advanced Solution": "Query Transformation: Use a fast LLM to rewrite or expand the user's query with synonyms before hitting the Vector DB." },
              { "Problem": "Vector search retrieves irrelevant chunks.", "Advanced Solution": "Re-ranking: Retrieve Top-50 chunks from Vector DB, then use a Cross-Encoder model (Cohere Rerank) to accurately re-score and select the true Top-5." },
              { "Problem": "The answer requires synthesizing multiple documents.", "Advanced Solution": "Multi-hop Reasoning: Agentic RAG where the LLM can issue multiple sequential search queries to the Vector DB to gather missing puzzle pieces before answering." },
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
            <h3>Dense Vectors vs Keyword Search (Hybrid Search)</h3>
            <p>
              Dense Vector Search is great for semantic meaning ("What's the policy on sick leave?"), but terrible for exact keyword matching (e.g., searching for a specific product serial number "XJ-9000").
              Production systems use <strong>Hybrid Search</strong>: Combining Vector Search with BM25 (Elasticsearch/TF-IDF) and merging the results using Reciprocal Rank Fusion (RRF).
            </p>
          </section>
        </div>
      ),
    },
  ],
};
