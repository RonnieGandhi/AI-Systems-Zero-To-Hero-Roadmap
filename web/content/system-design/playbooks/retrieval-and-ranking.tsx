import Link from "@/components/link";
import { ContentTable, FlowList } from "@/content/components";
import { registerCurriculumGuide } from "@/content/system-design/guide-registry";

registerCurriculumGuide({
  kind: "playbooks",
  slug: "retrieval-and-ranking",
  title: "Bound Retrieval Before Spending on Ranking",
  summary: "Find a small eligible candidate set, then spend progressively more on scoring. Measure recall and latency at every stage, with access control and policy applied before results leave the system.",
  order: 7,
  sections: [
    {
      type: "funnel",
      title: "Give each stage a different job",
      icon: "🔎",
      content: <div className="stack-md">
        <p>A ranker cannot recover a document that retrieval never supplied. Start by defining the recall target and eligible universe: tenant, language, region, moderation, availability, and permissions. Then retrieve broadly, rank cheaply, and reserve an expensive cross-encoder or model for a small final set.</p>
        <FlowList items={[
          { title: "Understand the request.", children: "Parse identifiers, intent, location, time, and policy constraints. Preserve exact user terms for lexical retrieval." },
          { title: "Recall candidates.", children: "Combine inverted-index BM25, semantic ANN, collaborative, popularity, or content sources as the problem requires." },
          { title: "Fuse and filter.", children: "Deduplicate by canonical entity, retain source/index provenance, and enforce eligibility without destroying recall." },
          { title: "Rank a bounded set.", children: "Use cheap features for hundreds or thousands, then an expensive scorer for tens if its measured benefit justifies the tail." },
          { title: "Apply product rules.", children: "Diversify, enforce safety, explain exploration, and return a cursor tied to the serving snapshot." },
        ]} />
      </div>,
    },
    {
      type: "hybrid",
      title: "Lexical and semantic retrieval fail differently",
      icon: "⇌",
      content: <div className="stack-md">
        <ContentTable headers={["Source", "What it finds", "Where it breaks"]} rows={[
          { source: "BM25 / inverted index", finds: "Rare identifiers, exact phrases, known terms with efficient postings", boundary: "Paraphrases and intent without shared terms; sharding requires global merge" },
          { source: "ANN / embeddings", finds: "Semantic neighbors and conceptual similarity", boundary: "Exact identifier misses, model/domain drift, approximate recall and version skew" },
          { source: "Behavioral candidates", finds: "Items similar users engaged with or trending entities", boundary: "Cold start, feedback loops, popularity concentration" },
          { source: "Structured / spatial index", finds: "Eligible nearby, recent, or precisely filtered candidates", boundary: "Hot cells, broad predicates, and stale derived attributes" },
        ]} />
        <p>RRF can fuse ranked sources without pretending their raw scores share units. Apply tenant and ACL filters during candidate generation where possible, then again before returning content or placing it in a prompt. A small post-filtered page is not proof that unauthorized candidates were never retrieved.</p>
      </div>,
    },
    {
      type: "learning",
      title: "Keep training time and serving time aligned",
      icon: "◫",
      content: <div className="stack-md">
        <p>Training a ranker on today&apos;s feature values for yesterday&apos;s impression leaks the future. Store event-time values and knowledge-time/version metadata, or log the exact serving vector for sampled impressions. A new feature needs an honest backfill before it can be evaluated on historical requests.</p>
        <p>Clicks are biased by position and selection. Propensity weighting needs measured exposure, not <code>1 / click-through-rate</code>. Keep human relevance judgments and retrieval recall as separate release guardrails. A model with better offline NDCG still needs shadow, canary, and rollback because freshness, skew, and inference cost change production behavior.</p>
      </div>,
    },
    {
      type: "degradation",
      title: "Reduce precision work, never policy work",
      icon: "⛨",
      content: <div className="stack-md">
        <p>Under load, shrink the expensive candidate set, use cached or coarse features, or fall back to BM25/LambdaMART. Do not skip tenant, moderation, or authorization filters to meet the latency target. Cache a query only with the relevant permissions, locale, model, and index generation.</p>
        <p>The <Link prefetch={false} href="/system-design/problems/12-search-engine" className="content-internal-link">search engine</Link> emphasizes sparse retrieval and shard merging. <Link prefetch={false} href="/system-design/problems/48-recommendation-system" className="content-internal-link">Recommendations</Link> add multiple candidate sources and personalization. <Link prefetch={false} href="/system-design/problems/111-document-qa-platform-rag" className="content-internal-link">RAG</Link> makes permission-safe context the final output of retrieval. <Link prefetch={false} href="/system-design/problems/101-search-ranking-learning-to-rank" className="content-internal-link">Learning to rank</Link> adds debiased training and evaluation.</p>
      </div>,
    },
  ],
});
