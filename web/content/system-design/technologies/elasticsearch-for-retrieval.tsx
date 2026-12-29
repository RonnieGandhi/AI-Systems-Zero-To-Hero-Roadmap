import Link from "@/components/link";
import { ContentTable } from "@/content/components";
import { registerCurriculumGuide } from "@/content/system-design/guide-registry";

registerCurriculumGuide({
  kind: "technologies",
  slug: "elasticsearch-for-retrieval",
  title: "Elasticsearch: Retrieval Is a Projection With Its Own Freshness",
  summary: "Use inverted indexes and columnar fields for lexical retrieval, filtering, sorting, and aggregation. Separate durable indexing acknowledgment from refresh visibility and control shard/query fan-out.",
  order: 5,
  sections: [
    {
      type: "model",
      title: "Model documents for the questions you will ask",
      icon: "◫",
      content: <div className="stack-md">
        <p>Elasticsearch fits full-text search, structured filters, faceting, and relevance-ranked retrieval over derived documents. Keep the authoritative content elsewhere and project a denormalized representation that matches the search path. Reindexing should be an expected operation, not a disaster.</p>
        <ContentTable headers={["Representation", "Best use", "Cost to control"]} rows={[
          { representation: "Analyzed text with postings", use: "BM25 over terms and phrases", cost: "Analysis choices, positions, and source/index size" },
          { representation: "Keyword and doc_values", use: "Exact filters, tenant routing, sorting, and aggregations", cost: "Cardinality and per-shard/global merge work; avoid heap fielddata" },
          { representation: "Routing key", use: "Colocate a user or tenant's documents", cost: "Hot tenants and recall across other shards; routing is not authorization" },
          { representation: "Point-in-time + search_after", use: "Stable deep pages", cost: "Cursor state and snapshot retention rather than huge OFFSET scans" },
        ]} />
      </div>,
    },
    {
      type: "durability",
      title: "A write can be durable before it is searchable",
      icon: "🔀",
      content: <div className="stack-md">
        <p>The indexing path appends to the primary translog and applies replica work according to configuration. Search visibility arrives after refresh creates searchable Lucene segments. Do not promise that every default indexing acknowledgment means every allocated replica fsynced. Configure <code>wait_for_active_shards</code> for the intended guarantee and its availability cost.</p>
        <p>During backfills, a slower refresh can increase ingest capacity at the price of delayed visibility. Restore the freshness target afterward. Source versions at the sink prevent an older event from overwriting a newer document during replay.</p>
      </div>,
    },
    {
      type: "scale",
      title: "Shard count is a query and recovery decision",
      icon: "⊞",
      content: <div className="stack-md">
        <p>More primaries can parallelize indexing but multiply query fan-out, cluster metadata, and recovery work. Larger shards reduce overhead but take longer to relocate. Benchmark document size, indexing CPU, heap, operating-system cache, and merge I/O together; a storage floor does not prove query capacity.</p>
        <p>Bulk 429 is backpressure, not a signal to add workers. High-cardinality aggregations and unbounded text fielddata can exhaust memory even when QPS is modest. Dedicated master nodes protect cluster-state elections from data-node GC, while coordinating nodes isolate query merge heaps.</p>
      </div>,
    },
    {
      type: "applications",
      title: "Combine lexical retrieval with other sources deliberately",
      icon: "⇆",
      content: <div className="stack-md">
        <p>Use vector retrieval for semantic neighbors and Elasticsearch for exact terms, filters, and aggregations. Fuse ranks at the application when the workload benefits. A relational database remains a simpler choice for modest search volume or transactions.</p>
        <p>The <Link prefetch={false} href="/system-design/playbooks/retrieval-and-ranking" className="content-internal-link">retrieval playbook</Link> covers recall and ranking. See the cluster-level application in <Link prefetch={false} href="/system-design/problems/117-elasticsearch-search-cluster" className="content-internal-link">Elasticsearch Search Cluster</Link> and the product application in <Link prefetch={false} href="/system-design/problems/12-search-engine" className="content-internal-link">Search Engine</Link>.</p>
      </div>,
    },
  ],
});
