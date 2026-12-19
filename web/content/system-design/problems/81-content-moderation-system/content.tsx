import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, Formula, FormulaList, FlowList } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Text posts / day", calculation: "Given", value: "500M" },
  { metric: "Images / day", calculation: "Given", value: "100M" },
  { metric: "Videos / day", calculation: "Given", value: "10M" },
  { metric: "Total items / day", calculation: "500M + 100M + 10M", value: "610M" },
  { metric: "Text items / sec (average)", calculation: "500M ÷ 86,400 = 5,787, which we round to 6K. A 2x peak factor (an assumption) gives about 12K", value: "~6K" },
  { metric: "Images / sec (average)", calculation: "100M ÷ 86,400 = 1,157, which we round to 1.2K. Peak at 2x is about 2.4K", value: "~1.2K" },
  { metric: "Videos / sec (average)", calculation: "10M ÷ 86,400 = 116, which we round to 120. Peak at 2x is about 240", value: "~120" },
  { metric: "Video frames scored / sec", calculation: "Assume 10-minute videos at one key frame per 2 s (300 frames). 90% of videos score only 10 frames and 10% score all 300, so the mean is 39 frames per video. 120 videos x 39", value: "~4.7K" },
  { metric: "Image-model inferences / sec", calculation: "1.2K images + 4.7K video frames", value: "~5.9K" },
  { metric: "Text sent to the LLM / day", calculation: "About 10% of 500M text posts fall in the 0.3 to 0.9 score band (an assumption)", value: "50M" },
  { metric: "Human review cases / day", calculation: "Given. 5M ÷ 610M is about 0.8% of all items. User appeals add roughly 20%, or 1M", value: "5M (+1M appeals)" },
  { metric: "Human reviewers", calculation: "Given. 5M ÷ 15K = 333 cases each per day. With an 8-hour shift (28,800 s) that is about 86 s per case, or 72 s if the same reviewers also had to absorb the 1M appeals", value: "~15K" },
  { metric: "Text GPUs (assumption)", calculation: "A batch of 32 texts takes about 50 ms, so one GPU serves about 640 texts/s. 12K peak ÷ 640", value: "~19 GPUs" },
  { metric: "Image GPUs (assumption)", calculation: "Assume 500 inferences/s per GPU, so 5.9K ÷ 500 is 12 on average. A 2x peak gives", value: "~24 GPUs" },
];

const ftRows = [
  { concern: "Moderation service down", solution: "Fail-close for new and low-trust accounts, so their posts wait or are rejected. Fail-open for trusted users with a scan backlog that is drained on recovery. The CSAM hash check runs from a local replica and is never skipped" },
  { concern: "ML model degradation", solution: "Score a golden set and a daily reviewer-audited sample. Roll back automatically if auto-removal precision falls more than 5 points" },
  { concern: "Review queue backlog", solution: "Alert at a 24-hour backlog. Past 48 hours, raise thresholds on low-severity categories, activate the surge reviewer pool, and cut the video sampling rate" },
  { concern: "False positive spike", solution: "Circuit breaker: if the auto-remove rate reaches 3x its baseline, send every decision to review and roll the model back" },
  { concern: "Hash database unavailable", solution: "Serve hash checks from the local replica on every ingest node, continue with ML only, and fail-close image uploads for new accounts" },
  { concern: "Bad policy push", solution: "Policies are versioned rows with an effective date. A bad row is superseded by a new one, and servers reload within 60 s" },
  { concern: "Reviewer crashes mid-case", solution: "Popping a case from Redis takes a 15-minute lease. A reaper returns expired leases to the queue, so no case is lost" },
  { concern: "Poison message or failing consumer", solution: "After 3 failed attempts a message goes to a dead letter queue and its item falls to human review, never to allow" },
];

const kafkaEventDesign = `# Request topics: one per modality so each pipeline scales on its own.
request_topics:
  moderation-text: { partitions: 64, key: content_id }
  moderation-image: { partitions: 32, key: content_id }
  moderation-video: { partitions: 16, key: content_id }
retention: 7 days
# Partition counts follow consumer parallelism (GPU workers), not bytes.
# A single topic keyed by content_type would use at most 4 partitions (4 key values).

decision_topic:
  name: moderation-decisions
  partitions: 64
  key: content_id # one item's decisions stay ordered
  producers:
    - the three pipelines (automatic)
    - the review tool (human)
    - the appeals service
  consumer_groups:
    user-notification: removal reason, appeal link, statement of reasons
    model-feedback: reviewer decisions into the weekly retrain set
    strike-service: progressive enforcement (warn, restrict, ban)
    analytics: ClickHouse precision, recall, review time, model drift
  # Every consumer dedupes on decision_id because delivery is at least once.

dlq:
  pattern: one per request topic, for example moderation-text-dlq
  policy: After 3 failed attempts a message moves to the DLQ and its item goes to human review.
# CSAM hash hits never use these queues. The upload gateway blocks them synchronously.`;

export const content: ProblemContent = {
  slug: "81-content-moderation-system",
  quickCard: {
    kind: "hld",
    archetype: "A tiered cascade where cost scales with uncertainty. Hash and keyword checks run first, GPU models next, and under 1% of items (5M of 610M a day) reach humans.",
    decisions: [
      { choice: "PhotoDNA hash match before any image ML", why: "A known CSAM hit takes under 10 ms, blocks the upload, starts an NCMEC report, and spends no ML latency." },
      { choice: "LLM only on text scores of 0.3 to 0.9", why: "A keyword filter and DistilBERT settle about 90% of text. At about $0.01 per call the LLM costs $500K a day on 50M texts, not $5M on 500M." },
      { choice: "Pre-publish for new users, post-publish for trusted ones", why: "Trust above 0.8 buys zero publish latency. Low-trust accounts wait up to 5 s for an image and 30 s for a video." },
      { choice: "Redis sorted set ranked by severity x reach x time_sensitivity", why: "5M flagged items a day cannot go FIFO. `ZPOPMAX` serves the fastest-spreading harm first under a 15-minute lease." },
    ],
    numbers: [
      { label: "items moderated per day", value: "610M" },
      { label: "average text items scored per second", value: "~6K" },
      { label: "human review cases per day", value: "5M" },
      { label: "human reviewers", value: "~15K" },
    ],
    failures: [
      { what: "Model precision drops after a retrain", fix: "An auto-remove rate of 3x baseline trips a breaker that sends every decision to review, and the previous model is rolled back." },
      { what: "Review backlog passes 48 hours", fix: "Raise low-severity thresholds to shrink the review band, add a surge reviewer pool, and cut the video sampling rate." },
      { what: "The PhotoDNA hash database is unreachable", fix: "Use the local hash replica, continue ML-only, and fail-close image uploads for new accounts." },
    ],
    followUps: [
      "A terror video is going viral and being re-encoded by uploaders. How do you stop every copy?",
      "Review volume grows 10x while the 15K reviewers stay fixed. What do you change first?",
      "The same hate speech score is legal in the US but illegal in Germany. How does the policy engine cope?",
    ],
  },
  category: "security-trust",
  difficulty: "hard",
  companies: ["Meta", "ByteDance", "Google", "Twitter"],
  apiErrorDomains: ["queue"],
  relatedConcepts: ["17-message-queues-fundamentals", "20-stream-processing-basics", "26-bloom-filter", "35-vector-embeddings-and-ann-search", "37-backpressure-and-load-shedding", "31-system-design-interview-patterns"],
  seniorDepth: {
    slug: "81-content-moderation-system",
    targetLevel: "staff",
    sheetGuidance: {
      arch25:
        "Draw the cascade. Per modality, cheap checks run first (keyword filter, perceptual hash), a GPU classifier second, and humans last. Text decides within 100 ms on the publish path, and every score maps to allow, review or remove through a policy table.",
      arch50:
        "Add the numbers and the queue. 610M items a day is about 6K text, 1.2K image and 120 video items per second on average, video is sampled at one frame per 2 s, and 5M cases a day reach 15K reviewers through a severity x reach x time_sensitivity sorted set with leases.",
      arch75:
        "Go to staff depth with the cost math ($500K a day for the LLM band vs $5M for all text), per-category thresholds, jurisdiction-versioned policy with geo-restricted removal, the retrain circuit breaker, hash propagation for viral re-uploads, and what breaks first at 10x (the human queue, not the GPUs).",
    },
    preamble: {
      prompt:
        "Design the moderation system for a social platform that receives 500M text posts, 100M images and 10M videos per day. Automated classifiers must act on almost everything, no more than about 5M items a day (under 1%) may reach 15K human reviewers, known CSAM must never be served, and removals must be explainable and appealable.",
      clarifyingQuestions: [
        {
          question: "Must content be checked before it is visible, or may it go live and be taken down afterwards?",
          why: "Text can block publish for under 100 ms, but a video takes 30 s or more to score. The answer sets a hybrid: sync for text and hash matches, async with takedown for the rest, and a trust score deciding who waits.",
        },
        {
          question: "When the moderation service is down, do we fail open or fail closed?",
          why: "Failing closed protects users but freezes posting for everyone. Failing open for trusted accounts and closed for new ones keeps the platform up, while the CSAM hash check always runs from a local replica.",
        },
        {
          question: "Do rules differ by country, and how fast must a rule change take effect?",
          why: "Speech that is legal in the US can be illegal in Germany, so thresholds and removal scope (global or geo-restricted) must be versioned per jurisdiction, with a hot-reload target of 60 s.",
        },
        {
          question: "Are appeals and a human review SLA in scope, and how many reviewers do we have?",
          why: "5M cases a day over 15K reviewers is about 86 s per case. Appeals add roughly 1M cases, so the queue needs priorities, leases, a separate appeals pool, and a backlog alarm.",
        },
      ],
      inScope: [
        "Text, image and video pipelines with different latency budgets",
        "Hash matching for known CSAM and terrorist content, with NCMEC reporting",
        "Score bands per category, a policy engine versioned per jurisdiction, and geo-restricted removal",
        "A prioritized human review queue with leases, appeals, and strike-based enforcement",
        "Failure handling: model regressions, queue backlogs, hash service outages",
        "Cost and GPU sizing from the daily volumes",
      ],
      outOfScope: [
        "Training the classifiers and labeling data (we only consume model scores and feed back decisions)",
        "Reviewer tooling pixel design and wellbeing program operations",
        "Recommendation ranking and demotion of borderline but allowed content",
        "Legal strategy and takedown requests from governments",
      ],
      assumptions: [
        "610M items a day (500M text, 100M images, 10M videos). Averages are 6K text, 1.2K image and 120 video items per second, and the design target is a 2x peak",
        "Videos are 10 minutes, sampled at one key frame per 2 s (300 frames). 90% of videos score only 10 frames and 10% score all 300, which averages 39 frames",
        "About 5M cases a day (under 1%) go to 15K reviewers, plus about 1M appeals handled by a separate pool",
        "Illustrative unit costs: text $0.0001, image $0.001, video $0.01, LLM call $0.01, reviewer $15 per hour for 8 hours. These are planning assumptions, not vendor prices",
      ],
    },
    probes: [
      {
        question: "Why a cascade of cheap checks before expensive models, and what does it save?",
        answer:
          "Cost has to scale with uncertainty, not volume. Layer 1 normalizes the text (Unicode folding, leetspeak) and matches a blocklist with a Bloom filter and Aho-Corasick in under 1 ms. A Bloom filter can false-positive, so a hit is confirmed against the exact list before acting. Layer 2 is DistilBERT in batches of 32 at about 50 ms per batch, which is about 1.5 ms and 640 texts per second per GPU, and it settles about 90% of text. Only scores from 0.3 to 0.9 reach the LLM, about 50M texts a day at an assumed $0.01 each, which is $500K a day. Sending all 500M would cost $5M a day, which is about $208K an hour. The failure mode is band drift. If a retrain widens the 0.3 to 0.9 band, LLM spend and latency jump, so we alert when the band's share of traffic leaves 10%. The trade-off is more thresholds to tune, and recall depends on layer 2 not missing, which is why the lower bound is a conservative 0.3.",
        level: "senior",
      },
      {
        question: "How do you guarantee known CSAM is never served, and what happens when the hash service is down?",
        answer:
          "Every image is perceptually hashed at the upload gateway and checked against the hash list before it is stored for serving. PhotoDNA-style hashes survive resizing and re-compression, and the match takes under 10 ms from a replica held in memory on each ingest node. A hit blocks the file, preserves evidence, and starts an NCMEC report, with an internal target of one minute. None of that spends ML latency. If the central hash service is down, ingest nodes keep matching against their local replica, which is stale only for the newest additions, and new accounts are fail-closed because they carry the most risk. Trusted accounts publish and their images are rescanned when the service returns. The classifier path adds a second net. P(minor) above 0.5 together with P(nudity) above 0.5 hides the image at once and escalates to a specialist CSAM team, because for this category we accept false positives to maximize recall.",
        level: "senior",
      },
      {
        question: "A video is 10 minutes long. How do you moderate it without scoring 18,000 frames?",
        answer:
          "A 10-minute video at 30 fps has 18,000 frames, which at 120 videos per second is far too much. We extract one key frame every 2 s, which is 300 frames, plus extra frames at scene changes, and first score only 10 evenly spaced frames. If those are clean, which we assume is 90% of videos, the video is done after 10 frames and the rest are scanned later at low priority. If any frame is flagged, all 300 are scored immediately. That averages 39 frames per video, so about 4.7K frames per second on top of 1.2K images, around 24 GPUs at the 2x peak. The audio track goes through speech-to-text into the text pipeline. The risk is a short harmful clip between the sampled frames, so risky accounts get a denser sampling rate, and the first-pass result must arrive within 30 s for pre-publish holds.",
        level: "senior",
      },
      {
        question: "5M flagged items arrive per day. How does a reviewer decide what to open next, and what if a reviewer disappears?",
        answer:
          "FIFO would put a spam post ahead of a spreading violent clip. Each case gets priority = severity x reach x time_sensitivity, where severity is CSAM 1000, violence 100, hate 50, nudity 30, spam 10, reach is 10x for viral, 1x regular and 0.5x private, and time is 10x for content going viral. Cases sit in one Redis sorted set per category so reviewers pull only what matches their language and clearance, and CSAM goes to a specialist team. ZPOPMAX hands out the top case, which also moves into an in_review hash with a 15-minute lease. A reaper returns expired leases to the queue, so a crashed reviewer loses nothing. Aging raises the priority of anything older than 24 hours so low severity cases cannot starve. Redis is a cache of work, not the record. If it is lost, we rebuild the queue from the review-state rows in PostgreSQL.",
        level: "senior",
      },
      {
        question: "Who has to wait for moderation before publishing, and how do you stop attackers from gaming that?",
        answer:
          "Text never waits more than the 100 ms sync check for anyone. For images and video, a trust score from 0 to 1 in Redis decides. Above 0.8 the content is published immediately and scored afterwards, and below that it is held for up to 5 s for an image or 30 s for a video. Borderline text from a low-trust account is also held until the LLM answers in about 2 s, while a trusted account's post goes live and is taken down if the LLM says remove. Attackers farm trust by posting clean content and then abusing it, so any strike drops the score at once, a new account is rate limited, and the score is a fast-moving signal and not a badge. If Redis is unreachable we treat everyone as untrusted, because failing closed is cheaper than a harmful upload going live.",
        level: "senior",
      },
      {
        question: "The same score must remove content in Germany but only flag it in the US. How is that implemented?",
        answer:
          "Model scores are raw probabilities. The policy engine maps them to actions through a PostgreSQL table keyed by region, content type and violation category, with auto_remove_threshold (default 0.90), review_threshold (default 0.30) and an effective_from date. Servers cache the table and reload it every 60 s, and every decision stores the policy_version and model_version so an auditor can replay it. The action also has a scope. For the German case we use a geo-restricted removal, so the content is hidden in Germany and stays visible elsewhere. Threshold differences per category follow the cost of a miss, so CSAM routes at 0.5, spam at 0.8, nudity at 0.85 and hate speech at 0.9, because context matters most for hate speech. A bad policy row is fixed by inserting a newer row, which takes effect within 60 s. We can also canary a change in one region first.",
        level: "staff",
      },
      {
        question: "A retrain ships and auto-removals triple overnight. How do you detect it, limit the damage, and recover?",
        answer:
          "Two signals catch it. The auto-remove rate crossing 3x its baseline trips a circuit breaker that sends all decisions to the review band, and daily precision measured on a reviewer-audited random sample falls more than 5 points, which triggers an automatic rollback to the previous model version. New models first run in shadow mode against live traffic and a golden set before they are promoted, which catches most regressions before users see them. Wrongly removed content is restored through appeals, which go to a pool that excludes the original reviewer, with a 48-hour restore target. The EU Digital Services Act also expects a statement of reasons and an internal complaint process. A reviewer whose decisions are overturned in more than 10% of appeals is recalibrated, and every overturn becomes a training example. The cost of the breaker is a review queue surge, which is why the backlog procedure exists.",
        level: "staff",
      },
      {
        question: "A terror video is going viral and uploaders keep re-encoding it. How do you stop every copy?",
        answer:
          "Exact hashes fail because re-encoding changes the bytes, so we use perceptual hashes of frames and audio, which survive re-encoding, resizing and mild edits, plus the shared industry hash databases such as GIFCT's. When the first copy is confirmed, its hashes are pushed to the local replica on every ingest node, with a target of 10 seconds, and later uploads that match are blocked at the gateway. Hash matching misses crops and overlays, so we also embed key frames and run an approximate nearest neighbor search against the confirmed copies. Keyword filters on titles and descriptions and a rate limit on new-account uploads add more nets. The cost is false positives on news coverage that reuses the footage, so near matches go to the war room queue rather than auto-removal, and legitimate coverage is restored through appeals.",
        level: "staff",
      },
      {
        question: "Traffic grows 10x. What breaks first, and what do you change?",
        answer:
          "The human queue breaks first, not the GPUs. GPU pools scale linearly, so 10x is about 190 text GPUs and 240 image GPUs and is only a cost problem. The queue would grow from 5M to 50M cases a day, but 15K reviewers handle about 5M at 333 cases each, so the backlog grows by about 45M cases a day. The first change is to shrink what reaches humans. Low-severity categories such as spam are auto-actioned and audited by sampling instead of reviewing every case. Near-duplicate cases are clustered by hash and embedding so one decision covers thousands of copies, and the model band is retrained on reviewer labels to narrow the 0.3 to 0.9 band. Surge contractors and a temporary threshold raise cover the gap. Each lever has a price. More auto-action raises false positives, so the appeals path must scale with it, and we alert when the queue is older than 24 hours.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Text-only with a keyword filter and one classifier",
        description:
          "A normalizing keyword filter and one DistilBERT classifier decide text synchronously. Flagged posts go to a PostgreSQL review table worked from an admin page, and decisions are logged with a model version. There are no images or video.",
        components: ["Aho-Corasick keyword filter", "DistilBERT classifier", "PostgreSQL review queue", "Admin review UI"],
        trigger: "The platform adds image and video uploads, or the manual queue passes about 24 hours of backlog.",
      },
      {
        phase: "Phase 2: Multi-modal pipelines at scale",
        description:
          "Add per-modality Kafka topics, PhotoDNA hashing at upload, a GPU inference fleet (about 19 text and 24 image GPUs at peak), video key frame sampling, and the Redis priority queue with leases. The policy table drives thresholds per region, and a trust score decides who waits for pre-publish checks.",
        components: ["Per-modality Kafka topics", "PhotoDNA hash replicas", "GPU inference cluster", "Video frame extractor", "Redis priority queue with leases", "Policy engine"],
        trigger: "The review backlog exceeds 24 hours or false positives spike after a model change.",
      },
      {
        phase: "Phase 3: LLM adjudication, appeals and active learning",
        description:
          "Add the LLM stage for the 0.3 to 0.9 text band, an appeals service with its own reviewer pool, the retrain loop with shadow evaluation, a circuit breaker, and jurisdiction-versioned policies with geo-restricted removal.",
        components: ["LLM adjudicator", "Appeals service", "Shadow model evaluation", "Circuit breaker", "Regional policy versions"],
        trigger: "Regulators require statements of reasons, or the appeal overturn rate climbs above 10%.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Text moderation latency p99 (sync path)",
          target: "< 100 ms",
          rationale: "Layers 1 and 2 run on the publish path at about 6K per second on average and 12K at peak. A batch of 32 takes about 50 ms, so there is headroom for batching delay.",
        },
        {
          metric: "Image verdict p99 (hash sync, ML async)",
          target: "hash < 10 ms, ML verdict < 5 s",
          rationale: "The hash check decides known illegal content before anything is served. New accounts wait up to 5 s for the ML verdict, and trusted accounts publish first.",
        },
        {
          metric: "Video first-pass verdict p99",
          target: "< 30 s",
          rationale: "Ten key frames plus audio are scored first. The full 300-frame scan runs asynchronously only if risk is flagged.",
        },
        {
          metric: "Human review SLA, severity 100 and above",
          target: "< 4 hours, with hidden-while-pending",
          rationale: "5M cases a day over 15K reviewers leaves about 86 s per case, so high-severity cases must outrank everything else.",
        },
        {
          metric: "Queue age alarm",
          target: "page at 24 h backlog, incident at 48 h",
          rationale: "Backlog age shows reviewers falling behind intake before anyone sees it in the case counts.",
        },
        {
          metric: "Known-CSAM hash matches reported",
          target: "report started within 1 min of a match",
          rationale: "Every match must be blocked synchronously. Providers are legally required to report to NCMEC, and one minute is our internal target.",
        },
      ],
      incidents: [
        {
          scenario: "A model retrain triples auto-removals",
          detection: "The auto-remove rate passes 3x baseline, appeal volume rises, or audited precision drops by more than 5 points.",
          mitigation: "The circuit breaker sends decisions to review, the previous model version is restored, and restored content is replayed through the appeals path.",
        },
        {
          scenario: "Review backlog passes 48 hours",
          detection: "The oldest queued case exceeds 24 h (page) and 48 h (incident) while reviewer throughput stays below intake.",
          mitigation: "Raise thresholds on low-severity categories, activate the surge pool, cluster near-duplicates, and temporarily lower the video sampling rate.",
        },
        {
          scenario: "Hash database or replica sync fails",
          detection: "Hash lookup errors rise or the replica version lags the authoritative service.",
          mitigation: "Keep matching on the local replica, continue ML-only, fail-close image uploads for new accounts, and rescan trusted uploads after recovery.",
        },
        {
          scenario: "GPU queue depth grows during a news event",
          detection: "Kafka consumer lag on a moderation topic grows and sync text latency approaches 100 ms.",
          mitigation: "Scale the GPU pool, shed low-priority work such as the later full video scans, and keep the hash and layer 1 checks running because they are cheap.",
        },
      ],
      costDrivers: [
        "Human reviewers: 15K x $15 x 8 hours is about $1.8M a day, which dominates the total",
        "The LLM band: 50M calls at $0.01 is $500K a day, so band width is the lever",
        "GPU inference fleet: about 19 text and 24 image GPUs at peak, plus speech-to-text for video audio",
        "Hash database licensing, replicas on every ingest node, and S3 storage of evidence and held content",
        "Kafka at 7-day retention and ClickHouse analytics storage",
      ],
      multiRegion:
        "Run the inference pools and hash replicas in each region so the sync text path stays under 100 ms. Policies are versioned per jurisdiction (EU, US, APAC) and cached in every region. Reviewers are assigned by language and policy expertise through region-scoped queues, with CSAM cases always routed to the specialist team. The hash database is replicated globally, so a hash added in one region reaches every ingest node within the 10-second target.",
    },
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
          <p>Start by confirming which content types are in scope (text, image, video, audio), whether each is checked before or after publishing, and whether rules differ by country. Abusive accounts also show up in the <Link prefetch={false} href="/system-design/problems/75-fraud-detection-system" className="content-internal-link">Fraud Detection System</Link>, so agree on where the two systems share signals.</p>
          <ul>
            <li><strong>Multi-modal moderation</strong>: Moderate text, images, video and audio</li>
            <li><strong>Real-time scoring</strong>: Score content before publishing (text) or immediately after (heavier media)</li>
            <li><strong>Policy engine</strong>: Thresholds and removal scope configurable per content type, region and violation category</li>
            <li><strong>Violation categories</strong>: Hate speech, nudity, violence and gore, spam, misinformation, harassment, copyright, CSAM and terrorist content</li>
            <li><strong>Action framework</strong>: Auto-remove at high confidence, send to human review at medium confidence, allow at low risk</li>
            <li><strong>Human review queue</strong>: A prioritized queue with analyst tooling, built on the asynchronous patterns in <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues Fundamentals</Link></li>
            <li><strong>Appeals</strong>: Users can appeal a decision and get a response within 48 hours</li>
            <li><strong>User reporting</strong>: Reports from users enter the same pipeline</li>
            <li><strong>Audit trail</strong>: Every decision is logged with its reason, model version, policy version and reviewer</li>
            <li><strong>Feedback loop</strong>: Reviewer and appeal outcomes become training data</li>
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
          <p>Your interviewer will care most about recall on the harm that matters most and about cost that scales with uncertainty rather than volume. Say early that different categories get different thresholds, because missing CSAM and missing spam do not cost the same.</p>
          <ul>
            <li><strong>Latency</strong>: Text decided on the publish path in under 100 ms p99. Image hash check under 10 ms and ML verdict within 5 s. Video first-pass verdict within 30 s</li>
            <li><strong>High recall on severe harm</strong>: Catch more than 99.5% of CSAM and more than 95% of hate speech, measured on audited samples</li>
            <li><strong>Precision of removals</strong>: At least 95% of auto-removals are upheld (false removals under 5%)</li>
            <li><strong>Scale</strong>: 500M text posts, 100M images and 10M videos a day, with a 2x peak factor</li>
            <li><strong>Availability</strong>: 99.99% on the publish path, with defined fail-open and fail-close rules</li>
            <li><strong>Regional compliance</strong>: Thresholds and removal scope differ per jurisdiction, reloaded within 60 s</li>
            <li><strong>Reviewer wellbeing</strong>: Limit exposure to graphic content, route CSAM only to a specialist team, and rotate and support reviewers</li>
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
          <p>Run this math before sizing GPU pools or the reviewer workforce. Daily volumes give pipeline rates, the share that reaches humans gives the staffing check, and the unit costs give the daily bill.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            The rates are averages, so the table also carries a 2x peak factor that is an assumption and not a measurement. The review queue is the tightest number. Dividing 5M cases by 15K reviewers leaves 333 cases per reviewer per day, which is about 86 seconds each in an 8-hour shift. That is fine for a text post and tight for a video, which is one reason the model must keep the review band narrow.
          </p>
          <p>
            Cost follows the same shape, using illustrative unit prices. Text at $0.0001 over 500M items is $50K a day, images at $0.001 over 100M are $100K, and videos at $0.01 over 10M are $100K. The LLM band adds 50M calls at $0.01, which is $500K. That is $750K a day, or about $274M a year, before human review. Reviewers at $15 an hour for 8 hours across 15K people cost $1.8M a day, so people cost more than every model combined. The levers are the width of the review band and the cases that automation can safely settle.
          </p>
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
            <p className="text-sm text-muted">In the room: say that pre-publish vs post-publish differs by modality. Text can block for under 100 ms, while video needs async frame sampling and a takedown path.</p>
          </div>

          <p>
            Walk your interviewer through the cascade first. Each modality has its own pipeline, and each pipeline runs cheap rules first, GPU classifiers second, and human reviewers last. The goal is that cost scales with uncertainty, so a post that is obviously fine never touches an LLM or a person.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <p>
            A new item enters the pre-processor, which extracts text, resolves media, fetches the author&apos;s trust score from Redis, and computes a content hash. Images are hashed with PhotoDNA at the gateway, and a known match is blocked synchronously before anything else runs. Everything else is published to a Kafka topic per modality, keyed by content_id. Text takes the sync path (keyword filter, then DistilBERT) and returns within 100 ms. Images and video are scored by GPU workers, with video reduced to key frames and an audio track. A score aggregator merges the model outputs into per-category scores, and the policy engine maps them to an action for the viewer&apos;s region.
          </p>
          <p>
            Scores map to actions in three bands. Below 0.3 the item is allowed. At 0.9 or above it is auto-removed. Between 0.3 and 0.9 the item is uncertain. For text that band is first sent to the LLM stage (about 10% of text), and whatever is still uncertain goes to the human queue. Every decision is published to the moderation-decisions topic, where notification, retraining, strike and analytics consumers read it independently of the publish path.
          </p>
          <ContentTable headers={["Score band", "Action"]} rows={[
            { "Score band": "score < 0.3", Action: "Allow, publish (or keep published)" },
            { "Score band": "0.3 <= score < 0.9", Action: "Uncertain: text goes to the LLM stage, then to human review if still uncertain" },
            { "Score band": "score >= 0.9", Action: "Auto-remove, notify user, add a strike" },
          ]} />
          <p>Per-category overrides (see the policy table) are CSAM at 0.5, which hides and escalates. Spam is at 0.8, nudity at 0.85 and hate speech at 0.9.</p>
          <p><strong>While a case waits for a human:</strong> severity 100 and above (CSAM, violence) is hidden until decided. Lower severity stays visible with distribution limited.</p>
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
            Moderation is a cascade of increasingly thorough checks gated by confidence scores. The pipelines share a policy engine and an audit trail, but they run on separate GPU pools and Kafka topics because each modality has a different latency budget and failure mode.
          </p>
          <section>
            <h3>Text Moderation Pipeline</h3>
            <p>
              Text is the highest-volume path at about 6K items per second on average, and it is the only one that blocks publishing. Layers 1 and 2 settle about 90% of traffic in under 100 ms. The LLM in layer 3 runs only on the uncertain band, where context matters and a false positive would silence legitimate speech. A Bloom filter has false positives, so a filter hit is confirmed against the exact term list (see <Link prefetch={false} href="/system-design/core-concepts/26-bloom-filter" className="content-internal-link">Bloom Filter</Link>) before it counts.
            </p>
            <FlowList items={[
              { title: "Layer 1: Keyword and regex filter (< 1 ms).", children: "Normalize first with Unicode folding, leetspeak and zero-width characters. Use a Bloom filter as a fast negative check, then Aho-Corasick for multi-pattern match. This catches obvious slurs and known spam phrases." },
              { title: "Layer 2: ML text classifier (< 50 ms per batch).", children: "Fine-tuned DistilBERT is multi-label: P(hate), P(harassment), P(spam), P(violence). A batch of 32 texts on one GPU takes about 50 ms, or 1.5 ms per text and about 640 texts/s per GPU." },
              { title: "Layer 3: LLM analysis (< 2 s, only if the score is 0.3 to 0.9).", children: "About 10% of text means 50M calls a day at an assumed $0.01, or $500K a day. Low-trust authors wait for it. Trusted authors publish and are taken down if it says remove." },
              { title: "Layer 4: Context enrichment.", children: "Author history, thread context and community norms adjust the final score." },
            ]} />
          </section>
          <section>
            <h3>Image Moderation Pipeline</h3>
            <p>
              Images use a hash-first strategy. PhotoDNA matches against known CSAM hashes in under 10 ms, blocks the upload, and starts an NCMEC report without consuming any ML latency budget. Only after the hash check passes does the classifier score nudity, violence and hate symbols. OCR sends text embedded in memes through the text pipeline, which would otherwise be bypassed.
            </p>
            <FlowList items={[
              { title: "Hash match with PhotoDNA or a similar perceptual hash (< 10 ms).", children: "Compare against the known illegal content list (CSAM, terrorist content), held as an in-memory replica on every ingest node. A match blocks immediately, preserves evidence and reports to NCMEC." },
              { title: "Run ML classification (about 200 ms).", children: <>Use EfficientNet or ResNet-50 fine-tuned on moderation data for P(nudity), P(violence), P(hate_symbol), P(drugs) and P(gore). If <Formula inline>{String.raw`P(\mathrm{minor}) > 0.5`}</Formula> and <Formula inline>{String.raw`P(\mathrm{nudity}) > 0.5`}</Formula>, hide and escalate to the CSAM team.</> },
              { title: "Run OCR.", children: "Send any text in the image through the text pipeline." },
              { title: "Run object detection.", children: "YOLO or Faster R-CNN detects weapons and symbols associated with extremism." },
            ]} />
          </section>
          <section>
            <h3>Video Moderation Pipeline</h3>
            <p>
              A 10-minute video at 30 fps has 18,000 frames, which is far too many at 120 videos per second. The pipeline samples one key frame every 2 seconds, which is 300 frames, and scores 10 evenly spaced frames first. Only a flagged video is scored in full, so the mean is 39 frames per video (see the capacity table). The ingestion and chunking steps are similar to those in the <Link prefetch={false} href="/system-design/problems/60-video-transcoding-pipeline" className="content-internal-link">Video Transcoding Pipeline</Link>.
            </p>
            <FlowList items={[
              { title: "Extract key frames and audio.", children: "Sample every 2 s, plus scene changes, and extract the audio track. A 10-min video produces 300 frames plus audio." },
              { title: "Run a first pass on 10 evenly spaced frames, in parallel.", children: "Clean videos (assumed 90%) are done, with a low-priority full scan later. Flagged videos (10%) score all 300 frames immediately." },
              { title: "Process the audio.", children: "Speech-to-text (for example Whisper) feeds the text pipeline. Also run gunshot and scream detection and a copyright fingerprint match." },
            ]} />
            <Formula>{String.raw`\mathrm{mean} = 0.9 \times 10 + 0.1 \times 300 = 39\ \mathrm{frames\ per\ video}`}</Formula>
          </section>
          <section>
            <h3>Policy Engine: Regional Compliance</h3>
            <p>
              ML scores are raw probabilities, and the policy engine turns them into actions using jurisdiction-specific thresholds. The same hate speech score might auto-remove in Germany and only flag for review in the US. Removal also has a scope, so a geo-restricted removal hides the content where local law requires it and leaves it visible elsewhere.
            </p>
            <p>Policy rows are keyed by <code>(region, content_type, violation_category, effective_from)</code>. Each row sets <code>auto_remove_threshold</code> (default 0.90), <code>review_threshold</code> (default 0.30) and removal scope.</p>
            <FlowList items={[
              { title: "Establish the decision context.", children: "Take the model scores and the viewer or author region." },
              { title: "Select the effective policy.", children: <>Read the newest row whose <code>effective_from</code> has passed, from a cache reloaded every 60 s.</> },
              { title: "Apply and audit.", children: <>Apply the thresholds, and store <code>policy_version</code> and <code>model_version</code> on the decision.</> },
            ]} />
          </section>
          <section>
            <h3>Human Review Queue: Prioritization</h3>
            <p>
              Five million flagged items per day cannot be worked FIFO, since a spreading violent clip and a borderline spam post would compete for the same 15K reviewers. Priority weights severity, reach and time sensitivity, so the queue surfaces the harm that spreads fastest rather than the content that arrived first. Each category has its own sorted set, so reviewers pull only what matches their language and clearance.
            </p>
            <Formula>{String.raw`\mathrm{priority} = \mathrm{severity} \times \mathrm{reach} \times \mathrm{time\_sensitivity}`}</Formula>
            <ContentTable headers={["Factor", "Weights"]} rows={[
              { Factor: "severity", Weights: "CSAM 1000, Violence 100, Hate 50, Nudity 30, Spam 10" },
              { Factor: "reach", Weights: "viral 10x, regular 1x, private 0.5x" },
              { Factor: "time", Weights: "going viral 10x, steady 1x, old 0.5x" },
              { Factor: "aging", Weights: "a case older than 24 h in the queue gets a rising boost, so spam cannot starve" },
            ]} />
            <CodeBlock language="redis" code={`# Enqueue
ZADD review_queue:{category} {priority} {content_id}

# Dequeue: run both commands in one Lua script so a crash cannot pop a case without leasing it
ZPOPMAX review_queue:{category}
HSET in_review {content_id} {reviewer, lease_expiry = now + 15 min}

# Reaper: every minute, return expired leases to the queue
# Recovery: rebuild the queue from PostgreSQL rows where final_decision IS NULL`} />
          </section>
          <section>
            <h3>Appeals and Strikes</h3>
            <p>
              A user who disagrees with a removal submits an appeal with a reason. It goes to a separate reviewer pool, never the original reviewer, and the target is a decision within 48 hours. If the appeal is upheld, the content is restored and the case becomes a labeled example for retraining. Each removal that stands adds a strike, and the strike service escalates from a warning to restrictions to a ban. Appeals add about 1M cases a day, roughly 20% on top of the 5M queue, and a reviewer whose decisions are overturned in more than 10% of appeals is recalibrated. Because every removal stores its reason, model version and policy version, the notice to the user can state why it happened.
            </p>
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
            <h3>Score Content</h3>
            <p>
              Text is scored synchronously and the caller gets a decision in the response. Images and video return 202 with a moderation id, because the verdict arrives later on the moderation-decisions topic and through a status endpoint. The caller must send the same content_id on retries, which makes scoring idempotent.
            </p>
            <CodeBlock language="http" code={`POST /api/v1/moderation/score
{
  "content_id": "post-uuid",
  "content_type": "text",
  "text": "This is the post content...",
  "user_id": "user-uuid",
  "region": "US",
  "community_id": "comm-uuid"
}
200 OK
{
  "decision": "allow",
  "scores": { "hate_speech": 0.05, "spam": 0.02, "violence": 0.01 },
  "policy_version": "2026-03-01.4",
  "model_version": "text-v37",
  "review_required": false
}

POST /api/v1/moderation/score    (content_type = "video")
202 Accepted
{ "moderation_id": "mod-uuid", "status": "pending", "publish": "hold" }`} />
          </section>
          <section>
            <h3>Report Content</h3>
            <CodeBlock language="http" code={`POST /api/v1/moderation/report
{ "content_id": "post-uuid", "reporter_id": "user-uuid",
  "reason": "hate_speech", "details": "Contains racial slurs" }
202 Accepted
{ "report_id": "rpt-uuid", "status": "received" }`} />
          </section>
          <section>
            <h3>Review Decision and Appeal</h3>
            <CodeBlock language="http" code={`POST /api/v1/moderation/review/{content_id}/decide
{ "reviewer_id": "rev-uuid", "decision": "remove",
  "violation_category": "hate_speech", "notes": "..." }
200 OK
{ "decision_id": "dec-uuid", "action_taken": "removed" }

POST /api/v1/moderation/appeal
{ "content_id": "post-uuid", "user_id": "user-uuid",
  "reason": "This is a news quote, not hate speech" }
202 Accepted
{ "appeal_id": "app-uuid", "status": "under_review" }`} />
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
            <h3>PostgreSQL: Moderation Decisions and Policies</h3>
            <p>
              PostgreSQL holds a case row for every item that is not a plain allow, which means flagged, removed, reviewed and appealed items. That is a small fraction of the 610M a day. At about 1 KB per row, the 5M review cases add roughly 5 GB a day, so the table is partitioned by month. Plain allows are not stored here. Their scores and versions stream through Kafka into ClickHouse for audit and analytics.
            </p>
            <CodeBlock language="sql" code={`CREATE TYPE content_type AS ENUM ('text', 'image', 'video', 'audio');
CREATE TYPE auto_decision AS ENUM ('allow', 'review', 'remove');
CREATE TYPE final_decision AS ENUM ('allow', 'remove', 'restrict', 'warning');

CREATE TABLE moderation_decisions (
    decision_id UUID PRIMARY KEY, content_id UUID NOT NULL,
    content_type content_type NOT NULL,
    user_id UUID NOT NULL, auto_scores JSONB,
    auto_decision auto_decision,
    final_decision final_decision,          -- NULL while the case is waiting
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
    removal_scope VARCHAR(20) DEFAULT 'global',  -- 'global' or 'geo_restricted'
    enabled BOOLEAN DEFAULT TRUE, effective_from TIMESTAMPTZ NOT NULL,
    UNIQUE (region, content_type, violation_category, effective_from)
);`} />
          </section>
          <section>
            <h3>Redis: Real-Time State</h3>
            <CodeBlock language="redis" code={`review_queue:{category}  -> Sorted Set { content_id: priority_score }
in_review                -> Hash { content_id: reviewer_id + lease_expiry }
user_trust:{user_id}     -> FLOAT (0.0 = untrusted, 1.0 = highly trusted)
strikes:{user_id}        -> INT
mod_score:{content_hash} -> JSON (scores), TTL 3600 (identical content is scored once)`} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
            <p>
              Suppose a terrorist attack is live-streamed and copies spread within minutes. Exact file hashes fail because every re-encode changes the bytes, so the playbook leans on perceptual hashes, embeddings and rate limits. The embedding step uses the nearest neighbor search described in <Link prefetch={false} href="/system-design/core-concepts/35-vector-embeddings-and-ann-search" className="content-internal-link">Vector Embeddings and Approximate Nearest Neighbor Search</Link>.
            </p>
            <FlowList items={[
              { title: "Confirm and hash the first copy.", children: "Use a perceptual hash of frames and audio." },
              { title: "Distribute the hashes.", children: "Push them to the local replica on every ingest node, targeting 10 seconds." },
              { title: "Stop matching uploads.", children: "Block uploads that match, and send near matches to the war room queue." },
              { title: "Find visual variants.", children: "Embed key frames and search for visually similar content to catch crops and overlays." },
              { title: "Filter event references.", children: "Apply keyword filters to titles and descriptions that mention the event." },
              { title: "Limit new-account uploads.", children: "Rate limit uploads from new accounts." },
              { title: "Review in war room mode.", children: "Use human review, with news coverage restored through appeals." },
            ]} />
            <p><strong>Prevention:</strong> use shared industry hash databases, including GIFCT for terrorist content and NCMEC lists for CSAM.</p>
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
                  <li>Three pipelines with different latency budgets (5 min)</li>
                  <li>Tiered filtering: keyword filter, then DistilBERT, then the LLM band (6 min)</li>
                  <li>Image path: PhotoDNA hash match for CSAM first (5 min)</li>
                  <li>Three-way action bands and the policy table (5 min)</li>
                  <li>Human review queue prioritized by severity x reach (4 min)</li>
                </ul>
              </li>
              <li>Frame it as three pipelines with different budgets: text under 100 ms on the publish path, images with a hash check under 10 ms and an ML verdict within 5 s, and video sampled at one key frame per 2 s with a 30 s first pass.</li>
              <li>Explain tiered filtering as cost that scales with uncertainty. The LLM sees about 10% of text, which costs $500K a day instead of $5M.</li>
              <li>For images, put the PhotoDNA hash match first, then the classifier, OCR and object detection.</li>
              <li>Use three bands (allow below 0.3, remove at 0.9 or above, review between) with per-category overrides, and keep the policy in a versioned table.</li>
              <li>Prioritize the human queue with <code>severity x reach x time_sensitivity</code> in a Redis sorted set with leases, because 5M cases a day cannot be worked FIFO.</li>
              <li>Decide who waits with a trust score, strict for new and low-trust accounts and async for trusted ones, and say what happens when Redis or the hash service is down.</li>
              <li>Common pitfall: using one threshold for every category. CSAM demands maximum recall at any precision cost, while spam tolerates a few misses.</li>
            </ul>
          </section>
          <section>
            <h3>Reviewer Wellbeing</h3>
            <p>
              Reviewers see the worst content on the platform, so the design limits exposure instead of just measuring throughput. Images are shown blurred or grayscale by default with an option to reveal, audio can be muted, and the tool caps consecutive graphic cases before forcing a break. CSAM goes only to a small specialist team with its own support program, and every reviewer&apos;s case mix is tracked so nobody is permanently on the most severe queue.
            </p>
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
            <p>Moderation trades user experience against safety, balancing pre-publish blocking against the time harmful content stays visible after publishing.</p>
            <ContentTable headers={["Strategy", "Benefit", "Cost", "Use for"]} rows={[
              { Strategy: "Pre-publish: moderate BEFORE content is visible", Benefit: "Harmful content is never seen", Cost: "Adds latency: 100 ms for text (up to about 2 s while the LLM decides), 5 s for an image, 30 s for a video", "Use for": "New and low-trust accounts" },
              { Strategy: "Post-publish: publish immediately, moderate async", Benefit: "Zero added latency", Cost: "Harmful content is visible for seconds to minutes", "Use for": "Accounts with a trust score above 0.8" },
            ]} />
            <p><strong>Hybrid (recommended):</strong> use pre-publish for new and low-trust accounts (stricter) and post-publish for established, high-trust accounts (faster). Text always runs the 100 ms sync check for everyone.</p>
          </section>
          <section>
            <h3>Model Accuracy vs Coverage (Precision and Recall)</h3>
            <p>
              Raising a threshold trades recall for precision. The curve below is illustrative, and every category gets its own action threshold. For CSAM the action is to hide and escalate rather than to remove, which keeps the cost of a false positive small.
            </p>
            <ContentTable headers={["Illustrative threshold", "Precision", "Recall"]} rows={[
              { "Illustrative threshold": "0.95", Precision: "99%", Recall: "70%" },
              { "Illustrative threshold": "0.70", Precision: "85%", Recall: "95%" },
            ]} />
            <ContentTable headers={["Category", "Action threshold and rationale"]} rows={[
              { Category: "CSAM", "Action threshold and rationale": "0.50: hide and escalate, maximize recall at all costs" },
              { Category: "Spam", "Action threshold and rationale": "0.80: false positives acceptable" },
              { Category: "Nudity", "Action threshold and rationale": "0.85" },
              { Category: "Hate speech", "Action threshold and rationale": "0.90: context matters" },
            ]} />
            <p><strong>Principle:</strong> the higher the harm of a false negative, the lower the threshold.</p>
          </section>
          <section>
            <h3>Cost of Moderation at Scale</h3>
            <p>
              Unit prices here are illustrative planning numbers. The point is the shape, which is that human review dominates and the LLM band is the main model lever.
            </p>
            <FormulaList items={[
              { label: "Text", formula: String.raw`500\mathrm{M} \times \$0.0001 = \$50\mathrm{K\ per\ day}` },
              { label: "Images", formula: String.raw`100\mathrm{M} \times \$0.001 = \$100\mathrm{K\ per\ day}` },
              { label: "Videos", formula: String.raw`10\mathrm{M} \times \$0.01 = \$100\mathrm{K\ per\ day}` },
              { label: "LLM band", formula: String.raw`50\mathrm{M} \times \$0.01 = \$500\mathrm{K\ per\ day}` },
              { label: "Total ML", formula: String.raw`\$750\mathrm{K/day} \approx \$274\mathrm{M/year}` },
              { label: "Human review", formula: String.raw`15\mathrm{K\ reviewers} \times \$15\mathrm{/hr} \times 8\mathrm{hr} = \$1.8\mathrm{M/day} \approx \$657\mathrm{M/year}` },
              { label: "Total", formula: String.raw`\$2.55\mathrm{M/day} \approx \$931\mathrm{M/year}` },
              { label: "Without the cascade", formula: String.raw`\mathrm{LLM\ on\ all\ }500\mathrm{M\ texts} = \$5\mathrm{M/day}\;(\approx \$1.8\mathrm{B/year})\ \mathrm{for\ text\ alone}` },
            ]} />
            <p><strong>Levers:</strong> narrow the review band, cluster near-duplicates, auto-action low-severity categories with sampled audits, and cache scores for identical content (<code>mod_score</code> by content hash).</p>
          </section>
        </div>
      ),
    },
  ],
};
