# The Design Round — Product, Pricing, Content & SEO Strategy

> Last updated: December 21, 2026  
> Consolidated blueprint covering the `Interview` vs `Deeper` split, new differentiating sheets, freemium paywall & pricing psychology, YouTube/Shorts funnel, community UGC, XP architecture, and SEO/infra guardrails.

---

## 1. Current Baseline (Already Shipped)

- **Clean SEO footprint:** **321 URLs** in `sitemap.xml` (119 HLD problems, 110 LLD problems, 42 Core Concepts, 36 Design Patterns, 14 hub/sheet/legal pages).
- **Removed thin/doorway pages:** Deleted all **238** `/interviews/*` programmatic pages and **9** `*-roadmap` pages (+ unused `RoadmapLayout`), with permanent edge redirects (`permanent: true`, 0 Vercel Function cost) to `/system-design/sheets/archAll`.
- **Homepage authority links:** Added **Most Asked HLD Problems** (12 high-search-volume slugs across Arch All, not limited to Arch 25) and **Most Asked LLD Problems** (12 from MaCo 30) using plain `<a>` links (`@/components/link`, 0 prefetch cost).
- **Googlebot & IndexNow:**
  - Turned off site-wide Vercel Security Checkpoint (`HTTP 429`); `robots.txt`, `sitemap.xml`, `BingSiteAuth.xml`, and IndexNow key file all return `HTTP 200`.
  - Resubmitted `sitemap.xml` in Google Search Console (Success — **321 discovered pages**).
  - Set up IndexNow (`web/public/648a7e85a59bb8bd42f72234183de9a4.txt`, `web/scripts/submit-indexnow.ts`, `bun run indexnow`) — all **321 URLs** accepted (`HTTP 200 OK`).
  - Removed broken `SearchAction` schema (`target: /search?q=...`) from `app/page.tsx`.
  - Delayed `StudyOnboardingWizard` auto-open from `600ms` to `20s` so it doesn't render as a blocking interstitial for Googlebot on landing.
- **Content quality polish:**
  - Cleaned **44** LLD UML diagrams corrupted by commit `f312dac` (+ 6 wall-alignment/duplicate fixes).
  - Removed repetitive `«AHA ...»` tags, converted `AHA:` footers to `Key idea:`, and removed the boilerplate `"Field and method names mirror the code blueprint."` line across **107/110** LLD files.
  - Replaced ` · ` separators in `Key components:` with subtle inline pills positioned directly under each phase heading (`web/content/system-design/senior-depth/helpers.tsx`).
- **XP, Leaderboard, Profile & Costs:**
  - Profile page shows **Recent** (last 10 solved HLD + LLD **problems** only, no concepts, supporting both numeric `id` and `slug` keys, `prefetch={false}`).
  - Article dates updated to span **Nov 1 – Dec 20, 2026**.
  - XP counts **problems only** (`hld-progress` + `machine-coding-problems-progress`), capped at **30 min (`1800s`) raw time per problem**, minimum **15 XP**.
  - Study tiers computed on the fly with single-track problem thresholds (`Starter` → `Consistent` → `Proficient` → `Advanced` → `Expert` → `Master`); removed job-title badge pills from leaderboard rows. Real-user distribution is now healthy (`Starter: 691`, `Consistent: 31`, `Proficient: 5`, `Advanced: 1`).
  - Switched `content-checks.yml` to manual-only (`workflow_dispatch`) to preserve free GHA credits; Vercel builds run core validations.
  - Renamed and updated `advance-daily.yml` to run daily (`0 0 * * *`) with `--daily`, scaling bot growth (`3–4/day`) and activity (`1/7th` daily chance), skipping unchanged bots, and refreshing XP for all real users.

---

## 2. `Interview` vs `Deeper` Bifurcation (HLD Simplification)

Replace the 3-way **`Entry` / `Senior` / `Staff`** toggle with a clear 2-way **`Interview` vs `Deeper`** toggle.

### Why this is better
- **Zero decision fatigue:** Candidates immediately understand *focused 45-minute walkthrough* vs *full deep dive*, instead of debating whether they are Entry/Senior/Staff.
- **Eliminates redundant middle state:** Previously `senior` only differed from `staff` by hiding `design-evolution` and a handful of staff probes/operational lines.
- **Cleaner XP (less gaming):** Drop the `1.0x / 1.5x / 2.0x` incentives (users previously picked `staff` purely for `2.0x` XP). Recommend flat **`1.0x`** time-based XP across both tabs (or `1.0x` Interview / `1.5x` Deeper if you still want a small bonus).
- **SEO win:** Previously `depth` defaulted to `"entry"`, hiding your richest sections from Googlebot on initial render.

### Exact section mapping
| Tab | Purpose | Sections Shown |
|---|---|---|
| **`Interview`** | Crisp, scannable 45-minute whiteboard flow (no TMI) | `functional-requirements`, `non-functional-requirements`, `capacity-estimations`, `api-design`, `data-model`, `high-level-design`, `component-deep-dive`, `trade-offs` |
| **`Deeper`** | Full-length mastery article (everything) | All 8 sections above **+** `preamble`, `fault-tolerance`, `additional-considerations`, `probes`, `operational`, `design-evolution` |

*(Optional inside `Deeper`: keep a subtle `"Staff-level"` label on individual advanced probes for readers who want that signal.)*

### Rollout
- **Phase 1 (fast, zero content rewrites):**
  - Update `depth-context.tsx`, `depth-toggle.tsx`, `tsx-problem-content.tsx`, `helpers.tsx`, and `progress-utils.ts` to `"interview" | "deeper"`.
  - Auto-map existing `localStorage` values: `"entry"` → `"interview"`, `"senior"` / `"staff"` → `"deeper"`.
- **Phase 2 (top 12–25 marquee problems first):**
  - Add an optional compressed `interview` override per problem (tighter whiteboard bullets and fewer schema snippets) where even `component-deep-dive` feels dense.

### SEO handling for the default tab
- Either default SSR to **`Deeper`** (so Googlebot sees 100% of content on first load), **or** default to **`Interview`** while keeping `Deeper`-only sections rendered in the DOM (collapsed) so crawlers still index them.
- **UX bonus note:** Consider limiting the `StudyOnboardingWizard` 20s auto-open timer to `/` and `/prep-plan` only so it doesn't pop over an article mid-read.

---

## 3. New Differentiating Sheets

Classic HLD (`URL Shortener`) has heavy free competition. These three new sheets are **far stronger differentiators, viral Shorts fuel, and paywall anchors**:

1. **`Bugs 25`** — Realistic production debugging & root-cause walkthroughs (race conditions, caching bugs, retry storms, DB deadlocks, memory leaks, off-by-one/timezone issues).
2. **`Code Review 25`** — Real PR review exercises (spotting subtle concurrency, security, API design, transaction, and scaling smells).
3. **`AI Coding 25`** — Modern AI-assisted engineering interviews (prompting strategy, reviewing AI-generated diffs, catching hallucinated APIs/subtle bugs/security flaws, iterative refinement).

---

## 4. Monetization & Pricing Strategy

### Core principle: *"Generous Free, High-Intent Paid"*
- **Never give away 100% of the top 25 hot problems completely free** — otherwise most candidates finish the free set and never convert.
- **Never blank-wall paid pages or cloak content for Googlebot** — every Pro page must still show a real, honest preview (problem framing, requirements, high-level overview, and locked probe headings/counts) so Google still indexes long-tail queries and users clearly feel the value gap before buying.
- **Make Free vs Pro obvious in 3 seconds:** Show clear `Free` / `Pro` badges on sheet rows plus a `Free only` filter toggle.

### Recommended Free vs Pro split

| Content | Access | Strategic Role |
|---|---|---|
| **Core Concepts (42)** & **Design Patterns (36)** | **100% Free** | Top-of-funnel SEO, trust, and authority |
| **~30–40% of hot HLD & LLD staples** *(e.g. high-demand classics, including select problems often paywalled elsewhere)* | **100% Free** *(both `Interview` & `Deeper`)* | Wins Google clicks, Reddit/Discord shares, undercuts competitors, and proves depth |
| **Remaining hot high-intent HLD & LLD problems** | **Free preview** *(framing + requirements + teaser)* / **Full Pro** | Captures peak "interview in 2 weeks" purchase intent |
| **Rare / Advanced / Staff / AI HLD catalog** *(problems competitors don't even cover)* | **Free preview** / **Full Pro** | Unique moat & long-tail Staff/AI SEO |
| **`Deeper` tab** *(failure modes, staff probes, ops/SLOs, scaling evolution)* | **Free on sample problems** / **Pro on rest** | Primary willingness-to-pay upgrade lever |
| **LLD full runnable code blueprints + edge-case probes** | **Free on sample problems** / **Pro on rest** | Keep UML + algorithm + flow accessible; gate full production code & follow-ups |
| **`Bugs 25`, `Code Review 25`, `AI Coding 25`** | **3–5 Free samples each** / **Rest Pro** | Highest differentiation & strongest conversion anchors |

### Pricing psychology & structure
- **Value stacking + time-boxed tracks:**
  - The large directory (HLD + LLD + `Bugs 25` + `Code Review 25` + `AI Coding 25`) creates **"way more here for less money"** anchoring — even if a buyer doesn't finish every problem.
  - Short curated sheets (`Arch 25`, `MaCo 30`, `Bugs 25`, etc.) eliminate overwhelm (*"I don't have time for 300+ articles"*).
- **Don't underprice into "looks cheap":** Interview prep is tied to a major salary jump. Aim for **~1/2 to 1/3 of major competitors' pricing** rather than a tiny fee that signals low quality.
- **Pass-based pricing (fits episodic prep better than monthly):**
  - Offer a **single simple Pro tier** — avoid confusing multi-tier matrices.
  - Prefer **3-month pass**, **1-year pass**, or **Lifetime pass** (with **PPP pricing** for India vs US/global, given the strong Indian engineer user base).
- **Data-driven tuning:** After a few weeks of GSC data on the clean 321-URL sitemap, check which problems drive the most high-intent clicks/return visits and adjust the Free/Pro boundary using real data.

---

## 5. YouTube + Shorts / Reels Content Funnel

- **Long-form YouTube (Free):**
  - Walk through the **`Interview` tab** of marquee HLD/LLD problems + 2–3 free samples each from `Bugs 25`, `Code Review 25`, and `AI Coding 25`.
  - Close every video with a **60–90 second teaser** of the hardest follow-up / failure mode inside the **`Deeper`** tab, linking straight to the problem page.
- **Shorts / Reels (high volume):**
  - Pull **1 crisp gotcha per video** straight from existing content:
    - *"The 1 bug 80% of devs miss in BookMyShow seat locking"*
    - *"Why `SELECT FOR UPDATE` breaks under sharding"*
    - *"Why this AI-generated PR ships a subtle race condition"*
    - *"The concurrency smell senior reviewers catch in 10 seconds"*
  - Link directly to the matching free problem/sample sheet to drive repeatable top-of-funnel traffic.

---

## 6. Community Features: Build vs Skip

### Build: Real Interview Questions / Experiences (`/experiences`)
- **Why:** Real, unique information gain (round structure, verbatim prompts, follow-ups, verdict, leveling bar) that beats thin programmatic `/interviews/*` pages 10× over — and **every post links straight to matching HLD/LLD/Bugs/Code Review walkthroughs**.
- **Guardrails:**
  - Require **login** to submit (gives users a real reason to sign in and ties contributions to profiles/badges).
  - Manual moderation (`pending` → `approved`).
  - Only index approved posts meeting a real depth floor (e.g. `≥ 150–200` words or structured rounds); keep short/pending posts `noindex, follow`.
  - Keep the form tight: `Company`, `Role / Level`, `Location`, `Round Type`, `Prompt(s)`, `Follow-ups`, `Outcome / Tips`.
- **Source hygiene:** Collect original community submissions and anonymized real interviews from your own network. **Do not** scrape or paraphrase LeetCode Discuss posts (ToS/copyright + SEO derivative-content risk).

### Skip / Hold Off: Pre-seeded Top 200 Company Salary Pages
- **Why:** Repeats the exact doorway-page trap just removed, pits you directly against **Levels.fyi, Glassdoor, AmbitionBox, Blind, and LeetCode Compensation**, and risks damaging brand trust if estimated/stale numbers look off.
- **Better later option:** Add an **optional** `Offer / TC Breakdown` field inside the real interview-experience form. Only create a `/salaries/[company]` page once a company reaches **≥ 5–10 real user-submitted offers**.

---

## 7. XP, Leaderboard & Technical Guardrails

### Single Global XP vs Per-Category XP
- **Rule:** Never tie XP to overlapping sheets (`Arch 25 ⊂ Arch 50 ⊂ Arch 75 ⊂ Arch All`). XP always lives on the underlying problem.
- **Now:** Keep **single global XP** (`xp_score`, `weekly_xp_score`) with per-category solved counts (`HLD: X · LLD: Y`). With current active real-user volume (`37` real users with `5+` solved problems), splitting into multiple leaderboards makes weekly tabs feel empty.
- **Later (3+ full tracks + higher weekly volume):** Add a `user_category_xp(user_id, category, total_xp, weekly_xp)` table (or `xp_by_category` JSONB) so new tracks need zero migrations and you can offer `All | HLD | LLD | Applied AI | ...` tabs.
- **Bot strategy note:** High-XP bots currently occupy the top 200 all-time slots. Consider dialing back or retiring the highest-XP bots so real users can compete and place on **This Week** and **All Time**.

### Vercel Firewall & Crawler Safety
- Add **one custom WAF Rate Limit rule** (NOT Attack Challenge Mode, NOT Next.js middleware) to avoid Vercel Function costs while blocking fast scrapers:
  - **Match:** (`Request Path` starts with `/system-design/` OR `/machine-coding/`) **AND** exclude verified search bots.
  - **Limit:** `60 requests / 60 seconds` per IP.
  - **Action:** Start with `Log` for 1–2 days, then switch to `Challenge` or `Deny (429)`.
  - **Never touch:** `/robots.txt`, `/sitemap.xml`, `/BingSiteAuth.xml`, `/648a7e85a59bb8bd42f72234183de9a4.txt`.

### Post-Deploy SEO Checklist
- Run `cd web && bun run indexnow` after meaningful content/URL updates (already ran once for all 321 URLs).
- In **Google Search Console**, use **URL Inspection → Request Indexing** on `/` plus top unindexed marquee problems (`01-url-shortener`, `02-api-rate-limiter`, `07-real-time-chat`, `15-video-streaming-platform`, `19-ride-hailing-uber`, `01-parking-lot`, `03-elevator-system`, `05-splitwise`).
- Expect a temporary dip in GSC **Indexed pages** as old `/interviews/*` and `*-roadmap` URLs move to **"Page with redirect"** — that is expected and healthy.

---

## 8. Recommended Rollout Sequence

1. **Immediate (quick wins):**
   - Implement Phase 1 of **`Interview` vs `Deeper`** toggle (both free, structured with a single access flag for future paywalling).
   - Restrict `StudyOnboardingWizard` auto-open timer to `/` and `/prep-plan` only.
   - Add the Vercel WAF rate-limit rule (`Log` first, then `Challenge`).
   - Request indexing on `/` and top 8 marquee problems in GSC.
2. **Differentiation & growth:**
   - Launch **3–5 free samples each** of **`AI Coding 25`**, **`Code Review 25`**, and **`Bugs 25`**.
   - Start publishing YouTube walkthroughs (`Interview` tab + `Deeper` teaser) and daily Shorts/Reels.
3. **Community moat:**
   - Build login-gated, moderated **`/experiences`** board linked directly to matching HLD/LLD/new-sheet problems (with optional TC field for future verified salary aggregation).
4. **Monetization:**
   - Turn on **single Pro pass** (3-month / 1-year / Lifetime, PPP-adjusted) once GSC traffic and repeat sign-ins validate demand.
   - Use GSC & engagement data to fine-tune which hot problems remain free vs Pro.
5. **Scale later:**
   - Add Phase 2 compressed `interview` overrides for top 12–25 problems.
   - Add per-category XP leaderboard tabs once 3+ tracks have steady weekly solvers.
   - Dial back/retire bots once real weekly leaderboard activity is self-sustaining.
   - Create `/salaries/[company]` pages *only* for companies with ≥ 5–10 real user-submitted offers.

---

## 9. Open Decisions to Finalize Before Coding

- [ ] Default tab for **`Interview` vs `Deeper`**: `Deeper` (simplest for SEO) vs `Interview` with `Deeper` collapsed in DOM.
- [ ] XP multiplier after moving to 2 tabs: flat **`1.0x`** for both (recommended) vs `1.0x / 1.5x`.
- [ ] Exact Free list (~30–40% of hot HLD/LLD problems) once Pro launches.
- [ ] Pricing numbers (India PPP vs US/global) for 3-month / 1-year / Lifetime pass.
- [ ] Whether/when to pause or trim high-XP bots so real users appear on the top of **This Week** / **All Time**.
