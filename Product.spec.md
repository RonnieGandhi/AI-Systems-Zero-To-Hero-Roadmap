# The Design Round — Product & Growth Spec

> **Status:** Draft v1 · **Owner:** Founder · **Last updated:** 14 Jun 2026
> **Scope:** Product, features, SEO, distribution, monetization, and a phased 0→1 roadmap.
> **Source:** Synthesized from strategy discussions + current sitemap (~496 URLs).

---

## 0. How to read this doc

This is the single source of truth for what gets built, in what order, and why. Every feature carries a **priority** and **acceptance criteria** so "done" is unambiguous. Priorities:

- **P0** — Phase 1 (Jun→Sep). Do these first. Nothing else competes.
- **P1** — Post-traffic (Oct→Jan onward). Build only after P0 has had time to compound.
- **P2** — Later / Year 2. Career intelligence + premium.

The governing constraint isn't ideas — you have enough for a 20-person startup. It's **focus**. The biggest failure mode is building feature #104 before the existing content, SEO, YouTube, LinkedIn, and interview-pack flywheels have had time to compound. Most projects die between month 3 and month 12. This doc is structured to prevent that.

---

## 1. Vision & positioning

### 1.1 One-liner
A free, open, structured destination where experienced backend engineers **learn, practice, benchmark themselves, and plan their next career move** — across system design, machine coding, and the rest of the senior interview loop.

### 1.2 North star
> **Become the default destination for experienced engineers preparing for their next job.**

Every feature is judged against this sentence. If a feature doesn't help an engineer **learn, practice, evaluate readiness, or choose the next company**, be skeptical of building it.

### 1.3 The "winning" sentence
You've crossed from *website* to *brand* the moment engineers say:
> "If you're preparing for senior backend interviews, start with **Arch25**."

When your frameworks become part of how engineers *talk about* preparation, market position compounds far faster than feature count.

### 1.4 What we are NOT
- Not a generic question bank with a paywalled AI interviewer.
- Not a DSA/LeetCode competitor.
- Not an AI content farm.
- Not trying to "win" the whole market in 6–10 months. Capturing **1–3% of the global interview-prep market** is already a very valuable business.

---

## 2. Current state

### 2.1 Content inventory (live)
| Category | Count | Notes |
|---|---|---|
| System Design (HLD) problems | ~103 | `/system-design/problems/*` |
| Machine Coding (LLD) problems | ~103 | `/machine-coding/problems/*` |
| Core Concepts | 33 | `/system-design/core-concepts/*` |
| Design Patterns | 31 | `/machine-coding/design-patterns/*` |
| Roadmaps | 9 | Backend, Senior, Staff, Distributed Systems, LLD, DB Design, Microservices, etc. |
| Curated sheets | 7 | Arch25/50/75/All, MaCo30/60/All |
| Company pages — System Design | ~103 | `/interviews/{company}-system-design` |
| Company pages — Machine Coding | ~115 | `/interviews/{company}-machine-coding` |
| **Total discovered URLs** | **~496** | Healthy surface for the niche |

Content depth is a real asset: the reference Kafka page already reads like an **interview knowledge graph** (functional reqs, capacity estimation, HLD, replication, ISR, KRaft, partition sizing, rebalancing, EOS, schema registry) — not a blog post. That depth is hard to fake across hundreds of pages and is the foundation for several features below.

### 2.2 Honest SWOT
| Strengths | Weaknesses |
|---|---|
| Structured progression (Arch25/50/75, MaCo30/60) | No brand awareness yet |
| Modern, premium UI ("taste") | No community |
| Large content corpus | No retention loops |
| Founder credibility (IITR CSE · Microsoft · PhonePe · Postman · prior exit) | No YouTube presence yet |
| Existing distribution (~31k LinkedIn) | No company-specific *intelligence* (only prep pages) |
| Can build fast with AI; not revenue-dependent | No network effects yet |

### 2.3 The real moat (in priority order)
1. **Structure / progression** — genuinely differentiated. Engineers are overwhelmed by abundance, not scarcity. "Do these 25, then these 25" beats "here are 300, good luck."
2. **Taste** — UI already feels more premium than most prep sites; underrated.
3. **Engineering credibility** — real trust from the founder's track record.
4. **Distribution** — ~31k LinkedIn is a head start most builders never have.
5. **Consistency** — the hardest and most predictive variable. Whoever ships weekly for 2–3 years wins. Most quit.

> Free content is **not** the moat. AI makes free content abundant. Google, GitHub, and Notion didn't win on "free" — they won on quality, UX, habit, and network effects.

---

## 3. Competitive landscape

| Competitor | Their edge | Our angle |
|---|---|---|
| **Hello Interview** | Brand, trust, interview-specific workflows, head start | Breadth, progression system, machine coding, concepts, eventual company intelligence |
| **LeetCode** | DSA/coding practice scale | Don't compete. Own senior backend / system design / machine coding / career |
| **ByteByteGo** | Enormous brand + distribution; explanations/newsletters/diagrams | Be **workflow-oriented**: Learn → Track → Practice → Plan → Prepare (not just Read) |
| **Random YouTube channels** | Individual virality | Video → Article → Progress Tracking → Roadmap; they stop at the video |
| **interviewing.io / blogs / Reddit / AI assistants** | Habit & ubiquity | Be a recommendation, not a replacement |

**Ceiling if executed extremely well (2–3 yrs):** an adjacent position to *Levels.fyi + Hello Interview + ByteByteGo + Interview Roadmaps* — for the backend / system-design niche. Not literally replacing them; occupying the space between them.

The right strategic question isn't "is my content better?" It's **"can my ecosystem become more useful?"** — because very few players combine Knowledge Graph + Website + YouTube + LinkedIn + SEO + Progress Tracking in one place.

---

## 4. Product & feature specs

### 4.1 Core content polish — **P0**
**What:** Make HLD, LLD, Core Concepts, and Design Patterns razor-sharp. Mostly built; this is polishing, not net-new.
**Why:** This is the growth engine and the basis for every other feature. "Best free backend interview resource" is the entire Phase 1 goal.
**Scope:**
- Consistency pass on structure, depth, diagrams, and interview framing across all problem pages.
- Manual proofreading for quality (AI-assisted edits, human QC).
- Strong internal linking between related problems / concepts / patterns (also an SEO lever — see §5).
**Acceptance criteria:**
- Every problem page follows a consistent template (problem → requirements → estimation → HLD → deep dives → tradeoffs → pitfalls).
- No orphan pages; each links to ≥3 related pages.
- Spot-check sample reviewed by a human.

---

### 4.2 Skills / Interview Packs — **P0 (highest leverage, most differentiated)**
**What:** A downloadable, executable interview specification per problem. Not just `skills.md` — a small pack the user runs in their own AI tool (Claude / Cursor / Antigravity / ChatGPT) using *their* subscription.

**Why this is the standout bet:**
- Most AI mock tools just prompt "conduct a Kafka interview" → generic questions. Your pages already contain the structured material to build a *real rubric*.
- It turns your content corpus into **executable interview specs** rather than renting LLM access.
- It **ages well**: as inference gets cheaper, raw AI compute is worth less — but *what to ask, how to evaluate, which follow-ups matter* stays valuable.
- It's a strong **word-of-mouth mechanic**: "just download the pack and run it in Claude."

**Scope — per-problem pack:**
- `interview-spec.md` — topic, level, duration, core/advanced/staff areas (generated from page metadata).
- `rubric.md` — what "good" looks like per area.
- `evaluation.md` — scoring guidance.
- `followups.md` — branching follow-ups (e.g., *candidate mentions ISR → ask about High Watermark → ask about `read_committed`*).
- **Expected Signals / Strong Follow-ups / Red Flags** baked in (e.g. red flags: claims global ordering; confuses leader election with ISR; can't explain why followers pull).

**UI:**
- Replace a generic "Conduct Interview" button with a level selector: **○ SDE2 ○ Senior ○ Staff** → **Download Interview Pack**.
- SDE2/Senior/Staff each emphasize different areas (e.g., Kafka Staff pulls partition sizing, ISR shrinkage, leader epochs, rack awareness, tiered storage, KRaft scaling limits).

**Stretch — Interview Graph (P1):**
- Define a dependency graph between content (Kafka *requires* Consistent Hashing, Replication, Consensus, CAP).
- "Generate Staff Kafka Interview" auto-pulls the related pages to create a richer, multi-topic interview that mirrors real interviews.

**Acceptance criteria:**
- Every HLD/LLD problem exposes a level-aware downloadable pack.
- Packs are generated deterministically from page metadata (no manual authoring per problem).
- A pack pasted into Claude/ChatGPT produces a coherent, on-level mock interview with follow-ups and a final evaluation.

---

### 4.3 Video pipeline V0 (the "Design Round Rendering Engine") — **P0**
**What:** A deterministic, reproducible renderer that turns existing TSX/JSON content into branded videos — **not** a generic AI video pipeline. Built once; every future article becomes a video asset.

**Why:** Highest-leverage distribution play. Spend engineering effort on the *renderer*, not on manually producing videos. Runs locally on a MacBook, near-zero marginal cost, no expensive AI bills.

**Architecture:**
```
TSX / Content JSON
      ↓  Content Extractor   (sections → scenes)
      ↓  Scene Generator     (typed VideoScene[])
      ↓  Narration Generator (LLM: concise, senior-engineer voice)
      ↓  Voice Generator     (local TTS)
      ↓  Video Renderer      (React-based, animated)
      ↓  Captions            (local transcription → srt)
      ↓  YouTube Upload      (metadata generated)
```

**Recommended free/local stack:**
| Stage | Tool | Notes |
|---|---|---|
| Narration text | Gemini CLI or local LLM | Style: senior engineer, slightly witty, Fireship pacing but slower, no fluff |
| Voice | **Kokoro TTS** (primary), Piper (fallback) | Local, free, good quality |
| Rendering | **Remotion** | You already know React; build a reusable component library |
| Captions | **Whisper** (local) | `audio.wav → srt → captions` |
| Theme music | Suno/Udio (one-time) | Generate one minimal ambient "Design Round" theme; reuse forever |

**Reusable component library (build once):** `Client`, `API`, `LoadBalancer`, `Cache`, `Queue`, `Worker`, `Database`, `Storage`, `Broker`, `Kafka`. Animate with Remotion `spring()` / `interpolate()`.

**Build these scenes first** (enough to render all HLD + MaCo + Concepts + Behavioral without changing the engine):
Title · Architecture · Requirements · Tradeoffs · Summary · Caption System · Narration System.

**Aesthetic guardrails:** dark mode, subtle animations, **diagram-first / narration-second**, old-school engineering-blog vibe, consistent intro/outro. Not PowerPoint. Not a content farm.

**Effort:** ~4–8 weekends to build the renderer; afterward `render-video <slug>` → `slug.mp4`.

**Shorts/Reels (P0-adjacent):** auto-extract 30–60s clips from long-form (e.g., "Why Kafka uses partitions", "Kafka vs RabbitMQ", "Consumer Groups explained") through the same pipeline, from tradeoffs / core concepts / design patterns.

**Acceptance criteria:**
- `render-video <slug>` produces a captioned, branded MP4 from existing content with no per-video manual editing.
- One command also emits a Shorts cut + YouTube metadata (`title`, `description`, `chapters`).

---

### 4.4 YouTube publishing strategy — **P0 process (not a feature)**
**Key facts that shape the workflow:**
- Unlisted → Public does **not** inherently hurt recommendations — YouTube treats the switch as the public release date.
- BUT if a video accrues lots of **weak** engagement while unlisted+embedded, that behavioral history can drag later performance.
- YouTube does **not** allow replacing the underlying video file — an improved version is a **new** upload.

**Tiering:**
- **Tier A** (Kafka, Uber, WhatsApp, Rate Limiter, Consistent Hashing, etc.) — highest-leverage. Reserve for **public** release as scheduled events. Don't burn their lifecycle while unlisted.
- **Tier B** (smaller concepts/support) — embed **unlisted** from day one for immediate website value.

**Recommended loop (lets website users be a free QC layer):**
```
Article → Generate video → Upload Unlisted → Embed → Collect analytics
       → Improve template → Regenerate → Swap embedded video (via metadata layer)
       → When satisfied → Upload Public version
```
**Metadata layer:** store `video_id` per article in DB; swap to improved versions transparently (users never notice). This is exactly how large course platforms quietly version embedded content.

**Engagement engineering example:** weak intros kill retention. Replace "What is Kafka? Kafka is a distributed message broker…" with a hook: "Your database is receiving 10M events/sec. Everything is melting. Here's why Kafka exists."

**Acceptance criteria:**
- DB-backed `video_id` indirection live before embedding at scale.
- Tier A list maintained; Tier A never published unlisted-and-embedded for long.
- ~50+ videos generated and a public-release calendar in place by October.

---

### 4.5 New interview rounds
Add with the **same depth** as existing content (article + video + skill pack where it applies).

#### 4.5.1 Behavioral Round — **P0**
- **Format:** one strong article with 30–40 questions + how to answer + mindset/approach (like core concepts) to put the reader "in the zone."
- **Themes:** Mindset, Leadership, Conflict, Failure, Ambiguity, Ownership + a few company-specific examples.
- **Video:** 1 mindset video + 1–4 question videos.
- **Why:** new keyword cluster + completes the senior loop.

#### 4.5.2 Frontend Design Round — **P1**
- **Format:** mirror system design structure.
- **Why:** many senior engineers interview across backend/fullstack roles.

#### 4.5.3 Integration / API Design Round — **P1 (postpone)**
- 10 problems × 4–5 parts, delivered as **GitHub repos** (preferred — feels like a real interview) and/or an in-browser execution environment.
- Skill pack optional if executable.

#### 4.5.4 Debugging Round — **P1 (postpone)**
- 10 problems × 2–3 bugs each, **GitHub repos** and/or in-browser execution.

#### 4.5.5 Multipart Problem Round — **P1/P2 (postpone)**
- The one round that genuinely warrants an execution environment (DSA-like but problem-solving). Naturally becomes an **AI coding round** when run inside AI IDEs.

> **Sequencing note:** Behavioral + Frontend create new traffic funnels; Integration/Debugging/Multipart need execution infra and add less near-term value. Defer the infra-heavy ones until after P0 compounds.

---

### 4.6 Career Intelligence (compensation + targeting) — **P2 (Year 2)**
**What:** A purely programmatic (no-AI) pipeline that:
- ingests baseline compensation data points and models them statistically,
- reports **ranges, not quotes** — per level/company/region, derived via mean ± standard deviation over the underlying distribution (the published number is our computed estimate, not a third party's figure),
- builds an index of pay-by-level across top companies in your users' countries,
- recommends target companies + likely comp on the next jump, given a résumé.

**Methodology & evolution:** start from baseline data points → transform into distribution-based ranges (std-dev) → migrate toward fully proprietary models as the dataset grows (enriched by the outcome data in §11.4). The output is always a modeled range — that's what makes it *our* estimate rather than a republished value.

**Why later, not now:** today the brand reads cleanly as **interview preparation**. Bolting on comp/career/matching before the core is established makes the brand fuzzy. Introduce under a **"Career Intelligence"** banner in Year 2.

**Acceptance criteria (when built):**
- Published methodology page (distribution-based ranges via standard deviation; migration path to proprietary models).
- Résumé-in → ranked **realistic vs stretch** targets + comp range out, deterministic and reproducible.

---

### 4.7 Premium layer — **P2 (12–18 months)**
**Principle:** monetize the **Career Layer**, never the content.

**Always free (the growth engine):** all articles, all videos, all skill/interview packs, all roadmaps, Arch25/50/75, MaCo30/60. **Never paywall** Kafka, videos, or `skills.md`.

**Premium answers one question: "What is unique to ME?"**
| Premium feature | Example |
|---|---|
| **Readiness scoring** | Target: Stripe SSE · Current: 72% · Weak areas: caching, messaging, behavioral |
| **Company targeting** | Upload résumé → Realistic: Uber, Databricks, Coinbase · Stretch: Stripe, Meta |
| **Personalized study plan** | 10 hrs/week → week-by-week plan to a target role |
| **Interview Graph (personal)** | Finished: Arch50 → Recommended next: Kafka, Rate Limiter, Notification Service |

These justify payment because they're **personalized** — the content stays free and keeps acquiring users.

---

## 5. SEO strategy

### 5.1 The metric that matters
Stop watching sitemap size; watch **Indexed Pages** in Search Console.
- Healthy: ~**350 indexed / 500 discovered** within 2–3 months.
- Trouble: ~**50 indexed / 500 discovered** → Google sees much of it as low-value/duplicate.

"Good 500 URLs" = unique title + intent + content per page. "Bad 500" = same content under different params/filters. Ranking is now an **authority/backlinks/engagement/intent** problem, not a crawling problem.

### 5.2 Money pages (highest intent → build/prioritize)
These typically out-pull individual question pages because they match real searches:
- Company pages: `/{company}-system-design-interview`, `/{company}-machine-coding-interview` (Stripe, Uber, Meta, Google, Databricks, …) — you already have ~200 of these; sharpen the top 20–30.
- Role roadmaps: `/senior-software-engineer-interview-roadmap`, `/staff-engineer-interview-roadmap`, backend / distributed systems.

### 5.3 What to prioritize over more questions
Question #104/#105 competes with pages you already own. Instead, build new **keyword clusters / funnels**:
1. Company interview pages (polish the highest-traffic ones)
2. Behavioral round pages
3. Frontend design pages
4. Debugging / integration / API design pages
5. Senior/Staff roadmaps

### 5.4 Mechanics
- **Internal linking**: dense, intent-based cross-links (problems ↔ concepts ↔ patterns ↔ company pages ↔ roadmaps).
- **GitHub repo as discovery hub**: the README is effectively a giant internal directory of the whole site. Stars/forks/shares/backlinks help discovery for both search engines and AI crawlers. Google already crawls GitHub aggressively — the value of your audience is **engagement + backlinks**, not "forcing" crawls.
- **AI crawlers**: the same structured, well-linked content surfaces in AI answers — another distribution channel.

---

## 6. Distribution & marketing

### 6.1 Channels & cadence
| Channel | Action | Cadence |
|---|---|---|
| **Personal LinkedIn (~31k)** | Resource-style posts (not link dumps); share frameworks | Weekly |
| **TheDesignRound page (~3k)** | Grow steadily; cross-post + behind-the-scenes | 2–3×/week |
| **LeetCode discussions** | Answer relevant comments with helpful links | Ongoing |
| **YouTube** | Unlisted while iterating; public Tier-A as events | Ramp to 50+ by Oct |
| **Reels/Shorts** | Auto-cut from tradeoffs/concepts/patterns | Programmatic, frequent |
| **Reddit** | Genuinely helpful answers in relevant subs | Ongoing |
| **GitHub** | Maintain the open-source directory as the hub | Continuous |

### 6.2 LinkedIn post framework (resource, not advert)
**Hook first**, then bullets, then quick links, then "free & open source."

```
Preparing for System Design or Machine Coding interviews?

I couldn't find a single place that brought together system design,
machine coding, core concepts, design patterns, interview roadmaps,
and company-specific prep.

So I built one.

• 100+ System Design problems
• 100+ Machine Coding problems
• 30+ Core Concepts
• 30+ Design Patterns
• Company-specific interview prep
• Curated Top 25 / 50 / 75 question sheets
• Roadmaps: Backend, Staff, Distributed Systems, LLD, and more

Quick links:
→ System Design Questions   https://github.com/RonnieGandhi/the-design-round#️-high-level-system-design-problems
→ Machine Coding Questions  https://github.com/RonnieGandhi/the-design-round#-machine-coding-lld-problems
→ Core Concepts            https://github.com/RonnieGandhi/the-design-round#-system-design-core-concepts
→ Design Patterns          https://github.com/RonnieGandhi/the-design-round#️-design-patterns-lld
→ Top Problem Sheets       https://github.com/RonnieGandhi/the-design-round#-top-problem-sheets
→ Company-Specific Prep    https://github.com/RonnieGandhi/the-design-round#-company-specific-interview-prep

Everything is free and open source. Feedback and contributions welcome.
GitHub: https://github.com/RonnieGandhi/the-design-round
```
Reads like a creator sharing a resource — which converts better than a marketer dropping links.

### 6.3 The compounding thesis
- The **distribution engine** may end up worth more than the next 20 features.
- Realistic 6–10 month outcome with good execution: **50k–200k MAU**, strong SEO foundation, recognized in the niche, growing LinkedIn, early Reddit/LeetCode traction, a real email list.
- 2–3 years of weekly shipping → "one of the major engineering interview brands" (not necessarily #1, but in the conversation).

---

## 7. Roadmap

> **Personal-bandwidth context:** chill job; currently June with 3 days WFO; 5 days WFO from October. **3–4 months for a v1 ecosystem is aggressive but realistic** — *not* for a polished version of everything. The Oct→Jan "stop building" phase is deliberately timed to the WFO change.

| Phase | Window | Focus | Build | Explicitly defer |
|---|---|---|---|---|
| **1 — Build** | Jun → Sep | Be the **best free backend interview resource** | Polish HLD/LLD/Concepts/Patterns · Skills/Interview Packs · Video pipeline V0 · Behavioral round | Integration, Debugging, Multipart; Career Intelligence |
| **Checkpoint** | By Oct | Foundation complete | Site complete · packs working · YouTube 50+ · LinkedIn growing · GitHub directory · SEO compounding | — |
| **2 — Distribute** | Oct → Dec/Jan | **Traffic, retention, analytics** (mostly stop building) | LinkedIn, YouTube, SEO, LeetCode, Reddit; instrument everything | Most net-new features |
| **3 — Intelligence** | Jan → Jun | Career layer foundations | Frontend round · Career Intelligence data pipeline · Readiness/Company-matching prototypes | — |
| **4 — Monetize** | 12–18 mo | Premium **career** layer | Readiness scoring, company targeting, study plans, personal Interview Graph | Premium *content* (never) |

**Phase-2 questions to answer with data (let users tell you what to build):**
What pages rank? What pages convert? What gets shared? What videos hold watch time? Build next from the answers, not from the backlog.

---

## 8. Monetization

**Order of operations (deliberate):**
1. **Don't rush ads.** Protect trust and growth during the land-grab.
2. **First real monetization = premium career layer** (§4.7) at the 12–18 month mark.
3. **Video monetization** — always on once eligible.
4. **Light, relevant ads later** — e.g., a single tasteful placement for a related dev product or a referral platform. Keep it minimal and on-brand.

**Pricing philosophy:** charge for *what's unique to the individual* (readiness, targeting, plans), never for the content that drives acquisition.

---

## 9. Risk register

| # | Risk | Severity | Mitigation |
|---|---|---|---|
| 1 | **Loss of focus** — too many features at once | High | Enforce P0/P1/P2; nothing in Phase 1 except §4.1–§4.5.1; review backlog quarterly |
| 2 | **Quitting before compounding** (months 3–12) | High | Pre-commit to weekly shipping; lean on the pipeline so output ≠ heroic effort |
| 3 | **Brand fuzziness** — comp/career added too early | Medium | Hold Career Intelligence to Year 2; introduce under a distinct banner |
| 4 | **SEO cannibalization** — more generic questions vs new clusters | Medium | Prioritize money pages + new round types over question #104 |
| 5 | **Weak video engagement poisoning Tier-A** | Medium | Tiering + unlisted-QC loop + metadata `video_id` indirection |
| 6 | **Episodic usage / leaky retention** — users churn after their job search | High | Retention loops (§11.2): spaced-repetition refreshers + owned weekly email; "stay sharp" layer atop interview-intent SEO |
| 7 | **WFO ramp (Oct, 5 days)** cuts build time | Medium | Front-load build in Phase 1; Phase 2 is distribution-heavy, not build-heavy |
| 8 | **Quality dilution from AI-assisted scale** | Medium | Mandatory human proofreading; consistent templates; spot-check QC |

---

## 10. Success metrics (KPIs)

**Phase 1 (by Oct):**
- Indexed pages trending toward ~350/500.
- Skill/interview packs live on 100% of HLD/LLD problems.
- Video renderer operational; ~50+ videos generated; public-release calendar set.
- Behavioral round shipped (article + videos).

**Phase 2 (Oct→Jan):**
- MAU trajectory toward 50k–200k over 6–10 months.
- Identify top-ranking, top-converting, most-shared pages and top-watch-time videos.
- Email list growing; repeat-visit/retention signal established.

**Year 2:**
- Career Intelligence live with defensible data provenance.
- Premium career layer in market; conversion measured on personalized value, not content.

**The single best predictor of success:** still shipping high-quality content **every week, 2–3 years** from now.

---

## 11. Strategic upgrades (beyond v1)

> v1 makes the **content** excellent. These make the **position** defensible. Premise: with AI, content is table stakes — the durable advantages are a proprietary graph, owned loops, category-defining vocabulary, outcome data, and AI-tool distribution. Each gets *more* valuable as AI gets cheaper, not less.

**Top two bets (if you do nothing else here):** **11.1 (graph-first)** and **11.4 (outcome data)** — the graph makes every other feature cheap to build; outcome data is the one asset a well-funded competitor can't replicate by throwing AI at it. Both are cheap to start *now*, while the dataset is small.

### 11.1 The dependency graph is the core asset — **build early (P0-adjacent)**
Promote the "interview graph" from a P1 stretch (§4.2) to the **spine** of the product. A machine-readable graph (nodes = concepts/problems; edges = `requires` / `related` / `harder-variant`; e.g., Kafka → replication → consensus → CAP) makes everything downstream nearly free: interview packs, study plans, readiness scoring, "what next," and even video ordering. Almost no competitor holds this as structured data.
- **Acceptance:** graph stored as queryable data; every problem/concept has typed edges; packs and "recommended next" read from it.

### 11.2 Retention loops — beat the episodic-traffic problem — **P1**
The category's biggest structural weakness: people prep, then leave for ~18 months. Cheap loops to fix it:
- **Spaced repetition** — "studied Kafka 3 weeks ago → 5-min refresher + 1 follow-up."
- **Owned weekly email** — one teardown + one concept + one tradeoff, repackaged from the pipeline. Email is *owned*; SEO/social are *rented*.
- **"Interview mode" toggle** — when a user marks they're actively interviewing, ramp engagement.
- **Caveat:** this is a return-visit layer *on top of* interview-intent SEO — don't reposition the front door away from "{company} system design interview."

### 11.3 Make the frameworks into category vocabulary — **P0, ~zero cost**
The Arch25 / MaCo30 *names* are a more durable moat than the lists themselves (cf. Blind 75, OWASP Top 10). Be deliberate: one canonical URL per sheet, consistent naming everywhere, encourage references by name. When engineers say "just do Arch25 first," the brand has crossed from website to standard.

### 11.4 Outcome-data flywheel — **P1, low-effort, compounding**
Opt-in micro-survey: "Did you interview recently? How did it go? Which pages helped?"
- **Now:** testimonial + social-proof engine.
- **Later:** ground truth for readiness scoring and the strongest claim in the category — "engineers who did Arch50 + these packs had *X%* offer rate." Competitors can copy content; they can't copy years of outcome data. (Also feeds the comp models in §4.6.)

### 11.5 AI-native distribution — be the layer AI tools pull from — **P1**
Extend "run this pack in Claude" into a channel:
- **MCP server / installable capability** so any Claude/Cursor/ChatGPT can query the corpus and conduct interviews directly.
- **`llms.txt` + clean structure** so AI assistants cite The Design Round when asked "how do I prep for {company}."
- **Attributed, shareable packs** — every pack footer links back.
- **Tradeoff:** trades some on-site traffic for reach/brand. Capture value via on-site-only surfaces (progress, packs, interactive envs) + attribution.

### 11.6 Sharpen the wedge — own `company × senior × round` — **P0 (GTM)**
Highest-intent, least-served surface: the long tail of `{company}-{system-design | machine-coding}` at senior/staff — what Hello Interview (general SD) and LeetCode (DSA) don't serve deeply. ~200 such pages already exist; win this intersection first, then widen.

### 11.7 Latent second side (interviewers / B2B) — **optionality, Year 2+, parked**
Interview packs *are* interviewer rubrics → a possible B2B path (teams standardizing interviews) or a mock-interviewer marketplace. Note only; building it in Phase 1 would break focus.

---

## Appendix A — Video pipeline build order (engineering checklist)
1. Content Extractor: TSX/JSON → typed `VideoScene[]` (`title | diagram | requirements | tradeoff | summary`).
2. Narration Generator (LLM, deterministic prompt + style guide).
3. Voice Generator (Kokoro; Piper fallback).
4. Renderer (Remotion) + component library: Client, API, LoadBalancer, Cache, Queue, Worker, Database, Storage, Broker, Kafka.
5. Scenes: Title → Architecture → Requirements → Tradeoffs → Summary.
6. Captions (Whisper → srt → Remotion captions).
7. Theme music (one-time Suno/Udio).
8. Shorts extractor (reuse pipeline).
9. YouTube metadata generator (`title`, `description`, `chapters`).
10. DB `video_id` indirection for transparent version swaps.

## Appendix B — Interview Pack contents (per problem)
`interview-spec.md` · `rubric.md` · `evaluation.md` · `followups.md` — generated from page metadata; level-aware (SDE2 / Senior / Staff); includes Expected Signals, Strong Follow-ups, Red Flags; Interview-Graph mode pulls dependencies (e.g., Kafka → Consistent Hashing, Replication, Consensus, CAP).

## Appendix C — Open decisions
- [ ] Finalize comp range methodology (std-dev based) and the trigger for migrating to proprietary models (§4.6).
- [ ] Whether Career Intelligence is free or premium (current lean: premium personalization, free index).
- [ ] In-browser execution environment vs GitHub-repo-only for Integration/Debugging/Multipart (current lean: GitHub repos first).
- [ ] Exact Tier-A video list and public-release calendar.
- [ ] Community layer (if/when) — currently out of scope to preserve focus.
- [ ] Build the dependency graph (§11.1) before or alongside Interview Packs? (lean: graph first — packs read from it.)
- [ ] Timing for the MCP server / AI-native distribution (§11.5) — Phase 2 vs Phase 3.
- [ ] Email/newsletter platform + cadence for the retention loop (§11.2).