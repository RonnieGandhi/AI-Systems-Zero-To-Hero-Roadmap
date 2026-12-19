import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Search Engine with Trie";
export const summary = "Design a concurrent search engine supporting trie-based autocomplete suggestions, inverted index keyword searches with multi-term OR queries, and dynamic Strategy-based document ranking using TF-IDF metric calculations.";
export const category = "Search";
export const difficulty = 4;
export const keyFocus = "Trie suggestions, Inverted Index, TF-IDF Strategy, Multi-Term OR Ranking";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

class TrieNode {
    private final Map<Character, TrieNode> children = new ConcurrentHashMap<>();
    private final List<String> suggestions = new CopyOnWriteArrayList<>();
    private final ReentrantReadWriteLock rwLock = new ReentrantReadWriteLock();

    public Map<Character, TrieNode> getChildren() { return children; }
    
    public List<String> getSuggestions() {
        rwLock.readLock().lock();
        try {
            return new ArrayList<>(suggestions);
        } finally {
            rwLock.readLock().unlock();
        }
    }

    public void addSuggestion(String word) {
        rwLock.writeLock().lock();
        try {
            if (!suggestions.contains(word)) {
                suggestions.add(word);
                // Sort suggestions by length to simulate relevance
                suggestions.sort(Comparator.comparingInt(String::length));
                if (suggestions.size() > 5) {
                    suggestions.remove(suggestions.size() - 1);
                }
            }
        } finally {
            rwLock.writeLock().unlock();
        }
    }
}

class Trie {
    private final TrieNode root = new TrieNode();

    public void insert(String word) {
        TrieNode curr = root;
        for (char c : word.toLowerCase().toCharArray()) {
            curr = curr.getChildren().computeIfAbsent(c, k -> new TrieNode());
            curr.addSuggestion(word);
        }
    }

    public List<String> getSuggestions(String prefix) {
        TrieNode curr = root;
        for (char c : prefix.toLowerCase().toCharArray()) {
            curr = curr.getChildren().get(c);
            if (curr == null) return Collections.emptyList();
        }
        return curr.getSuggestions();
    }
}

class Posting {
    private final String docId;
    private final int termFrequency;

    public Posting(String docId, int termFrequency) {
        this.docId = docId;
        this.termFrequency = termFrequency;
    }

    public String getDocId() { return docId; }
    public int getTermFrequency() { return termFrequency; }
}

class SearchResult {
    private final String docId;
    private final double score;

    public SearchResult(String docId, double score) {
        this.docId = docId;
        this.score = score;
    }

    public String getDocId() { return docId; }
    public double getScore() { return score; }
}

// ─── STRATEGY PATTERN (RANKING) ──────────────────────────────────────────────
interface RankingStrategy {
    List<SearchResult> rank(List<String> terms, Map<String, List<Posting>> index, int totalDocuments);
}

class TFIDFRankingStrategy implements RankingStrategy {
    @Override
    public List<SearchResult> rank(List<String> terms, Map<String, List<Posting>> index, int totalDocs) {
        Map<String, Double> scores = new HashMap<>();

        for (String term : terms) {
            List<Posting> postings = index.getOrDefault(term.toLowerCase(), Collections.emptyList());
            if (postings.isEmpty()) continue;

            // IDF = ln(1 + totalDocs / documentFrequency)
            double idf = Math.log(1.0 + (double) totalDocs / postings.size());

            for (Posting posting : postings) {
                // TF-IDF = tf * idf
                double tfIdf = posting.getTermFrequency() * idf;
                scores.put(posting.getDocId(), scores.getOrDefault(posting.getDocId(), 0.0) + tfIdf);
            }
        }

        List<SearchResult> results = new ArrayList<>();
        for (Map.Entry<String, Double> entry : scores.entrySet()) {
            results.add(new SearchResult(entry.getKey(), entry.getValue()));
        }
        results.sort((a, b) -> Double.compare(b.getScore(), a.getScore()));
        return results;
    }
}

class SimpleFrequencyRankingStrategy implements RankingStrategy {
    @Override
    public List<SearchResult> rank(List<String> terms, Map<String, List<Posting>> index, int totalDocs) {
        Map<String, Integer> scores = new HashMap<>();
        for (String term : terms) {
            List<Posting> postings = index.getOrDefault(term.toLowerCase(), Collections.emptyList());
            for (Posting p : postings) {
                scores.put(p.getDocId(), scores.getOrDefault(p.getDocId(), 0) + p.getTermFrequency());
            }
        }

        List<SearchResult> results = new ArrayList<>();
        for (Map.Entry<String, Integer> entry : scores.entrySet()) {
            results.add(new SearchResult(entry.getKey(), entry.getValue()));
        }
        results.sort((a, b) -> Double.compare(b.getScore(), a.getScore()));
        return results;
    }
}

class SearchEngine {
    private final Trie autocompleteTrie = new Trie();
    private final Map<String, List<Posting>> invertedIndex = new ConcurrentHashMap<>();
    private final Set<String> registeredDocIds = ConcurrentHashMap.newKeySet();
    private RankingStrategy rankingStrategy;

    public SearchEngine(RankingStrategy rankingStrategy) {
        this.rankingStrategy = rankingStrategy;
    }

    public void setRankingStrategy(RankingStrategy rankingStrategy) {
        this.rankingStrategy = rankingStrategy;
    }

    // synchronized so the remove-then-add replacement of a document is one step for other writers
    public synchronized void indexDocument(String docId, String content) {
        registeredDocIds.add(docId);
        // Re-indexing replaces the old version: drop every posting this docId owned first
        for (List<Posting> postings : invertedIndex.values()) {
            postings.removeIf(p -> p.getDocId().equals(docId));
        }
        invertedIndex.values().removeIf(List::isEmpty);
        String[] words = content.toLowerCase().split("\\\\W+");

        Map<String, Integer> freqs = new HashMap<>();
        for (String word : words) {
            if (word.trim().isEmpty()) continue;
            freqs.put(word, freqs.getOrDefault(word, 0) + 1);
            autocompleteTrie.insert(word);
        }

        for (Map.Entry<String, Integer> entry : freqs.entrySet()) {
            String word = entry.getKey();
            int freq = entry.getValue();
            invertedIndex.compute(word, (k, postings) -> {
                if (postings == null) postings = new CopyOnWriteArrayList<>();
                postings.add(new Posting(docId, freq));
                return postings;
            });
        }
    }

    public List<String> autocomplete(String prefix) {
        return autocompleteTrie.getSuggestions(prefix);
    }

    public List<SearchResult> search(String query) {
        // Space-separated OR query: a document matching any term is ranked
        String[] terms = query.toLowerCase().split("\\\\s+");
        List<String> queryTerms = Arrays.asList(terms);
        return rankingStrategy.rank(queryTerms, invertedIndex, registeredDocIds.size());
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== Search Engine with Trie ===");
        SearchEngine engine = new SearchEngine(new TFIDFRankingStrategy());

        engine.indexDocument("DOC-1", "Concurrency in Java is highly complex and beautiful.");
        engine.indexDocument("DOC-2", "Java offers thread-safe collections and safe locks.");
        engine.indexDocument("DOC-3", "Trie autocomplete supports real-time fast suggestions.");

        // Autocomplete
        System.out.println("Autocomplete for 'con': " + engine.autocomplete("con"));
        System.out.println("Autocomplete for 'ja': " + engine.autocomplete("ja"));

        // Search with TF-IDF Strategy
        System.out.println("--- Search Results for 'Java' (TF-IDF) ---");
        for (SearchResult res : engine.search("Java")) {
            System.out.println(String.format("Doc ID: %s, Score: %.4f", res.getDocId(), res.getScore()));
        }

        // Change Strategy to simple frequency
        engine.setRankingStrategy(new SimpleFrequencyRankingStrategy());
        System.out.println("--- Search Results for 'Java' (Simple Frequency) ---");
        for (SearchResult res : engine.search("Java")) {
            System.out.println(String.format("Doc ID: %s, Score: %.4f", res.getDocId(), res.getScore()));
        }

        // Re-index DOC-1 with the same text: scores must not change
        engine.setRankingStrategy(new TFIDFRankingStrategy());
        engine.indexDocument("DOC-1", "Concurrency in Java is highly complex and beautiful.");
        System.out.println("--- After re-indexing DOC-1 (TF-IDF) ---");
        for (SearchResult res : engine.search("Java")) {
            System.out.println(String.format("Doc ID: %s, Score: %.4f", res.getDocId(), res.getScore()));
        }
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export class TrieNode {
  public children = new Map<string, TrieNode>();
  public suggestions: string[] = [];

  public addSuggestion(word: string): void {
    if (!this.suggestions.includes(word)) {
      this.suggestions.push(word);
      this.suggestions.sort((a, b) => a.length - b.length);
      if (this.suggestions.length > 5) {
        this.suggestions.pop();
      }
    }
  }
}

export class Trie {
  private root = new TrieNode();

  public insert(word: string): void {
    let curr = this.root;
    for (const char of word.toLowerCase()) {
      let next = curr.children.get(char);
      if (!next) {
        next = new TrieNode();
        curr.children.set(char, next);
      }
      curr = next;
      curr.addSuggestion(word);
    }
  }

  public getSuggestions(prefix: string): string[] {
    let curr = this.root;
    for (const char of prefix.toLowerCase()) {
      const next = curr.children.get(char);
      if (!next) return [];
      curr = next;
    }
    return curr.suggestions;
  }
}

export class Posting {
  constructor(public readonly docId: string, public termFrequency: number) {}
}

export class SearchResult {
  constructor(public readonly docId: string, public readonly score: number) {}
}

export interface RankingStrategy {
  rank(terms: string[], index: Map<string, Posting[]>, totalDocs: number): SearchResult[];
}

export class TFIDFRankingStrategy implements RankingStrategy {
  public rank(terms: string[], index: Map<string, Posting[]>, totalDocs: number): SearchResult[] {
    const scores = new Map<string, number>();

    terms.forEach((term) => {
      const postings = index.get(term.toLowerCase()) || [];
      if (postings.length === 0) return;

      const idf = Math.log(1.0 + totalDocs / postings.length);
      postings.forEach((p) => {
        const tfIdf = p.termFrequency * idf;
        scores.set(p.docId, (scores.get(p.docId) || 0) + tfIdf);
      });
    });

    const results: SearchResult[] = [];
    scores.forEach((score, docId) => {
      results.push(new SearchResult(docId, score));
    });
    return results.sort((a, b) => b.score - a.score);
  }
}

export class SearchEngine {
  private autocompleteTrie = new Trie();
  private invertedIndex = new Map<string, Posting[]>();
  private registeredDocIds = new Set<string>();

  constructor(private rankingStrategy: RankingStrategy) {}

  public indexDocument(docId: string, content: string): void {
    this.registeredDocIds.add(docId);
    // Re-indexing replaces the old version: drop every posting this docId owned first
    this.invertedIndex.forEach((postings, word) => {
      const kept = postings.filter((p) => p.docId !== docId);
      if (kept.length === 0) this.invertedIndex.delete(word);
      else this.invertedIndex.set(word, kept);
    });
    const words = content.toLowerCase().split(/\\W+/).filter(Boolean);

    const freqs = new Map<string, number>();
    words.forEach((w) => {
      freqs.set(w, (freqs.get(w) || 0) + 1);
      this.autocompleteTrie.insert(w);
    });

    freqs.forEach((freq, word) => {
      let postings = this.invertedIndex.get(word);
      if (!postings) {
        postings = [];
        this.invertedIndex.set(word, postings);
      }
      postings.push(new Posting(docId, freq));
    });
  }

  public autocomplete(prefix: string): string[] {
    return this.autocompleteTrie.getSuggestions(prefix);
  }

  public search(query: string): SearchResult[] {
    const terms = query.toLowerCase().split(/\\s+/).filter(Boolean);
    return this.rankingStrategy.rank(terms, this.invertedIndex, this.registeredDocIds.size);
  }
}

export function runDriver(): void {
  const engine = new SearchEngine(new TFIDFRankingStrategy());
  engine.indexDocument("DOC-1", "TypeScript typing systems are beautiful and safe");
  console.log("Autocomplete for 'typ':", engine.autocomplete("typ"));
  console.log("Search for 'TypeScript':", engine.search("TypeScript"));

  // Re-index DOC-1 with the same text: scores must not change
  engine.indexDocument("DOC-1", "TypeScript typing systems are beautiful and safe");
  console.log("After re-indexing DOC-1:", engine.search("TypeScript"));
}


// Run the demo (directly executable).
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import math
import re
from threading import Lock

class TrieNode:
    def __init__(self):
        self.children = {}
        self.suggestions = []
        self._lock = Lock()

    def add_suggestion(self, word: str):
        with self._lock:
            if word not in self.suggestions:
                self.suggestions.append(word)
                self.suggestions.sort(key=len)
                if len(self.suggestions) > 5:
                    self.suggestions.pop()

class Trie:
    def __init__(self):
        self.root = TrieNode()

    def insert(self, word: str):
        curr = self.root
        for char in word.lower():
            if char not in curr.children:
                curr.children[char] = TrieNode()
            curr = curr.children[char]
            curr.add_suggestion(word)

    def get_suggestions(self, prefix: str) -> list:
        curr = self.root
        for char in prefix.lower():
            curr = curr.children.get(char)
            if not curr:
                return []
        return curr.suggestions

class Posting:
    def __init__(self, doc_id: str, term_frequency: int):
        self.doc_id = doc_id
        self.term_frequency = term_frequency

class SearchResult:
    def __init__(self, doc_id: str, score: float):
        self.doc_id = doc_id
        self.score = score

class RankingStrategy:
    def rank(self, terms: list, index: dict, total_docs: int) -> list: pass

class TFIDFRankingStrategy(RankingStrategy):
    def rank(self, terms: list, index: dict, total_docs: int) -> list:
        scores = {}
        for term in terms:
            postings = index.get(term.lower(), [])
            if not postings:
                continue
            idf = math.log(1.0 + total_docs / len(postings))
            for p in postings:
                tf_idf = p.term_frequency * idf
                scores[p.doc_id] = scores.get(p.doc_id, 0.0) + tf_idf
        
        results = [SearchResult(doc_id, score) for doc_id, score in scores.items()]
        results.sort(key=lambda r: r.score, reverse=True)
        return results

class SimpleFrequencyRankingStrategy(RankingStrategy):
    def rank(self, terms: list, index: dict, total_docs: int) -> list:
        scores = {}
        for term in terms:
            postings = index.get(term.lower(), [])
            for p in postings:
                scores[p.doc_id] = scores.get(p.doc_id, 0) + p.term_frequency
        
        results = [SearchResult(doc_id, score) for doc_id, score in scores.items()]
        results.sort(key=lambda r: r.score, reverse=True)
        return results

class SearchEngine:
    def __init__(self, strategy: RankingStrategy):
        self.autocomplete_trie = Trie()
        self.inverted_index = {}
        self.registered_docs = set()
        self._lock = Lock()
        self.strategy = strategy

    def set_ranking_strategy(self, strategy: RankingStrategy):
        with self._lock:
            self.strategy = strategy

    def index_document(self, doc_id: str, content: str):
        with self._lock:
            self.registered_docs.add(doc_id)
        
        words = re.findall(r'\\w+', content.lower())
        freqs = {}
        for w in words:
            freqs[w] = freqs.get(w, 0) + 1
            self.autocomplete_trie.insert(w)

        with self._lock:
            # Re-indexing replaces the old version: drop every posting this doc_id owned first
            for word in list(self.inverted_index):
                kept = [p for p in self.inverted_index[word] if p.doc_id != doc_id]
                if kept:
                    self.inverted_index[word] = kept
                else:
                    del self.inverted_index[word]
            for word, freq in freqs.items():
                if word not in self.inverted_index:
                    self.inverted_index[word] = []
                self.inverted_index[word].append(Posting(doc_id, freq))

    def autocomplete(self, prefix: str) -> list:
        return self.autocomplete_trie.get_suggestions(prefix)

    def search(self, query: str) -> list:
        terms = re.findall(r'\\w+', query.lower())
        with self._lock:
            return self.strategy.rank(terms, self.inverted_index, len(self.registered_docs))
if __name__ == "__main__":
    print("=== Search Engine with Trie ===")
    engine = SearchEngine(TFIDFRankingStrategy())

    engine.index_document("DOC-1", "Concurrency in Java is highly complex and beautiful.")
    engine.index_document("DOC-2", "Java offers thread-safe collections and safe locks.")
    engine.index_document("DOC-3", "Trie autocomplete supports real-time fast suggestions.")

    # Autocomplete
    print(f"Autocomplete for 'con': {engine.autocomplete('con')}")
    print(f"Autocomplete for 'ja': {engine.autocomplete('ja')}")

    # Search with TF-IDF Strategy
    print("--- Search Results for 'Java' (TF-IDF) ---")
    for res in engine.search("Java"):
        print(f"Doc ID: {res.doc_id}, Score: {res.score:.4f}")

    # Change Strategy to simple frequency
    engine.set_ranking_strategy(SimpleFrequencyRankingStrategy())
    print("--- Search Results for 'Java' (Simple Frequency) ---")
    for res in engine.search("Java"):
        print(f"Doc ID: {res.doc_id}, Score: {res.score:.4f}")

    # Re-index DOC-1 with the same text: scores must not change
    engine.set_ranking_strategy(TFIDFRankingStrategy())
    engine.index_document("DOC-1", "Concurrency in Java is highly complex and beautiful.")
    print("--- After re-indexing DOC-1 (TF-IDF) ---")
    for res in engine.search("Java"):
        print(f"Doc ID: {res.doc_id}, Score: {res.score:.4f}")
`;

export const content: ProblemContent = {
  slug: "25-search-engine-trie",
  quickCard: {
    kind: "lld",
    entities: [
      "SearchEngine",
      "Trie",
      "TrieNode",
      "Posting",
      "RankingStrategy",
      "SearchResult",
    ],
    patterns: [
      { pattern: "Strategy", where: "`TFIDFRankingStrategy` and `SimpleFrequencyRankingStrategy` implement `RankingStrategy`, swapped with `setRankingStrategy()`." },
      { pattern: "Data structure encapsulation", where: "`Trie` owns character paths, the inverted index owns `Posting` lists, and the ranker owns scoring, so each can change alone." },
    ],
    keyIdea: "Cache a top-5 suggestion list at every `TrieNode` on insert, so autocomplete is an O(length of prefix) walk plus an O(1) read. A multi-term query is OR: each term's scores are summed per document, so any matching document is returned.",
    hazard: "Indexing documents while users autocomplete. `TrieNode.addSuggestion()` takes the node's write lock, `getSuggestions()` returns a copy under the read lock, and child links use `ConcurrentHashMap.computeIfAbsent`.",
    extensions: [
      "Rank suggestions by query frequency instead of word length, keeping the top 5 per node with a small min-heap.",
      "Add a `BM25RankingStrategy` as one more `RankingStrategy` without touching `SearchEngine`.",
      "Add strict AND queries by intersecting document-ordered posting lists with an O(N+M) merge, and NOT with a set difference.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Product wants suggestions ranked by how often users search, not by word length. What changes?",
        answer: "TrieNode.addSuggestion currently sorts by length and drops the last item when there are more than five. Replace that with a frequency map per node and keep the top five by count, using a small min heap. SearchEngine needs a new method that records a chosen query, which calls Trie.insert or a bump method. The cost is memory per node and that the cached top five can go stale, so refresh it only on update, not on read.",
        level: "senior",
      },
      {
        question: "Documents are re-indexed with the same docId. What does the engine do, and what is left over?",
        answer: "SearchEngine.indexDocument first removes every Posting owned by that docId from invertedIndex and drops lists that become empty, then adds the new postings, so scores and idf document frequency stay correct. The method is synchronized so the replacement is one step for other writers. What remains is that the Trie still holds words from the old text, so autocomplete may suggest a word no document contains any more. Fixing it needs reference counts per word.",
        level: "senior",
      },
      {
        question: "A user types a prefix while a document is being indexed. What can they see?",
        answer: "Trie.insert walks with computeIfAbsent on a ConcurrentHashMap, so child links never corrupt. TrieNode.addSuggestion holds the node write lock, and getSuggestions returns a copy under the read lock, so a list is never seen half sorted. What a reader can see is a partly indexed document, since the trie is updated word by word before invertedIndex, so a suggestion may appear before search can find that doc. That is acceptable eventual consistency.",
        level: "senior",
      },
      {
        question: "The suggestion cache keeps only the five shortest words. What is the hidden defect?",
        answer: "Once a word is evicted from a node list it never returns, even if it becomes popular, because addSuggestion only sees words at insert time and drops the longest one. Ties in length keep insertion order, so for a prefix with many short words the result depends on indexing order. For autocomplete by length that is acceptable, but a frequency ranking needs to keep counts for all words in a side structure, not only the top five.",
        level: "staff",
      },
      {
        question: "Add strict AND queries and phrase search. Which seam absorbs it?",
        answer: "SearchEngine.search currently splits on whitespace and hands every term to RankingStrategy, and the ranker treats it as OR. For AND, intersect the posting lists for all terms by docId before scoring, which needs postings sorted by docId and an O(N plus M) merge. Phrase search additionally needs positions stored in Posting, which means a Posting field change and a bigger index. The ranking strategies stay as they are.",
        level: "staff",
      },
      {
        question: "The corpus grows 100x and search is the hot path. What breaks?",
        answer: "The ranking strategy loops every posting of every query term, and sorts all matching documents, so a common word costs a full pass plus a sort. Keep only the top k with a bounded heap, and keep per term postings sorted by score so you can stop early. Beyond one process, the in memory ConcurrentHashMap for invertedIndex has to be sharded by term across nodes, and a query becomes a fan out and merge.",
        level: "staff",
      },
      {
        question: "How do you test TF-IDF ordering and autocomplete without flakiness?",
        answer: "Index three small documents with known words, then call TFIDFRankingStrategy.rank directly with a handmade index map and a total document count. Assert the order and compare scores using a tolerance, since the idf uses a natural log. For autocomplete, insert six words with distinct lengths for one prefix and assert only the five shortest remain in order. For concurrency, index from many threads and then assert the final suggestions are stable.",
        level: "senior",
      },
    ],
  },
  title: "Search Engine with Trie",
  order: 25,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & System Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Scope (In-Scope)</h3>
            <ul>
              <li><strong>Trie Prefix Autocomplete</strong>: Build efficient Trie prefix indexes returning top-5 matching keywords.</li>
              <li><strong>Inverted Posting Index</strong>: Map individual word terms to document IDs and occurrence frequencies.</li>
              <li><strong>Dynamic Ranking Strategies (Strategy Pattern)</strong>: Support switching algorithms (TF-IDF vs Simple term occurrence counts) dynamically.</li>
              <li><strong>Multi-Term OR Queries</strong>: Split a query on whitespace, rank every document that contains at least one term, and sum the per-term scores so documents matching more terms rise higher.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Intelligent NLP Synonym Parsing</strong>: Excludes lemmatization, semantic word embedding checks, or multilingual parsers.</li>
              <li><strong>No Real crawling System</strong>: Bypasses web page scrapers, HTML parsers, or outbound HTTP fetching pipelines.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Class Diagram & Entity Relationships",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>The engine holds two complementary indexes: a <code>Trie</code> of nodes that powers prefix autocomplete, and an inverted index of posting lists that powers keyword search. Ranking is delegated to a swappable strategy, so the same posting lists can be scored by TF-IDF or by raw frequency. Every field and method mirrors the code blueprint.</p>
          <AsciiDiagram diagram={`
Search Engine with Trie  ·  UML Class Diagram
========================================================================================================

                                  ┌──────────────────────────────────────────────┐
                                  │                 SearchEngine                 │
                                  ├──────────────────────────────────────────────┤
                                  │ - autocompleteTrie: Trie                     │
                                  │ - invertedIndex: Map<String, List<Posting>>  │
                                  │ - registeredDocIds: Set<String>              │
                                  │ - rankingStrategy: RankingStrategy           │
                                  ├──────────────────────────────────────────────┤
                                  │ + indexDocument(docId, content): void        │
                                  │ + autocomplete(prefix): List<String>         │
                                  │ + search(query): List<SearchResult>          │
                                  │ + setRankingStrategy(s): void                │
                                  └───────────────────────┬──────────────────────┘
                                                          │
                       ┌──────────────────────────────────┴──────────────────────────────────┐
                       │ autocomplete                                                        │ ranks-via
                       ▼                                                                     ▼
  ┌─────────────────────────────────────────┐                    ┌──────────────────────────────────────────────────────┐
  │                  Trie                   │                    │                     «interface»                      │
  ├─────────────────────────────────────────┤                    │                   RankingStrategy                    │
  │ - root: TrieNode                        │                    ├──────────────────────────────────────────────────────┤
  ├─────────────────────────────────────────┤                    │ + rank(terms, index, totalDocs): List<SearchResult>  │
  │ + insert(word): void                    │                    └──────────────────────────△───────────────────────────┘
  │ + getSuggestions(prefix): List<String>  │                                               ┊
  └────────────────────┬────────────────────┘                                    implements ┊
                       │ root / nests                                        ┌──────────────┴───────────────────────┐
                       ▼                                                     ┊                                      ┊
  ┌──────────────────────────────────────────────┐          ┌────────────────┴────────────────┐    ┌────────────────┴────────────────┐
  │                   TrieNode                   │          │      TFIDFRankingStrategy       │    │ SimpleFrequencyRankingStrategy  │
  ├──────────────────────────────────────────────┤          ├─────────────────────────────────┤    ├─────────────────────────────────┤
  │ - children: Map<Character, TrieNode>         │          │ + rank(..): List<SearchResult>  │    │ + rank(..): List<SearchResult>  │
  │ - suggestions: List<String>  «cached top-k»  │          └─────────────────────────────────┘    └─────────────────────────────────┘
  │ - rwLock: ReentrantReadWriteLock             │
  ├──────────────────────────────────────────────┤
  │ + addSuggestion(word): void                  │
  └──────────────────────────────────────────────┘
                       ⟲ children: char -> TrieNode (prefix path)

  ┌───────────────────────┐        ┌──────────────────┐
  │        Posting        │        │   SearchResult   │
  ├───────────────────────┤        ├──────────────────┤
  │ - docId: String       │        │ - docId: String  │
  │ - termFrequency: int  │        │ - score: double  │
  └───────────────────────┘        └──────────────────┘

  AHA: cache a top-k suggestion list at EACH TrieNode on insert. Autocomplete is then
  O(prefix) walk + O(1) read. Multi-term search is OR: per-term scores are summed per document.

  Legend:   ◆── owns    ──▶ ranks    △── implements interface    ⟲ self-nesting (trie)
`} />
          <ul>
            <li><strong>Two indexes, one engine</strong>: the <code>Trie</code> answers "what words start with this prefix" while the inverted index answers "which documents contain this word".</li>
            <li><strong>Self-referential trie</strong>: each <code>TrieNode</code> maps characters to child nodes, which is what turns a prefix into a path and makes autocomplete a single walk.</li>
            <li><strong>Swappable ranking</strong>: <code>RankingStrategy</code> isolates scoring, so TF-IDF and simple-frequency rankers coexist and can be switched at runtime.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "design-patterns",
      title: "Design Patterns & SOLID Principles",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ul>
            <li><strong>Strategy Design Pattern (Document Ranking)</strong>:
              Decoupling the document ranking mathematics from the search index stores guarantees high modularity, allowing new search strategies to be written with ease.
            </li>
            <li><strong>Data Structure Encapsulation (Trie/Inverted Index)</strong>:
              Decoupling term storage indexes from search executors conforms to SOLID principles, enabling engineers to swap posting lists formats with memory efficient structures.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>Trie</code> manages character mappings and prefix suggestions. The <code>invertedIndex</code> map in <code>SearchEngine</code> holds the <code>Posting</code> lists per term. Indexing a docId again first removes that document&rsquo;s old postings, so one document is never counted twice. <code>TFIDFRankingStrategy</code> and <code>SimpleFrequencyRankingStrategy</code> calculate the scores.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Trie Autocomplete, Inverted Index & TF-IDF",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Three classic information-retrieval algorithms combine here: prefix autocomplete over a trie, keyword lookup over an inverted index, and relevance scoring with TF-IDF.</p>
          <h3>Trie Autocomplete</h3>
          <p>Each inserted word walks the trie character by character, and at every node along the way it records the word as a candidate suggestion. The aha moment is caching a small top-k list at each node during insertion: autocomplete then becomes an O(length of prefix) walk to the prefix node followed by an O(1) read of its pre-computed suggestions, instead of a subtree traversal at query time.</p>
          <h3>Inverted Index and Multi-Term Queries</h3>
          <ol>
            <li>Indexing tokenises each document and, for every term, appends a posting of document id and term frequency to that term&rsquo;s list.</li>
            <li>A multi-term query is split on whitespace and one posting list is fetched per term. The ranker walks each list and adds that term&rsquo;s score into a per-document total, so a document that contains any query term appears in the results (an OR query) and a document that contains several terms accumulates a higher score. The cost is proportional to the combined length of the fetched posting lists. A strict AND query would need an extra step that keeps only documents present in every list, which is listed as an extension.</li>
          </ol>
          <h3>TF-IDF Scoring</h3>
          <p>Relevance multiplies term frequency by inverse document frequency. A term that appears often in a document scores higher, but a term that appears in nearly every document is down-weighted by the IDF logarithm. Summing TF-IDF across query terms gives each document a score, and sorting descending yields the ranking. Because this maths lives behind the strategy interface, a simpler frequency-count ranker is a drop-in alternative.</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Inverted Index Lookup Sequence</h3>
          <ol>
            <li>The caller runs a multi-term query: <code>search("database performance")</code>.</li>
            <li>The engine lowercases the query and splits it on whitespace into terms. There are no boolean operator tokens, so a word such as "and" would be looked up as an ordinary term.</li>
            <li>The active <code>RankingStrategy</code> looks up the posting list for each term in <code>invertedIndex</code>. A term with no postings contributes nothing.
              <ol type="a">
                <li>For TF-IDF, each term gets <code>idf = ln(1 + totalDocs / documentFrequency)</code> and every posting adds <code>termFrequency * idf</code> to its document&rsquo;s running score.</li>
                <li>A document that appears in several terms&rsquo; lists accumulates the sum, and a document that appears in only one list is still included (OR semantics).</li>
              </ol>
            </li>
            <li>The strategy sorts the documents by score, highest relevancy first, and returns them as <code>SearchResult</code> objects.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "concurrency-strategy",
      title: "Concurrency & Thread Safety Strategy",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>
            When documents are added to the corpus concurrently while thousands of users execute autocomplete lookups:
          </p>
          <ul>
            <li><strong>Concurrent Collections</strong>: Utilize Java's <code>ConcurrentHashMap</code> for trie child links and list collections.</li>
            <li><strong>Per-Node Read-Write Locks</strong>: Each <code>TrieNode</code> guards its suggestion list with a <code>ReentrantReadWriteLock</code>, as described on the <Link prefetch={false} href="/machine-coding/design-patterns/readwritelock" className="content-internal-link">Read-Write Lock</Link> page. <code>getSuggestions()</code> takes the read lock and returns a copy, so an autocomplete caller never iterates a list that an indexing thread is changing, and <code>addSuggestion()</code> takes the write lock. This is ordinary pessimistic locking, scoped to one node so different branches do not contend.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Complete Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Robust reference designs demonstrating trie autocomplete, inverted indexing, and TF-IDF ranking in Java, TypeScript, and Python.</p>
          <CodeTabs
            java={javaCode}
            typescript={typescriptCode}
            python={pythonCode}
          />
        </div>
      ),
    },
    {
      type: "related-concepts",
      title: "Related Problems & Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>A search engine is a data-structure-heavy design built on tries and indexes, so it links to other lookup and autocomplete problems.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/10-in-memory-kv-store" className="content-internal-link">In-Memory Key-Value Store</Link> is another index-backed lookup structure with concurrent access.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/31-in-memory-cache-lru" className="content-internal-link">In-Memory Cache (LRU)</Link> shares the focus on fast, bounded lookups over large data.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> makes the document-ranking algorithm swappable.</li>
          </ul>
        </div>
      ),
    },
  ],
};
