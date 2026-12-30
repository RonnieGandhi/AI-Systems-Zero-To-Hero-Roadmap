import type { ConceptContent } from "@/content/content-types";
import { ContentTable, FlowList, Formula, FormulaList } from "@/content/components";
import Link from "@/components/link";

export const title = "Search and Inverted Index Fundamentals";
export const summary = "An inverted index maps analyzed terms to compressed document postings, merges those lists for retrieval, and ranks candidates with BM25 before an optional re-ranker. Document shards, immutable segments, and refresh-based visibility define its latency, freshness, and failure behavior.";

const tableAnalysis = [
  { step: "Tokenize", operation: "Split on whitespace, punctuation, or language-specific rules", example: "The Foxes are Running → The, Foxes, are, Running", caveat: "Chinese/Japanese segmentation and Korean morphology need more than whitespace splitting." },
  { step: "Normalize", operation: "Lowercase and optionally fold accents", example: "Foxes → foxes", caveat: "Case/accent folding is lossy; use a separate exact field when it matters." },
  { step: "Stop words", operation: "Optionally discard extremely common terms", example: "the foxes are running → foxes, running", caveat: "Phrases such as “to be or not to be” break; IDF can down-weight common terms instead." },
  { step: "Stem / lemmatize", operation: "Reduce inflected words to a root", example: "foxes, running → fox, run", caveat: "Rule-based stems can conflate unrelated words; dictionary lemmatization is more precise but costlier." },
];

const tablePartitioning = [
  { dimension: "Index ownership", document: "Each shard has a complete local index over its document subset", term: "Each shard owns the entire postings list for its terms" },
  { dimension: "Query fan-out", document: "One replica of every shard", term: "Only shards owning query terms" },
  { dimension: "Multi-term intersection", document: "Local intersection; only top-K ids/scores cross the network", term: "Long postings lists must move between shards" },
  { dimension: "Document write", document: "One indexing target", term: "A document touches every shard owning one of its terms" },
  { dimension: "Popular term", document: "Postings are distributed across shards", term: "One shard becomes a hot spot" },
  { dimension: "Shard loss", document: "A document subset disappears; other results can remain available", term: "Every query needing a lost term is impaired" },
];

const tableApplications = [
  { design: <Link prefetch={false} href="/system-design/problems/12-search-engine" className="content-internal-link">Search Engine</Link>, use: "Document-sharded BM25 retrieval, global statistics, roughly top 1,000 for ML re-ranking, hedged shard requests", boundary: "Recall is fixed by stage 1; the re-ranker cannot recover a missing candidate." },
  { design: <Link prefetch={false} href="/system-design/problems/11-typeahead-autocomplete" className="content-internal-link">Typeahead Autocomplete</Link>, use: "Trie nodes cache top suggestions; immutable snapshots and a trending overlay", boundary: "A dedicated prefix structure trades memory/rebuild work for O(prefix-length) lookup." },
  { design: <Link prefetch={false} href="/system-design/problems/41-log-aggregation-search" className="content-internal-link">Log Aggregation and Search</Link>, use: "Choose full message indexing or labels-only indexing with compressed-chunk scans", boundary: "The latter saves index storage and ingest work but broad text searches scan much more data." },
  { design: <Link prefetch={false} href="/system-design/problems/117-elasticsearch-search-cluster" className="content-internal-link">Elasticsearch Search Cluster</Link>, use: "Lucene segments, translog durability, refresh visibility, shard sizing, query-then-fetch", boundary: "Acknowledged does not mean searchable; refresh and durability are separate milestones." },
  { design: <Link prefetch={false} href="/system-design/problems/101-search-ranking-learning-to-rank" className="content-internal-link">Learning to Rank</Link>, use: "Hybrid BM25/ANN candidates, LambdaMART, then a cross-encoder on a narrow pool", boundary: "Measure stage 1 with Recall@K and final quality with NDCG@K." },
  { design: <Link prefetch={false} href="/system-design/problems/113-vector-database-semantic-search" className="content-internal-link">Vector Database and Semantic Search</Link>, use: "Sparse BM25 plus dense ANN retrieval, merged with Reciprocal Rank Fusion", boundary: "Two indexes must stay synchronized; ANN recall and lexical exactness have different failure modes." },
  { design: <Link prefetch={false} href="/system-design/problems/13-web-crawler" className="content-internal-link">Web Crawler</Link>, use: "Object storage holds pages and page-crawled events feed idempotent indexing", boundary: "Near-duplicate suppression and replay control what enters the corpus." },
];

const tableChoices = [
  { query: "Free text with ranked results", structure: "Inverted index + BM25", reason: "Only query-term postings are read; scoring handles rarity, saturation, and document length." },
  { query: "SKU, error code, exact name", structure: "Keyword/exact lexical field", reason: "Embeddings can blur exact identifiers; lexical matching preserves them." },
  { query: "Paraphrase or natural-language concept", structure: "Dense vectors + ANN", reason: "Meaning can match without shared tokens, with approximate recall." },
  { query: "Identifiers and concepts both matter", structure: "Hybrid lexical + vector, RRF", reason: "Rank fusion avoids adding incomparable raw BM25 and cosine scores." },
  { query: "Per-keystroke suggestions under 50 ms", structure: "Top-K trie or edge n-grams", reason: "Prefix lookup avoids scanning every matching term subtree." },
  { query: "Huge logs, known labels, cost-sensitive", structure: "Label index + chunk scan", reason: "Avoid indexing every token when queries are selective by metadata." },
  { query: "Small corpus with transactional reads", structure: "Database full-text or ordinary indexes", reason: "A separate eventually consistent search system adds unjustified operational state." },
];

export const content: ConceptContent = {
  slug: "40-search-and-inverted-index-fundamentals",
  title,
  summary,
  order: 40,
  sections: [
    {
      type: "section-1",
      title: "1. Inversion changes the unit of lookup",
      icon: "📇",
      content: (
        <div className="stack-md">
          <p>A row store answers “which row has this key?” Search asks “which documents contain these words, and which are best?” Scanning every document for <code>LIKE &apos;%word%&apos;</code> makes query cost grow with the corpus. An inverted index instead stores a sorted postings list for each analyzed term, so query cost primarily follows the postings touched.</p>
          <CodeExample />
          <p>A posting normally contains a document ID and term frequency; positions are added where phrase/proximity queries need them. Sorted IDs make AND a two-pointer intersection and OR a union. Starting with the rarest term bounds candidate work. Phrase retrieval first intersects documents and then verifies that positions are consecutive.</p>
          <p>The search index is a <strong>derived read model</strong>, not the authority. The database or object store owns documents and deletion/permission truth; a change log feeds idempotent, version-gated index writes and permits a complete rebuild.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Analyzer compatibility determines whether anything matches",
      icon: "🔤",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Step", "Operation", "Example", "Failure to anticipate"]} rows={tableAnalysis} />
          <p>Run a compatible analyzer at index and query time. If indexing stems <code>running</code> to <code>run</code> but querying does not, the lookup misses despite the original words being identical. Version the analyzer with the index mapping and test document/query round trips; changing it generally requires reindexing.</p>
          <p>Different fields can intentionally use different chains. A title may use stemming and positions, an SKU field exact keyword analysis, and a suggestion field edge n-grams. Search behavior is a schema decision, not a universal text preprocessing step.</p>
          <p>Postings are commonly gap-encoded—document IDs 1, 5, 15, 22 become gaps 1, 4, 10, 7—and block-compressed. Skip pointers or block-max algorithms avoid examining every entry. For example, sqrt-spaced skips over a one-million-entry list need roughly a thousand skip hops plus bounded walks, rather than a million comparisons for each rare-list candidate. Block-Max WAND extends this pruning to ranked disjunctions by skipping blocks that cannot enter the current top K.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. BM25 discounts repetition and long documents",
      icon: "🏆",
      content: (
        <div className="stack-md">
          <p>Raw TF-IDF lets a term repeated 100 times dominate a term repeated 10 times. BM25 saturates term frequency and normalizes by document length:</p>
          <Formula>{String.raw`\operatorname{score}(D,Q)=\sum_{t\in Q}\operatorname{IDF}(t)\frac{\operatorname{tf}(t,D)(k_1+1)}{\operatorname{tf}(t,D)+k_1\left(1-b+b\frac{|D|}{\operatorname{avgdl}}\right)}`}</Formula>
          <Formula>{String.raw`\operatorname{IDF}(t)=\ln\left(1+\frac{N-\operatorname{df}(t)+0.5}{\operatorname{df}(t)+0.5}\right)`}</Formula>
          <p>Typical starting values are <Formula inline>{String.raw`k_1=1.2,\ b=0.75`}</Formula>. With this textbook numerator, each term-frequency factor approaches <Formula inline>{String.raw`k_1+1=2.2`}</Formula>. <code>b=0</code> disables length normalization; <code>b=1</code> applies it fully. The +1 in IDF keeps it non-negative even for common terms.</p>
          <p>Consider <code>brown dog</code> over four documents: D1 “quick brown fox” (length 3), D2 “brown dog chase brown fox” (5), D3 “lazy dog sleeps” (3), and D4 “old brown dog” (3). Thus <code>N=4</code>, <code>avgdl=3.5</code>, <code>df(brown)=3</code>, and <code>df(dog)=2</code>.</p>
          <FormulaList items={[
            { label: "IDF", formula: String.raw`IDF(brown)=0.3567,\qquad IDF(dog)=0.6931` },
            { label: "D4: each tf factor", formula: String.raw`\frac{1\times2.2}{1+1.2(0.25+0.75\times3/3.5)}=1.0621` },
            { label: "D4 total", formula: String.raw`(0.3567+0.6931)\times1.0621=1.115` },
            { label: "D2 total", formula: String.raw`0.3567\times1.2271+0.6931\times0.8508=1.027` },
            { label: "D1 total", formula: String.raw`0.3567\times1.0621=0.379` },
          ]} />
          <p>D4 wins: D2&apos;s second “brown” helps sublinearly and its above-average length discounts every term. These are illustrative textbook scores. Lucene 8+ omits the constant <code>k1+1</code> numerator, which scales scores down without changing this ordering. Do not compare a raw score across implementations or across shards with incompatible corpus statistics.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Segments separate durability from search visibility",
      icon: "🧱",
      content: (
        <div className="stack-md">
          <p>Lucene-style engines write immutable segments. A document enters an in-memory indexing buffer and its operation is recorded in a translog for recovery. A refresh creates and opens a new searchable segment; a durable commit/flush policy governs crash survival. Consequently an acknowledged write may be durable but not yet searchable.</p>
          <FlowList items={[
            { title: "Ingest.", children: "Analyze the document and buffer postings while recording the operation for recovery." },
            { title: "Refresh.", children: "Publish a new immutable segment, typically making buffered changes searchable after the configured interval." },
            { title: "Delete/update.", children: "Mark old document IDs in a live-docs bitmap; an update is logically delete plus insert." },
            { title: "Merge.", children: "Copy live documents from several segments into a larger one, reclaim deleted space, and bound per-query segment work." },
          ]} />
          <p>Immutability enables lock-free readers, compression, and memory mapping. It also creates write amplification: a live document is copied again whenever its segment merges. Deletes do not immediately return space.</p>
          <p>One-second refresh during a large backfill can create thousands of tiny segments; every query visits each segment and merges compete for disk I/O. Batch writes, lengthen refresh during bulk loads, throttle merges, and force-merge read-only indices where appropriate. The <Link prefetch={false} href="/system-design/technologies/elasticsearch-for-retrieval" className="content-internal-link">Elasticsearch field guide</Link> places these controls in an operating plan.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Document shards pay fan-out to avoid postings movement",
      icon: "🗂️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Dimension", "Document partitioned (local index)", "Term partitioned (global index)"]} rows={tablePartitioning} />
          <p>Document partitioning is the usual choice: indexing stays on one node, hot terms spread naturally, and only small top-K lists cross the network. The price is that every query waits for one replica of every shard.</p>
          <p>If each shard has an independent 1% slow-response probability, the chance at least one of <code>n</code> shards is slow is <Formula inline>{String.raw`1-0.99^n`}</Formula>: about 9.6% at 10 shards and 63.4% at 100. The coordinator experiences a maximum-of-shards tail, not the average shard tail.</p>
          <p>Use fewer appropriately sized shards, route by tenant/document subset when the access pattern permits, cache hot query results, and hedge only after a measured delay to another replica. Hedging duplicates a subset of requests, so enforce deadlines and a retry budget. Returning partial results can preserve availability but must be visible as reduced recall.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Query-then-fetch bounds network and model work",
      icon: "🔻",
      content: (
        <div className="stack-md">
          <p>In the query phase, each shard returns only IDs and scores for its local top K. A coordinator merges those lists with a heap: selecting 1,000 entries from 100 sorted lists costs about <Formula inline>{String.raw`1{,}000\log_2(100)\approx6{,}644`}</Formula> comparisons. The fetch phase then requests titles, highlights, and permission-sensitive fields for only the final page, not every candidate.</p>
          <p>The same narrowing principle applies to relevance models. Stage 1 uses BM25 and/or ANN for high recall over the corpus. Stage 2 applies expensive features or a cross-encoder to hundreds or thousands of candidates. Even 500 model evaluations per query at 100K QPS would require 50 million evaluations/s, so running the heavy model over the full corpus is not an option.</p>
          <p>Measure the stages separately: Recall@K for stage 1 and NDCG@K for final ordering. A re-ranker cannot improve recall beyond its input. Keep a BM25-only fallback when the model service fails.</p>
          <p>Deep offset pagination defeats the optimization: page 1,000 requires each shard to produce and the coordinator to merge a large <code>from + size</code> window. Cap the window and use <code>search_after</code> with a deterministic sort for deep traversal.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Hybrid retrieval fuses ranks, not incompatible scores",
      icon: "🔀",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Aspect", "Lexical / inverted index", "Dense vector / ANN"]} rows={[
            { aspect: "Matches", lexical: "Exact analyzed terms", vector: "Embedding proximity" },
            { aspect: "Strongest", lexical: "Identifiers, rare words, exact phrases, explainable term evidence", vector: "Paraphrases, vocabulary mismatch, conceptual questions" },
            { aspect: "Weakness", lexical: "Synonyms unless explicitly modeled", vector: "Exact tokens and opaque relevance" },
            { aspect: "Cost", lexical: "Posting storage and query CPU", vector: "Embedding inference plus memory-heavy approximate index" },
            { aspect: "Recall", lexical: "Exact under the analyzer", vector: "Approximate by index/search configuration" },
          ]} />
          <p>BM25 scores are unbounded and cosine similarities occupy a different scale, so adding raw values is fragile. Reciprocal Rank Fusion uses only positions:</p>
          <Formula>{String.raw`\operatorname{RRF}(d)=\sum_{r\in R}\frac{1}{k+\operatorname{rank}_r(d)},\qquad k=60`}</Formula>
          <p>A document ranked second lexically and first densely scores <code>1/62 + 1/61 ≈ 0.0325</code>; a document ranked first lexically but absent densely scores <code>1/61 ≈ 0.0164</code>. Agreement across retrievers wins. Hybrid is justified when both exact tokens and semantics occur; otherwise it doubles index freshness and operational work for little gain.</p>
          <p>For semantic mechanics, use <Link prefetch={false} href="/system-design/core-concepts/35-vector-embeddings-and-ann-search" className="content-internal-link">vector embeddings and ANN</Link> and the <Link prefetch={false} href="/system-design/technologies/vector-retrieval" className="content-internal-link">vector retrieval field guide</Link>. The <Link prefetch={false} href="/system-design/playbooks/retrieval-and-ranking" className="content-internal-link">retrieval and ranking playbook</Link> owns the end-to-end candidate funnel.</p>
        </div>
      ),
    },
    {
      type: "section-8",
      title: "8. Choose retrieval from the query contract",
      icon: "🧭",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Query contract", "Retrieval structure", "Reason"]} rows={tableChoices} />
          <ContentTable headers={["Applied design", "Search responsibility", "Limit to state"]} rows={tableApplications} />
          <p>Three silent correctness failures deserve explicit checks: analyzer drift, index/source drift, and incomparable shard statistics. Version analyzers; make indexing idempotent and rebuildable; treat deletes and permissions carefully at fetch time. For global comparable IDF, precompute corpus statistics or use a distributed-statistics pre-phase such as Elasticsearch <code>dfs_query_then_fetch</code>, accepting its extra round trip.</p>
          <p>Prefix search is a separate access pattern. A top-K trie gives the tightest typeahead latency; a sorted term dictionary/FST can identify a contiguous prefix range; edge n-grams turn prefixes into ordinary terms but inflate the index. Leading wildcards need reversed terms/n-grams and should be bounded.</p>
        </div>
      ),
    },
  ],
};

function CodeExample() {
  return (
    <ContentTable headers={["Term", "Postings: document (frequency, positions)"]} rows={[
      { term: "brown", postings: "D1(1,[1]), D2(2,[0,3]), D4(1,[1])" },
      { term: "dog", postings: "D2(1,[1]), D3(1,[1]), D4(1,[2])" },
      { term: "fox", postings: "D1(1,[2]), D2(1,[4])" },
    ]} />
  );
}
