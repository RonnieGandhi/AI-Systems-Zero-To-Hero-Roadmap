# HLD Curriculum: Expectations, Learnings, and Progress

_Last reviewed: 2026-12-31_

## Direction change on 2026-12-31 (supersedes the two-view decisions below)

- **One reading mode.** The Interview / Engineering Deep Dive switch is gone. The core is always visible; optional senior and staff topics are collapsible blocks.
- **Rewritten problems are Markdown** in `web/content/system-design/articles/<slug>.md`, rendered on the server at build time. When one exists it replaces the TSX sections (the TSX file stays in the repo). LLD and unconverted HLD stay TSX.
- **Fixed section order, opinionated content.** Functional requirements, Non-functional requirements, Capacity estimates, Core entities, API design, High-level design, Deep dives, Trade-offs, What costs candidates the offer, 60-second recall, then depth blocks. Rules are in `web/content/system-design/ARTICLE-GUIDE.md`.
- **Every "Draw this" is a whiteboard.** A ```` ```board ```` block is laid out by `web/lib/diagrams/board.ts`; the full board adds panels from the article's own sections. Preview with `scripts/render-board.ts <slug>`.
- **Core Concepts** is one page and one sidebar sheet holding primitives, playbooks and field guides by topic.
- **Diagrams:** whiteboard SVGs imported with `scripts/import-diagram.ts`; text diagrams (HLD and LLD UML) are drawn as SVG automatically.
- **Status:** 119 problem articles (core median ~2,400 words) and 64 concept, pattern and technology pages are Markdown (`content/system-design/guides/<kind>/`), with short standard titles and unchanged URLs. Writing rules: `ARTICLE-GUIDE.md` and `GUIDE-PAGES.md`. Automated fact checks done, no human review beyond the approved samples.
- **Originality:** `bun scripts/check-originality.ts <reference>` passes against the third-party export.
- **Checks:** `validate:articles`, `validate:diagrams`; page weight via `bun scripts/measure-page-weight.ts` after a build.

## Executive summary

The HLD work is building an original, evidence-backed learning system from The Design Round's existing **119 system-design problems**. It is not intended to be a renamed copy of Hello Interview, nor a collection of mechanically shortened articles.

The repository currently contains:

- **119 reviewed problem briefs**.
- **42 rewritten Design Primitives**, formerly called Core Concepts.
- **10 Design Playbooks** derived from recurring decisions across the catalog.
- **12 Technology Field Guides** describing technology responsibilities, operating limits, guarantees, failures, and alternatives.
- **2 complete two-view problem conversions**: URL Shortener and API Rate Limiter.
- A working two-view renderer, curriculum navigation, guide registries, and original whiteboard-style SVG diagrams.

**The rollout is not complete: 117 of 119 problems still need authored Interview answers and diagrams.** The foundation is substantial, but the final curriculum and release verification are unfinished.

## 1. Expectations and product decisions

### 1.1 Original curriculum, not structural imitation

Hello Interview may inform the broad objective of teaching foundations before applying them to system-design problems. It must not supply our taxonomy, pattern catalog, lesson formulas, pacing tables, examples, prose, or diagrams.

Our curriculum is derived bottom-up from the existing 119 designs. Similarity is acceptable only where standard engineering subject matter naturally overlaps, such as caching, PostgreSQL, or sharding. The reader should experience a native The Design Round curriculum, not a lightly rewritten reference course.

The native destinations are:

| Destination | URL | Responsibility |
| --- | --- | --- |
| **Design Primitives** | `/system-design/core-concepts` | General mechanisms, correctness vocabulary, and decision boundaries. Existing concept URLs remain compatible. |
| **Technology Field Guides** | `/system-design/technologies` | Technology-specific responsibilities, access models, guarantees, sizing, failures, and alternatives. |
| **Design Playbooks** | `/system-design/playbooks` | Compact decision guides for recurring engineering problems discovered across our catalog. |
| **Applied Designs** | `/system-design/problems` | Complete Interview answers and exhaustive Engineering Deep Dives. |

**Build this answer** connects a particular design choice back to the relevant mechanism or playbook. Links explain why that guide matters to the current design instead of presenting a generic related-reading list.

### 1.2 Two reading views, not seniority tiers

The Entry/Senior/Staff selector is replaced by:

- **Interview**: the default and primary reading/SEO experience. A concise but complete preferred production answer for a 45-minute interview. It must stand alone at any seniority.
- **Engineering Deep Dive**: the complete existing engineering article for readers who want the deepest implementation, production, operational, and evolutionary detail.

Interview is not a teaser, an Entry-level rewrite, an intentionally weak first draft, or a deletion-based summary. It must include scope, functional and non-functional requirements, decision-driving calculations, architecture and flows, API contracts, data model/access patterns, correctness-critical mechanisms, failures, and justified trade-offs.

Engineering Deep Dive retains the original article, probes, Design Evolution, Operational Reality, ASCII diagrams, and recall card. It is not a seniority gate or an unstructured appendix.

### 1.3 Editorial style

The intended voice is an experienced engineer helping the reader make a decision:

- Direct, concrete, and occasionally second-person.
- Topic-specific headings and argument flow, not the same twelve headings on every page.
- Mechanisms, calculations, examples, failure behavior, alternatives, and explicit reasons.
- Short paragraphs, tables, bullets, and flow lists where they improve scanning.
- No passive textbook filler, generic coaching, repetitive component definitions, or good/better/best solution ladder.

Useful depth is preserved. Concision comes from removing repetition and moving exhaustive operational exploration to Engineering Deep Dive, not from omitting a working production mechanism.

### 1.4 Diagram style

Interview diagrams should look like a clear **Excalidraw/draw.io interview whiteboard**, not an exhaustive production inventory or a grid of unlabeled technology boxes.

The accepted visual direction is:

- Simple components with short design-specific roles such as `hot mappings`, `source of truth`, or `atomic quota`.
- Short verb-based arrows such as `read`, `commit`, `lookup`, `emit`, or `load on miss`.
- One primary request flow per lane and short dependencies between neighboring components.
- Curved arrows only when they improve direction and readability.
- Only correctness-critical authority, cache-miss, fallback, or recovery branches.
- No long crossing return edges, duplicate API boxes, paragraphs inside nodes, or every optional component from the full article.

Component fundamentals belong in Design Primitives and Technology Field Guides. The diagram explains **why the component is present in this design and how data moves through it**.

### 1.5 Migration and SEO

- Use `interview` and `deep-dive` internally and show **Interview** and **Engineering Deep Dive** in the UI.
- Default to Interview. Map legacy `entry`, `mid`, and `senior` preferences to Interview and `staff` to Engineering Deep Dive.
- Keep one canonical problem URL. Do not create indexable `?view=` duplicates.
- The complete Interview article should be present in initial server HTML, not only available after a client-side tab change.
- Preserve complete legacy content temporarily for unconverted problems, but require authored two-view content for all 119 before completion.
- Do not add payments, subscriptions, entitlements, or a paywall.

## 2. Lessons learned

### 2.1 Foundation should be derived from the catalog, not a generic syllabus

Reviewing all 119 existing designs exposed recurring decisions that a generic caching/sharding guide would miss: ownership boundaries, acknowledgment semantics, conditional transitions, hot-entity behavior, selective ordering, replay-safe projections, model/tool isolation, and activation barriers for new index generations.

The correct process is therefore:

1. Audit every existing problem at the decision level.
2. Cluster recurring invariants, scale triggers, failures, and technology responsibilities.
3. Write the primitives, field guides, and playbooks from that evidence.
4. Apply the foundation to Interview answers.
5. Feed back genuinely reusable discoveries into a canonical guide, without creating a near-duplicate for every product.

A mechanism deserves a standalone playbook when it recurs across several designs or captures an important transferable correctness boundary. One-off calculations and unusual product behavior remain in the problem article.

### 2.2 Interview and Deep Dive need different purposes, not different depth labels

Interview needs a coherent preferred route. Deep Dive needs exhaustive implementation and operational exploration.

Withholding a necessary production mechanism from Interview would make it inferior. Copying every operational subsection into Interview would make the second view pointless. Both views must be independently readable and describe the same preferred underlying design, with deliberate corrections where the existing article is inconsistent.

### 2.3 Existing articles are evidence, not automatically correct answers

Each existing problem has a compact reviewed brief containing its requirements, capacity assumptions, entities/access patterns, invariants, preferred architecture, technology reasons, trade-offs, graph topology, and contradictions to resolve. These briefs are an internal editorial workbench, not another public content system.

Recurring corrections include:

- A weighted average is not a p99 target. Tail latency belongs to the actual critical path.
- `202 Accepted`, broker acknowledgment, sender acknowledgment, database commit, consumer checkpoint, and external provider delivery are different milestones.
- A lease or leader label does not stop a paused former writer. Protected resources need a checked epoch or fence.
- Database/cache/queue chains need an outbox, CDC, or explicit recovery record. A queue alone does not make arbitrary effects exactly once.
- Cached authorization, expiry, private content, and availability must not override current policy.
- Hybrid fan-out moves work to reads, ranking, counters, and hydration; celebrity traffic does not disappear.
- Storage estimates are not compute-capacity proofs. Include skew, connection/fan-out state, and recovery headroom.
- Logical expiry and visibility are separate from physical cleanup.
- Model/tool inputs are untrusted data. Host policy controls capabilities, and validation/execution needs appropriate isolation.
- Source commit, index refresh, replica visibility, watch freshness, and active-version activation are separate contracts.

### 2.4 Numerical examples need precise semantics

The catalog review reinforced the need to distinguish:

- Request rate from concurrency and from distinct active objects.
- Logical record bytes from replicated physical storage and from network bandwidth.
- Average versus peak workload and storage floor versus compute-capacity proof.
- Approximate values, marked with `~`, from exact derived values and contractual targets.
- Detection latency from propagation latency and accepted work from completed work.

For example, URL Shortener's seven Base62 characters provide exactly `62^7 = 3,521,614,606,208` codes, approximately 3.52 trillion. The modest creation rate does not itself justify a write-optimized distributed database; redirect locality, cache misses, and analytics load are the interesting constraints.

### 2.5 Diagram quality is not an export property

Several early diagram attempts failed despite valid schemas and successful SVG export:

- Arrows crossed unrelated components or started from the wrong side.
- Long return paths made simple flows hard to follow.
- Standalone SVGs lost theme styles and node fills.
- Too many components turned URL Shortener into a production inventory rather than an interview sketch.

The useful lessons were to render node fills directly on paths, compute boundaries from source to target, validate curved routes, embed standalone theme styles, and most importantly reduce the graph to its primary lanes. A route validator is necessary but does not prove good composition; rendered screenshots must also be reviewed.

### 2.6 Migration involves the whole reading experience

Preference readers, progress variants, accessibility state, content selection, diagrams, recall cards, titles, section order, curriculum links, and validators must agree. Legacy values can remain as migration inputs, but must not surface as hidden third views.

Client components must avoid server-only imports and registry cycles. An Interview answer must not import the complete Deep Dive article just to reuse an example; dependency-light shared constants belong in a small `shared.ts` when sharing prevents drift.

## 3. Delivered work

### 3.1 Catalog analysis and curriculum foundation

- Eight reviewed brief files covering all **119 problems**, in `web/content/system-design/curriculum/briefs/`.
- Curriculum method, editorial contract, canonical decision map, and correction ledger in `web/content/system-design/curriculum/README.md`.
- **42 Design Primitives** with subject-specific organization and no remaining generic template headings.
- **10 Design Playbooks** derived from recurring decisions across the catalog.
- **12 Technology Field Guides** covering technology responsibilities and operating behavior.
- Guide registries, indexes, application backlinks, navigation, search integration, sitemap integration, and **Build this answer** links.

The 10 playbooks cover hot state, safe commands/exclusive state, derived views, live delivery, durable work, large payloads, retrieval/ranking, event-time aggregation, control-plane fencing, and AI execution boundaries.

The 12 technology guides cover Redis, PostgreSQL, object storage/CDN, Kafka, Elasticsearch, Flink, Temporal, coordination/discovery, gateways/load balancing, partitioned/analytical stores, vector retrieval, and inference/agent runtime.

### 3.2 Two-view implementation

The current schema and renderer support:

- Explicit `interview` and `deep-dive` versions.
- An accessible intent-based switcher.
- Per-view recall cards and authored section titles.
- Legacy preference normalization and progress variants.
- Curriculum links in Interview and legacy related concepts in Deep Dive.
- Temporary complete legacy fallback for unconverted problems.

Two problems currently have authored two-view conversions:

1. `01-url-shortener`
2. `02-api-rate-limiter`

URL Shortener covers link creation, aliases, idempotent retries, durable mapping authority, logical expiry, cache misses, redirect behavior, tombstones, click telemetry, aggregate freshness, and failure handling. API Rate Limiter covers atomic admission, versioned rules, quota identity, fallback semantics, regional budgets, and off-path auditing.

### 3.3 Diagrams

- Original graph definitions for the two converted problems.
- Generated SVGs at `web/public/diagrams/system-design/`.
- An authored graph model and whiteboard renderer at `web/content/system-design/architecture-graph.ts`.
- Inline rendering and fullscreen zoom at `web/components/architecture-diagram.tsx` and `web/components/architecture-diagram-viewer.tsx`.
- Export and route validation at `web/scripts/export-architecture-diagrams.ts`.

The latest accepted direction is the simplified three-lane URL Shortener flow: creation on top, redirect in the middle, and click analytics below. The rate-limiter diagram likewise focuses on admission, quota state, rule authority, audit, and fallback.

### 3.4 Validation tooling

- `validate:curriculum`: brief-file coverage, 42 primitives, guide registration, and removal of generic concept headings.
- `audit:catalog-briefs`: every problem's slug, requirements, entities, invariants, architecture, trade-offs, topology, and resolution analysis.
- `validate:content-versions`: required Interview sections, independently authored versions, view-specific recall cards, original section-object retention in Deep Dive, graph presence, curriculum links, and forbidden cross-view framing.
- `validate:content-versions -- --all`: the final migration gate requiring all 119 converted problems.
- `export:architecture-diagrams`: graph validation and SVG generation.

## 4. Verification status

### 4.1 Passing checks on 2026-12-31

The following checks passed against the current repository:

```bash
bun run audit:catalog-briefs
bun run validate:curriculum
bun run validate:content-versions
bun run validate:links
bun run validate:senior-depth
bun run validate:quick-cards
bun run validate:metadata-sync
bun run validate:content-structure
bun run export:architecture-diagrams
```

Results:

- All **119 briefs** contain the required design analysis and review flags.
- **8 brief files covering 119 problems**, 42 primitives, and both guide registries validate.
- **2 two-view HLD problems** validate.
- Internal links pass.
- Senior depth passes for 119 problems.
- **229 quick cards** pass.
- Metadata sync passes.
- Structure validation passes with **23 pre-existing non-canonical-title warnings**.
- **2 Interview architecture graphs** export successfully.
- `git diff --check` passes.
- Focused ESLint on the two-view, curriculum, diagram, and validator modules passes.

TypeScript reports **12 stale `.next/types/validator.ts` missing-route-module errors** from earlier routes. Filtering those known generated errors leaves no reported application TypeScript errors. A clean build should regenerate the route types rather than relying on that filter.

### 4.2 Known blockers and unfinished verification

`bun run validate:content-quality --strict` currently **fails**:

- **271 prose-semicolon findings** in new content.
- **24 prose-em-dash findings** in new content.

These must be corrected in the relevant content files, not added to a baseline to hide them.

The development server was not running for this review, so current desktop/mobile browser checks are **not complete**. No production build has been run for the latest combined curriculum and diagram changes. Earlier pilot verification should not be presented as verification of the current tree.

The rollout gate is intentionally not satisfied:

```bash
bun run validate:content-versions -- --all
```

It currently expects 119 conversions and finds 2. This is an unfinished migration, not a passing release result.

## 5. Current rollout status

| Area | Current state | Remaining |
| --- | --- | --- |
| Reviewed problem briefs | 119 complete | Final consistency checks while applying them |
| Design Primitives | 42 rewritten | Editorial/style cleanup and final review |
| Design Playbooks | 10 present | Refine only for evidence-backed recurring gaps |
| Technology Field Guides | 12 present | Add only when real designs expose a gap |
| Problems with authored two views | 2 of 119 | 117 conversions |
| Original Interview SVGs | 2 of 119 | 117 graphs and visual reviews |
| Content-quality strict check | Failing | 271 semicolon and 24 em-dash findings |
| Full browser verification | Not current | Desktop/mobile, both themes, view switching, overflow, runtime errors |
| Production build | Not run for current combined state | Clean build from isolated worktree |
| Push | Not requested | Leave all further work uncommitted |

## 6. Remaining work and release gates

### 6.1 Complete Interview conversion in reviewed batches

For every remaining problem, add `interview.tsx`, `interview-graph.ts`, and `curriculum.ts`, then wire `index.ts` to the independent Interview and preserved Deep Dive content.

Each Interview must contain all required section types:

1. Functional requirements and scope.
2. Non-functional requirements with measurable targets and consequences.
3. Capacity calculations that change design choices.
4. Architecture diagram and complete read/write/control flows.
5. API contracts, important fields, idempotency, pagination/streaming, and errors.
6. Data model, keys/indexes, storage choices, and consistency semantics.
7. Problem-specific deep dives and preferred mechanisms.
8. Failure behavior and graceful degradation.
9. Engineering trade-offs.

Every FR needs an API/model/flow, every major NFR needs a mechanism, and every significant technology or pattern needs a problem-specific reason. Resolve contradictions identified in the brief rather than copying them.

### 6.2 Apply the diagram constraint consistently

For every graph:

- Use short design-specific roles, not component definitions.
- Keep one primary request flow per lane.
- Use short directed operation labels and distinct async/control paths where useful.
- Show only correctness-critical authority, cache-miss, fallback, or recovery branches.
- Avoid long crossings, unrelated return edges, and optional component inventories.
- Inspect the rendered SVG in both themes and at desktop/mobile widths. Export success alone is not acceptance.

### 6.3 Finish editorial cleanup

- Fix the 271 prose-semicolon and 24 em-dash findings in the affected primitives, playbooks, technology guides, and Interview content.
- Preserve technical meaning while simplifying prose; do not use punctuation-only substitutions that leave the same dense structure.
- Run `validate:content-quality --strict` until it passes without growing a baseline.

### 6.4 Run full release verification

From `web/`:

```bash
bunx tsc --noEmit --pretty false
bun run audit:catalog-briefs
bun run validate:curriculum
bun run validate:content-versions -- --all
bun run validate:content-quality --strict
bun run validate:links
bun run validate:senior-depth
bun run validate:quick-cards --strict
bun run validate:metadata-sync
bun run validate:content-structure
bun run export:architecture-diagrams -- --check
```

Also verify:

- Initial server HTML contains the complete Interview answer and one canonical URL.
- Interview/Deep Dive switching and legacy preference migration.
- Guide navigation, application backlinks, search, sitemap, notes, stars, and legacy progress.
- Representative lookup, realtime, transactional, media, infrastructure, ML, and AI pages on desktop and mobile.
- Every SVG via contact sheets and detailed checks of complex graphs.
- LLD behavior and unrelated application pages remain unchanged.
- A clean production build from an isolated worktree to avoid `.next` collisions with the user's dev server.

### 6.5 Leave repository changes uncommitted

The user requested that further changes remain uncommitted and that nothing be pushed. Earlier local checkpoints exist, including `5f22ba1`, but later curriculum and diagram work remains in the working tree.

## 7. Repository references

### Curriculum and catalog

- Method and editorial contract: `web/content/system-design/curriculum/README.md`
- Reviewed design briefs: `web/content/system-design/curriculum/briefs/`
- Design Primitives: `web/content/system-design/core-concepts/`
- Design Playbooks: `web/content/system-design/playbooks/`
- Technology Field Guides: `web/content/system-design/technologies/`
- Guide registry: `web/content/system-design/guide-registry.ts`
- Guide application lookups: `web/lib/curriculum-content.ts`

### Problem model and rendering

- Content and graph types: `web/content/content-types.ts`
- Problem registry: `web/content/registry.ts`
- View preference normalization: `web/components/depth-context.tsx`
- Two-view switcher: `web/components/depth-toggle.tsx`
- Two-view renderer: `web/components/tsx-problem-content.tsx`
- Section metadata: `web/content/system-design/hld-section-meta.ts`
- Curriculum links: `web/components/build-this-answer.tsx`
- Application backlinks: `web/components/curriculum-applications.tsx`
- Guide pages/indexes: `web/components/curriculum-guide-page.tsx`, `web/components/curriculum-guide-index.tsx`

### Current two-view examples

- URL Shortener: `web/content/system-design/problems/01-url-shortener/interview.tsx`, `interview-graph.ts`, `curriculum.ts`, `index.ts`
- API Rate Limiter: `web/content/system-design/problems/02-api-rate-limiter/interview.tsx`, `interview-graph.ts`, `curriculum.ts`, `index.ts`
- Shared example constants: `web/content/system-design/problems/01-url-shortener/shared.ts`

### Diagrams

- Authored graph renderer: `web/content/system-design/architecture-graph.ts`
- Inline diagram: `web/components/architecture-diagram.tsx`
- Fullscreen viewer: `web/components/architecture-diagram-viewer.tsx`
- Exported SVGs: `web/public/diagrams/system-design/`
- Export validator: `web/scripts/export-architecture-diagrams.ts`

### Validation

- Curriculum coverage: `web/scripts/validate-curriculum.ts`
- Catalog analysis: `web/scripts/audit-catalog-briefs.ts`
- Two-view migration: `web/scripts/validate-content-versions.ts`
- Existing content quality: `web/scripts/validate-content-quality.ts`
- Existing quick cards: `web/scripts/validate-quick-cards.ts`

## Bottom line

The project now has a real original curriculum foundation and two working two-view examples. The catalog audit is complete, all 42 primitives are rewritten, and the playbooks and field guides establish reusable correctness boundaries.

It is **not yet a completed HLD curriculum rollout**. The remaining work is 117 Interview conversions and diagrams, editorial cleanup of current prose violations, full browser/diagram review, and a clean production build. The next phase should prioritize correctness and readable application of the foundation over raw conversion speed.
