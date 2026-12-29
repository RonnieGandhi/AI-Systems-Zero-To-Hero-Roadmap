import Link from "@/components/link";
import { ContentTable } from "@/content/components";
import { registerCurriculumGuide } from "@/content/system-design/guide-registry";

registerCurriculumGuide({
  kind: "technologies",
  slug: "vector-retrieval",
  title: "Vector Retrieval: Recall, Filters, and Index Generations",
  summary: "Use ANN indexes for semantic candidates, not authoritative answers. Bind embedding model, tenant access, source version, and index activation to every retrieval path.",
  order: 11,
  sections: [
    {
      type: "model",
      title: "An embedding model is part of the data schema",
      icon: "◫",
      content: <div className="stack-md">
        <p>A vector represents the model that produced it. Changing embedding model, dimensions, normalization, or chunking policy can make old and new vectors incomparable. Store those versions with the vector and activate a new index only after the required corpus is rebuilt and validated.</p>
        <ContentTable headers={["Choice", "Workload consequence"]} rows={[
          { choice: "HNSW", consequence: "Strong low-latency approximate recall with substantial graph memory and update work" },
          { choice: "IVF / quantization", consequence: "Lower memory or candidate work with probe/recall and training trade-offs" },
          { choice: "Chunking", consequence: "Controls semantic focus, context size, duplicate neighbors, and citation usefulness" },
          { choice: "Metadata and tenant key", consequence: "Defines eligible recall, shard locality, and whether a filter preserves enough candidates" },
        ]} />
      </div>,
    },
    {
      type: "authorization",
      title: "Permission filtering is part of retrieval, not a final cosmetic step",
      icon: "⛨",
      content: <div className="stack-md">
        <p>Filter tenant and ACL eligibility during candidate generation where the engine supports it, then revalidate the returned source before displaying it or placing it in a prompt. Retrieving an overbroad set and returning only the authorized tail can destroy recall and leak sensitive candidates into downstream stages.</p>
        <p>Embedding vectors are derived data, not anonymous data. Apply retention, deletion, and export policy to source chunks, embeddings, indexes, caches, and model artifacts as required.</p>
      </div>,
    },
    {
      type: "freshness",
      title: "Activate a complete generation, not a partially updated mixture",
      icon: "🔀",
      content: <div className="stack-md">
        <p>Build or update an index under a generation ID, validate recall and freshness, then atomically route readers to it. Deletes and source updates need source-version guards so a delayed event cannot resurrect a document. Rollback means selecting the prior complete generation, not deleting whichever shard looks unhealthy.</p>
        <p>Track Recall@K against a suitable evaluation set, index build age, shard fan-out, memory, and latency. Approximate recall is a measured trade-off, not a guarantee that HNSW always finds the true nearest neighbors.</p>
      </div>,
    },
    {
      type: "hybrid",
      title: "Use lexical and semantic retrieval together when they cover different failures",
      icon: "⇆",
      content: <div className="stack-md">
        <p>BM25 is strong for identifiers and exact terms. ANN is useful for paraphrase and semantic similarity. RRF or another explicit fusion policy can combine ranks without comparing incompatible raw scores. A cross-encoder may improve precision on a small final set.</p>
        <p>The <Link prefetch={false} href="/system-design/playbooks/retrieval-and-ranking" className="content-internal-link">retrieval playbook</Link> gives the funnel. Apply vector infrastructure in <Link prefetch={false} href="/system-design/problems/113-vector-database-semantic-search" className="content-internal-link">Vector Database</Link> and permission-aware context in <Link prefetch={false} href="/system-design/problems/111-document-qa-platform-rag" className="content-internal-link">Document Q&amp;A</Link>.</p>
      </div>,
    },
  ],
});
