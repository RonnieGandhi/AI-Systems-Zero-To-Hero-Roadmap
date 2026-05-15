export const title = "Search Ranking (Learning to Rank)";
export const summary = "Design the LLD of a learning-to-rank search system — feature extraction per query-document pair, model scoring, NDCG evaluation, and online/offline ranking pipeline.";
export const category = "Search";
export const difficulty = 4;
export const keyFocus = "NDCG, Feature Engineering";
export const content = `# Search Ranking (Learning to Rank)

## Problem statement

Design the LLD of a learning-to-rank search system — feature extraction per query-document pair, model scoring, NDCG evaluation, and online/offline ranking pipeline.

## Core entities

- \`Query\` with parsed tokens and intent signal
- \`Document\` with indexed fields and pre-computed features
- \`QueryDocumentFeatures\` vector: BM25 score, PageRank, recency, click-through rate, semantic similarity
- \`RankingModel\` scoring each candidate (linear, LambdaMART, or neural)
- \`NDCGEvaluator\` computing Normalized Discounted Cumulative Gain for model evaluation

## Key design decisions

- Two-stage: retrieval (inverted index, top-1000 candidates) → ranking (model scores top-20)
- Features computed at query time: BM25 from index; PageRank pre-computed offline; CTR from logs
- NDCG@K: \`NDCG@K = DCG@K / IDCG@K\` where \`DCG = sum(rel_i / log2(i+1))\`

## Interview checklist

1. Compute BM25 score per query-document pair
2. Assemble feature vector including pre-computed signals
3. Score with ranking model; sort candidates
4. Compute NDCG@10 against human relevance labels for model evaluation
5. Discuss LambdaMART loss function and pairwise training approach`;
