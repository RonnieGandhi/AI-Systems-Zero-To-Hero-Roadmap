export const title = "Video Recommendation Engine (LLD)";
export const summary = "Design the LLD of a video recommendation engine — feature extraction, candidate generation, two-stage ranking (retrieval + ranking), and real-time feedback incorporation.";
export const category = "ML";
export const difficulty = 4;
export const keyFocus = "Feature Serving, Ranking";
export const content = `# Video Recommendation Engine (LLD)

## Problem statement

Design the LLD of a video recommendation engine — feature extraction, candidate generation, two-stage ranking (retrieval + ranking), and real-time feedback incorporation.

## Core entities

- \`VideoFeature\` (videoId, category, duration, embedding vector, engagement stats)
- \`UserFeature\` (userId, watch history, preferred categories, embedding)
- \`CandidateGenerator\` retrieving top-K by embedding ANN search
- \`RankingModel\` scoring each candidate with a linear/ML model over combined features
- \`FeedbackProcessor\` updating user features from watch events asynchronously

## Key design decisions

- Two-stage: retrieval (ANN similarity, hundreds of candidates) → ranking (heavier model, top 20)
- User embedding updated from watch events via offline job; served from feature store
- Diversity: cap candidates from the same creator/category to avoid filter bubbles

## Interview checklist

1. Model \`VideoFeature\` and \`UserFeature\` with embedding vectors
2. Candidate generation: ANN lookup by user embedding similarity
3. Score candidates with ranking model; apply diversity cap
4. Return top-N ranked recommendations
5. Process watch-completion event to update user feature store`;
