import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Text posts / day", calculation: "Given", value: "500M" },
  { metric: "Images / day", calculation: "Given", value: "100M" },
  { metric: "Videos / day", calculation: "Given", value: "10M" },
  { metric: "Text moderation / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "~6K" },
  { metric: "Image moderation / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "~1.2K" },
  { metric: "Video moderation / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "~120" },
  { metric: "Human review cases / day", calculation: "~1% of 610M total", value: "5M (~1% of total)" },
  { metric: "Human reviewers", calculation: "Given", value: "~15K" },
];

const ftRows = [
  { concern: "Moderation service down", solution: "Fail-close for new accounts; fail-open for trusted users" },
  { concern: "ML model degradation", solution: "Monitor precision/recall daily; auto-rollback if drops > 5%" },
  { concern: "Review queue backlog", solution: "Auto-adjust thresholds; hire surge reviewers" },
  { concern: "False positive spike", solution: "Circuit breaker: switch all decisions to 'review'" },
  { concern: "Hash database unavailable", solution: "Continue with ML-only; maintain local cache + replicas" },
  { concern: "Regional policy update", solution: "Version policies with effective dates; hot-reload every 60s" },
];



const commonApiErrors = buildApiErrors(["queue"], []);
export const content: ProblemContent = {
  slug: "81-content-moderation-system",
  category: "security-trust",
  difficulty: "hard",
  companies: ["Meta","ByteDance","Google","Twitter"],
  apiErrorDomains: ["queue"],
  relatedConcepts: ["17-message-queues-fundamentals","20-stream-processing-basics","31-system-design-interview-patterns","04-scaling-0-to-1m-users"],
  seniorDepth: {
  "slug": "81-content-moderation-system",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch50": "Show domain depth beyond the baseline: async pipelines, consistency semantics, and operational SLOs.",
    "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  "preamble": {
    "prompt": "Design Content Moderation System.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Multi-modal detection (text, image, video), ML classifier + human review queue, Appeal flow?",
        "why": "Forces scope negotiation — senior candidates trim before drawing boxes."
      },
      {
        "question": "What scale should we design for — DAU, QPS, data volume?",
        "why": "Drives every capacity decision; shows structured thinking."
      },
      {
        "question": "What are the read vs write patterns on the critical path?",
        "why": "Determines caching, DB choice, and replication topology."
      },
      {
        "question": "What consistency and durability guarantees are required?",
        "why": "Separates strong-consistency paths from eventual ones — a senior differentiator."
      }
    ],
    "inScope": [
      "Multi-modal detection (text, image, video)",
      "ML classifier + human review queue",
      "Appeal flow",
      "False positive handling",
      "Latency vs accuracy trade-off",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Detailed frontend/UI pixel implementation",
      "Org structure, staffing, and hiring plan"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for content moderation system in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design Multi-modal detection (text, image, video)?",
      "answer": "Multi-modal detection (text, image, video): When designing multi-modal detection (text, image, video) in content moderation system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare multi-modal detection (text, image, video) to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design ML classifier + human review queue?",
      "answer": "ML classifier + human review queue: ML classifier → policy rules → human queue for borderline. Action: remove, flag, shadow-ban. Audit trail + appeal workflow.",
      "level": "senior"
    },
    {
      "question": "How would you design appeal flow?",
      "answer": "appeal flow: When designing appeal flow in content moderation system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare appeal flow to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design false positive handling?",
      "answer": "false positive handling: rules for hard blocks (velocity, geo impossibility); ML for score-based review queue. Graph edges link devices/cards/merchants — ring detection via connected components. Optimize for precision on auto-decline (false positive = lost customer). Human review SLA for borderline scores. Never train on PII in logs.",
      "level": "staff"
    },
    {
      "question": "How would you design latency vs accuracy trade-off?",
      "answer": "latency vs accuracy trade-off: When designing latency vs accuracy trade-off in content moderation system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare latency vs accuracy trade-off to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core content moderation system flows. Optimize for shipping speed and correctness over scale.",
      "components": [
        "Single region",
        "Primary DB + Redis cache",
        "Synchronous core path",
        "Basic monitoring"
      ],
      "trigger": "p99 latency exceeds SLO or DB CPU sustained above 70%"
    },
    {
      "phase": "Phase 2: Growth (100K to 10M users)",
      "description": "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      "components": [
        "Read replicas or CQRS",
        "Message queue for async work",
        "CDN / edge caching",
        "Service-level SLOs"
      ],
      "trigger": "Hot keys, fan-out bottlenecks, or ops toil from manual scaling"
    },
    {
      "phase": "Phase 3: Scale (10M+ users)",
      "description": "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      "components": [
        "Database sharding / partitioning",
        "Multi-region replication",
        "Auto-scaling + chaos testing",
        "Dedicated platform/SRE ownership"
      ],
      "trigger": "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Core user-facing availability",
        "target": "99.95%",
        "rationale": "Budget for planned maintenance + unplanned failures without user-visible outage."
      },
      {
        "metric": "p99 latency (critical path)",
        "target": "Problem-specific — state target early and tie to capacity math",
        "rationale": "Interview credibility comes from connecting SLO to architecture choices."
      },
      {
        "metric": "Error rate (5xx)",
        "target": "< 0.1%",
        "rationale": "Distinguishes transient blips from systemic failure requiring rollback."
      },
      {
        "metric": "Data durability",
        "target": "99.999999999% (11 nines) for committed writes",
        "rationale": "Define which operations require fsync/quorum vs async replication."
      }
    ],
    "incidents": [
      {
        "scenario": "Primary database unavailable",
        "detection": "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        "mitigation": "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists"
      },
      {
        "scenario": "Traffic spike (10× normal)",
        "detection": "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        "mitigation": "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations"
      },
      {
        "scenario": "Bad deploy causing elevated errors",
        "detection": "Canary metric regression, error budget burn, deployment correlation",
        "mitigation": "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility"
      }
    ],
    "costDrivers": [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off"
    ],
    "multiRegion": "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly."
  }
} as any,
  title: "Design a Content Moderation System",
  order: 81,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Multi-modal moderation</strong>: Moderate text, images, video, and audio content</li>
          <li><strong>Real-time scoring</strong>: Score content for violations before or immediately after publishing</li>
          <li><strong>Policy engine</strong>: Configurable rules per content type, region, and community standards</li>
          <li><strong>Violation categories</strong>: Hate speech, nudity/NSFW, violence/gore, spam, misinformation, harassment, copyright, CSAM</li>
          <li><strong>Action framework</strong>: Auto-remove (high confidence), auto-flag for review (medium), allow (low risk)</li>
          <li><strong>Human review queue</strong>: Prioritized queue for flagged content with analyst tooling</li>
          <li><strong>Appeals</strong>: Users can appeal moderation decisions</li>
          <li><strong>User reporting</strong>: Users report content; reports feed into moderation pipeline</li>
          <li><strong>Audit trail</strong>: Every moderation decision logged with reason, model version, reviewer</li>
          <li><strong>Feedback loop</strong>: Reviewer decisions retrain ML models</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Pre-publish moderation in &lt; 500 ms (text); &lt; 5 seconds (image); &lt; 30 seconds (video)</li>
          <li><strong>High Recall</strong>: Catch &gt; 99.5% of CSAM, &gt; 95% of hate speech</li>
          <li><strong>Acceptable Precision</strong>: False positive rate &lt; 5%</li>
          <li><strong>Scale</strong>: 500M+ posts/day, 100M+ images/day, 10M+ videos/day</li>
          <li><strong>Availability</strong>: 99.99%</li>
          <li><strong>Regional Compliance</strong>: Different rules per country</li>
          <li><strong>Reviewer Wellbeing</strong>: Limit harmful content exposure; rotate, counsel</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <CapacityTable rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Text Moderation Pipeline</h3>
            <CodeBlock language="text" code={`Layer 1: Keyword/Regex Filter (< 1ms)
  Bloom filter + Aho-Corasick for known bad terms
  Catches: obvious slurs, known spam phrases

Layer 2: ML Text Classifier (< 50ms)
  Fine-tuned BERT/DistilBERT
  Multi-label: P(hate_speech), P(harassment), P(spam), P(violence)
  Batch of 32 texts on GPU in ~50ms = 1.5ms per text

Layer 3: LLM-based Analysis (borderline cases only, < 2s)
  Only if Layer 2 score is 0.3-0.7
  Expensive: ~$0.01 per text -> only 10% of traffic

Layer 4: Context Enrichment
  User's history, conversation context, community norms`} />
          </section>
          <section>
            <h3>Image Moderation Pipeline</h3>
            <CodeBlock language="text" code={`Step 1: Hash matching - PhotoDNA / pHash (< 10ms)
  Compare against known illegal content database (CSAM, terrorism)
  Match found -> IMMEDIATE removal + report to NCMEC

Step 2: ML Classification (< 200ms)
  EfficientNet/ResNet-50 fine-tuned on moderation data
  P(nudity), P(violence), P(hate_symbol), P(drugs), P(gore)
  If P(minor) > 0.5 AND P(nudity) > 0.5 -> escalate to CSAM team

Step 3: OCR + Text Moderation (for text in images)

Step 4: Object Detection (YOLO/Faster-RCNN)
  Weapons, flags/symbols associated with extremism`} />
          </section>
          <section>
            <h3>Video Moderation Pipeline</h3>
            <CodeBlock language="text" code={`Approach: Sample + Classify (not every frame)

Step 1: Extract key frames (every 2 seconds) + audio track
  10-min video -> 300 frames + audio

Step 2: Run image moderation on each key frame (parallel)

Step 3: Audio moderation
  Speech-to-text -> text pipeline; gunshots/screams detection; copyright matching

Optimization - Prioritized Scanning:
  First pass: sample 10 frames -> quick assessment
  If clean -> low-priority full scan later
  If flagged -> immediately scan all 300 frames
  Result: 90% of videos need only 10 frames analyzed`} />
          </section>
          <section>
            <h3>Policy Engine: Regional Compliance</h3>
            <CodeBlock language="text" code={`Same content may be legal in one country and illegal in another.

Implementation:
  Policy rules configurable per: country, content type, user age, community type
  On moderation: apply model scores against regional thresholds
  Geo-restricted removal: content removed in Germany but visible in US`} />
          </section>
          <section>
            <h3>Human Review Queue: Prioritization</h3>
            <CodeBlock language="text" code={`5M flagged items/day. 15K reviewers. Not all items equal priority.

Priority scoring:
  priority = severity_weight x reach x time_sensitivity

  severity: CSAM=1000, Violence=100, Hate=50, Nudity=30, Spam=10
  reach: Viral 10x, Regular 1x, Private 0.5x
  time: Going viral 10x, Steady 1x, Old 0.5x

Queue: Redis sorted set ZADD review_queue {priority} {content_id}
Reviewer dequeues: ZPOPMAX review_queue`} />
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Score Content (Pre-Publish)</h3>
            <CodeBlock language="http" code={`POST /api/v1/moderation/score
{
  "content_id": "post-uuid",
  "content_type": "text",
  "text": "This is the post content...",
  "user_id": "user-uuid",
  "region": "US",
  "community_id": "comm-uuid"
}
Response:
{
  "decision": "allow",
  "scores": { "hate_speech": 0.05, "spam": 0.02, "violence": 0.01 },
  "flags": [], "review_required": false
}`} />
          </section>
          <section>
            <h3>Report Content</h3>
            <CodeBlock language="http" code={`POST /api/v1/moderation/report
{ "content_id": "post-uuid", "reporter_id": "user-uuid",
  "reason": "hate_speech", "details": "Contains racial slurs" }
-> { "report_id": "rpt-uuid", "status": "received" }`} />
          </section>
          <section>
            <h3>Review Decision & Appeal</h3>
            <CodeBlock language="http" code={`POST /api/v1/moderation/review/{content_id}/decide
{ "reviewer_id": "...", "decision": "remove",
  "violation_category": "hate_speech", "notes": "..." }
-> { "decision_id": "...", "action_taken": "removed" }

POST /api/v1/moderation/appeal
{ "content_id": "post-uuid", "user_id": "user-uuid",
  "reason": "This is a news quote, not hate speech" }
-> { "appeal_id": "app-uuid", "status": "under_review" }`} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
          </section>

        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section>
            <h3>PostgreSQL: Moderation Decisions & Policies</h3>
            <CodeBlock language="sql" code={`CREATE TABLE moderation_decisions (
    decision_id UUID PRIMARY KEY, content_id UUID NOT NULL,
    content_type ENUM('text','image','video','audio') NOT NULL,
    user_id UUID NOT NULL, auto_scores JSONB,
    auto_decision ENUM('allow','review','remove'),
    final_decision ENUM('allow','remove','restrict','warning'),
    violation_category VARCHAR(50), reviewer_id UUID,
    policy_version VARCHAR(20), model_version VARCHAR(20),
    region VARCHAR(10), appealed BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW(), decided_at TIMESTAMPTZ
);

CREATE TABLE moderation_policies (
    policy_id UUID PRIMARY KEY, region VARCHAR(10) NOT NULL,
    content_type VARCHAR(20) NOT NULL,
    violation_category VARCHAR(50) NOT NULL,
    auto_remove_threshold DECIMAL(4,3) DEFAULT 0.90,
    review_threshold DECIMAL(4,3) DEFAULT 0.30,
    enabled BOOLEAN DEFAULT TRUE, effective_from TIMESTAMPTZ,
    UNIQUE (region, content_type, violation_category, effective_from)
);`} />
          </section>
          <section>
            <h3>Redis: Real-Time State</h3>
            <CodeBlock language="text" code={`review_queue:{category}  -> Sorted Set { content_id: priority_score }
user_trust:{user_id}     -> FLOAT (0.0 = untrusted, 1.0 = highly trusted)
strikes:{user_id}        -> INT
mod_score:{content_hash} -> JSON (scores) TTL: 3600`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />
          <section>
            <h3>Handling Viral Harmful Content</h3>
            <CodeBlock language="text" code={`Scenario: Terrorist attack live-streamed. Video going viral in real-time.

Response playbook:
  1. CSAM/terrorism hash match -> immediate auto-removal
  2. Hash all known copies (perceptual hash survives re-encoding)
  3. Block ALL uploads that match hash within 10 seconds
  4. ML model: flag visually similar content
  5. Keyword filters: block titles/descriptions referencing the event
  6. Rate limit new account uploads
  7. Human review: "war room" mode

Prevention: shared industry hash databases (GIFCT, PhotoDNA/NCMEC)`} />
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Frame as a multi-modal pipeline with different latency budgets: text (&lt; 500 ms), image (&lt; 5 s), video (sampled key frames, not every frame).</li>
              <li>Describe tiered filtering: Bloom filter + regex → ML classifier (BERT) → LLM for borderline cases only — cost scales with uncertainty, not volume.</li>
              <li>Image path: PhotoDNA hash match for CSAM first (immediate removal + NCMEC report), then CV classification for nudity/violence/gore.</li>
              <li>Three-way action framework: auto-remove (high confidence), auto-flag for human review (medium), allow (low risk) — thresholds differ per violation category.</li>
              <li>Prioritize the human review queue with <code>severity × reach × time_sensitivity</code> in a Redis sorted set — 5M flagged items/day cannot be FIFO.</li>
              <li>Hybrid pre-publish vs post-publish routing: strict for new/low-trust users, async for established accounts with high trust scores.</li>
              <li>Common pitfall: using the same ML threshold for CSAM and spam — CSAM demands maximum recall at any precision cost; spam tolerates false positives.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>Pre-Publish vs Post-Publish Moderation</h3>
            <CodeBlock language="text" code={`Pre-publish: moderate BEFORE content is visible
  ✓ Harmful content never seen
  ✗ Adds latency (500ms text, 5s image, 30s video)
  Use for: high-risk content types

Post-publish: publish immediately, moderate async
  ✓ Zero latency
  ✗ Harmful content visible for seconds-to-minutes
  Use for: low-risk users with trust score > 0.8

Hybrid (recommended):
  New users/low trust: pre-publish (stricter)
  Established users/high trust: post-publish (faster)`} />
          </section>
          <section>
            <h3>Model Accuracy vs Coverage (Precision-Recall)</h3>
            <CodeBlock language="text" code={`Threshold = 0.95: Precision 99%, Recall 70%
Threshold = 0.70: Precision 85%, Recall 95%

Different thresholds per category:
  CSAM: threshold 0.50 (maximize recall at all costs)
  Spam: threshold 0.80 (false positives acceptable)
  Hate speech: threshold 0.90 (context matters)
  Nudity: threshold 0.85

Principle: the higher the harm of a false negative, the lower the threshold.`} />
          </section>
          <section>
            <h3>Cost of Moderation at Scale</h3>
            <CodeBlock language="text" code={`ML inference costs (per day):
  Text: 500M x $0.0001 = $50K
  Images: 100M x $0.001 = $100K
  Videos: 10M x $0.01 = $100K
  LLM (borderline): 50M x $0.01 = $500K
  Total ML: ~$750K/day = ~$274M/year

Human review: 15K reviewers x $15/hr x 8hr = $1.8M/day

Optimized cost: ~$150-200M/year (vs $900M+ without optimization)
  Trust-based routing, efficient models, tiered approach, hash matching`} />
          </section>
        </div>
      ),
    },
  ],
};
