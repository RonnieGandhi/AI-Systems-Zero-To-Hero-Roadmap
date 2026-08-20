---
name: refactor-system-design-content
description: Standardized workflow and quality guidelines for refactoring system design problem and core concept articles to eliminate cryptic #number references, establish direct anchored links with unified styling, remove AI em-dashes and choppy sentences, reposition subsection descriptions below titles, and preserve 100% of technical depth.
---

# Refactor System Design Content

This skill defines the official workflow and editorial guidelines for upgrading system design problem and core concept articles across the platform.

---

## Core Guidelines

### 1. Replace `#number` References with Direct Anchored Links
- **Never use `#number` syntax** (e.g., `#26`, `#02`, `#12`) to refer to problems or core concepts. Users do not know the internal problem numbers.
- **Differentiate between Problems and Core Concepts**:
  - **Problems**: Route to `/system-design/problems/${slug}` (e.g., `/system-design/problems/26-pastebin`).
  - **Core Concepts**: Route to `/system-design/core-concepts/${slug}` (e.g., `/system-design/core-concepts/12-caching-patterns-and-invalidation`).
- **Unified Link Style**:
  - Import `Link` from `@/components/link`.
  - Always use `<Link prefetch={false} href="..." className="content-internal-link">Human Readable Title</Link>`.
  - **Do NOT wrap `<strong>` inside `<Link className="content-internal-link">`** because `.content-internal-link` already provides `font-weight: 600` and the theme accent color.
  - In navigational card components (such as `RelatedConceptsBlock`), keep pill card button styling and use direct canonical routes.

### 2. Remove AI Em-Dashes (`—`), Separator Hyphens, and Robotic Phrasing
- **Avoid em-dashes (`—`) and separator hyphens (` - `)** in running prose, bullet points, probes, and guidance blocks. These constructs make content feel artificial and hard to read.
- Replace them with clean grammatical structures: natural commas, coordinating conjunctions (*and*, *while*, *whereas*, *because*), parenthetical clarifications, or direct split sentences.
- Simplify complex, robotic, or overly dense phrasing so that the underlying technical architecture is easy to understand.

### 3. Eliminate Choppy Semicolons and Broken Sentence Fragments
- **Do not use semicolons (`;`) as clause separators** in normal English sentences (outside of code/SQL snippets).
- Avoid telegraphic bullet lists where fragmented phrases are strung together without proper subjects or verbs.
- Ensure every bullet point and paragraph reads smoothly as coherent, natural, and fluent English.

### 4. Layout Hierarchy: Place Intro Paragraphs Below Titles
- In all sections (Component Deep Dives, Fault Tolerance, Data Model, Trade-offs, API Design), the heading (`<h3>` or `<h4>`) **must come first**.
- Move any introductory or lead `<p>` tags that sit *above* a section/subsection heading to **directly below** the heading.

### 5. Strict Content & Data Preservation
- **Preserve 100% of technical meaning, figures, and artifacts**:
  - Keep all capacity calculations, mathematical formulas, and numerical values intact.
  - Keep all ASCII diagrams, SQL schemas, Lua scripts, HTTP examples, and code blocks intact.
  - Preserve all architectural trade-offs, probe questions/answers, SLOs, failure scenarios, and multi-region details.
- Only enhance readability, layout structure, grammar, and hyperlinking.

---

## Execution Checklist for an Article

1. **Imports Check**:
   - Ensure `import Link from "@/components/link";` is present if inline links are added.

2. **Audit `#number` References**:
   - Search for `#` in the `content.tsx` file (especially in `Related problems`, `Interview Walkthrough`, and probe answers).
   - Replace each `#number Name` with `<Link prefetch={false} href="/system-design/problems/..." className="content-internal-link">Name</Link>` or `/system-design/core-concepts/...`.

3. **Audit Em-Dashes and Semicolons**:
   - Search for `—` and `;` across the file.
   - Refactor `sheetGuidance`, `preamble`, `probes`, `evolution`, `operational`, `functional-requirements`, `non-functional-requirements`, and deep dive sections to remove em-dashes and semicolons.

4. **Audit Subsection Paragraph Placement**:
   - Inspect `<section>` blocks inside `Component Deep Dives` and other sections.
   - Ensure `<p>` descriptions are located **below** `<h3>` / `<h4>` titles, not above them.

5. **Type & Compilation Validation**:
   - Run `npx tsc --noEmit` from `web/` to guarantee zero build or type errors.

---

## Canonical Slug Reference

### Common Problems
- `01-url-shortener` → `/system-design/problems/01-url-shortener`
- `02-api-rate-limiter` → `/system-design/problems/02-api-rate-limiter`
- `03-key-value-store` → `/system-design/problems/03-key-value-store`
- `04-unique-id-generator` → `/system-design/problems/04-unique-id-generator`
- `05-notification-system` → `/system-design/problems/05-notification-system`
- `06-news-feed-system` → `/system-design/problems/06-news-feed-system`
- `07-real-time-chat` → `/system-design/problems/07-real-time-chat`
- `08-twitter-timeline` → `/system-design/problems/08-twitter-timeline`
- `13-web-crawler` → `/system-design/problems/13-web-crawler`
- `26-pastebin` → `/system-design/problems/26-pastebin`
- `27-distributed-cache` → `/system-design/problems/27-distributed-cache`
- `31-distributed-worker-queue` → `/system-design/problems/31-distributed-worker-queue`
- `32-distributed-message-broker` → `/system-design/problems/32-distributed-message-broker`
- `42-like-count-high-profile` → `/system-design/problems/42-like-count-high-profile`
- `68-flash-sale-system` → `/system-design/problems/68-flash-sale-system`
- `110-api-gateway-kong` → `/system-design/problems/110-api-gateway-kong`

### Common Core Concepts
- `01-back-of-the-envelope-estimation` → `/system-design/core-concepts/01-back-of-the-envelope-estimation`
- `04-scaling-0-to-1m-users` → `/system-design/core-concepts/04-scaling-0-to-1m-users`
- `05-consistent-hashing` → `/system-design/core-concepts/05-consistent-hashing`
- `12-caching-patterns-and-invalidation` → `/system-design/core-concepts/12-caching-patterns-and-invalidation`
- `13-redis-patterns-for-interview-systems` → `/system-design/core-concepts/13-redis-patterns-for-interview-systems`
- `31-system-design-interview-patterns` → `/system-design/core-concepts/31-system-design-interview-patterns`
- `32-api-contract-and-integration-design` → `/system-design/core-concepts/32-api-contract-and-integration-design`
