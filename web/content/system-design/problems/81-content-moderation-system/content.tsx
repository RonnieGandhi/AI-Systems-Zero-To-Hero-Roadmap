import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import Link from "@/components/link";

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

const kafkaEventDesign = `Topic: moderation-requests
  Partitions: 128
  Partition key: content_type (text, image, video, audio pipelines)
  Retention: 7 days

Topic: moderation-decisions
  Partition key: content_id

Consumer groups (moderation-requests):
  1. text-pipeline: Bloom filter -> BERT -> LLM borderline scoring
  2. image-pipeline: PhotoDNA (mandatory) -> EfficientNet -> OCR -> text pipeline
  3. video-pipeline: key frame extract -> image pipeline per frame + Whisper STT

Consumer groups (moderation-decisions):
  1. user-notification: removal reason + appeal link
  2. model-feedback: reviewer decisions -> weekly ML retrain
  3. strike-service: progressive enforcement (warn -> ban)
  4. analytics: ClickHouse precision/recall, review time, model drift

Sync path: content hidden pending review; auto-allow < 0.3 score immediately
DLQ: moderation-requests-dlq; CSAM hits bypass queue -> immediate auto-remove`;
export const content: ProblemContent = {
  slug: "81-content-moderation-system",
  quickCard: {
    kind: "hld",
    archetype: "A tiered cascade where cost scales with uncertainty. Cheap hash and keyword checks run first, GPU models next, and only about 1% of items reach human reviewers.",
    decisions: [
      { choice: "PhotoDNA hash match before any image ML", why: "A known CSAM hit takes under 10 ms, triggers immediate removal and an NCMEC report, and spends none of the ML latency budget." },
      { choice: "Four text layers with the LLM only on scores of 0.3 to 0.7", why: "Bloom filter plus Aho-Corasick, then DistilBERT, clear most traffic. The LLM costs about $0.01 per text, so it sees only borderline cases." },
      { choice: "Pre-publish for new users, post-publish for trusted ones", why: "A trust score above 0.8 buys zero publish latency. New or low-trust accounts pay the extra latency for safety." },
      { choice: "Redis sorted set ranked by severity x reach x time_sensitivity", why: "5M flagged items a day cannot go FIFO. `ZPOPMAX review_queue` gives each reviewer the fastest-spreading harm first." },
    ],
    numbers: [
      { label: "items moderated per day", value: "610M" },
      { label: "text items scored per second", value: "~6K" },
      { label: "human review cases per day", value: "5M" },
      { label: "human reviewers", value: "~15K" },
    ],
    failures: [
      { what: "Model precision drops after a retrain", fix: "A 3x spike in auto-remove rate trips a circuit breaker that sends every decision to review, and the previous model version is rolled back." },
      { what: "Review backlog passes 48 hours", fix: "Raise ML thresholds to shrink the borderline set, activate a surge reviewer pool, and temporarily cut the video sampling rate." },
      { what: "The PhotoDNA hash database is unreachable", fix: "Continue ML-only with a local hash cache replica, and fail-close image uploads for new accounts." },
    ],
    followUps: [
      "A terror video is going viral and being re-encoded by uploaders. How do you stop every copy?",
      "Review volume grows 10x while the 15K reviewers stay fixed. What do you change first?",
      "The same hate speech score is legal in the US but illegal in Germany. How does the policy engine handle it?",
    ],
  },
  category: "security-trust",
  difficulty: "hard",
  companies: ["Meta", "ByteDance", "Google", "Twitter"],
  apiErrorDomains: ["queue"],
  relatedConcepts: ["17-message-queues-fundamentals", "20-stream-processing-basics", "31-system-design-interview-patterns", "04-scaling-0-to-1m-users"],
  seniorDepth: {
    "slug": "81-content-moderation-system",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "Tiered pipeline of regex, then ML, then a human queue. Text < 50ms, image < 200ms, video sampled.",
      "arch50": "610M items/day, ~1% to human review (5M cases, 15K reviewers). Fail-close new accounts.",
      "arch75": "Multi-modal fusion, regional policy versions, appeal workflow with audit trail."
    },
    "preamble": {
      "prompt": "Design a content moderation system processing 500M text posts, 100M images, and 10M videos per day, with ML classifiers routing ~1% (5M items) to 15K human reviewers.",
      "clarifyingQuestions": [
        {
          "question": "Pre-publish blocking or post-publish async review?",
          "why": "Text can block in 50ms; video at 120/sec needs async with takedown, requiring a different architecture."
        },
        {
          "question": "Fail-open or fail-close when moderation service is down?",
          "why": "Fail-close blocks new posts (safe); fail-open for trusted users avoids platform freeze."
        },
        {
          "question": "Regional policy differences (EU hate speech vs US First Amendment)?",
          "why": "Policy engine must version rules per jurisdiction; hot-reload every 60s."
        },
        {
          "question": "Appeal flow in scope? What's the SLA for human review?",
          "why": "5M human review cases/day needs priority queue; appeals add 20% volume."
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
        "500M text posts, 100M images, 10M videos per day (~610M items total)",
        "~1% routed to human review (5M cases/day across 15K reviewers)",
        "Text moderation < 100ms sync on publish path; image/video async within SLA"
      ]
    },
    "probes": [
      {
        "question": "How would you design Multi-modal detection (text, image, video)?",
        "answer": "Invariant: harmful content removed before reaching users. Text passes a Bloom filter (< 1ms) and then a DistilBERT batch on GPU (50ms for 32 texts). Image passes a PhotoDNA hash (< 10ms) and then EfficientNet (200ms). Video: sample key frames every 2s (300 frames/10min), parallel image pipeline. ~6K text/sec, ~1.2K images/sec, ~120 videos/sec. Alert on GPU queue depth. Alternative (single model for all modalities) misses modality-specific signals.",
        "level": "senior"
      },
      {
        "question": "How would you design ML classifier + human review queue?",
        "answer": "Invariant: borderline content gets human eyes, obvious violations auto-actioned. Score thresholds: > 0.9 auto-remove, 0.3 to 0.7 into the human queue, < 0.3 approve. Priority queue by severity x virality (engagement velocity). 5M cases/day ÷ 15K reviewers = ~333 cases/reviewer/day. SLA: 4 hours for priority-1. Audit trail on every decision.",
        "level": "senior"
      },
      {
        "question": "How would you design appeal flow?",
        "answer": "Invariant: wrongly removed content is restored within 48 hours. The user submits an appeal, which goes to a separate reviewer pool (not the original reviewer). Appeal queue prioritized by account age and prior false-positive rate. If appeal upheld, restore content + train classifier on false positive. Track appeal overturn rate per reviewer; > 10% triggers retraining.",
        "level": "senior"
      },
      {
        "question": "How would you design false positive handling?",
        "answer": "Invariant: legitimate content is never silently removed without recourse. Circuit breaker: if auto-remove rate spikes 3x baseline, switch all decisions to 'review' mode. Shadow-ban only for spam (reversible). Monitor precision/recall daily; auto-rollback model if precision drops > 5%. User 'this was a mistake' feedback feeds active learning pipeline.",
        "level": "staff"
      },
      {
        "question": "How would you design latency vs accuracy trade-off?",
        "answer": "Invariant: text blocks before publish (< 100ms); video reviewed async. Text: sync path through Layers 1 and 2 only; Layer 3 LLM only for 10% borderline cases. Image: sync for hash match (CSAM = immediate), async ML for rest. Video: publish first, review within 30 min; demote if flagged. At 6K text/sec, adding LLM to all traffic adds $5K/hour and 2s latency.",
        "level": "staff"
      },
      {
        "question": "What is the first thing that breaks as traffic grows 10x?",
        "answer": "Human review queue: 5M cases/day becomes 50M, while 15K reviewers can handle ~5M max. Fix: raise auto-action thresholds temporarily, auto-adjust ML thresholds to reduce borderline volume, and surge contractor reviewers. Alert on queue depth > 24-hour backlog.",
        "level": "senior"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: Text-only MVP",
        "description": "Keyword filter + single ML classifier for text. Manual review queue in admin UI. No image/video.",
        "components": [
          "Aho-Corasick keyword filter",
          "DistilBERT text classifier",
          "PostgreSQL review queue",
          "Admin review UI"
        ],
        "trigger": "Platform adds image/video uploads"
      },
      {
        "phase": "Phase 2: Multi-modal at scale",
        "description": "GPU inference fleet for text/image, video frame sampling. Policy engine with regional rules. 15K reviewer workforce.",
        "components": [
          "GPU inference cluster",
          "PhotoDNA hash database",
          "Video frame extractor",
          "Priority review queue"
        ],
        "trigger": "Review backlog exceeds 24 hours or false-positive rate spikes"
      },
      {
        "phase": "Phase 3: Active learning and appeals",
        "description": "Appeal workflow, model auto-retraining on corrections, regional policy versioning. LLM for nuanced borderline cases only.",
        "components": [
          "Appeal review pipeline",
          "Active learning feedback loop",
          "Regional policy hot-reload",
          "LLM borderline analyzer"
        ],
        "trigger": "Regulatory audit or appeal overturn rate exceeds threshold"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Text moderation latency p99",
          "target": "< 100ms",
          "rationale": "6K text/sec on publish path; users wait for post confirmation"
        },
        {
          "metric": "Image moderation latency p99",
          "target": "< 500ms",
          "rationale": "1.2K images/sec; hash check sync, ML async acceptable"
        },
        {
          "metric": "Human review SLA (priority-1)",
          "target": "< 4 hours",
          "rationale": "5M cases/day across 15K reviewers"
        },
        {
          "metric": "CSAM detection",
          "target": "100% hash match, < 1 min report to NCMEC",
          "rationale": "Legal requirement; PhotoDNA match is immediate block + report"
        }
      ],
      "incidents": [
        {
          "scenario": "ML model precision drops after retrain",
          "detection": "Auto-remove rate spikes 3x; user appeal rate > 10%",
          "mitigation": "Auto-rollback to previous model version; switch to review-only mode; circuit breaker on auto-remove"
        },
        {
          "scenario": "Review queue backlog exceeds 48 hours",
          "detection": "Queue depth alert; reviewer throughput below intake rate",
          "mitigation": "Raise ML threshold to reduce borderline cases; activate surge reviewer pool; temporarily reduce video sampling rate"
        },
        {
          "scenario": "Hash database (PhotoDNA) unavailable",
          "detection": "Hash lookup failures; fallback to ML-only path",
          "mitigation": "Continue ML classification; maintain local hash cache replica; fail-close on image upload for new accounts"
        }
      ],
      "costDrivers": [
        "GPU inference fleet (text + image classifiers at 6K + 1.2K/sec)",
        "Human reviewer workforce (15K reviewers x cost per case)",
        "LLM API costs for borderline text analysis (~10% of 500M posts/day)",
        "PhotoDNA hash database licensing and storage"
      ],
      "multiRegion": "ML models deployed per region for latency; policy rules versioned per jurisdiction (EU, US, APAC). Human reviewers assigned by language and regional policy expertise. Hash database replicated globally for CSAM detection."
    }
  },
  title: "Design a Content Moderation System",
  order: 81,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by confirming which content modalities are in scope, including text, image, video, and audio. Ask whether pre-publish blocking or post-publish review applies to each, and whether regional policy differences matter, connecting to our broader <Link prefetch={false} href="/system-design/problems/75-fraud-detection-system" className="content-internal-link">Fraud Detection System</Link> patterns for abusive actors.</p>
          <ul>
            <li><strong>Multi-modal moderation</strong>: Moderate text, images, video, and audio content</li>
            <li><strong>Real-time scoring</strong>: Score content for violations before or immediately after publishing</li>
            <li><strong>Policy engine</strong>: Configurable rules per content type, region, and community standards</li>
            <li><strong>Violation categories</strong>: Hate speech, nudity/NSFW, violence/gore, spam, misinformation, harassment, copyright, CSAM</li>
            <li><strong>Action framework</strong>: Auto-remove (high confidence), auto-flag for review (medium), allow (low risk)</li>
            <li><strong>Human review queue</strong>: Prioritized queue for flagged content with analyst tooling, backed by the asynchronous streaming patterns from <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues Fundamentals</Link></li>
            <li><strong>Appeals</strong>: Users can appeal moderation decisions</li>
            <li><strong>User reporting</strong>: Users report content; reports feed into moderation pipeline</li>
            <li><strong>Audit trail</strong>: Every moderation decision logged with reason, model version, reviewer</li>
            <li><strong>Feedback loop</strong>: Reviewer decisions retrain ML models</li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will care most about recall on harmful content and cost-efficient tiered filtering. CSAM and hate speech demand high recall; only ~1% of volume should reach human reviewers.</p>
          <ul>
            <li><strong>Low Latency</strong>: Pre-publish moderation in &lt; 500 ms (text); &lt; 5 seconds (image); &lt; 30 seconds (video)</li>
            <li><strong>High Recall</strong>: Catch &gt; 99.5% of CSAM, &gt; 95% of hate speech</li>
            <li><strong>Acceptable Precision</strong>: False positive rate &lt; 5%</li>
            <li><strong>Scale</strong>: 500M+ posts/day, 100M+ images/day, 10M+ videos/day</li>
            <li><strong>Availability</strong>: 99.99%</li>
            <li><strong>Regional Compliance</strong>: Different rules per country</li>
            <li><strong>Reviewer Wellbeing</strong>: Limit harmful content exposure; rotate, counsel</li>
          </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <p>Run this math before you size GPU pools. Posts, images, and videos per day tell you pipeline throughput; the human review queue at ~1% of volume drives analyst staffing.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: pre-publish vs post-publish differs by modality; text can block in 200ms while video needs async frame sampling.</p>
          </div>

          <p>
            Walk your interviewer through the tiered cascade first. Content enters modality-specific pipelines as soon as a user publishes: text runs synchronously on the
            publish path (&lt; 100 ms), while images and video publish first and review asynchronously. Each pipeline
            applies a tiered filter: cheap rules first, GPU classifiers second, and human reviewers last, ensuring cost scales
            with uncertainty rather than raw volume.
          </p>
          <p>
            A shared policy engine applies regional thresholds before any action fires. At 610M items/day with only ~1%
            routed to 15K human reviewers, the diagram below shows how auto-remove, auto-flag, and allow decisions branch
            from a single scoring API without blocking the entire platform on ML latency.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            Moderation is not a single monolithic model; it is a cascade of increasingly thorough checks gated by confidence scores.
            Text blocks publish; images and video go live first and get reviewed within SLA. The pipelines below share
            a policy engine and audit trail but route to separate GPU pools and human queues because each modality has a
            different latency budget and failure mode.
          </p>
          <section>
            <h3>Text Moderation Pipeline</h3>
            <p>
              Text is the highest-volume path (~6K/sec) and the only one that blocks publish. Layers 1 and 2 handle 90% of
              traffic in under 50 ms; Layer 3 LLM analysis runs only on borderline scores (0.3 to 0.7) where context
              matters and a false positive would silence legitimate speech.
            </p>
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
            <p>
              Images demand a hash-first strategy: PhotoDNA matches against known CSAM databases in under 10 ms and
              trigger immediate removal plus NCMEC reporting without consuming any ML latency budget. Only after the
              hash check passes does the CV classifier score nudity, violence, and hate symbols; OCR catches text
              embedded in memes that bypass the text pipeline entirely.
            </p>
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
            <p>
              Full-frame analysis of a 10-minute video would require 18,000 image inferences, which is far too expensive at
              120 videos/sec. The pipeline samples key frames every 2 seconds and runs the image classifier in parallel,
              similar to the ingestion and chunking techniques in a <Link prefetch={false} href="/system-design/problems/60-video-transcoding-pipeline" className="content-internal-link">Video Transcoding Pipeline</Link>,
              with a prioritized scan that expands to all frames only when early samples flag risk.
            </p>
            <CodeBlock language="text" code={`Approach: Sample + Classify (not every frame)

Step 1: Extract key frames (every 2 seconds) + audio track
  10-min video -> 300 frames + audio

Step 2: Run image moderation on each key frame (parallel)
  First pass: sample 10 frames -> quick assessment
  If clean -> low-priority full scan later
  If flagged -> immediately scan all 300 frames
  Result: 90% of videos need only 10 frames analyzed

Step 3: Audio moderation
  Speech-to-text -> text pipeline; gunshots/screams detection; copyright matching`} />
          </section>
          <section>
            <h3>Policy Engine: Regional Compliance</h3>
            <p>
              ML scores are raw probabilities; the policy engine maps them to actions using jurisdiction-specific
              thresholds. The same hate-speech score might auto-remove in Germany but only flag for review in the US;
              geo-restricted removal lets content stay visible where local law permits it.
            </p>
            <CodeBlock language="text" code={`Same content may be legal in one country and illegal in another.

Implementation:
  Policy rules configurable per: country, content type, user age, community type
  On moderation: apply model scores against regional thresholds
  Geo-restricted removal: content removed in Germany but visible in US`} />
          </section>
          <section>
            <h3>Human Review Queue: Prioritization</h3>
            <p>
              Five million flagged items per day cannot be FIFO, since a viral CSAM clip and a borderline spam post would compete
              for the same 15K reviewers. Priority scoring weights severity, reach, and time sensitivity so the queue
              surfaces harm that spreads fastest, not content that arrived first.
            </p>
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
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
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
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Multi-modal pipeline with different latency per type (5 min)</li>
                  <li>Tiered filtering: Bloom and regex first, then the ML classifier (6 min)</li>
                  <li>Image path: PhotoDNA hash match for CSAM first (5 min)</li>
                  <li>Three-way action: auto-remove, review queue, allow (5 min)</li>
                  <li>Human review queue prioritized by severity x reach (4 min)</li>
                </ul>
              </li>
              <li>Frame as a multi-modal pipeline with different latency budgets: text (&lt; 500 ms), image (&lt; 5 s), video (sampled key frames, not every frame).</li>
              <li>Describe tiered filtering: Bloom filter + regex to ML classifier (BERT) to LLM for borderline cases only, ensuring cost scales with uncertainty rather than volume.</li>
              <li>Image path: PhotoDNA hash match for CSAM first (immediate removal + NCMEC report), then CV classification for nudity/violence/gore.</li>
              <li>Three-way action framework: auto-remove (high confidence), auto-flag for human review (medium), allow (low risk), with thresholds tailored per violation category.</li>
              <li>Prioritize the human review queue with <code>severity x reach x time_sensitivity</code> in a Redis sorted set, because 5M flagged items/day cannot be processed FIFO.</li>
              <li>Hybrid pre-publish vs post-publish routing: strict for new/low-trust users, async for established accounts with high trust scores.</li>
              <li>Common pitfall: using the same ML threshold for CSAM and spam; CSAM demands maximum recall at any precision cost, whereas spam tolerates false positives.</li>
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
            <p>Moderation trades user experience against safety, balancing pre-publish blocking against post-publish takedown latency.</p>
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
