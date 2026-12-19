"use client";

import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React, { useState, useMemo } from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Email Search Engine";
export const summary = "Design full-text email search supporting keyword queries, sender/date filters, thread grouping, attachment filtering, and ranked results.";
export const category = "Messaging";
export const difficulty = 4;
export const keyFocus = "Inverted Index, Threading, Builder Pattern";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.stream.Collectors;

class EmailDocument {
    private final String id;
    private final String subject;
    private final String body;
    private final String sender;
    private final String threadId;
    private final long timestamp;
    private final boolean hasAttachment;

    public EmailDocument(String id, String subject, String body, String sender, 
                         String threadId, long timestamp, boolean hasAttachment) {
        this.id = id;
        this.subject = subject;
        this.body = body;
        this.sender = sender;
        this.threadId = threadId;
        this.timestamp = timestamp;
        this.hasAttachment = hasAttachment;
    }

    public String getId() { return id; }
    public String getSubject() { return subject; }
    public String getBody() { return body; }
    public String getSender() { return sender; }
    public String getThreadId() { return threadId; }
    public long getTimestamp() { return timestamp; }
    public boolean isHasAttachment() { return hasAttachment; }
}

class Posting {
    private final String docId;
    private final int termFrequency;
    private final List<Integer> positions;
    private final boolean inSubject;

    public Posting(String docId, int termFrequency, List<Integer> positions, boolean inSubject) {
        this.docId = docId;
        this.termFrequency = termFrequency;
        this.positions = positions;
        this.inSubject = inSubject;
    }

    public String getDocId() { return docId; }
    public int getTermFrequency() { return termFrequency; }
    public List<Integer> getPositions() { return positions; }
    public boolean isInSubject() { return inSubject; }
}

class InvertedIndex {
    private final Map<String, List<Posting>> index = new ConcurrentHashMap<>();
    private final Set<String> stopwords = new HashSet<>(Arrays.asList("the", "a", "an", "and", "is", "to", "in", "of", "for", "with", "we", "i", "will"));

    public List<String> tokenize(String text) {
        if (text == null) return Collections.emptyList();
        return Arrays.stream(text.toLowerCase().replaceAll("[^a-zA-Z0-9\\\\s]", "").split("\\\\s+"))
            .filter(word -> !word.isEmpty() && !stopwords.contains(word))
            .collect(Collectors.toList());
    }

    public void addDocument(EmailDocument doc) {
        // Tokenize Subject
        List<String> subjectTokens = tokenize(doc.getSubject());
        for (int i = 0; i < subjectTokens.size(); i++) {
            recordToken(subjectTokens.get(i), doc.getId(), i, true);
        }

        // Tokenize Body, offset past the subject plus one gap so a phrase cannot match across fields
        int bodyOffset = subjectTokens.size() + 1;
        List<String> bodyTokens = tokenize(doc.getBody());
        for (int i = 0; i < bodyTokens.size(); i++) {
            recordToken(bodyTokens.get(i), doc.getId(), bodyOffset + i, false);
        }
    }

    private synchronized void recordToken(String token, String docId, int position, boolean inSubject) {
        List<Posting> postings = index.computeIfAbsent(token, k -> new ArrayList<>());
        
        Posting existing = postings.stream().filter(p -> p.getDocId().equals(docId)).findFirst().orElse(null);
        if (existing != null) {
            existing.getPositions().add(position);
            // Re-wrap frequency count
            postings.remove(existing);
            postings.add(new Posting(docId, existing.getTermFrequency() + 1, existing.getPositions(), existing.isInSubject() || inSubject));
        } else {
            List<Integer> pos = new ArrayList<>();
            pos.add(position);
            postings.add(new Posting(docId, 1, pos, inSubject));
        }
    }

    // Snapshot taken under the same lock as recordToken, so a caller never holds a live list
    public synchronized List<Posting> getPostings(String token) {
        List<Posting> live = index.get(token.toLowerCase());
        if (live == null) return Collections.emptyList();
        List<Posting> snapshot = new ArrayList<>(live.size());
        for (Posting p : live) {
            snapshot.add(new Posting(p.getDocId(), p.getTermFrequency(), new ArrayList<>(p.getPositions()), p.isInSubject()));
        }
        return Collections.unmodifiableList(snapshot);
    }

    public synchronized Map<String, List<Posting>> getRawIndex() {
        Map<String, List<Posting>> snapshot = new HashMap<>();
        for (String token : index.keySet()) {
            snapshot.put(token, getPostings(token));
        }
        return Collections.unmodifiableMap(snapshot);
    }
}

class SearchQuery {
    private final String keywordQuery;
    private final String senderFilter;
    private final Boolean attachmentFilter;
    private final boolean groupByThread;
    private final int limit;

    private SearchQuery(Builder b) {
        this.keywordQuery = b.keywordQuery;
        this.senderFilter = b.senderFilter;
        this.attachmentFilter = b.attachmentFilter;
        this.groupByThread = b.groupByThread;
        this.limit = b.limit;
    }

    public static Builder builder() { return new Builder(); }

    public String getKeywordQuery() { return keywordQuery; }
    public String getSenderFilter() { return senderFilter; }
    public Boolean getAttachmentFilter() { return attachmentFilter; }
    public boolean isGroupByThread() { return groupByThread; }
    public int getLimit() { return limit; }

    // ─── BUILDER PATTERN: FLUENT, VALIDATED IN build() ───────────────────────
    static class Builder {
        private String keywordQuery;
        private String senderFilter;
        private Boolean attachmentFilter;
        private boolean groupByThread;
        private int limit = Integer.MAX_VALUE;

        public Builder keyword(String keywordQuery) { this.keywordQuery = keywordQuery; return this; }
        public Builder from(String senderFilter) { this.senderFilter = senderFilter; return this; }
        public Builder hasAttachment(boolean attachmentFilter) { this.attachmentFilter = attachmentFilter; return this; }
        public Builder groupByThread(boolean groupByThread) { this.groupByThread = groupByThread; return this; }
        public Builder limit(int limit) { this.limit = limit; return this; }

        public SearchQuery build() {
            if (keywordQuery == null || keywordQuery.trim().isEmpty()) {
                throw new IllegalArgumentException("keyword is required");
            }
            if (limit < 1) {
                throw new IllegalArgumentException("limit must be at least 1");
            }
            return new SearchQuery(this);
        }
    }
}

class SearchResult {
    private final EmailDocument document;
    private final double score;
    private final String matchedFieldsDesc;

    public SearchResult(EmailDocument document, double score, String matchedFieldsDesc) {
        this.document = document;
        this.score = score;
        this.matchedFieldsDesc = matchedFieldsDesc;
    }

    public EmailDocument getDocument() { return document; }
    public double getScore() { return score; }
    public String getMatchedFieldsDesc() { return matchedFieldsDesc; }
}

class QueryPlanner {
    private final InvertedIndex index;
    private final Map<String, EmailDocument> docStore = new ConcurrentHashMap<>();

    public QueryPlanner(InvertedIndex index) {
        this.index = index;
    }

    public void registerDocument(EmailDocument doc) {
        docStore.put(doc.getId(), doc);
        index.addDocument(doc);
    }

    public List<SearchResult> search(SearchQuery query) {
        List<String> terms = index.tokenize(query.getKeywordQuery());
        if (terms.isEmpty()) return Collections.emptyList();

        Map<String, Double> docScores = new HashMap<>();
        Map<String, List<String>> matchedTerms = new HashMap<>();

        for (String term : terms) {
            List<Posting> postings = index.getPostings(term);
            for (Posting p : postings) {
                // Scoring Calculation: TF-IDF with subject boosting (3x weight multiplier)
                double tf = p.getTermFrequency();
                double idf = Math.log(1.0 + (double) docStore.size() / (1.0 + postings.size()));
                double fieldBoost = p.isInSubject() ? 3.0 : 1.0;
                
                double score = tf * idf * fieldBoost;
                docScores.merge(p.getDocId(), score, Double::sum);
                matchedTerms.computeIfAbsent(p.getDocId(), k -> new ArrayList<>()).add(term);
            }
        }

        // Apply metadata filters post-retrieval
        List<SearchResult> results = new ArrayList<>();
        for (Map.Entry<String, Double> entry : docScores.entrySet()) {
            EmailDocument doc = docStore.get(entry.getKey());
            if (doc == null) continue;

            if (query.getSenderFilter() != null && !doc.getSender().equalsIgnoreCase(query.getSenderFilter())) {
                continue;
            }
            if (query.getAttachmentFilter() != null && doc.isHasAttachment() != query.getAttachmentFilter()) {
                continue;
            }

            results.add(new SearchResult(doc, entry.getValue(), matchedTerms.get(doc.getId()).toString()));
        }

        // Sort descending by score
        results.sort((a, b) -> Double.compare(b.getScore(), a.getScore()));

        // Group by thread if requested
        if (query.isGroupByThread()) {
            Map<String, List<SearchResult>> threads = results.stream()
                .collect(Collectors.groupingBy(r -> r.getDocument().getThreadId()));
            
            // Pick highest scoring email in each thread as representative
            List<SearchResult> grouped = new ArrayList<>();
            for (List<SearchResult> threadResults : threads.values()) {
                threadResults.stream().max(Comparator.comparingDouble(SearchResult::getScore)).ifPresent(grouped::add);
            }
            grouped.sort((a, b) -> Double.compare(b.getScore(), a.getScore()));
            return capped(grouped, query.getLimit());
        }

        return capped(results, query.getLimit());
    }

    private List<SearchResult> capped(List<SearchResult> ranked, int limit) {
        return ranked.size() > limit ? new ArrayList<>(ranked.subList(0, limit)) : ranked;
    }
}

public class Main {
    public static void main(String[] args) {
        InvertedIndex index = new InvertedIndex();
        QueryPlanner planner = new QueryPlanner(index);

        EmailDocument email1 = new EmailDocument("E1", "Project roadmap planning meeting tomorrow", "Let us discuss key search rankings and atomic index updates.", "alice@company.com", "thread_1", 1716300000000L, false);
        EmailDocument email2 = new EmailDocument("E2", "Re: Project roadmap planning meeting tomorrow", "Sounds great! I will attach the index draft file for review.", "bob@company.com", "thread_1", 1716300900000L, true);
        EmailDocument email3 = new EmailDocument("E3", "Index server memory crash incident report", "The inverted index servers encountered an out of memory exception under heavy query traffic.", "devops@company.com", "thread_2", 1716302700000L, false);

        planner.registerDocument(email1);
        planner.registerDocument(email2);
        planner.registerDocument(email3);

        System.out.println("--- Search for 'index' ---");
        SearchQuery query1 = SearchQuery.builder().keyword("index").build();
        List<SearchResult> results1 = planner.search(query1);
        for (SearchResult res : results1) {
            System.out.println("[" + res.getDocument().getId() + "] Subject: " + res.getDocument().getSubject() + " | Score: " + res.getScore() + " | Matched: " + res.getMatchedFieldsDesc());
        }

        System.out.println("\\n--- Search with Group by Thread ---");
        SearchQuery query2 = SearchQuery.builder().keyword("index").groupByThread(true).build();
        List<SearchResult> results2 = planner.search(query2);
        for (SearchResult res : results2) {
            System.out.println("[" + res.getDocument().getId() + "] Thread: " + res.getDocument().getThreadId() + " | Subject: " + res.getDocument().getSubject() + " | Score: " + res.getScore());
        }

        System.out.println("\\n--- Filtered by sender and limited to 1 ---");
        SearchQuery query3 = SearchQuery.builder().keyword("index").from("bob@company.com").hasAttachment(true).limit(1).build();
        for (SearchResult res : planner.search(query3)) {
            System.out.println("[" + res.getDocument().getId() + "] Sender: " + res.getDocument().getSender() + " | Score: " + res.getScore());
        }

        System.out.println("\\n--- Invalid query is rejected by build() ---");
        try {
            SearchQuery.builder().keyword("   ").build();
        } catch (IllegalArgumentException e) {
            System.out.println("Rejected: " + e.getMessage());
        }

        System.out.println("\\n--- Body positions start after the subject ---");
        for (Posting p : index.getPostings("let")) {
            if (p.getDocId().equals("E1")) {
                System.out.println("Body token 'let' in E1 sits at position " + p.getPositions().get(0) + " (subject uses 0 to 4)");
            }
        }
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export interface EmailDocument {
  id: string;
  subject: string;
  body: string;
  sender: string;
  threadId: string;
  timestamp: number;
  hasAttachment: boolean;
}

export interface Posting {
  docId: string;
  termFrequency: number;
  positions: number[];
  inSubject: boolean;
}

export class InvertedIndex {
  private index = new Map<string, Posting[]>();
  private stopwords = new Set(["the", "a", "an", "and", "is", "to", "in", "of", "for", "with"]);

  public tokenize(text: string): string[] {
    return text.toLowerCase()
      .replace(/[^a-zA-Z0-9\\s]/g, "")
      .split(/\\s+/)
      .filter(w => w && !this.stopwords.has(w));
  }

  public addDocument(doc: EmailDocument): void {
    const sTokens = this.tokenize(doc.subject);
    sTokens.forEach((tok, pos) => this.recordToken(tok, doc.id, pos, true));

    // Offset body positions past the subject plus one gap so a phrase cannot match across fields
    const bodyOffset = sTokens.length + 1;
    const bTokens = this.tokenize(doc.body);
    bTokens.forEach((tok, pos) => this.recordToken(tok, doc.id, bodyOffset + pos, false));
  }

  private recordToken(token: string, docId: string, position: number, inSubject: boolean): void {
    if (!this.index.has(token)) {
      this.index.set(token, []);
    }
    const postings = this.index.get(token)!;
    const existing = postings.find(p => p.docId === docId);

    if (existing) {
      existing.positions.push(position);
      existing.termFrequency++;
      existing.inSubject = existing.inSubject || inSubject;
    } else {
      postings.push({ docId, termFrequency: 1, positions: [position], inSubject });
    }
  }

  // Return a snapshot so a caller can neither change the index nor see later writes
  public getPostings(token: string): Posting[] {
    const live = this.index.get(token.toLowerCase()) ?? [];
    return live.map(p => ({ ...p, positions: [...p.positions] }));
  }
}

export class SearchQuery {
  private constructor(
    public readonly keywordQuery: string,
    public readonly senderFilter: string | null,
    public readonly attachmentFilter: boolean | null,
    public readonly groupByThread: boolean,
    public readonly limit: number
  ) {}

  public static builder(): SearchQueryBuilder {
    return new SearchQueryBuilder();
  }

  // Only the builder may create a query, and only after its checks pass.
  public static create(b: SearchQueryBuilder): SearchQuery {
    return new SearchQuery(b.keywordQuery, b.senderFilter, b.attachmentFilter, b.groupByThread, b.limitValue);
  }
}

// ─── BUILDER PATTERN: FLUENT, VALIDATED IN build() ─────────────────────────────
export class SearchQueryBuilder {
  public keywordQuery = "";
  public senderFilter: string | null = null;
  public attachmentFilter: boolean | null = null;
  public groupByThread = false;
  public limitValue = Number.POSITIVE_INFINITY;

  public keyword(keywordQuery: string): this { this.keywordQuery = keywordQuery; return this; }
  public from(senderFilter: string): this { this.senderFilter = senderFilter; return this; }
  public hasAttachment(attachmentFilter: boolean): this { this.attachmentFilter = attachmentFilter; return this; }
  public setGroupByThread(groupByThread: boolean): this { this.groupByThread = groupByThread; return this; }
  public limit(limit: number): this { this.limitValue = limit; return this; }

  public build(): SearchQuery {
    if (this.keywordQuery.trim() === "") {
      throw new Error("keyword is required");
    }
    if (!(this.limitValue >= 1)) {
      throw new Error("limit must be at least 1");
    }
    return SearchQuery.create(this);
  }
}

export interface SearchResult {
  document: EmailDocument;
  score: number;
  matchedFieldsDesc: string;
}

export class QueryPlanner {
  private index: InvertedIndex;
  private docStore = new Map<string, EmailDocument>();

  constructor(index: InvertedIndex) {
    this.index = index;
  }

  public registerDocument(doc: EmailDocument): void {
    this.docStore.set(doc.id, doc);
    this.index.addDocument(doc);
  }

  public search(query: SearchQuery): SearchResult[] {
    const terms = this.index.tokenize(query.keywordQuery);
    if (terms.length === 0) return [];

    const docScores = new Map<string, number>();
    const matchedTerms = new Map<string, string[]>();

    for (const term of terms) {
      const postings = this.index.getPostings(term);
      for (const p of postings) {
        const tf = p.termFrequency;
        const idf = Math.log(1.0 + this.docStore.size / (1.0 + postings.length));
        const fieldBoost = p.inSubject ? 3.0 : 1.0;
        
        const score = tf * idf * fieldBoost;
        docScores.set(p.docId, (docScores.get(p.docId) ?? 0) + score);
        if (!matchedTerms.has(p.docId)) {
          matchedTerms.set(p.docId, []);
        }
        matchedTerms.get(p.docId)!.push(term);
      }
    }

    let results: SearchResult[] = [];
    for (const [docId, score] of docScores.entries()) {
      const doc = this.docStore.get(docId);
      if (!doc) continue;

      if (query.senderFilter && doc.sender.toLowerCase() !== query.senderFilter.toLowerCase()) {
        continue;
      }
      if (query.attachmentFilter !== undefined && query.attachmentFilter !== null && doc.hasAttachment !== query.attachmentFilter) {
        continue;
      }

      results.push({
        document: doc,
        score,
        matchedFieldsDesc: "[" + matchedTerms.get(docId)!.join(", ") + "]"
      });
    }

    results.sort((a, b) => b.score - a.score);

    if (query.groupByThread) {
      const threads = new Map<string, SearchResult[]>();
      for (const res of results) {
        const tId = res.document.threadId;
        if (!threads.has(tId)) {
          threads.set(tId, []);
        }
        threads.get(tId)!.push(res);
      }

      const grouped: SearchResult[] = [];
      for (const threadResults of threads.values()) {
        const best = threadResults.reduce((max, r) => r.score > max.score ? r : max, threadResults[0]);
        grouped.push(best);
      }
      grouped.sort((a, b) => b.score - a.score);
      return grouped.slice(0, query.limit);
    }

    return results.slice(0, query.limit);
  }
}

export function runDemo(): void {
  const index = new InvertedIndex();
  const planner = new QueryPlanner(index);

  const email1: EmailDocument = {
    id: "E1",
    subject: "Project roadmap planning meeting tomorrow",
    body: "Let us discuss key search rankings and atomic index updates.",
    sender: "alice@company.com",
    threadId: "thread_1",
    timestamp: 1716300000000,
    hasAttachment: false
  };

  const email2: EmailDocument = {
    id: "E2",
    subject: "Re: Project roadmap planning meeting tomorrow",
    body: "Sounds great! I will attach the index draft file for review.",
    sender: "bob@company.com",
    threadId: "thread_1",
    timestamp: 1716300900000,
    hasAttachment: true
  };

  const email3: EmailDocument = {
    id: "E3",
    subject: "Index server memory crash incident report",
    body: "The inverted index servers encountered an out of memory exception under heavy query traffic.",
    sender: "devops@company.com",
    threadId: "thread_2",
    timestamp: 1716302700000,
    hasAttachment: false
  };

  planner.registerDocument(email1);
  planner.registerDocument(email2);
  planner.registerDocument(email3);

  console.log("--- Search for 'index' ---");
  const results1 = planner.search(SearchQuery.builder().keyword("index").build());
  results1.forEach(res => {
    console.log("[" + res.document.id + "] Subject: " + res.document.subject + " | Score: " + res.score.toFixed(3) + " | Matched: " + res.matchedFieldsDesc);
  });

  console.log("\\n--- Search with Group by Thread ---");
  const results2 = planner.search(SearchQuery.builder().keyword("index").setGroupByThread(true).build());
  results2.forEach(res => {
    console.log("[" + res.document.id + "] Thread: " + res.document.threadId + " | Subject: " + res.document.subject + " | Score: " + res.score.toFixed(3));
  });

  console.log("\\n--- Filtered by sender and limited to 1 ---");
  const query3 = SearchQuery.builder().keyword("index").from("bob@company.com").hasAttachment(true).limit(1).build();
  planner.search(query3).forEach(res => {
    console.log("[" + res.document.id + "] Sender: " + res.document.sender + " | Score: " + res.score.toFixed(3));
  });

  console.log("\\n--- Invalid query is rejected by build() ---");
  try {
    SearchQuery.builder().keyword("   ").build();
  } catch (e) {
    console.log("Rejected: " + (e as Error).message);
  }

  console.log("\\n--- Body positions start after the subject ---");
  for (const p of index.getPostings("let")) {
    if (p.docId === "E1") {
      console.log("Body token 'let' in E1 sits at position " + p.positions[0] + " (subject uses 0 to 4)");
    }
  }
}


// Run the demo (directly executable).
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import math
import re
from typing import List, Dict, Set, Tuple, Optional

class EmailDocument:
    def __init__(self, doc_id: str, subject: str, body: str, sender: str, thread_id: str, timestamp: int, has_attachment: bool):
        self.id = doc_id
        self.subject = subject
        self.body = body
        self.sender = sender
        self.thread_id = thread_id
        self.timestamp = timestamp
        self.has_attachment = has_attachment

class Posting:
    def __init__(self, doc_id: str, tf: int, positions: List[int], in_subject: bool):
        self.doc_id = doc_id
        self.term_frequency = tf
        self.positions = positions
        self.in_subject = in_subject

class InvertedIndex:
    def __init__(self):
        self.index: Dict[str, List[Posting]] = {}
        self.stopwords = {"the", "a", "an", "and", "is", "to", "in", "of", "for", "with"}

    def tokenize(self, text: str) -> List[str]:
        cleaned = re.sub(r'[^a-zA-Z0-9\\s]', '', text.lower())
        return [w for w in cleaned.split() if w and w not in self.stopwords]

    def add_document(self, doc: EmailDocument):
        subject_tokens = self.tokenize(doc.subject)
        for pos, tok in enumerate(subject_tokens):
            self._record_token(tok, doc.id, pos, True)

        # Offset body positions past the subject plus one gap so a phrase cannot match across fields
        body_offset = len(subject_tokens) + 1
        body_tokens = self.tokenize(doc.body)
        for pos, tok in enumerate(body_tokens):
            self._record_token(tok, doc.id, body_offset + pos, False)

    def _record_token(self, token: str, doc_id: str, position: int, in_subject: bool):
        if token not in self.index:
            self.index[token] = []
        postings = self.index[token]
        existing = next((p for p in postings if p.doc_id == doc_id), None)

        if existing:
            existing.positions.append(position)
            existing.term_frequency += 1
            existing.in_subject = existing.in_subject or in_subject
        else:
            postings.append(Posting(doc_id, 1, [position], in_subject))

    def get_postings(self, token: str) -> List[Posting]:
        # Return a snapshot so a caller can neither change the index nor see later writes
        live = self.index.get(token.lower(), [])
        return [Posting(p.doc_id, p.term_frequency, list(p.positions), p.in_subject) for p in live]

class SearchQuery:
    def __init__(self, keyword_query: str, sender_filter: Optional[str], attachment_filter: Optional[bool], group_by_thread: bool, limit: Optional[int]):
        # Created only by SearchQueryBuilder.build(), which validates first.
        self.keyword_query = keyword_query
        self.sender_filter = sender_filter
        self.attachment_filter = attachment_filter
        self.group_by_thread = group_by_thread
        self.limit = limit

    @staticmethod
    def builder() -> "SearchQueryBuilder":
        return SearchQueryBuilder()

# ─── BUILDER PATTERN: FLUENT, VALIDATED IN build() ────────────────────────────
class SearchQueryBuilder:
    def __init__(self):
        self._keyword_query = ""
        self._sender_filter: Optional[str] = None
        self._attachment_filter: Optional[bool] = None
        self._group_by_thread = False
        self._limit: Optional[int] = None

    def keyword(self, keyword_query: str) -> "SearchQueryBuilder":
        self._keyword_query = keyword_query
        return self

    def from_sender(self, sender_filter: str) -> "SearchQueryBuilder":
        self._sender_filter = sender_filter
        return self

    def has_attachment(self, attachment_filter: bool) -> "SearchQueryBuilder":
        self._attachment_filter = attachment_filter
        return self

    def group_by_thread(self, group_by_thread: bool) -> "SearchQueryBuilder":
        self._group_by_thread = group_by_thread
        return self

    def limit(self, limit: int) -> "SearchQueryBuilder":
        self._limit = limit
        return self

    def build(self) -> SearchQuery:
        if not self._keyword_query.strip():
            raise ValueError("keyword is required")
        if self._limit is not None and self._limit < 1:
            raise ValueError("limit must be at least 1")
        return SearchQuery(self._keyword_query, self._sender_filter, self._attachment_filter, self._group_by_thread, self._limit)

class SearchResult:
    def __init__(self, document: EmailDocument, score: float, matched_fields_desc: str):
        self.document = document
        self.score = score
        self.matched_fields_desc = matched_fields_desc

class QueryPlanner:
    def __init__(self, index: InvertedIndex):
        self.index = index
        self.doc_store: Dict[str, EmailDocument] = {}

    def register_document(self, doc: EmailDocument):
        self.doc_store[doc.id] = doc
        self.index.add_document(doc)

    def search(self, query: SearchQuery) -> List[SearchResult]:
        terms = self.index.tokenize(query.keyword_query)
        if not terms:
            return []

        doc_scores: Dict[str, float] = {}
        matched_terms: Dict[str, List[str]] = {}

        for term in terms:
            postings = self.index.get_postings(term)
            for p in postings:
                tf = p.term_frequency
                idf = math.log(1.0 + len(self.doc_store) / (1.0 + len(postings)))
                field_boost = 3.0 if p.in_subject else 1.0
                
                score = tf * idf * field_boost
                doc_scores[p.doc_id] = doc_scores.get(p.doc_id, 0.0) + score
                if p.doc_id not in matched_terms:
                    matched_terms[p.doc_id] = []
                matched_terms[p.doc_id].append(term)

        results: List[SearchResult] = []
        for doc_id, score in doc_scores.items():
            doc = self.doc_store.get(doc_id)
            if not doc:
                continue

            if query.sender_filter and doc.sender.lower() != query.sender_filter.lower():
                continue
            if query.attachment_filter is not None and doc.has_attachment != query.attachment_filter:
                continue

            results.append(SearchResult(
                document=doc,
                score=score,
                matched_fields_desc="[" + ", ".join(matched_terms[doc_id]) + "]"
            ))

        results.sort(key=lambda x: x.score, reverse=True)

        if query.group_by_thread:
            threads: Dict[str, List[SearchResult]] = {}
            for res in results:
                t_id = res.document.thread_id
                if t_id not in threads:
                    threads[t_id] = []
                threads[t_id].append(res)

            grouped: List[SearchResult] = []
            for thread_results in threads.values():
                best = max(thread_results, key=lambda x: x.score)
                grouped.append(best)
            grouped.sort(key=lambda x: x.score, reverse=True)
            return grouped[:query.limit]

        return results[:query.limit]

if __name__ == '__main__':
    index = InvertedIndex()
    planner = QueryPlanner(index)

    email1 = EmailDocument("E1", "Project roadmap planning meeting tomorrow", "Let us discuss key search rankings and atomic index updates.", "alice@company.com", "thread_1", 1716300000000, False)
    email2 = EmailDocument("E2", "Re: Project roadmap planning meeting tomorrow", "Sounds great! I will attach the index draft file for review.", "bob@company.com", "thread_1", 1716300900000, True)
    email3 = EmailDocument("E3", "Index server memory crash incident report", "The inverted index servers encountered an out of memory exception under heavy query traffic.", "devops@company.com", "thread_2", 1716302700000, False)

    planner.register_document(email1)
    planner.register_document(email2)
    planner.register_document(email3)

    print("--- Search for 'index' ---")
    results1 = planner.search(SearchQuery.builder().keyword("index").build())
    for res in results1:
        print("[" + res.document.id + "] Subject: " + res.document.subject + " | Score: " + str(round(res.score, 3)) + " | Matched: " + res.matched_fields_desc)

    print("\\n--- Search with Group by Thread ---")
    results2 = planner.search(SearchQuery.builder().keyword("index").group_by_thread(True).build())
    for res in results2:
        print("[" + res.document.id + "] Thread: " + res.document.thread_id + " | Subject: " + res.document.subject + " | Score: " + str(round(res.score, 3)))

    print("\\n--- Filtered by sender and limited to 1 ---")
    query3 = SearchQuery.builder().keyword("index").from_sender("bob@company.com").has_attachment(True).limit(1).build()
    for res in planner.search(query3):
        print("[" + res.document.id + "] Sender: " + res.document.sender + " | Score: " + str(round(res.score, 3)))

    print("\\n--- Invalid query is rejected by build() ---")
    try:
        SearchQuery.builder().keyword("   ").build()
    except ValueError as e:
        print("Rejected: " + str(e))

    print("\\n--- Body positions start after the subject ---")
    for p in index.get_postings("let"):
        if p.doc_id == "E1":
            print("Body token 'let' in E1 sits at position " + str(p.positions[0]) + " (subject uses 0 to 4)")
`;

export const content: ProblemContent = {
  slug: "94-email-search",
  quickCard: {
    kind: "lld",
    entities: [
      "QueryPlanner",
      "InvertedIndex",
      "Posting",
      "EmailDocument",
      "SearchQuery",
      "SearchResult",
    ],
    patterns: [
      { pattern: "Inverted index", where: "`InvertedIndex` maps each term to `Posting` entries with term frequency, positions and a subject flag." },
      { pattern: "Builder", where: "`SearchQuery.builder()` chains the filters and `limit`, and `build()` rejects a blank keyword or a limit below 1." },
      { pattern: "Staged pipeline", where: "`QueryPlanner.search()` runs tokenize, score, filter, sort and thread fold as ordered stages." },
      { pattern: "Single responsibility", where: "`InvertedIndex` stores postings, `QueryPlanner` scores and filters, and the query and result types only carry data." },
          ],
    keyIdea: "Invert the scan. Ask each term which emails contain it, not each email whether it matches. Score is TF times IDF with a 3x subject boost. Sender and attachment filters run after scoring, thread folding keeps the top email per `threadId`, and `limit` caps the final list.",
    hazard: "Two emails ingested at once could interleave the find, remove and re-add of a `Posting`. In Java `recordToken()` and `getPostings()` are `synchronized`, so each write lands whole and a search reads a snapshot copy, never a live list.",
    extensions: [
      "Support quoted phrase queries by checking that stored `Posting.positions` are adjacent across terms.",
      "Shard the index per mailbox so a search never touches other users' postings.",
      "Add prefix or fuzzy matching with a sorted term dictionary kept beside the posting map.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Add an after and before date filter. What do you change?",
        answer: "EmailDocument already stores a timestamp, so no data change is needed. I would add after and before methods to SearchQuery.Builder, store them as nullable fields on SearchQuery, and check in build() that the two bounds are not reversed. The check itself goes in the filter stage of QueryPlanner.search, beside the sender and attachment checks, so the inverted index stays text only. The cost is that a very selective date range still scores every matching posting first, which is fine here but wasteful on a large mailbox.",
        level: "senior",
      },
      {
        question: "How would you add quoted phrase queries using the stored positions?",
        answer: "For each pair of adjacent query terms, intersect their postings by docId and keep a document only when some position of the second term equals a position of the first plus one. That check lives in QueryPlanner.search before scoring. InvertedIndex.addDocument starts body positions at the subject token count plus one, so a phrase cannot match across the two fields. What remains is that stopwords are dropped before numbering, so a phrase like report of the incident would match the adjacent terms report incident.",
        level: "senior",
      },
      {
        question: "Ingest and search run at the same time. What does the Java code guarantee and what does it miss?",
        answer: "recordToken and getPostings share one monitor on InvertedIndex, so each token update lands whole and search reads a deep copy, never a live list. Two gaps remain. The lock is per token, so a search can see an email with only its subject indexed. Each getPostings call also copies every posting while writers wait, so a common word hurts both sides. A cheaper design has the writer copy a term's list and swap it in with compute, and builds a whole email privately before one merge.",
        level: "staff",
      },
      {
        question: "A retry delivers the same email twice. What happens and how do you stop it?",
        answer: "registerDocument calls docStore.put and then index.addDocument with no id check, so the second delivery doubles every termFrequency and repeats positions, which inflates the score. I would use docStore.putIfAbsent and return early when it finds an existing email. The store write already happens first, so a posting never points at a missing email, and a losing thread skips indexing. The remaining hole is a crash between the store write and the indexing, which needs the durable queue and a replay, and a real update needs a removal path that the index lacks today.",
        level: "senior",
      },
      {
        question: "How do you make search results deterministic in a test?",
        answer: "Scores depend on docStore.size, so register a fixed set of emails and compute the expected tf times idf times boost by hand. A real ordering hazard exists. QueryPlanner.search collects scores in a HashMap and sorts only by score, so equal scores come out in an unspecified order, and thread folding groups through a map as well. I would add a tie break on timestamp then id inside the comparator, then assert the exact list. Builder tests are simple, since build() must throw for a blank keyword and for a limit of zero.",
        level: "senior",
      },
      {
        question: "Product wants recency to affect ranking. Where does it go?",
        answer: "The formula is written inline in QueryPlanner.search, so I would first extract a scorer interface that takes the Posting, the EmailDocument and the document count. The current TF IDF with the 3x subject boost becomes one implementation, and a recency version wraps it and multiplies by a decay on EmailDocument.timestamp. The cost is a reorder, because scoring today runs before the docStore lookup and a recency scorer needs the document. Folding by thread stays correct since it picks the top score after scoring.",
        level: "senior",
      },
      {
        question: "Mail volume grows tenfold and many users share one process. What breaks first?",
        answer: "One global InvertedIndex means one monitor for all writers and getPostings copies the whole posting list of a term across every user. I would shard the index per mailbox, so a search touches only one user's postings and each shard has a single writer with no cross user contention. The cost is that idf is now computed per shard, because docStore.size and posting counts shrink, so scores are comparable only inside one mailbox. A shared inbox that spans several shards needs a fan out search and a merge of the ranked lists.",
        level: "staff",
      },
      {
        question: "Switch scoring to BM25 with length normalization. What does the model need?",
        answer: "BM25 needs each document's token count and the average length, and the blueprint stores neither. A Posting also merges subject and body hits into one termFrequency, and the 3x boost multiplies the entire count even if only one occurrence was in the subject. I would split Posting into subject and body frequencies, record the length per document in a map beside docStore, and keep a running total for the average. The cost is a wider Posting copy in getPostings, and averages that drift while writes are in flight.",
        level: "staff",
      },
    ],
  },
  title: "Email Search Engine",
  order: 94,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>In-Scope Features</h3>
            <ul>
              <li><strong>Dynamic Inverted Index Storage</strong>: Tokenizes and registers messages under mapping dictionaries instantly on ingestion.</li>
              <li><strong>TF-IDF &amp; Field Boost Scoring</strong>: Computes keyword matches and boosts terms found inside <code>Subject</code> lines by 3x.</li>
              <li><strong>Thread Grouping Resolvers</strong>: Collapses matching emails into unified visual conversation threads.</li>
              <li><strong>Positional Adjacency (Phrase Search)</strong>: Stores the word index locations of each term in its posting, which is the data a double-quoted phrase lookup needs. The blueprint keeps the positions but does not run phrase queries yet.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Architecture & Dataflow",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>A query planner owns the inverted index and a document store: it registers emails into the index as posting lists, then scores, filters, and optionally thread-folds matches into ranked results. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Email Search Engine  ·  UML Class Diagram
========================================================================================================================

                           ┌───────────────────────────────────────────────┐
                           │                 QueryPlanner                  │
                           ├───────────────────────────────────────────────┤
                           │ - index: InvertedIndex                        │
                           │ - docStore: Map<String, EmailDocument>        │
                           ├───────────────────────────────────────────────┤
                           │ + registerDocument(doc)                       │
                           │ + search(query)  «AHA tf-idf + boost + fold»  │
                           └───────────────────────┬───────────────────────┘
                                                   │
                       ┌───────────────────────────┴────────────────────────────┐
                       │ queries index                                          │ stores docs
                       ▼                                                        ▼
  ┌─────────────────────────────────────────┐            ┌────────────────────────────────────────────┐
  │              InvertedIndex              │            │               EmailDocument                │
  ├─────────────────────────────────────────┤            ├────────────────────────────────────────────┤
  │ - index: Map<String, List<Posting>>     │            │ - id, subject, body: String                │
  │ - stopwords: Set<String>                │            │ - sender, threadId: String                 │
  ├─────────────────────────────────────────┤            │ - timestamp: long  hasAttachment: boolean  │
  │ + tokenize(text)  «strip + stopwords»   │            └────────────────────────────────────────────┘
  │ + addDocument(doc)  getPostings(token)  │
  └─────────────────────────────────────────┘
                                                   postings score docs; query in, ranked results out
                      ┌────────────────────────────┴────────────────┬──────────────────────────────────────────┐
                      │                                             │                                          │
                      ▼                                             ▼                                          ▼
  ┌──────────────────────────────────────┐      ┌───────────────────────────────────────┐      ┌──────────────────────────────┐
  │               Posting                │      │              SearchQuery              │      │         SearchResult         │
  ├──────────────────────────────────────┤      ├───────────────────────────────────────┤      ├──────────────────────────────┤
  │ - docId: String  termFrequency: int  │      │ - keywordQuery, senderFilter: String  │      │ - document: EmailDocument    │
  │ - positions: List<Integer>           │      │ - attachmentFilter: Boolean           │      │ - score: double              │
  │ - inSubject: boolean  «3x boost»     │      │ - groupByThread: boolean  limit: int  │      │ - matchedFieldsDesc: String  │
  └──────────────────────────────────────┘      ├───────────────────────────────────────┤      └──────────────────────────────┘
                                                │ + builder(): Builder  «only entry»    │
                                                └───────────────────┬───────────────────┘
                                                                    │ built by (validates in build())
                                                                    ▼
                                                ┌───────────────────────────────────────┐
                                                │         SearchQuery.Builder           │
                                                ├───────────────────────────────────────┤
                                                │ + keyword(k)  from(sender)            │
                                                │ + hasAttachment(b)  groupByThread(b)  │
                                                │ + limit(n)  «each returns this»       │
                                                │ + build(): SearchQuery  «validates»   │
                                                └───────────────────────────────────────┘

  AHA: INVERT the scan. Don't ask each email 'do you match?'; ask each TERM 'which docs contain you?' -> O(1) map jump.
  Score = TF × IDF × fieldBoost. TF rewards repetition, IDF kills common words, subject hits get a 3x multiplier.
  Filters (sender/attachment) apply AFTER scoring; thread folding keeps only the TOP email per threadId so one thread can't flood.

  Legend:   ──▶ association    TF = term freq    IDF = inverse doc freq    posting = token -> doc entry
`} />
          <ul>
            <li><strong>InvertedIndex and Posting</strong>: Map each token to a posting list carrying term frequency, positions, and a subject flag for boosting.</li>
            <li><strong>QueryPlanner</strong>: Tokenize the query, aggregate TF-IDF scores across postings, apply metadata filters, and sort.</li>
            <li><strong>SearchQuery and its Builder</strong>: <code>SearchQuery.builder()</code> chains the keyword, sender, attachment, thread grouping and limit settings, and <code>build()</code> validates them before an immutable query exists.</li>
            <li><strong>SearchResult and EmailDocument</strong>: Carry the scored, optionally thread-collapsed documents out and the stored email data.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Inverted Index, TF-IDF With Field Boost & Thread Folding",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Searching a mailbox by scanning every message is hopeless at scale. The design inverts the problem: instead of asking each email whether it matches, it asks each term which emails contain it, then ranks and groups the hits.</p>
          <h3>The Inverted Index</h3>
          <p>At ingestion every email is tokenized, lowercased, and stripped of stopwords, and each surviving term records a posting that names the document, its term frequency, its positions, and whether it appeared in the subject. The aha moment is that this flips lookup from linear scan to a direct map read: a query term jumps straight to the small set of documents that contain it. Positions are retained so quoted phrase queries can later check adjacency.</p>
          <h3>TF-IDF With Subject Boost</h3>
          <p>Relevance combines two intuitions. Term frequency rewards documents that use a term often, while inverse document frequency downweights common terms that appear almost everywhere. Their product means a rare term that appears several times in one email dominates the ranking. A field boost multiplies the score when the term appears in the subject, since a subject hit is a far stronger signal of relevance than a body hit.</p>
          <h3>Filter Then Fold</h3>
          <p>Metadata filters such as sender or attachment are applied after scoring, so the index stays purely about text while filters narrow the candidate set. When thread grouping is on, results are bucketed by thread id and only the highest-scoring email represents each conversation, which prevents one noisy thread from flooding the page. A final descending sort by score produces the ranked list.</p>
          <ol>
            <li>Tokenize and index each email into per-term posting lists.</li>
            <li>For each query term, accumulate TF-IDF scores with a subject boost.</li>
            <li>Apply sender and attachment filters after scoring.</li>
            <li>Optionally fold by thread, keeping the top email, then sort by score and apply the limit.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "design-patterns",
      title: "Design Patterns",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ul>
            <li><strong>Inverted Index</strong>: <code>InvertedIndex</code> maps each term to its <code>Posting</code> entries, so a query term jumps straight to the emails that contain it.</li>
            <li><strong>Staged Pipeline</strong>: <code>QueryPlanner.search()</code> runs tokenize, score, filter, sort and thread fold as ordered stages over one result list.</li>
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/builder" className="content-internal-link">Builder Pattern</Link> (Search Query)</strong>: <code>SearchQuery</code> has a private constructor and is created only through <code>SearchQuery.builder()</code>, a fluent <code>SearchQuery.Builder</code> in Java, a <code>SearchQueryBuilder</code> class in TypeScript and Python. Its <code>keyword</code>, <code>from</code>, <code>hasAttachment</code>, <code>groupByThread</code> and <code>limit</code> methods each return the builder, and <code>build()</code> rejects a blank keyword or a limit below 1 before any query object exists. The Python builder names the sender method <code>from_sender</code> because <code>from</code> is a reserved word, and the TypeScript one names the grouping method <code>setGroupByThread</code> because the field already uses that name.</li>
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility Principle (SRP)</Link> (Index, Plan, Carry)</strong>: <code>InvertedIndex</code> owns the postings, <code>QueryPlanner</code> owns scoring and filtering, and <code>SearchQuery</code>, <code>SearchResult</code> and <code>EmailDocument</code> only carry data.</li>
          </ul>
          <p>The blueprint does not implement the Strategy Pattern. Scoring is one TF-IDF formula with a 3x subject boost written inside <code>QueryPlanner.search()</code>, so offering positional or recency scoring would mean extracting a scorer interface first. The query side is where the Builder earns its place, since five optional settings with a validity rule are easier to read and check in a chained builder than in a long positional constructor.</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Full-Text Query Evaluation</h3>
          <ol>
            <li><strong>Tokenization and Stopwords Removal</strong>: Strip punctuation from search strings. Map to normalized tokens.</li>
            <li><strong>Postings Fetching</strong>: LoadPosting lists for every distinct query word from the central <code>InvertedIndex</code>.</li>
            <li><strong>Score Aggregation</strong>: Apply <code>TF-IDF = TF(t, d) * log(1 + N / DF(t))</code>. Multiply by 3.0 if term matches inside the email subject field.</li>
            <li><strong>Filter Operations</strong>: Intersect results with active metadata constraints (sender email, has attachment).</li>
            <li><strong>Thread Fold and Limit</strong>: Optionally keep the top email per thread, sort by score, and cut the list to the query's <code>limit</code>.</li>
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
          <p>A mail index has one shape of concurrency that matters: many searches reading while new mail is being written. The blueprint serializes the writers in Java and trusts the event loop in TypeScript. Python has no guard, and Java leaves the readers unguarded. This section says what is protected, what is not, and how a real engine closes the gap.</p>
          <h3>Shared Mutable State</h3>
          <p>The shared state is the term map inside <code>InvertedIndex</code>, the posting list stored for each term, and the <code>positions</code> list inside each <code>Posting</code>. The document store in <code>QueryPlanner</code> is shared too. Writers reach it through <code>registerDocument</code>, <code>addDocument</code> and <code>recordToken</code>. Readers reach it through <code>search</code>, which calls <code>getPostings</code> and reads the store. In Java the email, query and result objects have only final fields, so they are safe to share. A <code>Posting</code> also has final fields, but it wraps a positions list that the update path changes in place, so it is not truly immutable.</p>
          <h3>The Races</h3>
          <ul>
            <li><strong>Torn posting list</strong>: two emails that both contain <code>index</code> are ingested together. Each finds, removes and adds entries on the same list, so one addition is lost or the list is corrupted. This is the race the Java lock exists to stop.</li>
            <li><strong>Lost posting at term creation</strong>: two emails introduce the term <code>roadmap</code> at once. Both see no entry, and the second assignment replaces the list the first just filled, so the first email never appears for that term. A check then create sequence is the cause.</li>
            <li><strong>Reader against writer</strong>: a search loops over a posting list while an ingest removes and re-adds an entry in it. If the search holds the live list it can throw, skip an entry, or briefly miss the email whose posting sits between the remove and the add. The Java blueprint closes this race for a single term by searching a snapshot.</li>
            <li><strong>Half indexed email</strong>: the subject tokens of a new email are in the index but the body tokens are not yet. A search in that window ranks the email on partial data.</li>
            <li><strong>Duplicate delivery</strong>: the same email is ingested twice after a retry. Its term frequency doubles and its positions repeat, so it ranks higher than it should.</li>
          </ul>
          <h3>The Guard in Each Language</h3>
          <ul>
            <li><strong>Java</strong>: <code>recordToken</code> is <code>synchronized</code> on the <code>InvertedIndex</code>, and it is the only method that changes a posting list, so the find, the position update, the remove and the add happen as one step per token. The term map is a <code>ConcurrentHashMap</code> and the list is created with <code>computeIfAbsent</code>, which removes the lost posting at creation. <code>registerDocument</code> puts the email in the concurrent document store before it indexes it, so a posting can never point at a missing email. The cost is that every token of every email passes through one monitor, so writers run strictly one at a time. <code>getPostings</code> is <code>synchronized</code> on the same monitor and returns an unmodifiable copy of the posting list in which every <code>Posting</code> and its positions are copied too, so <code>search</code> iterates a private snapshot that no writer can change and cannot throw <code>ConcurrentModificationException</code>. <code>getRawIndex</code> builds the same kind of snapshot for every term. A search waits only while a writer finishes one token and while its own copy is made.</li>            <li><strong>TypeScript</strong>: there is no lock. <code>registerDocument</code> and <code>search</code> are synchronous, so the event loop never runs a search in the middle of an ingest. That also gives whole email visibility for free, because a search sees an email fully indexed or not at all. It holds only while no <code>await</code> sits inside those methods, and only inside one process.</li>
            <li><strong>Python</strong>: there is no lock and no threading import. <code>_record_token</code> checks whether the term exists, then creates the list, then searches it and updates it, and threads can interleave at every step, so the lost posting and torn update races are reachable. Python list appends do not raise during iteration, so a search does not crash, but it can miss a fresh posting. The blueprint is safe only with one thread, as its demo uses. A single <code>threading.Lock</code> around <code>_record_token</code> is the smallest fix.</li>
            <li><strong>Snapshots in TypeScript and Python</strong>: <code>getPostings</code> and <code>get_postings</code> copy each posting and its positions before returning, so a caller cannot change the index through the result or see a later write in it. In TypeScript that removes aliasing, since the event loop already prevents a torn read. In Python it also removes aliasing, but the copy is made without a lock, so a thread that ingests at the same moment can still be missed.</li>
          </ul>
          <h3>What the Blueprint Does Not Guard</h3>
          <ul>
            <li><strong>Snapshot scope and cost</strong>: the snapshot covers one term and not a whole query. A search for several words copies each term at a slightly different moment, so it can see an ingest between two of them. Each copy also runs while holding the writers' lock and costs time proportional to every posting and position of that term, so a very common word makes searches slow and makes writers wait.</li>
            <li><strong>Whole email atomicity</strong>: the lock is taken once per token, not once per email, so a search can see an email with only some of its tokens indexed. The idf term also reads <code>docStore.size()</code> while documents are arriving, so scores inside one query can use slightly different totals.</li>
            <li><strong>Idempotent ingest, update and delete</strong>: <code>registerDocument</code> never checks whether the email id is already indexed, in any language, so a retried ingest inflates term frequency. There is also no way to remove or replace an email.</li>
            <li><strong>Durability and scale</strong>: the index lives in one process, so a restart loses it and a second process would hold a different copy.</li>
          </ul>
          <h3>Hardening for Production</h3>
          <p>The blueprint copies on read, which is simple but makes every search pay for the copy while writers wait. Inside one process the cheaper fix is to move the copy to the write side. A writer copies the posting list for a term, changes the copy and swaps it in with <code>compute</code> on the concurrent map, so a reader always sees the old list or the new one and never a list in the middle of an update, and needs no lock and no copy of its own. A <code>CopyOnWriteArrayList</code> gives the same effect at the cost of a full copy on every add, which suits a read heavy index. A <code>ReentrantReadWriteLock</code> is the lock based alternative. To make an email appear all at once, build its postings in a private map first and merge them in one critical section. Real search engines go further and write immutable segments that readers open as a point in time snapshot, with deletes recorded as tombstones and merged away later. Ingest then runs through a durable queue with the message id as an idempotency key, as explained in <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link>, and each mailbox gets its own shard with a single writer, which removes most lock contention.</p>
          <h3>A Test That Exposes a Broken Guard</h3>
          <p>Start 8 writer threads released together by a <code>CountDownLatch</code>, each registering 200 emails with distinct ids that all contain <code>index</code>, while 2 reader threads loop on <code>search</code> for <code>index</code> until the writers finish. Afterwards assert that the posting list for <code>index</code> has exactly 1600 entries with no repeated id, and that no reader threw. Removing <code>synchronized</code> from <code>recordToken</code> lets the count assertion fail by losing entries or throwing. With the blueprint as written the count passes and the readers finish without an exception, because each search reads a snapshot. Change <code>getPostings</code> back to return the live list and the readers start to hit <code>ConcurrentModificationException</code>, which exposes the unguarded read path.</p>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Production reference implementations demonstrating inverted indexes, stopword filters, TF-IDF rating math, and thread folding in Java, TypeScript, and Python.</p>
          <CodeTabs
            java={javaCode}
            typescript={typescriptCode}
            python={pythonCode}
          />
        </div>
      ),
    },
    {
      type: "interactive-simulator",
      title: "Interactive Simulator",
      icon: "❖",
      content: <Simulator />,
    },
    {
      type: "related-concepts",
      title: "Related Problems & Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>Email search builds an inverted index, scores with TF-IDF, and folds results by thread, so it connects to other ranking, log search, and text-matching designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/100-search-ranking" className="content-internal-link">Search Ranking</Link> shares inverted-index retrieval and relevance scoring.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/101-log-search-elk" className="content-internal-link">Log Search (ELK)</Link> shares full-text indexing over high-volume documents.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/88-review-system" className="content-internal-link">Review & Rating System</Link> shares tokenized text matching and ranking.</li>
          </ul>
          <h3>Design Patterns &amp; Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> separates the index, the query planner, and the data carrying types.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/builder" className="content-internal-link">Builder</Link> assembles and validates the search query through a fluent chain.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> is the natural extension for swapping scoring between TF-IDF, positional, and recency weighting, since the blueprint hard codes one formula.</li>
            <li><Link prefetch={false} href="/system-design/core-concepts/10-indexing-and-query-optimization" className="content-internal-link">Indexing & Query Optimization</Link> underpins the inverted index and posting lists.</li>
          </ul>
        </div>
      ),
    },
  ],
};

// Stateful React Simulator
interface SimEmail {
  id: string;
  subject: string;
  body: string;
  sender: string;
  threadId: string;
  timestamp: string;
  hasAttachment: boolean;
}

interface IndexEntry {
  token: string;
  postings: { docId: string; tf: number; positions: number[]; inSubject: boolean }[];
}

interface SimLog {
  time: string;
  message: string;
  type: "info" | "success" | "warn";
}

function Simulator() {
  const [emails, setEmails] = useState<SimEmail[]>([
    {
      id: "E1",
      subject: "Project roadmap planning meeting tomorrow",
      body: "Let us discuss key search rankings and atomic index updates.",
      sender: "alice@company.com",
      threadId: "thread_1",
      timestamp: "10:30 AM",
      hasAttachment: false
    },
    {
      id: "E2",
      subject: "Re: Project roadmap planning meeting tomorrow",
      body: "Sounds great! I will attach the index draft file for review.",
      sender: "bob@company.com",
      threadId: "thread_1",
      timestamp: "10:45 AM",
      hasAttachment: true
    },
    {
      id: "E3",
      subject: "Index server memory crash incident report",
      body: "The inverted index servers encountered an out of memory exception under heavy query traffic.",
      sender: "devops@company.com",
      threadId: "thread_2",
      timestamp: "11:15 AM",
      hasAttachment: false
    },
    {
      id: "E4",
      subject: "Weekly engineering sync discussion",
      body: "We will align on full-text messaging indexes and attachment sizes.",
      sender: "manager@company.com",
      threadId: "thread_3",
      timestamp: "11:30 AM",
      hasAttachment: true
    }
  ]);

  const [searchQuery, setSearchQuery] = useState<string>("index");
  const [senderFilter, setSenderFilter] = useState<string>("All");
  const [attachmentFilter, setAttachmentFilter] = useState<"All" | "Yes" | "No">("All");
  const [groupByThread, setGroupByThread] = useState<boolean>(false);
  const [showIndexTab, setShowIndexTab] = useState<boolean>(false);

  const [logs, setLogs] = useState<SimLog[]>([
    { time: "13:50:00", message: "Search Index Engine active. 4 documents registered.", type: "info" }
  ]);

  const addLog = (message: string, type: "info" | "success" | "warn" = "info") => {
    const time = new Date().toTimeString().split(" ")[0];
    setLogs(prev => [{ time, message, type }, ...prev]);
  };

  const stopwords = new Set(["the", "a", "an", "and", "is", "to", "in", "of", "for", "with", "us", "on", "as", "at"]);

  // Calculate Inverted Index Dynamically
  const invertedIndex = useMemo(() => {
    const map = new Map<string, { docId: string; tf: number; positions: number[]; inSubject: boolean }[]>();

    emails.forEach(doc => {
      const tokenize = (txt: string) => txt.toLowerCase().replace(/[^a-z0-9\s]/g, "").split(/\s+/).filter(w => w && !stopwords.has(w));

      const sToks = tokenize(doc.subject);
      sToks.forEach((tok, pos) => {
        if (!map.has(tok)) map.set(tok, []);
        const list = map.get(tok)!;
        const entry = list.find(p => p.docId === doc.id);
        if (entry) {
          entry.tf++;
          entry.positions.push(pos);
          entry.inSubject = true;
        } else {
          list.push({ docId: doc.id, tf: 1, positions: [pos], inSubject: true });
        }
      });

      const bToks = tokenize(doc.body);
      bToks.forEach((tok, pos) => {
        if (!map.has(tok)) map.set(tok, []);
        const list = map.get(tok)!;
        const entry = list.find(p => p.docId === doc.id);
        if (entry) {
          entry.tf++;
          entry.positions.push(pos);
        } else {
          list.push({ docId: doc.id, tf: 1, positions: [pos], inSubject: false });
        }
      });
    });

    const entries: IndexEntry[] = [];
    map.forEach((postings, token) => {
      entries.push({ token, postings });
    });
    return entries.sort((a, b) => a.token.localeCompare(b.token));
  }, [emails]);

  // Execute Dynamic TF-IDF search
  const searchResults = useMemo(() => {
    const terms = searchQuery.toLowerCase().replace(/[^a-z0-9\s]/g, "").split(/\s+/).filter(w => w && !stopwords.has(w));
    if (terms.length === 0) return [];

    const scores = new Map<string, { totalScore: number; hits: string[] }>();

    terms.forEach(term => {
      const idxEntry = invertedIndex.find(e => e.token === term);
      if (!idxEntry) return;

      const df = idxEntry.postings.length;
      const idf = Math.log(1 + emails.length / (1 + df));

      idxEntry.postings.forEach(p => {
        const fieldBoost = p.inSubject ? 3.0 : 1.0;
        const score = p.tf * idf * fieldBoost;

        if (!scores.has(p.docId)) {
          scores.set(p.docId, { totalScore: 0, hits: [] });
        }
        const state = scores.get(p.docId)!;
        state.totalScore += score;
        state.hits.push(term);
      });
    });

    let resultsList = Array.from(scores.entries()).map(([docId, state]) => {
      const doc = emails.find(e => e.id === docId)!;
      return {
        doc,
        score: Number(state.totalScore.toFixed(3)),
        matchedWords: state.hits
      };
    });

    // Apply filters
    resultsList = resultsList.filter(item => {
      if (senderFilter !== "All" && item.doc.sender !== senderFilter) return false;
      if (attachmentFilter === "Yes" && !item.doc.hasAttachment) return false;
      if (attachmentFilter === "No" && item.doc.hasAttachment) return false;
      return true;
    });

    // Sort by descending scores
    resultsList.sort((a, b) => b.score - a.score);

    // Fold groups if grouping active
    if (groupByThread) {
      const groupedMap = new Map<string, typeof resultsList>();
      resultsList.forEach(item => {
        if (!groupedMap.has(item.doc.threadId)) {
          groupedMap.set(item.doc.threadId, []);
        }
        groupedMap.get(item.doc.threadId)!.push(item);
      });

      // Pick representative high scorer per thread
      const collapsed: typeof resultsList = [];
      groupedMap.forEach((items) => {
        // Sort within thread
        items.sort((a, b) => b.score - a.score);
        collapsed.push(items[0]); // highest scorer representing thread
      });

      collapsed.sort((a, b) => b.score - a.score);
      return collapsed;
    }

    return resultsList;
  }, [emails, searchQuery, senderFilter, attachmentFilter, groupByThread, invertedIndex]);

  // Handle addition of a mock email to expand index size
  const [newSubject, setNewSubject] = useState<string>("");
  const [newBody, setNewBody] = useState<string>("");
  const [newSender, setNewSender] = useState<string>("guest@company.com");
  const [newHasAttach, setNewHasAttach] = useState<boolean>(false);

  const handleIngestEmail = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubject || !newBody) return;

    const docId = `E${emails.length + 1}`;
    const newDoc: SimEmail = {
      id: docId,
      subject: newSubject,
      body: newBody,
      sender: newSender,
      threadId: `thread_${Math.floor(10 + Math.random() * 80)}`,
      timestamp: "Just now",
      hasAttachment: newHasAttach
    };

    setEmails(prev => [...prev, newDoc]);
    addLog(`Ingested and indexed ${docId} atomically. Subject: "${newSubject}"`, "success");
    setNewSubject("");
    setNewBody("");
  };

  return (
    <div style={{
      padding: "24px",
      background: "rgba(15, 17, 26, 0.95)",
      borderRadius: "16px",
      border: "1px solid rgba(255, 255, 255, 0.08)",
      color: "#f1f5f9",
      fontFamily: "Inter, sans-serif",
      display: "flex",
      flexDirection: "column",
      gap: "24px"
    }}>

      {/* Top Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <h2 style={{ fontSize: "1.45rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#38bdf8" }}>❖</span> Full-Text Email Search Simulator
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            Inverted index mappings, TF-IDF calculation audits, subject-level boosts, and thread collapses.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px" }}>
          <button
            onClick={() => setShowIndexTab(!showIndexTab)}
            style={{
              background: showIndexTab ? "rgba(56, 189, 248, 0.15)" : "rgba(255,255,255,0.06)",
              border: `1px solid ${showIndexTab ? "#38bdf8" : "rgba(255,255,255,0.1)"}`,
              color: showIndexTab ? "#38bdf8" : "#fff",
              padding: "8px 16px",
              borderRadius: "8px",
              fontSize: "0.8rem",
              cursor: "pointer",
              fontWeight: "bold"
            }}
          >
            {showIndexTab ? "Hide Inverted Index" : "Show Inverted Index"}
          </button>
          <button onClick={() => {
            setEmails([
              { id: "E1", subject: "Project roadmap planning meeting tomorrow", body: "Let us discuss key search rankings and atomic index updates.", sender: "alice@company.com", threadId: "thread_1", timestamp: "10:30 AM", hasAttachment: false },
              { id: "E2", subject: "Re: Project roadmap planning meeting tomorrow", body: "Sounds great! I will attach the index draft file for review.", sender: "bob@company.com", threadId: "thread_1", timestamp: "10:45 AM", hasAttachment: true },
              { id: "E3", subject: "Index server memory crash incident report", body: "The inverted index servers encountered an out of memory exception under heavy query traffic.", sender: "devops@company.com", threadId: "thread_2", timestamp: "11:15 AM", hasAttachment: false },
              { id: "E4", subject: "Weekly engineering sync discussion", body: "We will align on full-text messaging indexes and attachment sizes.", sender: "manager@company.com", threadId: "thread_3", timestamp: "11:30 AM", hasAttachment: true }
            ]);
            setSearchQuery("index");
            setLogs([{ time: "13:50:00", message: "Search Index Engine active. 4 documents registered.", type: "info" }]);
          }} style={{
            background: "rgba(255,255,255,0.08)", border: "none", color: "#fff", padding: "8px 16px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer"
          }}>🔄 Reset Corpus</button>
        </div>
      </div>

      {/* Inverted Index Mapping Board Overlay */}
      {showIndexTab && (
        <div style={{
          background: "rgba(255,255,255,0.02)",
          border: "1px solid rgba(255,255,255,0.06)",
          borderRadius: "12px",
          padding: "16px"
        }}>
          <h3 style={{ fontSize: "0.95rem", color: "#38bdf8", margin: "0 0 12px 0", fontWeight: 650 }}>🗃️ Active Inverted Index Posting Lists</h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "10px", maxHeight: "200px", overflowY: "auto" }}>
            {invertedIndex.map(entry => (
              <div key={entry.token} style={{
                background: "rgba(0,0,0,0.3)",
                border: "1px solid rgba(255,255,255,0.04)",
                padding: "8px 10px",
                borderRadius: "6px",
                fontSize: "0.75rem"
              }}>
                <span style={{ color: "#38bdf8", fontWeight: "bold" }}>{entry.token}</span>
                <div style={{ color: "#64748b", marginTop: "4px" }}>
                  Postings: {entry.postings.map(p => `${p.docId}(tf:${p.tf}${p.inSubject ? ",subj" : ""})`).join(", ")}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Control Configuration Bar */}
      <div style={{
        display: "grid",
        gridTemplateColumns: "1.5fr 1fr 1fr 1fr",
        gap: "12px",
        background: "rgba(255,255,255,0.02)",
        border: "1px solid rgba(255,255,255,0.06)",
        borderRadius: "12px",
        padding: "16px",
        alignItems: "flex-end"
      }}>
        <div>
          <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>Full-Text Keyword Search:</label>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Type search terms (e.g. index, meeting)..."
            style={{
              width: "100%",
              background: "rgba(0,0,0,0.5)",
              border: "1px solid rgba(255,255,255,0.12)",
              color: "#fff",
              padding: "8px",
              borderRadius: "6px",
              outline: "none"
            }}
          />
        </div>

        <div>
          <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>Sender Filter:</label>
          <select value={senderFilter} onChange={(e) => setSenderFilter(e.target.value)} style={{
            width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
          }}>
            <option value="All">All Senders</option>
            <option value="alice@company.com">alice@company.com</option>
            <option value="bob@company.com">bob@company.com</option>
            <option value="devops@company.com">devops@company.com</option>
            <option value="manager@company.com">manager@company.com</option>
          </select>
        </div>

        <div>
          <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>Attachment Status:</label>
          <select value={attachmentFilter} onChange={(e) => setAttachmentFilter(e.target.value as "All" | "Yes" | "No")} style={{
            width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
          }}>
            <option value="All">All Messages</option>
            <option value="Yes">With Attachments</option>
            <option value="No">No Attachments</option>
          </select>
        </div>

        <div style={{ paddingBottom: "10px" }}>
          <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "0.8rem", cursor: "pointer", color: "#94a3b8" }}>
            <input
              type="checkbox"
              checked={groupByThread}
              onChange={(e) => setGroupByThread(e.target.checked)}
              style={{ accentColor: "#38bdf8" }}
            />
            Collapse &amp; Group by Thread
          </label>
        </div>
      </div>

      {/* Lower Main Panels */}
      <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr", gap: "24px" }}>

        {/* Search Results Board */}
        <div>
          <h3 style={{ fontSize: "1rem", color: "#38bdf8", margin: "0 0 12px 0", fontWeight: 650 }}>💬 Search Results ({searchResults.length})</h3>

          {searchResults.length === 0 ? (
            <div style={{
              background: "rgba(255,255,255,0.01)",
              border: "1px solid rgba(255,255,255,0.06)",
              borderRadius: "12px",
              padding: "40px 20px",
              textAlign: "center",
              color: "#64748b"
            }}>
              No matching emails found for current terms/filters.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              {searchResults.map(item => (
                <div key={item.doc.id} style={{
                  background: "rgba(255,255,255,0.02)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  borderRadius: "12px",
                  padding: "16px"
                }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <span style={{ fontWeight: "bold", fontSize: "0.9rem" }}>{item.doc.sender}</span>
                        {item.doc.hasAttachment && (
                          <span style={{
                            background: "rgba(56, 189, 248, 0.12)", color: "#38bdf8", padding: "2px 6px", borderRadius: "4px", fontSize: "0.65rem", fontWeight: "bold"
                          }}>📎 Attachment</span>
                        )}
                        <span style={{
                          background: "rgba(255, 255, 255, 0.04)", color: "#64748b", padding: "2px 6px", borderRadius: "4px", fontSize: "0.65rem"
                        }}>{item.doc.threadId}</span>
                      </div>
                      <h4 style={{ margin: "6px 0", fontSize: "0.95rem", color: "#fff" }}>
                        {item.doc.subject}
                      </h4>
                    </div>

                    <div style={{ textAlign: "right" }}>
                      <span style={{
                        background: "rgba(16, 185, 129, 0.12)", color: "#10b981", fontSize: "0.8rem", fontWeight: "bold", padding: "2px 8px", borderRadius: "4px"
                      }}>Score: {item.score}</span>
                      <div style={{ fontSize: "0.7rem", color: "#64748b", marginTop: "4px" }}>{item.doc.timestamp}</div>
                    </div>
                  </div>

                  <p style={{ margin: "8px 0 0 0", fontSize: "0.85rem", color: "#94a3b8", lineHeight: "1.4" }}>
                    {item.doc.body}
                  </p>

                  <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "8px" }}>
                    {item.matchedWords.map((word, wIdx) => (
                      <span key={wIdx} style={{
                        fontSize: "0.65rem", background: "rgba(56, 189, 248, 0.15)", color: "#38bdf8", padding: "2px 6px", borderRadius: "4px"
                      }}>matched: "{word}"</span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right Side: Ingestion & Terminal Logs */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Email Ingest Form */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "20px"
          }}>
            <h3 style={{ fontSize: "0.95rem", color: "#38bdf8", margin: "0 0 16px 0", fontWeight: 650 }}>➕ Index New Email Document</h3>
            <form onSubmit={handleIngestEmail} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>

              <div>
                <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Subject Line:</label>
                <input
                  type="text"
                  value={newSubject}
                  onChange={(e) => setNewSubject(e.target.value)}
                  placeholder="e.g. Memory profiling leak session..."
                  style={{
                    width: "100%",
                    background: "rgba(0,0,0,0.5)",
                    border: "1px solid rgba(255,255,255,0.12)",
                    color: "#fff",
                    padding: "8px",
                    borderRadius: "6px",
                    outline: "none"
                  }}
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Body Text:</label>
                <textarea
                  value={newBody}
                  onChange={(e) => setNewBody(e.target.value)}
                  placeholder="e.g. Please run a heap dump memory profiling check on the query threadpool."
                  rows={3}
                  style={{
                    width: "100%",
                    background: "rgba(0,0,0,0.5)",
                    border: "1px solid rgba(255,255,255,0.12)",
                    color: "#fff",
                    padding: "8px",
                    borderRadius: "6px",
                    outline: "none",
                    resize: "none"
                  }}
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: "10px", alignItems: "center" }}>
                <div>
                  <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Sender:</label>
                  <input
                    type="text"
                    value={newSender}
                    onChange={(e) => setNewSender(e.target.value)}
                    style={{
                      width: "100%",
                      background: "rgba(0,0,0,0.5)",
                      border: "1px solid rgba(255,255,255,0.12)",
                      color: "#fff",
                      padding: "8px",
                      borderRadius: "6px"
                    }}
                  />
                </div>

                <div style={{ paddingTop: "14px" }}>
                  <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.75rem", cursor: "pointer", color: "#94a3b8" }}>
                    <input
                      type="checkbox"
                      checked={newHasAttach}
                      onChange={(e) => setNewHasAttach(e.target.checked)}
                      style={{ accentColor: "#38bdf8" }}
                    />
                    Has Attachment
                  </label>
                </div>
              </div>

              <button type="submit" style={{
                background: "#38bdf8", border: "none", borderRadius: "8px", color: "#0f111a", padding: "10px", fontWeight: "bold", cursor: "pointer", marginTop: "8px"
              }}>Ingest &amp; Index Document</button>

            </form>
          </div>

          {/* Console terminal */}
          <div style={{
            background: "rgba(0, 0, 0, 0.4)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "12px",
            padding: "16px",
            height: "180px",
            display: "flex",
            flexDirection: "column"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
              <span style={{ fontSize: "0.75rem", fontWeight: "bold", color: "#94a3b8", textTransform: "uppercase" }}>🖳 Search Daemon Engine Logs</span>
              <button onClick={() => setLogs([])} style={{ background: "none", border: "none", color: "#64748b", fontSize: "0.7rem", cursor: "pointer" }}>Clear</button>
            </div>
            <div style={{
              flex: 1,
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: "6px",
              fontFamily: "monospace",
              fontSize: "0.75rem"
            }}>
              {logs.map((log, idx) => (
                <div key={idx} style={{
                  color: log.type === "success" ? "#4ade80" : log.type === "warn" ? "#fbbf24" : "#94a3b8"
                }}>
                  [{log.time}] {log.message}
                </div>
              ))}
            </div>
          </div>

        </div>

      </div>

    </div>
  );
}
