import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";

const capacityRows = [
  { metric: "DAU", value: "300M" },
  { metric: "Rec requests / sec", value: "100K" },
  { metric: "Items in catalog", value: "100M" },
  { metric: "User-item interactions / day", value: "10B" },
  { metric: "Model size", value: "10-50 GB" },
  { metric: "Feature store entries", value: "300M users + 100M items" },
  { metric: "Candidate generation latency", value: "< 50 ms" },
  { metric: "Ranking latency budget", value: "< 100 ms" },
];

const faultToleranceRows = [
  { concern: "Model serving failure", solution: "Fallback to previous model version (blue-green deploy)" },
  { concern: "Feature store down", solution: "Serve from cached feed; degrade to popularity-based recs" },
  { concern: "ANN index stale", solution: "Rebuild nightly; new items get guaranteed exposure via exploration" },
  { concern: "Training data poisoning", solution: "Filter bot/spam interactions before training" },
  { concern: "Cold start", solution: "Demographics + onboarding survey + exploration" },
  { concern: "Filter bubble", solution: "10% of recommendations are random exploration items" },
];

export const content: ProblemContent = {
  slug: "48-recommendation-system",
  title: "Design a Recommendation System (Netflix / TikTok Style)",
  order: 48,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
      content: (
        <ul>
          <li><strong>Personalized recommendations</strong>: Show content tailored to each user's taste</li>
          <li><strong>Multiple surfaces</strong>: Home feed, "Because you watched X", "Trending", category pages</li>
          <li><strong>Real-time signals</strong>: Incorporate recent user actions (watch, like, skip) within minutes</li>
          <li><strong>Cold start handling</strong>: Recommendations for brand-new users with no history</li>
          <li><strong>Diversity</strong>: Avoid filter bubbles; expose users to varied content</li>
          <li><strong>Explainability</strong>: "Because you watched Stranger Things" or "Trending in your area"</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "â—ˆ",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Recommendations served in &lt; 200 ms</li>
          <li><strong>High Throughput</strong>: Serve 100K+ recommendation requests/sec</li>
          <li><strong>Freshness</strong>: New content surfaced within hours of upload</li>
          <li><strong>Scalability</strong>: 500M+ users, 100M+ items (videos/movies/songs)</li>
          <li><strong>Offline + Online</strong>: Batch training (daily) + real-time feature updates</li>
          <li><strong>A/B Testable</strong>: Every model change tested via controlled experiments</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "âŠž",
      content: (
        <ContentTable headers={["Metric", "Value"]} rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "â¬¡",
      content: (
        <div className="stack-md">
          <AsciiDiagram diagram={architectureAscii} />
          <section>
            <h3>Three-Stage Pipeline</h3>
            <CodeBlock language="text" code={`1. Candidate Generation (ANN search) â€” 3K candidates in ~30ms
   Two-Tower Model: user_embedding Â· item_embeddings â†’ ANN (HNSW in Faiss)

2. Ranking (DNN) â€” 5K items scored in ~50ms via GPU batch inference
   Deep neural network with ~200 features per (user, item) pair

3. Re-ranking (Business Rules) â€” Apply diversity, freshness, filters in ~10ms`} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "â‡Œ",
      content: (
        <div className="stack-md">
          <section>
            <h3>Cold Start â€” New Users and New Items</h3>
            <CodeBlock language="text" code={`New user (no watch history):
  1. Demographics-based: recommend popular items for age group + region
  2. Onboarding survey: "What genres do you like?" â†’ seed preferences
  3. Exploration-heavy: show diverse content, learn from first 10 interactions
  4. Bandits (explore/exploit): Multi-Armed Bandit selects between diverse candidates

New item (no engagement data):
  1. Content-based features: genre, tags, description, cast â†’ predict similar items
  2. Creator signal: if creator's past items performed well â†’ boost new item
  3. Guaranteed exposure: every new item gets shown to N users (e.g., 1000)
  4. Freshness boost in re-ranking: new items get score multiplier for first 48 hours`} />
          </section>

          <section>
            <h3>Embedding Generation â€” Two-Tower Model</h3>
            <CodeBlock language="text" code={`Tower 1 (User encoder):
  Input: user watch history, demographics, preferences
  Output: user_embedding (128-dim float vector)
  Architecture: Transformer encoder over watch sequence

Tower 2 (Item encoder):
  Input: item metadata (genre, tags, description), engagement stats
  Output: item_embedding (128-dim float vector)
  Architecture: MLP over concatenated features

Training: Contrastive learning (positive = watched to completion, negative = random)
Inference: dot_product(user_emb, item_embs) â†’ HNSW ANN search â†’ top 3K in ~10ms`} />
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "APIs",
      icon: "{ }",
      content: (
        <CodeBlock language="http" code={`GET /api/v1/recommendations?surface=home&count=20&cursor=0
â†’ 200 OK
{
  "items": [
    { "item_id": "movie-123", "title": "...", "score": 0.95,
      "reason": "Because you watched Stranger Things" },
    ...
  ],
  "cursor": "20"
}

POST /api/v1/events
{ "user_id": "u1", "item_id": "movie-123", "event": "watch_complete",
  "duration_sec": 3600, "timestamp": "..." }
â†’ 202 Accepted`} />
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "â—«",
      content: (
        <div className="stack-md">
          <section>
            <h3>Feature Store (Redis)</h3>
            <CodeBlock language="text" code={`user:{uid}:embedding     â†’ Binary (128 floats Ã— 4B = 512 bytes)
user:{uid}:history       â†’ List (last 100 item_ids)
user:{uid}:profile       â†’ Hash {country, age_group, language, signup_date}
item:{iid}:embedding     â†’ Binary (512 bytes)
item:{iid}:stats         â†’ Hash {completion_rate, like_rate, view_count}
watched:{uid}            â†’ Set (item_ids watched, TTL: 30 days)
feed:{uid}               â†’ List (pre-computed recommendations, TTL: 30 min)`} />
          </section>

          <section>
            <h3>Model Artifacts (S3)</h3>
            <CodeBlock language="text" code={`s3://models/collaborative-filtering/v42/
  â”œâ”€â”€ user_embeddings.npy     (300M Ã— 128 Ã— 4 = ~150 GB)
  â”œâ”€â”€ item_embeddings.npy     (100M Ã— 128 Ã— 4 = ~50 GB)
  â””â”€â”€ model_metadata.json

s3://models/ranking-dnn/v15/
  â”œâ”€â”€ saved_model.pb
  â””â”€â”€ model_config.json`} />
          </section>

          <section>
            <h3>Vector Index (Faiss/Milvus)</h3>
            <CodeBlock language="text" code={`HNSW index over 100M item embeddings (128-dim)
  Build time: ~2 hours on GPU
  Search time: ~5ms for top-3K nearest neighbors
  Memory: ~55 GB (embeddings + graph structure)
  Update: nightly rebuild or real-time incremental insert`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "â›¨",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Concern", "Solution"]} rows={faultToleranceRows} />

          <section>
            <h3>1. Feature Staleness</h3>
            <CodeBlock language="text" code={`User watches "The Conjuring" at T=0. Refreshes feed at T=5s â†’ features still show old interests.

Mitigations:
  1. Client-side context: Pass last_watched_item_id in request headers
     Ranking model uses this as real-time context feature (no pipeline delay)
  2. Session-level re-ranking: Boost items similar to recently watched
  3. Accept 30-second delay: for most users, this is invisible`} />
          </section>

          <section>
            <h3>2. Popularity Bias â€” Rich Get Richer</h3>
            <CodeBlock language="text" code={`Solution: Exploration budget
  90% of feed: model-scored recommendations (exploitation)
  10% of feed: random items from underexposed pool (exploration)
  
  Thompson Sampling: Select exploration items using Bayesian bandits
    Each item has a Beta distribution of (successes, failures)
    Sample from each distribution â†’ highest sample gets shown
    Balances exploration of uncertain items vs exploitation of known good ones`} />
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "â—Ž",
      content: (
        <div className="stack-md">
          <section>
            <h3>Batch vs Real-Time Recommendations</h3>
            <CodeBlock language="text" code={`Hybrid (Netflix/TikTok approach):
  Batch pre-computes candidate set (top 500) â€” updated every 30 min
  Real-time ranking re-scores candidates using latest features â€” per request
  Re-ranking applies business rules â€” per request
  
  Total latency: ~150 ms
  Freshness: ranking uses real-time features (last watched, time of day)`} />
          </section>

          <section>
            <h3>Model Serving Infrastructure â€” GPU Inference</h3>
            <CodeBlock language="text" code={`Batching: Score 5K items in ONE forward pass through the DNN.
  GPU parallelism: 5K scores in ~50ms (vs 5K Ã— 1ms = 5s sequential)

Latency budget:
  Feature fetch: 20ms (Redis)
  Candidate generation: 30ms (ANN search)
  Ranking inference: 50ms (GPU batch)
  Re-ranking: 10ms
  Total: ~110ms`} />
          </section>

          <section>
            <h3>Real-Time Feature Pipeline</h3>
            <CodeBlock language="text" code={`User action â†’ Kafka â†’ Flink â†’
  1. Update user embedding (lightweight, < 5ms) â†’ write to Redis
  2. Update engagement counters: INCR user:{uid}:genre_watch_count:horror
  3. Update session-level features: LPUSH user:{uid}:session_history {item_id}

Next request (at +1min): reads updated embedding â†’ ANN returns horror-adjacent candidates
  â†’ Ranking model uses updated genre counts â†’ horror movies score higher

Feature freshness tiers:
  Real-time (< 1 min): last watched, session history, time of day
  Near-real-time (< 30 min): updated embeddings, genre preferences
  Batch (daily): user demographics, long-term preferences`} />
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Deep Dive: Engineering Trade-offs",
      icon: "â‡†",
      content: (
        <div className="stack-md">
          <section>
            <h3>Collaborative vs Content-Based vs Hybrid</h3>
            <ContentTable
              headers={["Approach", "How", "Pros", "Cons"]}
              rows={[
                { approach: "Collaborative", how: '"Users like you liked X"', pros: "Discovers unexpected interests", cons: "Cold start; popularity bias" },
                { approach: "Content-Based", how: '"Similar to what you liked"', pros: "No cold start for items; transparent", cons: "Limited serendipity" },
                { approach: "Hybrid", how: "Multiple candidate sources, unified ranker", pros: "Best of all worlds", cons: "System complexity" },
              ]}
            />
          </section>

          <section>
            <h3>A/B Testing â€” How to Validate Model Changes</h3>
            <CodeBlock language="text" code={`Control group (50%): current production model (v14)
Treatment group (50%): new candidate model (v15)
Users deterministically assigned: hash(user_id) % 100 < 50

Key metrics:
  1. Primary: Watch time / session
  2. Secondary: CTR on recommendations
  3. Guardrail: Retention (did users come back next day?)
  4. Counter-metric: Diversity

Duration: Minimum 7 days
Statistical significance: p < 0.05, minimum detectable effect = 0.5%

Common pitfall: "Engagement trap" â€” model optimizes for clicks â†’ clickbait
  Solution: Optimize for COMPLETION rate, not just clicks`} />
          </section>

          <section>
            <h3>Feedback Loops and Position Bias</h3>
            <CodeBlock language="text" code={`Problem 1: Position bias
  Items at position 1 get 10Ã— more clicks than position 5.
  Solution: Remove position feature during training.

Problem 2: Popularity feedback loop
  Popular items â†’ recommended more â†’ more engagement â†’ even more popular
  Solution: Exploration budget + Inverse propensity weighting

Problem 3: "Rabbit hole" effect
  User watches one conspiracy theory â†’ algorithm feeds more â†’ radicalization
  Solution: Max 3 videos from same category in a row, no category > 40% of feed`} />
          </section>
        </div>
      ),
    },
  ],
};
