"use client";

import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React, { useState, useMemo } from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Search Ranking (Learning to Rank)";
export const summary = "Design the LLD of a learning-to-rank search system covering feature extraction per query document pair, model scoring, NDCG evaluation, and an online and offline ranking pipeline.";
export const category = "Search";
export const difficulty = 4;
export const keyFocus = "NDCG, Feature Engineering";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;

class SearchDocument {
    private final String id;
    private final String content;
    private final double pageRank;
    private final double clickThroughRate;
    private final long publishTimeMs;

    public SearchDocument(String id, String content, double pageRank, double clickThroughRate, long publishTimeMs) {
        this.id = id;
        this.content = content;
        this.pageRank = pageRank;
        this.clickThroughRate = clickThroughRate;
        this.publishTimeMs = publishTimeMs;
    }

    public String getId() { return id; }
    public String getContent() { return content; }
    public double getPageRank() { return pageRank; }
    public double getClickThroughRate() { return clickThroughRate; }
    public long getPublishTimeMs() { return publishTimeMs; }
}

class FeatureVector {
    private final double bm25;
    private final double pageRank;
    private final double ctr;
    private final double recency;

    public FeatureVector(double bm25, double pageRank, double ctr, double recency) {
        this.bm25 = bm25;
        this.pageRank = pageRank;
        this.ctr = ctr;
        this.recency = recency;
    }

    public double getBm25() { return bm25; }
    public double getPageRank() { return pageRank; }
    public double getCtr() { return ctr; }
    public double getRecency() { return recency; }
}

interface RankingModel {
    double score(FeatureVector features);
}

class LinearRankingModel implements RankingModel {
    private final double wBm25;
    private final double wPageRank;
    private final double wCtr;
    private final double wRecency;

    public LinearRankingModel(double wBm25, double wPageRank, double wCtr, double wRecency) {
        this.wBm25 = wBm25;
        this.wPageRank = wPageRank;
        this.wCtr = wCtr;
        this.wRecency = wRecency;
    }

    @Override
    public double score(FeatureVector features) {
        return (features.getBm25() * wBm25) +
               (features.getPageRank() * wPageRank) +
               (features.getCtr() * wCtr) +
               (features.getRecency() * wRecency);
    }
}

class BM25Extractor {
    private static final double K1 = 1.2;
    private static final double B = 0.75;
    private static final double AVG_DOC_LENGTH = 15.0;

    // Corpus-level idf: how many documents contain the term decides how much it is worth.
    public static double idf(String term, List<String> corpus) {
        int df = 0;
        for (String doc : corpus) {
            if (Arrays.asList(doc.toLowerCase().split("\\s+")).contains(term)) df++;
        }
        return Math.log(1.0 + (corpus.size() - df + 0.5) / (df + 0.5));
    }

    public static double compute(String query, String docContent, List<String> corpus) {
        String[] qTerms = query.toLowerCase().split("\\s+");
        String[] dTerms = docContent.toLowerCase().split("\\s+");
        int docLen = dTerms.length;

        double score = 0.0;
        for (String qTerm : qTerms) {
            int tf = 0;
            for (String dTerm : dTerms) {
                if (dTerm.equals(qTerm)) tf++;
            }

            double idf = idf(qTerm, corpus);
            double tfFactor = (tf * (K1 + 1.0)) / (tf + K1 * (1.0 - B + B * (docLen / AVG_DOC_LENGTH)));
            score += idf * tfFactor;
        }
        return score;
    }
}

class NDCGEvaluator {
    public static double computeNDCG(List<Integer> relevanceScores, int k) {
        if (relevanceScores.isEmpty() || k <= 0) return 0.0;
        int limit = Math.min(relevanceScores.size(), k);

        double dcg = 0.0;
        for (int i = 0; i < limit; i++) {
            int rel = relevanceScores.get(i);
            dcg += (Math.pow(2, rel) - 1.0) / (Math.log(i + 2) / Math.log(2));
        }

        List<Integer> ideal = new ArrayList<>(relevanceScores);
        ideal.sort(Comparator.reverseOrder());

        double idcg = 0.0;
        for (int i = 0; i < limit; i++) {
            int rel = ideal.get(i);
            idcg += (Math.pow(2, rel) - 1.0) / (Math.log(i + 2) / Math.log(2));
        }

        if (idcg == 0.0) return 0.0;
        return dcg / idcg;
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== LEARNING TO RANK (LTR) SIMULATION ===");

        // Setup candidate documents
        List<SearchDocument> database = new ArrayList<>();
        database.add(new SearchDocument("doc-1", "Machine learning patterns and neural networks are elegant", 0.95, 0.35, 1000L));
        database.add(new SearchDocument("doc-2", "Deep learning algorithms and deep network models explain LLD structures", 0.85, 0.22, 2000L));
        database.add(new SearchDocument("doc-3", "A recipe to bake delicious pancakes with blueberries", 0.50, 0.05, 500L));

        // Ground-truth relevance mapping (manually labeled)
        Map<String, Integer> groundTruth = new HashMap<>();
        groundTruth.put("doc-1", 3); // Perfect
        groundTruth.put("doc-2", 2); // Excellent
        groundTruth.put("doc-3", 0); // Irrelevant

        String query = "learning network";
        System.out.println("Search Query: '" + query + "'");

        // Model weights
        LinearRankingModel model = new LinearRankingModel(0.4, 0.3, 0.2, 0.1);
        System.out.println("Model weights: wBm25=0.4, wPageRank=0.3, wCtr=0.2, wRecency=0.1");

        // Feature Extraction and Scoring
        class ScoredDoc {
            SearchDocument doc;
            double score;
            ScoredDoc(SearchDocument doc, double score) {
                this.doc = doc;
                this.score = score;
            }
        }

        List<String> corpus = new ArrayList<>();
        for (SearchDocument doc : database) {
            corpus.add(doc.getContent());
        }
        System.out.println("IDF check: rare 'pancakes' = " + String.format("%.3f", BM25Extractor.idf("pancakes", corpus))
            + ", common 'learning' = " + String.format("%.3f", BM25Extractor.idf("learning", corpus)));

        List<ScoredDoc> scoredDocs = new ArrayList<>();
        for (SearchDocument doc : database) {
            double bm25 = BM25Extractor.compute(query, doc.getContent(), corpus);
            double recency = 1.0 / (1.0 + (3000L - doc.getPublishTimeMs()) / 1000.0);
            FeatureVector features = new FeatureVector(bm25, doc.getPageRank(), doc.getClickThroughRate(), recency);
            double finalScore = model.score(features);
            scoredDocs.add(new ScoredDoc(doc, finalScore));
            System.out.println("Doc: " + doc.getId() + " | BM25: " + String.format("%.3f", bm25) + " | PageRank: " + doc.getPageRank() + " | CTR: " + doc.getClickThroughRate() + " | Recency: " + String.format("%.3f", recency) + " -> Score: " + String.format("%.3f", finalScore));
        }

        // Re-ranking
        scoredDocs.sort((a, b) -> Double.compare(b.score, a.score));

        System.out.println("\\n--- RANKED SEARCH RESULTS ---");
        List<Integer> activeRelevanceList = new ArrayList<>();
        for (int i = 0; i < scoredDocs.size(); i++) {
            ScoredDoc sd = scoredDocs.get(i);
            int rel = groundTruth.getOrDefault(sd.doc.getId(), 0);
            activeRelevanceList.add(rel);
            System.out.println((i + 1) + ". " + sd.doc.getId() + " (Score: " + String.format("%.3f", sd.score) + ") [Human Relevance: " + rel + "]");
        }

        // NDCG Evaluation
        double ndcg = NDCGEvaluator.computeNDCG(activeRelevanceList, 3);
        System.out.println("\\nCalculated Model Quality Metric: NDCG@3 = " + String.format("%.4f", ndcg));
        System.out.println("Simulation finished successfully.");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export interface SearchDocument {
  id: string;
  content: string;
  pageRank: number;
  clickThroughRate: number;
  publishTimeMs: number;
}

export interface FeatureVector {
  bm25: number;
  pageRank: number;
  ctr: number;
  recency: number;
}

export interface RankingModel {
  score(features: FeatureVector): number;
}

export class LinearRankingModel implements RankingModel {
  constructor(
    private wBm25: number,
    private wPageRank: number,
    private wCtr: number,
    private wRecency: number
  ) {}

  public score(features: FeatureVector): number {
    return (
      features.bm25 * this.wBm25 +
      features.pageRank * this.wPageRank +
      features.ctr * this.wCtr +
      features.recency * this.wRecency
    );
  }
}

export class BM25Extractor {
  private static K1 = 1.2;
  private static B = 0.75;
  private static AVG_DOC_LENGTH = 15.0;

  // Corpus-level idf: how many documents contain the term decides how much it is worth.
  public static idf(term: string, corpus: string[]): number {
    const df = corpus.filter(d => d.toLowerCase().split(" ").includes(term)).length;
    return Math.log(1.0 + (corpus.length - df + 0.5) / (df + 0.5));
  }

  public static compute(query: string, docContent: string, corpus: string[]): number {
    const qTerms = query.toLowerCase().split(" ");
    const dTerms = docContent.toLowerCase().split(" ");
    const docLen = dTerms.length;

    let score = 0.0;
    for (const qTerm of qTerms) {
      const tf = dTerms.filter(t => t === qTerm).length;
      const idf = this.idf(qTerm, corpus);
      const tfFactor = (tf * (this.K1 + 1.0)) / (tf + this.K1 * (1.0 - this.B + this.B * (docLen / this.AVG_DOC_LENGTH)));
      score += idf * tfFactor;
    }
    return score;
  }
}

export class NDCGEvaluator {
  public static computeNDCG(relevanceScores: number[], k: number): number {
    if (relevanceScores.length === 0 || k <= 0) return 0.0;
    const limit = Math.min(relevanceScores.length, k);

    let dcg = 0.0;
    for (let i = 0; i < limit; i++) {
      const rel = relevanceScores[i];
      dcg += (Math.pow(2, rel) - 1) / Math.log2(i + 2);
    }

    const ideal = [...relevanceScores].sort((a, b) => b - a);
    let idcg = 0.0;
    for (let i = 0; i < limit; i++) {
      const rel = ideal[i];
      idcg += (Math.pow(2, rel) - 1) / Math.log2(i + 2);
    }

    return idcg === 0.0 ? 0.0 : dcg / idcg;
  }
}

export function runDemo(): void {
  console.log("=== LEARNING TO RANK (LTR) SIMULATION RUNNER (TS) ===");
  
  const database: SearchDocument[] = [
    { id: "doc-1", content: "Machine learning patterns and neural networks are elegant", pageRank: 0.95, clickThroughRate: 0.35, publishTimeMs: 1000 },
    { id: "doc-2", content: "Deep learning algorithms and deep network models explain LLD structures", pageRank: 0.85, clickThroughRate: 0.22, publishTimeMs: 2000 },
    { id: "doc-3", content: "A recipe to bake delicious pancakes with blueberries", pageRank: 0.50, clickThroughRate: 0.05, publishTimeMs: 500 }
  ];

  const groundTruth = new Map<string, number>([
    ["doc-1", 3],
    ["doc-2", 2],
    ["doc-3", 0]
  ]);

  const query = "learning network";
  console.log("Query: '" + query + "'");

  const model = new LinearRankingModel(0.4, 0.3, 0.2, 0.1);
  console.log("Model weights: wBm25=0.4, wPageRank=0.3, wCtr=0.2, wRecency=0.1");

  const corpus = database.map(d => d.content);
  console.log("IDF check: rare 'pancakes' = " + BM25Extractor.idf("pancakes", corpus).toFixed(3) + ", common 'learning' = " + BM25Extractor.idf("learning", corpus).toFixed(3));

  const scoredDocs = database.map(doc => {
    const bm25 = BM25Extractor.compute(query, doc.content, corpus);
    const recency = 1.0 / (1.0 + (3000 - doc.publishTimeMs) / 1000);
    const features: FeatureVector = { bm25, pageRank: doc.pageRank, ctr: doc.clickThroughRate, recency };
    const score = model.score(features);
    console.log("Doc: " + doc.id + " | BM25: " + bm25.toFixed(3) + " | PageRank: " + doc.pageRank + " | CTR: " + doc.clickThroughRate + " | Recency: " + recency.toFixed(3) + " -> Score: " + score.toFixed(3));
    return { doc, score };
  });

  // Re-rank
  scoredDocs.sort((a, b) => b.score - a.score);

  console.log("\\n--- RANKED SEARCH RESULTS ---");
  const relevanceScores: number[] = [];
  scoredDocs.forEach((sd, idx) => {
    const rel = groundTruth.get(sd.doc.id) || 0;
    relevanceScores.push(rel);
    console.log((idx + 1) + ". " + sd.doc.id + " (Score: " + sd.score.toFixed(3) + ") [Human Relevance: " + rel + "]");
  });

  const ndcg = NDCGEvaluator.computeNDCG(relevanceScores, 3);
  console.log("\\nCalculated Model Quality Metric: NDCG@3 = " + ndcg.toFixed(4));
}


// Run the demo (directly executable).
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import math
from typing import List, Dict, Any

class SearchDocument:
    def __init__(self, doc_id: str, content: str, page_rank: float, ctr: float, publish_time_ms: int):
        self.id = doc_id
        self.content = content
        self.page_rank = page_rank
        self.ctr = ctr
        self.publish_time_ms = publish_time_ms

class FeatureVector:
    def __init__(self, bm25: float, page_rank: float, ctr: float, recency: float):
        self.bm25 = bm25
        self.page_rank = page_rank
        self.ctr = ctr
        self.recency = recency

class RankingModel:
    def score(self, features: FeatureVector) -> float:
        raise NotImplementedError()

class LinearRankingModel(RankingModel):
    def __init__(self, w_bm25: float, w_pagerank: float, w_ctr: float, w_recency: float):
        self.w_bm25 = w_bm25
        self.w_pagerank = w_pagerank
        self.w_ctr = w_ctr
        self.w_recency = w_recency

    def score(self, features: FeatureVector) -> float:
        return (features.bm25 * self.w_bm25 +
                features.page_rank * self.w_pagerank +
                features.ctr * self.w_ctr +
                features.recency * self.w_recency)

class BM25Extractor:
    K1 = 1.2
    B = 0.75
    AVG_DOC_LENGTH = 15.0

    @staticmethod
    def idf(term: str, corpus: List[str]) -> float:
        # Corpus-level idf: how many documents contain the term decides how much it is worth.
        df = sum(1 for d in corpus if term in d.lower().split())
        return math.log(1.0 + (len(corpus) - df + 0.5) / (df + 0.5))

    @staticmethod
    def compute(query: str, doc_content: str, corpus: List[str]) -> float:
        q_terms = query.lower().split()
        d_terms = doc_content.lower().split()
        doc_len = len(d_terms)

        score = 0.0
        for q_term in q_terms:
            tf = d_terms.count(q_term)
            idf = BM25Extractor.idf(q_term, corpus)
            tf_factor = (tf * (BM25Extractor.K1 + 1.0)) / (
                tf + BM25Extractor.K1 * (1.0 - BM25Extractor.B + BM25Extractor.B * (doc_len / BM25Extractor.AVG_DOC_LENGTH))
            )
            score += idf * tf_factor
        return score

class NDCGEvaluator:
    @staticmethod
    def compute_ndcg(relevance_scores: List[int], k: int) -> float:
        if not relevance_scores or k <= 0:
            return 0.0
        
        limit = min(len(relevance_scores), k)
        
        dcg = 0.0
        for i in range(limit):
            rel = relevance_scores[i]
            dcg += (2**rel - 1) / math.log2(i + 2)
            
        ideal = sorted(relevance_scores, reverse=True)
        idcg = 0.0
        for i in range(limit):
            rel = ideal[i]
            idcg += (2**rel - 1) / math.log2(i + 2)
            
        if idcg == 0.0:
            return 0.0
        return dcg / idcg

if __name__ == '__main__':
    print("=== LEARNING TO RANK (LTR) SIMULATION RUNNER (PYTHON) ===")
    
    database = [
        SearchDocument("doc-1", "Machine learning patterns and neural networks are elegant", 0.95, 0.35, 1000),
        SearchDocument("doc-2", "Deep learning algorithms and deep network models explain LLD structures", 0.85, 0.22, 2000),
        SearchDocument("doc-3", "A recipe to bake delicious pancakes with blueberries", 0.50, 0.05, 500)
    ]
    
    ground_truth = {
        "doc-1": 3,
        "doc-2": 2,
        "doc-3": 0
    }
    
    query = "learning network"
    print("Query: '{}'".format(query))
    
    model = LinearRankingModel(0.4, 0.3, 0.2, 0.1)
    print("Model weights: w_bm25=0.4, w_pagerank=0.3, w_ctr=0.2, w_recency=0.1")
    
    corpus = [d.content for d in database]
    print("IDF check: rare 'pancakes' = {:.3f}, common 'learning' = {:.3f}".format(
        BM25Extractor.idf("pancakes", corpus), BM25Extractor.idf("learning", corpus)))

    scored_docs = []
    for doc in database:
        bm25 = BM25Extractor.compute(query, doc.content, corpus)
        recency = 1.0 / (1.0 + (3000 - doc.publish_time_ms) / 1000.0)
        features = FeatureVector(bm25, doc.page_rank, doc.ctr, recency)
        score = model.score(features)
        print("Doc: {} | BM25: {:.3f} | PageRank: {} | CTR: {} | Recency: {:.3f} -> Score: {:.3f}".format(
            doc.id, bm25, doc.page_rank, doc.ctr, recency, score
        ))
        scored_docs.append((doc, score))
        
    scored_docs.sort(key=lambda x: x[1], reverse=True)
    
    print("\\n--- RANKED SEARCH RESULTS ---")
    relevance_scores = []
    for idx, (doc, score) in enumerate(scored_docs):
        rel = ground_truth.get(doc.id, 0)
        relevance_scores.append(rel)
        print("{}. {} (Score: {:.3f}) [Human Relevance: {}]".format(idx + 1, doc.id, score, rel))
        
    ndcg = NDCGEvaluator.compute_ndcg(relevance_scores, 3)
    print("\\nCalculated Model Quality Metric: NDCG@3 = {:.4f}".format(ndcg))
`;

export const content: ProblemContent = {
  slug: "100-search-ranking",
  quickCard: {
    kind: "lld",
    entities: [
      "RankingModel",
      "LinearRankingModel",
      "BM25Extractor",
      "FeatureVector",
      "SearchDocument",
      "ScoredDoc",
      "NDCGEvaluator",
    ],
    patterns: [
      { pattern: "Strategy", where: "`RankingModel.score(features)` lets `LinearRankingModel` be swapped for a tree model without touching extraction." },
      { pattern: "Value Object", where: "`FeatureVector`, `SearchDocument` and `LinearRankingModel` hold only final fields, so one instance is safe to share across ranking calls." },
    ],
    keyIdea: "Two stages: a cheap index lookup recalls broad candidates (the blueprint starts from that candidate list), then BM25, PageRank, CTR and recency are packed into a `FeatureVector` for only those. The model reads only that vector, so latency stays bounded and models swap freely.",
    hazard: "Keyword stuffing inflating relevance, and no objective way to compare models. BM25 saturates term frequency against document length. NDCG at K divides position-discounted gain by the ideal order and returns 0 when IDCG is 0.",
    extensions: [
      "Add a tree-based `RankingModel` implementation and compare it to the linear one by NDCG.",
      "Add a new signal such as title match as one more `FeatureVector` field plus a model weight.",
      "Learn the weights offline from human relevance labels instead of hand-tuning them.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Product wants a title match signal. Which classes change and which stay the same?",
        answer: "I add a titleMatch field to FeatureVector and a matching weight to LinearRankingModel, then compute it where the driver builds the vector next to BM25Extractor.compute. SearchDocument also needs a title field. The RankingModel interface and NDCGEvaluator do not change, because they only see score(features) and relevance lists. The cost is that every existing LinearRankingModel constructor call must pass one more weight, so I would consider a builder once there are many signals.",
        level: "senior",
      },
      {
        question: "Why does the model take a FeatureVector and not the SearchDocument and the query?",
        answer: "If RankingModel.score took the document and query, every model would repeat extraction and know about BM25Extractor. With FeatureVector as the contract, extraction happens once per candidate and a tree model or LinearRankingModel reads the same four numbers. That also lets you log the vectors for offline training and replay them against a new model. The cost is that a signal not in the vector is invisible to the model, so adding signals means changing a shared type.",
        level: "senior",
      },
      {
        question: "BM25Extractor now takes the corpus for idf. Is it a faithful BM25, and what would you fix before shipping?",
        answer: "Closer. BM25Extractor.idf() counts how many corpus documents contain the term and uses ln(1 + (N - df + 0.5) / (df + 0.5)), so a rare term outweighs a common one. Two gaps remain. compute() rescans the whole corpus for every query term, and AVG_DOC_LENGTH is still a fixed 15. I would build a corpus statistics object when the index is built, holding document frequency, document count and average length, and pass that in.",
        level: "staff",
      },
      {
        question: "The demo computes recency against a hard coded time of 3000. How would you make that testable and correct?",
        answer: "The driver writes 1.0 / (1.0 + (3000L - publishTimeMs) / 1000.0), so the current time is baked in and the result never changes. I would inject a clock, or pass a now value into the code that builds each FeatureVector, so a test can fix the time and check that a newer SearchDocument gets a higher recency. It also needs a guard because a publish time after now makes the denominator below one, which pushes recency above one. Clamp the age at zero.",
        level: "senior",
      },
      {
        question: "How would you compare a new tree model with LinearRankingModel without trusting one query?",
        answer: "Both implement RankingModel, so I run the same candidate lists and FeatureVectors through each, sort by score, and feed the human relevance labels in ranked order to NDCGEvaluator.computeNDCG. Then I average NDCG at K over many labelled queries. One query is noise. The evaluator returns 0 when ideal DCG is 0, so queries with no relevant document should be excluded from the average or they drag both models down equally and hide differences.",
        level: "staff",
      },
      {
        question: "Ranking now runs on many request threads while an indexer adds documents. What do you change?",
        answer: "The scoring classes are safe already, since SearchDocument, FeatureVector and LinearRankingModel have only final fields and BM25Extractor and NDCGEvaluator use only arguments and locals. The unsafe part is the shared candidate ArrayList, which would throw ConcurrentModificationException if the indexer writes during a loop. I would have the indexer build a new immutable list and publish it by swapping one volatile reference, so each request ranks a stable snapshot. The cost is a few seconds of staleness.",
        level: "staff",
      },
    ],
  },
  title: "Search Ranking (Learning to Rank)",
  order: 100,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Specifications</h3>
            <ul>
              <li><strong>Dynamic BM25 calculation</strong>: Extract term frequency (tf) and document length factors to calculate relevance score dynamically.</li>
              <li><strong>Feature Vector Assembly</strong>: Integrate BM25 outputs with PageRank, click-through rates (CTR), and publish recency parameters.</li>
              <li><strong>Multi-Factor Model Scoring</strong>: Multi-weight re-ranking model combining scores into sorting metrics.</li>
              <li><strong>NDCG Evaluation Checks</strong>: Compute dynamic DCG and IDCG metrics against human relevance tags to assess model quality.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Learning-to-Rank System Layout",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>A two-stage pipeline retrieves candidates, turns each document into a feature vector, scores it through a pluggable ranking model, and measures quality with NDCG. The model is an interface so a linear scorer can be swapped for a tree model without touching extraction. Stage one retrieval is described but not coded, so the blueprint starts from a ready candidate list. The other names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Search Ranking (Learning to Rank)  ·  UML Class Diagram
========================================================================================================================

┌────────────────────────────┐
│         interface          │
│        RankingModel        │
├────────────────────────────┤
│ + score(features): double  │
└────────────────────────────┘
               △
               │
               implements
┌────────────────────────────────────────────┐
│             LinearRankingModel             │
├────────────────────────────────────────────┤
│ - wBm25, wPageRank: double                 │
│ - wCtr, wRecency: double                   │
├────────────────────────────────────────────┤
│ + score(features): double  «weighted sum»  │
└────────────────────────────────────────────┘

  Feature Pipeline (Stage 2):
  ┌────────────────────────────────────────────────────┐     ┌───────────────────────────┐     ┌─────────────────────────────────────────────────────┐
  │                   BM25Extractor                    │     │       FeatureVector       │     │                    NDCGEvaluator                    │
  ├────────────────────────────────────────────────────┤     ├───────────────────────────┤     ├─────────────────────────────────────────────────────┤
  │ - K1, B, AVG_DOC_LENGTH: double                    │     │ - bm25, pageRank: double  │     │ + computeNDCG(relevance, k)  «position-discounted»  │
  ├────────────────────────────────────────────────────┤     │ - ctr, recency: double    │     └─────────────────────────────────────────────────────┘
  │ + idf(term, corpus)  «document frequency»          │     └───────────────────────────┘
  │ + compute(query, docContent, corpus)  «AHA tf sat» │
  └────────────────────────────────────────────────────┘

  Domain Entities:
  ┌───────────────────────────────────────┐          ┌────────────────────────┐
  │            SearchDocument             │          │       ScoredDoc        │
  ├───────────────────────────────────────┤          ├────────────────────────┤
  │ - id, content: String                 │          │ - doc: SearchDocument  │
  │ - pageRank, clickThroughRate: double  │          │ - score: double        │
  │ - publishTimeMs: long                 │          └────────────────────────┘
  └───────────────────────────────────────┘

  AHA: Stage 1 = cheap index recall (broad candidates). Stage 2 = expensive feature + model scoring on ONLY those candidates - latency stays bounded.
  BM25 saturates term frequency against doc length, so keyword stuffing stops helping past a point. Model reads ONLY FeatureVector via score().
  NDCG@K discounts gains by position then normalizes by the ideal order: 1.0 = perfect ranking. Swap LinearRankingModel for a tree model freely.

  Legend:   △ implements    ──▶ association    FeatureVector = model input    NDCG = ranking quality metric
`} />
          <ul>
            <li><strong>RankingModel and LinearRankingModel</strong>: The scoring contract and a weighted-sum implementation. Swapping models never touches feature extraction.</li>
            <li><strong>BM25Extractor and FeatureVector</strong>: Compute the relevance signal and pack it with PageRank, CTR, and recency into the vector the model consumes.</li>
            <li><strong>NDCGEvaluator</strong>: Scores ranking quality against labeled relevance so model changes can be compared objectively.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Two-Stage Retrieval, Feature Assembly & NDCG Quality Scoring",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Ranking search results is three problems stacked together: find candidates cheaply, score them richly, and prove the ranking is actually good. Each stage uses a different tool.</p>
          <h3>Two-Stage Retrieval</h3>
          <p>Scoring every document with a heavy model is wasteful. Stage one uses an inexpensive match (an inverted-index lookup) to pull a broad candidate set, and stage two applies the expensive feature extraction and model scoring only to those candidates. The aha moment is that cheap recall followed by expensive precision keeps latency bounded while still letting the final ranking use rich signals.</p>
          <h3>Feature Assembly and Pluggable Scoring</h3>
          <p>Each candidate becomes a feature vector: a BM25 relevance score combined with PageRank, click-through rate, and recency. The ranking model consumes only this vector through a single score method, so a linear weighted sum and a future tree model are interchangeable. BM25 itself balances term frequency against document length so that stuffing a keyword stops helping past a saturation point.</p>
          <h3>NDCG Quality Scoring</h3>
          <p>To compare two models you need a number. NDCG discounts gains logarithmically by position, then normalizes by the ideal ordering, yielding a value in a fixed range where 1 means the ranking matches the best possible order. Because it is position-aware, it rewards putting the most relevant result first, not merely somewhere in the list.</p>
          <ol>
            <li>Stage one retrieves a broad candidate set with a cheap index match.</li>
            <li>Stage two builds a feature vector per candidate, including BM25.</li>
            <li>A pluggable model scores each vector and the list is sorted by score.</li>
            <li>NDCG at K normalizes position-discounted gains to grade the ranking.</li>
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
            <li><strong>Strategy Pattern (Scoring Models)</strong>: Isolates model scoring strategies (Linear weights vs tree decision arrays) under unified rankers.</li>
            <li><strong>Value Object (Immutable Features)</strong>: <code>FeatureVector</code>, <code>SearchDocument</code> and <code>LinearRankingModel</code> are built once with final fields and never mutated, so ranking calls can share them freely. Adding a signal means adding one field to <code>FeatureVector</code> and one weight to the model.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Two-Stage Retrieval &amp; Ranking</h3>
          <ol>
            <li><strong>Retrieve Candidates</strong>: Scan the inverted index to fetch a broad selection of query matches (Stage 1). The blueprint skips this step and starts from a fixed candidate list.</li>
            <li><strong>Build Vectors</strong>: Compute dynamic BM25 densities and fetch PageRank/CTR profiles for retrieved matches.</li>
            <li><strong>Run Model Scoring</strong>: Feed assembled feature vectors into model weight calculations to get final scores (Stage 2).</li>
            <li><strong>Evaluate Quality</strong>: Run dynamic NDCG calculations comparing the model's top ranked results against manual relevance ratings.</li>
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
            This blueprint shares almost no mutable state between threads, and that is a deliberate property of a ranking pipeline. The useful question is which state is immutable or confined to one thread, why that is enough, and where a production ranker adds real concurrency.
          </p>
          <h3>Shared Mutable State</h3>
          <p>
            In Java, <code>SearchDocument</code>, <code>FeatureVector</code> and <code>LinearRankingModel</code> have only <code>final</code> fields assigned in their constructors. <code>BM25Extractor</code> keeps its three tuning constants as <code>static final</code> values, and both it and <code>NDCGEvaluator</code> work only on their arguments and local variables. The mutable objects are the candidate list, the ground truth map, the scored list and the relevance list. Each is created inside the driver (<code>main</code>, <code>runDemo()</code> or the <code>__main__</code> block) and used only by that one thread. In TypeScript and Python the same objects are immutable by convention only, because the interfaces are not marked <code>readonly</code>, the model weights are ordinary fields, and no method ever assigns to them after construction.
          </p>
          <h3>Why That Is Enough</h3>
          <p>
            Picture two request threads ranking the same query against the same model. Each call to <code>BM25Extractor.compute()</code> derives its score from its own arguments, each builds its own <code>FeatureVector</code>, and <code>score()</code> only reads weights that nothing writes, so there is no write for the other thread to interleave with. In Java the <code>final</code> fields also guarantee that a thread sees fully constructed values even when the object is handed over without any synchronization, so one model instance can serve any number of threads without a lock.
          </p>
          <p>
            Two details keep the pure functions pure. <code>NDCGEvaluator</code> copies the relevance list before sorting it for the ideal order, with <code>new ArrayList</code> in Java, a spread copy in TypeScript and <code>sorted()</code> in Python, so it never reorders the caller's list. The driver also stores each score once before sorting, in <code>ScoredDoc.score</code> in Java, a <code>{"{ doc, score }"}</code> object in TypeScript and a tuple in Python, so the comparator reads a stable value and cannot see a score change halfway through the sort.
          </p>
          <h3>What the Blueprint Does Not Guard</h3>
          <p>
            There is no lock, atomic or concurrent collection anywhere, and every driver is single-threaded, so thread safety here means only that no shared argument is modified during a call. The candidate list is the first gap. The blueprint holds documents in a plain <code>ArrayList</code> in Java, an array in TypeScript and a list in Python, so a thread adding documents while another iterates risks a <code>ConcurrentModificationException</code> in Java and an inconsistent view in Python, while TypeScript cannot interleave there at all because the loop is synchronous. Production rankers search an immutable index snapshot and publish a new one by swapping a single reference.
          </p>
          <p>
            Feature freshness is the second gap. PageRank and click-through rate are fixed fields on an immutable <code>SearchDocument</code>, which is why one ranking pass sees consistent features. In a live system CTR changes with every click, and reading it mid-pass would score candidates against mixed moments. The usual answer is a periodic job that publishes a versioned immutable feature snapshot, with a request reading one version for all of its candidates, and counters such as <code>LongAdder</code> only on the click-logging side.
          </p>
          <p>
            The model is the third gap. It is built once and never replaced. Hot-swapping a retrained model needs one reference assignment, a <code>volatile</code> field or <code>AtomicReference</code> in Java, with each request reading the reference once into a local variable so a single ranking never mixes two models. The NDCG number has a similar time-of-check issue, because it compares a ranking to labels, and if the index changes between ranking and labelling it measures a blend. Offline evaluation pins one snapshot of documents and labels for the whole run.
          </p>
          <h3>Where Real Systems Add Concurrency</h3>
          <p>
            Feature extraction and scoring for each query and document pair are independent pure functions, so a ranker fans them out over a thread pool or <code>parallelStream()</code>, lets each task fill its own result slot, and sorts after the join. Retrieval is usually sharded, with each shard ranking its own top candidates in parallel and a coordinator merging the lists. Offline evaluation likewise computes NDCG for many queries in parallel and averages them.
          </p>
          <h3>A Test That Exposes a Broken Guard</h3>
          <p>
            Rank the same query from sixteen threads, a thousand times each, against one shared model and one shared document list that nobody modifies. Every run must produce the same ordered document ids and the same NDCG as a single-threaded run. The test should pass against the blueprint as written and start failing the moment someone adds shared mutable state, such as a static scratch buffer or a cached last query inside <code>BM25Extractor</code>, or an in-place sort of the caller's relevance list inside <code>NDCGEvaluator</code>.
          </p>

        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Production reference implementations demonstrating BM25 calculations, linear ranking models, and NDCG@K evaluators in Java, TypeScript, and Python.</p>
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
          <p>Learning to rank sits on top of retrieval, feature serving, and leaderboard-style ordering, so it connects to search, feature stores, and ranked lists.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/94-email-search" className="content-internal-link">Email Search</Link> shares inverted-index retrieval and TF-IDF style scoring.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/99-feature-store" className="content-internal-link">Feature Store</Link> supplies the signals that feed the ranking feature vector.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/96-leaderboard-games" className="content-internal-link">Leaderboard</Link> shares score-driven ordering and top-K slicing.</li>
          </ul>
          <h3>Design Patterns &amp; Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> makes the ranking model swappable behind one score method.</li>
            <li><Link prefetch={false} href="/system-design/core-concepts/10-indexing-and-query-optimization" className="content-internal-link">Indexing &amp; Query Optimization</Link> explains the cheap first-stage candidate retrieval.</li>
          </ul>
        </div>
      ),
    },
  ],
};

// Stateful React Simulator Types
interface SimDocument {
  id: string;
  title: string;
  content: string;
  pageRank: number; // 0 to 1
  ctr: number; // 0 to 0.5
  recency: number; // 0 to 1
  relevance: number; // 0 to 3
}

interface SimLog {
  time: string;
  message: string;
  type: "info" | "success" | "warn";
}

function Simulator() {
  const [documents, setDocuments] = useState<SimDocument[]>([
    { id: "doc-1", title: "Introduction to Machine Learning", content: "Machine learning algorithms learn patterns from training data features.", pageRank: 0.95, ctr: 0.35, recency: 0.60, relevance: 3 },
    { id: "doc-2", title: "Deep Neural Networks Explained", content: "Deep neural networks are layers of machine learning nodes.", pageRank: 0.85, ctr: 0.22, recency: 0.90, relevance: 2 },
    { id: "doc-3", title: "PageRank and Web Search Indexing", content: "Search ranking utilizes pagerank vectors alongside classic bm25 matching indexes.", pageRank: 0.90, ctr: 0.15, recency: 0.40, relevance: 1 },
    { id: "doc-4", title: "Learning to Rank LLD blueprint", content: "Designing a learning to rank search query LLD model with feature weights.", pageRank: 0.70, ctr: 0.28, recency: 0.85, relevance: 3 },
    { id: "doc-5", title: "Delicious Pancake Recipe", content: "Learn to bake delicious pancakes with maple syrup and fresh blueberries.", pageRank: 0.50, ctr: 0.05, recency: 0.30, relevance: 0 }
  ]);

  const [query, setQuery] = useState("learning rank LLD");

  // Model weights state
  const [wBm25, setWBm25] = useState(0.4);
  const [wPageRank, setWPageRank] = useState(0.2);
  const [wCtr, setWColCtr] = useState(0.3);
  const [wRecency, setWRecency] = useState(0.1);

  const [logs, setLogs] = useState<SimLog[]>([
    { time: "13:50:00", message: "Two-stage Search Ranker active.", type: "info" },
    { time: "13:50:02", message: "BM25 extractor online. Ideal Doc average length set to 15.", type: "info" }
  ]);

  const addLog = (message: string, type: "info" | "success" | "warn" = "info") => {
    const time = new Date().toTimeString().split(" ")[0];
    setLogs(prev => [{ time, message, type }, ...prev]);
  };

  // BM25 Extractor algorithm
  const computeBm25 = (queryText: string, docText: string) => {
    // Corpus idf: count how many documents in the list contain each query term
    const containsTerm = (text: string, qTerm: string) =>
      text.toLowerCase().split(/\s+/).some(t => t.length > 0 && (t.includes(qTerm) || qTerm.includes(t)));
    const qTerms = queryText.toLowerCase().split(/\s+/).filter(t => t.length > 0);
    const dTerms = docText.toLowerCase().split(/\s+/).filter(t => t.length > 0);
    const docLen = dTerms.length;
    const avgLen = 15.0;
    const k1 = 1.2;
    const b = 0.75;

    let score = 0.0;
    qTerms.forEach(qTerm => {
      const tf = dTerms.filter(t => t.includes(qTerm) || qTerm.includes(t)).length;
      if (tf > 0) {
        const df = documents.filter(d => containsTerm(d.content, qTerm)).length;
        const idf = Math.log(1.0 + (documents.length - df + 0.5) / (df + 0.5));
        const tfFactor = (tf * (k1 + 1.0)) / (tf + k1 * (1.0 - b + b * (docLen / avgLen)));
        score += idf * tfFactor;
      }
    });

    return Number(score.toFixed(3));
  };

  // Calculate final model scores
  const scoredDocuments = useMemo(() => {
    return documents.map(doc => {
      const bm25 = computeBm25(query, doc.content);
      const score = (bm25 * wBm25) + (doc.pageRank * wPageRank) + (doc.ctr * wCtr) + (doc.recency * wRecency);
      return {
        ...doc,
        bm25,
        finalScore: Number(score.toFixed(3))
      };
    }).sort((a, b) => b.finalScore - a.finalScore);
  }, [documents, query, wBm25, wPageRank, wCtr, wRecency]);

  // NDCG Calculation for the active ranked list (Top 5)
  const ndcgValue = useMemo(() => {
    const limit = Math.min(scoredDocuments.length, 5);
    if (limit === 0) return 0;

    // 1. Compute DCG
    let dcg = 0;
    for (let i = 0; i < limit; i++) {
      const rel = scoredDocuments[i].relevance;
      dcg += (Math.pow(2, rel) - 1) / Math.log2(i + 2);
    }

    // 2. Compute Ideal DCG (IDCG)
    const ideal = [...scoredDocuments].map(d => d.relevance).sort((a, b) => b - a);
    let idcg = 0;
    for (let i = 0; i < limit; i++) {
      idcg += (Math.pow(2, ideal[i]) - 1) / Math.log2(i + 2);
    }

    return idcg === 0 ? 0 : Number((dcg / idcg).toFixed(4));
  }, [scoredDocuments]);

  const handleUpdateRelevance = (docId: string, rel: number) => {
    setDocuments(prev => prev.map(d => {
      if (d.id === docId) {
        addLog(`Updated human relevance label for '${d.id}' to: ${rel}`, "info");
        return { ...d, relevance: rel };
      }
      return d;
    }));
  };

  const handleWeightPreset = (preset: "classic" | "pagerank" | "fresh") => {
    if (preset === "classic") {
      setWBm25(0.7); setWPageRank(0.1); setWColCtr(0.1); setWRecency(0.1);
      addLog("Preset Applied: Classic BM25 Dominant weighting model.", "success");
    } else if (preset === "pagerank") {
      setWBm25(0.2); setWPageRank(0.6); setWColCtr(0.1); setWRecency(0.1);
      addLog("Preset Applied: High Authority PageRank Focused weighting model.", "success");
    } else {
      setWBm25(0.2); setWPageRank(0.1); setWColCtr(0.1); setWRecency(0.6);
      addLog("Preset Applied: Real-time High Recency weighting model.", "success");
    }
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

      {/* Header Banner */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <h2 style={{ fontSize: "1.45rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#a5b4fc" }}>❖</span> Learning-to-Rank Search Evaluator
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            Dynamic BM25 query parsing, click-through rate ratios, and real-time NDCG validation.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px" }}>
          <button onClick={() => handleWeightPreset("classic")} style={{
            background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px 12px", borderRadius: "8px", fontSize: "0.75rem", cursor: "pointer"
          }}>BM25 Focused</button>
          <button onClick={() => handleWeightPreset("pagerank")} style={{
            background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px 12px", borderRadius: "8px", fontSize: "0.75rem", cursor: "pointer"
          }}>Authority Dominant</button>
          <button onClick={() => handleWeightPreset("fresh")} style={{
            background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px 12px", borderRadius: "8px", fontSize: "0.75rem", cursor: "pointer"
          }}>Recency Focused</button>
        </div>
      </div>

      {/* Query Search Bar */}
      <div style={{
        background: "rgba(255,255,255,0.02)",
        border: "1px solid rgba(255,255,255,0.06)",
        borderRadius: "12px",
        padding: "16px"
      }}>
        <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
          <label style={{ fontSize: "0.85rem", color: "#a5b4fc", fontWeight: "bold" }}>🔍 Query String:</label>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{
              flex: 1, background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px 12px", borderRadius: "8px", fontSize: "0.85rem"
            }}
          />
        </div>
      </div>

      {/* Main Grid: Weights adjuster, Scores list & Evaluator NDCG */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.3fr", gap: "24px" }}>

        {/* Left column: Feature adjusters & NDCG gauge */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Model Weights editor */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "16px",
            display: "flex",
            flexDirection: "column",
            gap: "12px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#a5b4fc", margin: "0 0 4px 0", fontWeight: 650 }}>⚙️ Scoring Weights Vector</h3>

            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem" }}>
                <span>BM25 Similarity Weight:</span>
                <strong style={{ color: "#34d399" }}>{wBm25.toFixed(2)}</strong>
              </div>
              <input type="range" min={0} max={1} step={0.05} value={wBm25} onChange={(e) => setWBm25(parseFloat(e.target.value))} />
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem" }}>
                <span>PageRank Weight:</span>
                <strong style={{ color: "#34d399" }}>{wPageRank.toFixed(2)}</strong>
              </div>
              <input type="range" min={0} max={1} step={0.05} value={wPageRank} onChange={(e) => setWPageRank(parseFloat(e.target.value))} />
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem" }}>
                <span>CTR (Click-Through) Weight:</span>
                <strong style={{ color: "#34d399" }}>{wCtr.toFixed(2)}</strong>
              </div>
              <input type="range" min={0} max={1} step={0.05} value={wCtr} onChange={(e) => setWColCtr(parseFloat(e.target.value))} />
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem" }}>
                <span>Recency Weight:</span>
                <strong style={{ color: "#34d399" }}>{wRecency.toFixed(2)}</strong>
              </div>
              <input type="range" min={0} max={1} step={0.05} value={wRecency} onChange={(e) => setWRecency(parseFloat(e.target.value))} />
            </div>
          </div>

          {/* NDCG Gauge card */}
          <div style={{
            background: "rgba(99, 102, 241, 0.04)",
            border: "1px solid rgba(99, 102, 241, 0.2)",
            borderRadius: "12px",
            padding: "16px",
            textAlign: "center"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#a5b4fc", margin: "0 0 10px 0", fontWeight: 650 }}>🏆 Model Quality: NDCG@5 Evaluator</h3>
            <div style={{ fontSize: "2.2rem", fontWeight: "bold", color: "#fff" }}>
              {ndcgValue.toFixed(4)}
            </div>
            <div style={{ height: "6px", background: "rgba(255,255,255,0.08)", borderRadius: "3px", marginTop: "12px", overflow: "hidden" }}>
              <div style={{ width: `${ndcgValue * 100}%`, height: "100%", background: "#6366f1", transition: "width 0.3s ease" }}></div>
            </div>
            <p style={{ margin: "8px 0 0 0", fontSize: "0.7rem", color: "#64748b" }}>
              Normalized Discounted Cumulative Gain assesses how closely the model's scores match human relevance judgements.
            </p>
          </div>

        </div>

        {/* Right column: Ranked output list & relevance tags */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#fff", margin: "0 0 12px 0", fontWeight: 650 }}>📊 Scored &amp; Ranked Doc Results</h3>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px", maxHeight: "350px", overflowY: "auto" }}>
              {scoredDocuments.map((doc, idx) => {
                const rank = idx + 1;
                return (
                  <div
                    key={doc.id}
                    style={{
                      background: "rgba(0,0,0,0.15)",
                      border: "1px solid rgba(255,255,255,0.04)",
                      borderRadius: "8px",
                      padding: "10px 12px",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center"
                    }}
                  >
                    <div style={{ display: "flex", flexDirection: "column", gap: "4px", flex: 1, marginRight: "12px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <span style={{ fontWeight: "bold", fontSize: "0.85rem", color: "#fff" }}>
                          #{rank} - {doc.title}
                        </span>
                        <span style={{
                          background: "rgba(99,102,241,0.15)", color: "#a5b4fc", fontSize: "0.65rem", padding: "2px 6px", borderRadius: "4px", fontWeight: "bold"
                        }}>
                          Score: {doc.finalScore}
                        </span>
                      </div>
                      <p style={{ margin: 0, fontSize: "0.75rem", color: "#94a3b8" }}>
                        {doc.content.substring(0, 80)}...
                      </p>

                      {/* Metric vector inline badges */}
                      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "2px" }}>
                        <span style={{ fontSize: "0.6rem", color: "#64748b" }}>BM25: {doc.bm25}</span>
                        <span style={{ fontSize: "0.6rem", color: "#64748b" }}>PageRank: {doc.pageRank}</span>
                        <span style={{ fontSize: "0.6rem", color: "#64748b" }}>CTR: {doc.ctr}</span>
                        <span style={{ fontSize: "0.6rem", color: "#64748b" }}>Recency: {doc.recency}</span>
                      </div>
                    </div>

                    {/* Relevance judge selector */}
                    <div style={{ width: "95px", display: "flex", flexDirection: "column", gap: "4px" }}>
                      <span style={{ fontSize: "0.65rem", color: "#64748b", textAlign: "right" }}>Relevance Label:</span>
                      <select
                        value={doc.relevance}
                        onChange={(e) => handleUpdateRelevance(doc.id, parseInt(e.target.value) || 0)}
                        style={{
                          background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "4px", borderRadius: "6px", fontSize: "0.7rem"
                        }}
                      >
                        <option value={3}>Perfect (3)</option>
                        <option value={2}>Excellent (2)</option>
                        <option value={1}>Relevant (1)</option>
                        <option value={0}>Irrelevant (0)</option>
                      </select>
                    </div>

                  </div>
                );
              })}
            </div>
          </div>

          {/* Terminal Console Logs */}
          <div style={{
            background: "rgba(0, 0, 0, 0.4)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "12px",
            padding: "12px",
            height: "100px",
            display: "flex",
            flexDirection: "column",
            gap: "6px"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid rgba(255,255,255,0.06)", paddingBottom: "4px" }}>
              <span style={{ fontSize: "0.7rem", color: "#64748b", fontWeight: "bold", textTransform: "uppercase" }}>NDCG &amp; Vector Auditing Logs</span>
              <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: "#6366f1" }}></span>
            </div>
            <div style={{
              flex: 1,
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: "4px",
              fontFamily: "monospace",
              fontSize: "0.7rem"
            }}>
              {logs.map((log, i) => (
                <div key={i} style={{ color: log.type === "success" ? "#34d399" : log.type === "warn" ? "#f87171" : "#94a3b8" }}>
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
