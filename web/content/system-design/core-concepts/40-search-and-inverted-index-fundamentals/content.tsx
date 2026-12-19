import type { ConceptContent } from "@/content/content-types";
import { ContentTable, Formula, FormulaList, FlowList } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1, diagram2, diagram3 } from "./ascii";

export const title = "Search and Inverted Index Fundamentals";
export const summary = "Search engines turn text into terms, store which documents contain each term in sorted postings lists, and rank matches with BM25. Immutable segments, document sharding, scatter-gather, and a two-stage ranker are the pieces every search design reuses.";

const tableAnalysis = [
  { step: "1. Tokenize", does: "Splits text into tokens at whitespace, punctuation, or language rules", example: "The Foxes are Running becomes The, Foxes, are, Running", watch: "Chinese and Japanese are written without spaces between words, and Korean words carry many attached endings, so these languages need a dictionary based or n-gram tokenizer" },
  { step: "2. Lowercase", does: "Folds case, and often accents, so Fox matches fox", example: "The, Foxes, are, Running becomes the, foxes, are, running", watch: "Folding is lossy, so exact-case search needs a second field" },
  { step: "3. Stop words", does: "Drops very common words such as the, a, and is", example: "the, foxes, are, running becomes foxes, running", watch: 'Breaks phrases such as "to be or not to be", so many engines keep stop words and let IDF down-weight them' },
  { step: "4. Stem", does: "Cuts words to a root using suffix rules", example: "foxes, running becomes fox, run", watch: "Rules are crude. The Porter stemmer maps both universe and university to univers, and it turns lazy into lazi, which is not a word. Lemmatization uses a dictionary and is slower but more precise" },
];

const tableBm25 = [
  { doc: "D4 old brown dog", length: 3, brown: "1.062 (tf 1)", dog: "1.062 (tf 1)", score: "1.115", why: "Short document that contains both terms" },
  { doc: "D2 brown dog chase brown fox", length: 5, brown: "1.227 (tf 2)", dog: "0.851 (tf 1)", score: "1.027", why: "Contains brown twice, but is longer than average, so every factor is discounted" },
  { doc: "D1 quick brown fox", length: 3, brown: "1.062 (tf 1)", dog: "none", score: "0.379", why: "Misses dog, the term with the larger IDF" },
];

const tableTradeoffs = [
  { benefit: "**Fast ranked retrieval** (postings are precomputed, so a query reads only the lists for its own terms instead of scanning documents)", cost: "**Write amplification and storage** (every document is analyzed and indexed on ingest, positions add size, and merges rewrite data)" },
  { benefit: "**Lock-free reads and compact files** (immutable segments compress well, cache well, and need no in-place edits)", cost: "**Deletes and updates are tombstones** (space returns only at merge, and many small segments slow every query)" },
  { benefit: "**Near real time visibility** (a refresh makes buffered writes searchable within about a second)", cost: "**No read-your-writes** (a document is invisible until the next refresh, and short intervals create more segments and merge work)" },
  { benefit: "**Two-stage ranking** (a cheap BM25 pass bounds the work an expensive model must do)", cost: "**Recall ceiling** (the re-ranker can only reorder what stage 1 returned, so a missed candidate is gone for good)" },
];

const tablePartitioning = [
  { dimension: "Where a postings list lives", doc: "Every shard holds a complete index over its own slice of the documents", term: "Each term's whole postings list lives on one shard" },
  { dimension: "Query fan-out", doc: "Every shard is queried, so fan-out equals the shard count", term: "Only the shards that own the query terms, so a short query touches few shards" },
  { dimension: "Multi-term AND", doc: "Each shard intersects locally and only its top K hits cross the network", term: "Long postings lists must be shipped between shards before they can be intersected" },
  { dimension: "Indexing one document", doc: "One shard, one write path", term: "Touches every shard that owns one of its terms" },
  { dimension: "Hot terms", doc: "A popular term is spread across all shards, so load stays even", term: "A popular term lands on one shard and creates a hot spot" },
  { dimension: "Losing a shard", doc: "A slice of the documents disappears and other results still return", term: "Every query that needs a term on that shard fails or loses that term" },
];

const tableUsage = [
  {
    problem: <Link prefetch={false} href="/system-design/problems/12-search-engine" className="content-internal-link">Search Engine</Link>,
    how: "A document-sharded inverted index with BM25 retrieval and an ML re-ranker. Global IDF keeps shard scores comparable, and hedged requests tame the tail.",
    numbers: "100 shards per tier, top 1,000 to the re-ranker, hedge after about 30 ms",
  },
  {
    problem: <Link prefetch={false} href="/system-design/problems/11-typeahead-autocomplete" className="content-internal-link">Typeahead Autocomplete</Link>,
    how: "A prefix lookup that skips the inverted index. A trie caches the top suggestions at every node, and immutable snapshots keep serving lock-free.",
    numbers: "Under 50 ms p99, top 10 per node, hourly rebuild plus a 5 minute trending overlay",
  },
  {
    problem: <Link prefetch={false} href="/system-design/problems/41-log-aggregation-search" className="content-internal-link">Log Aggregation &amp; Search</Link>,
    how: "Chooses between a full inverted index on message text (Elasticsearch) and a labels-only index that scans compressed chunks (Loki).",
    numbers: "Full text index of about 1.5x to 2x the log volume as an illustrative assumption",
  },
  {
    problem: <Link prefetch={false} href="/system-design/problems/117-elasticsearch-search-cluster" className="content-internal-link">Elasticsearch Search Cluster</Link>,
    how: "Operates the engine itself: Lucene segments, refresh vs translog durability, shard sizing, routing, and query-then-fetch scatter-gather.",
    numbers: "About 40 GB per primary, 1,250 primaries for 50 TB, 1 s refresh and 30 s for backfills",
  },
  {
    problem: <Link prefetch={false} href="/system-design/problems/101-search-ranking-learning-to-rank" className="content-internal-link">Search Ranking (Learning to Rank)</Link>,
    how: "Stage 2 of the funnel. Hybrid BM25 and ANN retrieval builds a candidate pool, then LambdaMART and a cross-encoder narrow it to the final page.",
    numbers: "10K candidates, 500 for the cross-encoder, Recall@10K for stage 1 and NDCG@10 for stage 2",
  },
  {
    problem: <Link prefetch={false} href="/system-design/problems/113-vector-database-semantic-search" className="content-internal-link">Vector Database &amp; Semantic Search</Link>,
    how: "The dense leg of hybrid search. Elasticsearch supplies the sparse BM25 leg and Reciprocal Rank Fusion merges the two ranked lists.",
    numbers: "RRF with k = 60, about 20 ms added by running both legs",
  },
  {
    problem: <Link prefetch={false} href="/system-design/problems/13-web-crawler" className="content-internal-link">Web Crawler</Link>,
    how: "The upstream feed. Crawled pages land in object storage and a page-crawled event tells the indexer to update postings at least once.",
    numbers: "SimHash with Hamming distance 3 or less keeps near duplicates out of the index",
  },
];

const tableDecision = [
  { situation: "Free text, keywords, ranked results", pick: "Inverted index with BM25", why: "Postings merge cheaply, and BM25 handles frequency and length" },
  { situation: "Identifiers, SKUs, error codes, names", pick: "Lexical match on an exact or keyword field", why: "Embeddings blur exact tokens, while an inverted index matches them exactly" },
  { situation: "Paraphrases and natural language questions", pick: "Dense vectors with ANN", why: "Meaning matches without shared words, at the cost of approximate recall" },
  { situation: "Exact tokens and meaning both matter", pick: "Hybrid, fused with Reciprocal Rank Fusion", why: "Rank-based fusion needs no score normalization, and k = 60 is the common default" },
  { situation: "Suggestions on every keystroke under 50 ms", pick: "Trie with top K per node, or edge n-grams", why: "O(prefix length) lookup with no subtree scan" },
  { situation: "Known labels, huge volume, cost matters", pick: "Labels-only index that scans chunks", why: "Skips indexing every word and trades away speed on broad text queries" },
  { situation: "Relevance plateaus with BM25 alone", pick: "Re-ranker on the top K candidates", why: "Spends the heavy model on 1,000 documents instead of billions" },
  { situation: "The index fits on one node", pick: "One shard with replicas", why: "No fan-out, so add shards only when size or QPS demands it" },
  { situation: "Transactions or read-your-writes required", pick: "Keep the system of record in a database", why: "A search index is eventually consistent by design" },
];

const tablePrefix = [
  { structure: "Trie with top K per node", how: "Walk one node per character and return the cached top K list", fit: "Highest QPS and tightest latency, but costs memory and needs rebuilds to absorb new frequencies" },
  { structure: "Sorted term dictionary with an FST index", how: "A prefix is a contiguous range of a sorted dictionary, so find the range and union its postings", fit: "Built into the engine, but a one or two letter prefix expands to a huge number of terms" },
  { structure: "Edge n-grams in the inverted index", how: "Index sys, syst, syste, system as terms so a prefix is an ordinary term lookup", fit: "Reuses the search stack and ranking, but the index grows with every n-gram length" },
  { structure: "Reversed terms or n-grams", how: "A leading wildcard cannot use a sorted dictionary, so index reversed terms or grams to match the end of a word", fit: "Costly, so bound such queries by time range and result limits" },
];

const tableLexVec = [
  { aspect: "Matches on", lexical: "Exact analyzed terms", vector: "Closeness of embeddings in vector space" },
  { aspect: "Strong at", lexical: "SKUs, error codes, names, rare words, and explainable scores", vector: "Paraphrase, vocabulary mismatch, and question answering" },
  { aspect: "Weak at", lexical: "Synonyms and paraphrase unless you add them", vector: "Exact tokens and identifiers, and hard to explain" },
  { aspect: "Cost", lexical: "Cheap CPU and disk, no model to run", vector: "An embedding model plus an ANN index that is memory heavy" },
  { aspect: "Result quality", lexical: "Exact within the analyzed terms", vector: "Approximate, with recall below 100 percent by design" },
];

export const content: ConceptContent = {
  slug: "40-search-and-inverted-index-fundamentals",
  title,
  summary,
  order: 40,
  sections: [
    {
      type: "section-1",
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p className="mb-3">Users type a few words and expect the best documents back in well under a second. A database scan with LIKE &apos;%word%&apos; reads every row and cannot rank, so search engines flip the data around. An inverted index records, for every term, which documents contain it, so a query touches only the lists for its own terms.</p>
          <div className="-col gap-3">
            <div>
              <p className="font-bold concept-subsection">What:</p>
              <p className="concept-subsection">A search index built by analyzing text into terms and storing, for each term, a postings list of document ids in ascending order, usually with term frequency and positions. A scoring function, most often BM25, orders the matches.</p>
            </div>
            <div>
              <p className="font-bold concept-subsection">Purpose:</p>
              <p className="concept-subsection">Find and rank the few relevant documents among millions or billions without scanning the corpus, at interactive latency.</p>
            </div>
            <div>
              <p className="font-bold concept-subsection">Common uses:</p>
              <p className="concept-subsection">Web and product search, log and event search, typeahead suggestions, and the keyword leg of hybrid retrieval next to vector search.</p>
            </div>
          </div>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Mental Model",
      icon: "🧠",
      content: (
        <div className="stack-md">
          <p className="mb-2">Picture the index at the back of a textbook. A search engine builds that index for every field of every document, then answers a query by looking up each query term and combining the lists.</p>
          <div >
            <div >
              <p className="font-bold concept-subsection">🔤 Analyze</p>
              <p className="concept-subsection">Text becomes terms through tokenizing, lowercasing, optional stop word removal, and stemming. The same chain must run at index time and at query time, or the terms never match.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">📇 Invert</p>
              <p className="concept-subsection">Store term to documents instead of document to words. Postings are sorted by doc id, so AND, OR, and phrase queries become linear merges of sorted lists.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">🏆 Score, then re-rank</p>
              <p className="concept-subsection">BM25 scores candidates cheaply across the whole index. A heavier model re-ranks only the top few hundred or thousand, which keeps latency and cost bounded.</p>
            </div>
          </div>
          <div className="concept-subsection">
            <p className="font-bold">Practical guidance</p>
            <p className="concept-subsection">Say that the search index is a derived read model and the database stays the system of record. Then name the pipeline in order: analyze, merge postings, score with BM25, re-rank the top K. Close with how you shard (by document), how you stay fresh (immutable segments plus a refresh interval), and what you accept (fan-out tail latency and results that are a few seconds stale).</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Why It Matters in HLD",
      icon: "🎯",
      content: (
        <div className="stack-md">
          <p className="mb-2">Search is the read path where a plain index lookup is not enough, because users expect ranked answers over free text. Consider three factors:</p>
          <div >
            <div >
              <p className="font-bold concept-subsection">Use when:</p>
              <p className="concept-subsection">Users search free text over millions or billions of documents, relevance order matters, and the latency budget is 50 to 200 ms. Typeahead, product search, log search, and RAG retrieval all qualify.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">Avoids:</p>
              <p className="concept-subsection">Full scans and LIKE queries on the primary database, ranking by recency alone, and search load interfering with transactional traffic.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">Optimizes for:</p>
              <p className="concept-subsection">Read latency and relevance. The price is index work at write time, extra storage (the Log Aggregation problem illustrates a full text index of about 1.5x to 2x the raw log volume), and results that lag by a refresh interval.</p>
            </div>
          </div>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Architecture & Data Flow",
      icon: "🗺️",
      content: (
        <div className="stack-md">
          <p>Documents move through the same analyzer as queries before entering the index. Retrieval combines matching, scoring, and a final fetch of only the results on the page.</p>
          <FlowList items={[
            { title: "Analyze.", children: "Run documents and queries through the same analyzer chain." },
            { title: "Index.", children: "Write postings (doc id, term frequency, and positions) into an in-memory buffer, and turn it into a new immutable segment on every refresh." },
            { title: "Retrieve.", children: "Look up each query term and merge the sorted postings lists, rarest term first." },
            { title: "Score.", children: "Rank candidates with BM25 using corpus-wide term statistics." },
            { title: "Scatter and gather.", children: "Repeat retrieval per shard, merge the local top K at a coordinator, and pass roughly the top 1,000 to a re-ranker." },
            { title: "Fetch.", children: "Load titles and snippets for only the final 10." },
          ]} />
          <AsciiDiagram diagram={diagram1} />
          <div className="concept-subsection">
            <p className="font-bold">Practical guidance</p>
            <p className="concept-subsection">Draw a four-document corpus like this one on the whiteboard, because it answers the probes before they are asked. Expect these next: why AND is a linear merge, how a phrase query uses positions, what happens when a document is updated, why p99 is much worse than p50 once you fan out, and why you did not shard by term.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <p className="mb-2">Four things set search behavior: the analyzer chain, the postings structure, the cost of merging lists, and the scoring formula. Start with the analyzer, because a mismatch between index time and query time silently loses results:</p>
          <ContentTable headers={["Step", "What it does", "Example", "Watch out for"]} rows={tableAnalysis} />
          <ul className="list-disc pl-4 space-y-1 concept-subsection">
            <li><strong>Postings content</strong>: each posting stores a doc id, a term frequency for scoring, and optionally positions for phrase and proximity queries. Positions make the index larger, so engines let you keep them only for the fields that need phrases. Doc ids are stored as gaps and compressed, so the ids 1, 5, 15, 22 become the gaps 1, 4, 10, 7, which is why the <Link prefetch={false} href="/system-design/problems/12-search-engine" className="content-internal-link">Search Engine</Link> problem quotes a 5x to 10x smaller index.</li>
            <li><strong>AND, OR, and phrase queries</strong> are merges of sorted lists. AND is a two-pointer intersection that costs O(m + n) for lists of m and n entries, so start from the rarest term (smallest df) and probe the longer lists against it. OR is a union. A phrase query runs AND first and then checks positions, as the diagram shows.</li>
            <li><strong>Skip pointers</strong> let an intersection jump ahead in a long list. A common rule is one pointer about every sqrt(n) postings for a list of n entries, so a rare term with 3 postings probing a common term with 1,000,000 postings needs at most about 1,000 skip hops plus short walks of up to 1,000 postings each, a few thousand steps instead of a million. Block-Max WAND applies the same idea to scored OR queries by skipping blocks whose best possible score cannot beat the current top K.</li>
          </ul>

          <h3>Scoring: TF-IDF vs BM25</h3>
          <p>TF-IDF scores <Formula inline>{"\\mathrm{tf} \\times \\ln(N / \\mathrm{df})"}</Formula>. Rare terms weigh more through IDF, but the score grows linearly with term frequency, so a page that repeats a word 100 times scores 10 times a page that says it 10 times, which rewards keyword stuffing. BM25 fixes this with saturation and length normalization:</p>
          <Formula>{"\\operatorname{score}(D,Q)=\\sum_{t\\in Q}\\operatorname{IDF}(t)\\frac{\\operatorname{tf}(t,D)(k_1+1)}{\\operatorname{tf}(t,D)+k_1\\left(1-b+b\\frac{|D|}{\\operatorname{avgdl}}\\right)}"}</Formula>
          <Formula>{"\\operatorname{IDF}(t)=\\ln\\left(1+\\frac{N-\\operatorname{df}(t)+0.5}{\\operatorname{df}(t)+0.5}\\right)"}</Formula>
          <ContentTable headers={["Symbol", "Meaning"]} rows={[
            { symbol: <Formula inline>{"\\operatorname{tf}(t,D)"}</Formula>, meaning: "Occurrences of term t in document D" },
            { symbol: <Formula inline>{"|D|"}</Formula>, meaning: "Length of document D in terms" },
            { symbol: <Formula inline>{"\\operatorname{df}(t)"}</Formula>, meaning: "Documents that contain term t" },
            { symbol: <Formula inline>{"\\operatorname{avgdl}"}</Formula>, meaning: "Average document length" },
            { symbol: <Formula inline>{"N"}</Formula>, meaning: "Documents in the corpus" },
            { symbol: <Formula inline>{"k_1=1.2,\\ b=0.75"}</Formula>, meaning: "Usual defaults for saturation and length normalization" },
          ]} />
          <p>The parameter <Formula inline>{"k_1"}</Formula> sets saturation, because the term-frequency factor approaches <Formula inline>{"k_1+1=2.2"}</Formula> and never exceeds it, so each extra occurrence helps less. The parameter <Formula inline>{"b"}</Formula> sets length normalization: <Formula inline>{"b=0"}</Formula> ignores document length and <Formula inline>{"b=1"}</Formula> normalizes fully, so a longer document needs more occurrences to score the same.</p>
          <p>This IDF is the Lucene form with the +1 inside the log, which keeps it non-negative. The classic form written in the Search Engine problem omits the +1 and goes negative for a term that appears in more than half of the documents. The formula above is the textbook one with the constant <Formula inline>{"k_1+1"}</Formula> in the numerator. Lucene 8 and later, and therefore Elasticsearch 7 and later, drop that constant, which divides every score here by 2.2 without changing the order. The score an engine reports is therefore smaller than the numbers below while the ranking agrees.</p>

          <h3>Worked example on the diagram corpus</h3>
          <p>Take the query brown dog over the four documents in the diagram, with <Formula inline>{"N=4"}</Formula>, lengths 3, 5, 3, and 3, so <Formula inline>{"\\operatorname{avgdl}=14/4=3.5"}</Formula>.</p>
          <FormulaList items={[
            { label: "IDF for brown", formula: "\\ln\\left(1+\\frac{4-3+0.5}{3+0.5}\\right)=\\ln(1.4286)=0.3567", note: "df = 3" },
            { label: "IDF for dog", formula: "\\ln\\left(1+\\frac{4-2+0.5}{2+0.5}\\right)=\\ln(2.0)=0.6931", note: "df = 2" },
            { label: "Length term for |D| = 3", formula: "1.2\\left(0.25+0.75\\frac{3}{3.5}\\right)=1.2(0.89286)=1.0714" },
            { label: "Length term for |D| = 5", formula: "1.2\\left(0.25+0.75\\frac{5}{3.5}\\right)=1.2(1.32143)=1.5857" },
            { label: "Term-frequency factor", formula: "\\frac{\\operatorname{tf}\\times2.2}{\\operatorname{tf}+\\text{length term}}" },
          ]} />
          <FormulaList items={[
            { label: "D4, length 3", formula: "\\frac{1\\times2.2}{1+1.0714}=1.0621", note: "The factor for both brown and dog." },
            { label: "D4 score", formula: "(0.3567+0.6931)\\times1.0621=1.115" },
            { label: "D2 brown factor", formula: "\\frac{2\\times2.2}{2+1.5857}=1.2271" },
            { label: "D2 dog factor", formula: "\\frac{1\\times2.2}{1+1.5857}=0.8508" },
            { label: "D2 score", formula: "0.3567\\times1.2271+0.6931\\times0.8508=0.4377+0.5897=1.027" },
            { label: "D1 score, length 3", formula: "0.3567\\times1.0621=0.379", note: "D1 contains brown only." },
          ]} />
          <ContentTable headers={["Doc", "Length", "brown factor", "dog factor", "Score", "Why"]} rows={tableBm25} />
          <p className="concept-subsection">D2 mentions brown twice and still loses to D4, for two separate reasons. First, saturation: inside D2 the second occurrence lifts the brown factor from 0.851 (what a single occurrence earns at length 5, as the dog factor shows) to 1.227, which is 44 percent more (1.227 / 0.851 = 1.442) where TF-IDF would have doubled it. Second, length: D2 is longer than average, and its length term of 1.586 against 1.071 discounts every factor, so D2&apos;s brown factor ends up only 15.5 percent above D4&apos;s 1.062 (1.227 / 1.062 = 1.155) and its dog factor falls below D4&apos;s. With k1 = 1.2 no term can contribute more than IDF x 2.2, so brown tops out at 0.357 x 2.2 = 0.785 however often it repeats.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="mb-2">A search index buys read speed with write and operational cost, so state both sides:</p>
          <ContentTable headers={["Benefit", "Cost"]} rows={tableTradeoffs} />
          <h3>Document partitioned vs term partitioned</h3>
          <p >The sharding choice is the one the interviewer will press on, so know both layouts and the verdict:</p>
          <ContentTable headers={["Dimension", "Document partitioned (local index)", "Term partitioned (global index)"]} rows={tablePartitioning} />
          <p className="concept-subsection">Document partitioning wins because writes stay on one shard, load is even, a failed shard degrades recall gently, and only top K hits cross the network. Its cost is that every query pays the full fan-out, which Section 7 turns into a tail latency problem. Term partitioning looks attractive because a short query contacts few shards, but it ships long postings lists between nodes and concentrates popular terms on single shards. That is why the <Link prefetch={false} href="/system-design/problems/12-search-engine" className="content-internal-link">Search Engine</Link> problem treats document sharding as the industry standard. Replicas then add availability and read throughput, because a query uses one copy of each shard.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Failure / Bottleneck Awareness",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <p className="mb-2">Fan-out, merge pressure, hot terms, and drift between the index and the source of truth are the usual failures, so we volunteer the mitigations:</p>
          <div >
            <span className="font-bold text-accent">🐌 Scatter-gather tail latency</span>
            <p className="concept-subsection mb-2"><strong>Problem:</strong> A query finishes only when its slowest shard answers. If each shard is slow on 1 percent of requests, the chance that at least one of n shards is slow is 1 minus 0.99 to the power n, which is 1 percent for 1 shard, about 9.6 percent for 10 shards, and about 63 percent for 100 shards (0.99 to the power 100 is about 0.366, so 1 minus 0.366 is 0.634). The tail you see is the tail of the slowest shard.</p>
            <p ><strong>Mitigation:</strong> Hedge by sending the same request to a second replica after about 30 ms (the Search Engine problem value) and keeping the first answer. Only requests slower than the delay are duplicated, so the extra load is small, about 5 percent in that problem. Choose replicas by observed latency and queue depth, set a deadline, and return partial results from, say, 95 of 100 shards only when the product accepts lower recall. Keep shards few and large (10 to 50 GB in the Elasticsearch problem) because every shard adds fan-out, and cache popular queries at the coordinator.</p>
          </div>
          <div >
            <span className="font-bold text-accent">🧱 Segment explosion and merge storms</span>
            <p className="concept-subsection mb-2"><strong>Problem:</strong> Refreshing every second under a heavy bulk load creates thousands of tiny segments. Every query must search each one, and background merges compete with indexing and queries for disk I/O.</p>
            <p ><strong>Mitigation:</strong> Batch bulk writes, raise the refresh interval to about 30 seconds during backfills as the Elasticsearch problem does, throttle merges, and force-merge indices that are read-only. If a merge corrupts a shard, restore from a replica and replay the indexing events, which is the incident the Search Engine problem walks through.</p>
          </div>
          <div >
            <span className="font-bold text-accent">🔥 Hot terms and deep pagination</span>
            <p className="concept-subsection mb-2"><strong>Problem:</strong> A viral query makes the same long postings lists the hottest data on every shard. Separately, asking for page 1,000 forces every shard to return its top from + size hits, and the coordinator must sort all of them.</p>
            <p ><strong>Mitigation:</strong> Cache exact-query results and keep hot postings in memory. Cap the result window (10,000 hits by default in Elasticsearch) and page through deep results with search_after and a stable sort instead of offsets.</p>
          </div>
          <div >
            <span className="font-bold text-accent">🧭 Index drift and incomparable scores</span>
            <p className="concept-subsection mb-2"><strong>Problem:</strong> Three silent failures. The query analyzer differs from the index analyzer, so terms never match. The index diverges from the source of truth after missed or replayed events, or a deleted document stays searchable until the next refresh. Each shard computes IDF from its own documents, so scores from small or skewed shards are not comparable.</p>
            <p ><strong>Mitigation:</strong> Version the analyzer with the index and test a round trip. Feed the index from a change log with idempotent, version-gated upserts (see <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency &amp; Exactly-Once Effects</Link>) and rebuild by replay. Precompute global IDF offline as the Search Engine problem does, or run a statistics pre-phase, which Elasticsearch offers as the dfs_query_then_fetch search type at the price of an extra round trip to every shard (the default query_then_fetch scores with each shard&apos;s local statistics). Re-check permissions against the source of truth at fetch time when stale visibility is unacceptable.</p>
          </div>
          <div className="concept-subsection">
            <p className="font-bold">Classic mistakes</p>
            <p className="concept-subsection">Proposing LIKE &apos;%word%&apos; on the main database, choosing term partitioning because only the relevant shards are hit, treating the search index as the system of record, forgetting that a refresh delays visibility, comparing raw BM25 scores across shards with different statistics, and running a cross-encoder over the whole corpus instead of the top few hundred candidates.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-8",
      title: "8. Common HLD Usage",
      icon: "💼",
      content: (
        <div className="stack-md">
          <p className="mb-2">Seven problems on this site lean on these fundamentals, and each one stresses a different piece:</p>
          <ContentTable headers={["Problem", "How it uses search fundamentals", "Numbers worth quoting"]} rows={tableUsage} />
        </div>
      ),
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <p className="mb-2">Pick the retrieval structure from the shape of the query, then pick the scale and freshness knobs. This table is the answer to why this design:</p>
          <ContentTable headers={["Situation", "Reach for", "Why"]} rows={tableDecision} />
          <div className="concept-subsection">
            <span className="font-bold text-accent-2 block mb-2">🎯 Reach for a search engine when:</span>
            <ul className="list-disc pl-4 space-y-1">
              <li><strong>Users search free text</strong> and expect ranked results rather than filtered rows.</li>
              <li><strong>Scanning is out of the question</strong> because the corpus is large or the latency budget is under 200 ms.</li>
              <li><strong>The product needs</strong> phrases, highlighting, facets, or typo tolerance, which come with the engine.</li>
              <li><strong>Candidates exceed one model budget</strong>, so a cheap stage 1 must feed a heavier stage 2.</li>
            </ul>
          </div>
          <div className="concept-subsection">
            <span className="font-bold text-accent block mb-2">⏭️ Skip it when:</span>
            <ul className="list-disc pl-4 space-y-1">
              <li>Lookups are by key, equality, or range, where a B-tree from <Link prefetch={false} href="/system-design/core-concepts/10-indexing-and-query-optimization" className="content-internal-link">Indexing and Query Optimization</Link> is simpler and exact.</li>
              <li>The data is small and the database built-in full text search is good enough.</li>
              <li>You need transactions or immediate read-your-writes, which a refresh-based index cannot give.</li>
            </ul>
          </div>
          <div className="concept-subsection">
            <p className="font-bold">Practical guidance</p>
            <p className="concept-subsection">Say the rule out loud: lexical for exact tokens, vectors for meaning, hybrid when both matter, and a re-ranker only after stage 1 recall has been measured. Then give the sharding verdict in one sentence, which is document partitioned with replicas, because writes stay local and only the tail latency grows.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-10",
      title: "10. Related Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p className="mb-2">Search sits next to indexing, sharding, and vector retrieval. The inverted index is the sibling of the B-tree in <Link prefetch={false} href="/system-design/core-concepts/10-indexing-and-query-optimization" className="content-internal-link">Indexing and Query Optimization</Link>, chosen when the question is which documents contain these words instead of which row has this key. Document partitioning is hash sharding by doc id from <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Database Sharding and Partitioning</Link>, and its scatter-gather fan-out is the price of a shard key that does not match the query. Dense retrieval and rank fusion live in <Link prefetch={false} href="/system-design/core-concepts/35-vector-embeddings-and-ann-search" className="content-internal-link">Vector Embeddings &amp; ANN Search</Link>. A Bloom filter from <Link prefetch={false} href="/system-design/core-concepts/26-bloom-filter" className="content-internal-link">Probabilistic Data Structures</Link> can rule out a segment that cannot hold a given term or key, which is the same trick LSM engines use for SSTables. Replica placement and failover come from <Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">Replication, Failover, &amp; Leader Election</Link>, and query result caching with generation based invalidation comes from <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link>.</p>
          <p className="mb-2">On the problem side, the <Link prefetch={false} href="/system-design/problems/12-search-engine" className="content-internal-link">Search Engine</Link> problem is the full pipeline from index to snippets, <Link prefetch={false} href="/system-design/problems/117-elasticsearch-search-cluster" className="content-internal-link">Elasticsearch Search Cluster</Link> operates the engine and its shards, and <Link prefetch={false} href="/system-design/problems/41-log-aggregation-search" className="content-internal-link">Log Aggregation &amp; Search</Link> decides whether to index every word at all. <Link prefetch={false} href="/system-design/problems/11-typeahead-autocomplete" className="content-internal-link">Typeahead Autocomplete</Link> swaps the inverted index for a trie, <Link prefetch={false} href="/system-design/problems/101-search-ranking-learning-to-rank" className="content-internal-link">Search Ranking (Learning to Rank)</Link> is the second stage, <Link prefetch={false} href="/system-design/problems/113-vector-database-semantic-search" className="content-internal-link">Vector Database &amp; Semantic Search</Link> supplies the dense leg of hybrid retrieval, and the <Link prefetch={false} href="/system-design/problems/13-web-crawler" className="content-internal-link">Web Crawler</Link> feeds the indexer.</p>
        </div>
      ),
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>Segments, refresh, and why deletes are tombstones</h3>
          <AsciiDiagram diagram={diagram2} />
          <p >Lucene-style engines never edit a segment after writing it. A write goes into an in-memory buffer and is appended to a translog. A refresh writes the buffer out as a new small segment and opens it for search, so visibility lags by the refresh interval, which defaults to 1 second in Elasticsearch. The translog is what lets an acknowledged write survive a crash, so durability and visibility are separate events, as the <Link prefetch={false} href="/system-design/problems/117-elasticsearch-search-cluster" className="content-internal-link">Elasticsearch Search Cluster</Link> problem explains.</p>
          <p >Immutability is what makes postings compressible, memory-mappable, and safe to read without locks. It also explains tombstones. Removing one doc id from a compressed, gap-encoded postings list would mean rewriting the whole list, so the engine flips a bit in the segment live-docs bitmap and filters those hits at query time. An update is a delete plus an insert. A background merge picks segments of similar size, copies only the live documents into one bigger segment, and then drops the old ones, which is when deleted space is finally reclaimed. Merging also bounds the segment count, because every query must visit every segment. The cost is write amplification, since the same document is rewritten each time its segment is merged.</p>

          <h3>Query then fetch, replicas, and the two-stage funnel</h3>
          <AsciiDiagram diagram={diagram3} />
          <p >In the query phase the coordinator asks one replica of each shard for its local top K as doc id and score pairs only, then merges the sorted lists with a priority queue. Picking 1,000 results from 100 lists costs about 1,000 x log2(100) = 6,644 comparisons, which the Search Engine problem rounds to 7,000. In the fetch phase it asks only the owning shards for titles and snippets of the final 10, which keeps large payloads off the wire for the other 990 candidates. Replicas raise capacity and availability but do not shorten one query, while more shards shorten per-shard work and raise fan-out. The capacity math multiplies the two, so 20K QPS across 1,250 shards is 25 million shard queries per second in the worst case, which is why routing and avoiding oversharding matter.</p>
          <p >Stage 1 must be cheap and recall oriented (BM25, Block-Max WAND pruning, or hybrid BM25 plus ANN) because it runs over the whole corpus. Stage 2 is precision oriented and can use features and models that would be impossible at corpus scale, such as LambdaMART over 200 or more features and optionally a cross-encoder on a few hundred candidates. The arithmetic forces the funnel, because even after narrowing to 500 candidates, 100K QPS means 50 million model evaluations per second. Measure stage 1 with Recall@K and stage 2 with NDCG@10, and keep a BM25 fallback for when the re-ranker is down. The Search Engine problem uses a 1,000 candidate funnel, and <Link prefetch={false} href="/system-design/problems/101-search-ranking-learning-to-rank" className="content-internal-link">Search Ranking (Learning to Rank)</Link> uses a 10K pool narrowed to 500, but the shape is the same.</p>

          <h3>Prefix and typeahead structures</h3>
          <ContentTable headers={["Structure", "How a prefix lookup works", "Fit"]} rows={tablePrefix} />
          <p className="concept-subsection">Lucene keeps its sorted term dictionary on disk in blocks of terms that share a prefix, and holds a finite state transducer (FST) in memory as the index into those blocks. The FST maps a term prefix to the block that holds every term starting with it and shares common prefixes and suffixes, so it stays compact and a prefix lookup jumps straight to the right range of terms. The decision rule is about the budget. If suggestions must return in under 50 ms at hundreds of thousands of requests per second, build a dedicated trie with the top K precomputed at each node, as <Link prefetch={false} href="/system-design/problems/11-typeahead-autocomplete" className="content-internal-link">Typeahead Autocomplete</Link> does. If the corpus is modest and you already run a search engine, edge n-grams on a suggest field are the cheaper operational choice.</p>

          <h3>Lexical, vector, and hybrid search</h3>
          <ContentTable headers={["Aspect", "Lexical (inverted index)", "Vector (ANN)"]} rows={tableLexVec} />
          <p className="concept-subsection">Hybrid retrieval runs both retrievers in parallel and fuses the two ranked lists. BM25 scores are unbounded while cosine similarity lives in a narrow range, so adding raw scores is fragile. Reciprocal Rank Fusion uses ranks only, with k = 60 as the common default.</p>
          <Formula>{"\\operatorname{RRF}(d)=\\sum_{r\\in R}\\frac{1}{k+\\operatorname{rank}_r(d)},\\qquad k=60"}</Formula>
          <FormulaList items={[
            { label: "Doc A", formula: "\\frac{1}{62}+\\frac{1}{61}=0.0161+0.0164=0.0325", note: "Rank 2 in BM25 and rank 1 in the dense list." },
            { label: "Doc B", formula: "\\frac{1}{61}=0.0164", note: "Rank 1 in BM25 and absent from the dense list." },
          ]} />
          <p >Doc A wins because both retrievers like it, even though doc B tops the BM25 list. Hybrid costs about 20 ms of extra latency in the <Link prefetch={false} href="/system-design/problems/113-vector-database-semantic-search" className="content-internal-link">Vector Database &amp; Semantic Search</Link> problem and means keeping two indexes in sync with the source of truth. Use it when queries mix identifiers and concepts, and skip it when one side clearly covers the workload. The dense side is explained in <Link prefetch={false} href="/system-design/core-concepts/35-vector-embeddings-and-ann-search" className="content-internal-link">Vector Embeddings &amp; ANN Search</Link>.</p>
        </div>
      ),
    },
  ],
};
