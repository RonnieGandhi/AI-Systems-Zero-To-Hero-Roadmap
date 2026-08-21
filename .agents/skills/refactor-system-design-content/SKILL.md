---
name: refactor-system-design-content
description: Standardized workflow and editorial guidelines for refactoring system design problem and core concept articles. Eliminates cryptic #number references with direct internal links, fixes heading-paragraph layouts, removes choppy prose and AI em-dashes, enhances code block syntax highlighting, and strictly preserves 100% of technical depth.
---

# Refactor System Design Content

Editorial and structural guidelines for refactoring High-Level System Design (HLD) problem and core concept articles across the platform.

---

## Core Guidelines

### 1. Direct Anchored Links (No `#numbers`)
- **Eliminate `#number` references**: Never use raw `#number` syntax (e.g., `#01`, `#27`) in prose, walkthroughs, or related links. Replace them with descriptive, clickable titles.
- **Categorize correctly**:
  - **Problems**: `/system-design/problems/{slug}` (e.g., `/system-design/problems/01-url-shortener`)
  - **Core Concepts**: `/system-design/core-concepts/{slug}` (e.g., `/system-design/core-concepts/05-consistent-hashing`)
- **Consistent UI/UX link styling**:
  ```tsx
  import Link from "@/components/link";

  <Link prefetch={false} href="/system-design/problems/01-url-shortener" className="content-internal-link">
    URL Shortener
  </Link>
  ```
  *(Do **not** wrap `<strong>` inside `<Link>`—`.content-internal-link` already styles font weight and accent color).*

---

### 2. Fluent Prose & Natural Flow (No AI Choppiness)
Transform shorthand notes and choppy sentences into polished, professional engineering prose:
- **No AI Em-Dashes (`—`) or Dash Spam**: Replace em-dashes and hyphen dividers with natural subordinating conjunctions (*because*, *which*, *when*, *rather than*). ensure tech domain related 2-3 word phrases from this.
- **No Semicolon Splices (`;`)**: Replace semicolons in running English prose with proper conjunctions or separate complete sentences.
- **No Arrow Chains (`→`) in Text**: Convert telegraphic arrow chains into smooth, step-by-step sentences.
- **Simplify Complex Sentences**: Rephrase convoluted or fragmented sentences so the technical architecture is effortless to follow.
- **Keep Bullet Points High-Signal**: Write concise, complete sentences without bloating into unnecessary paragraphs.

---

### 3. Heading-First Hierarchy
- **Heading Before Paragraph**: Every section and subsection title (`<h3>`, `<h4>`) must appear **first**, followed immediately by its lead or explanatory `<p>` paragraph.
- **Fix Inverted Text**: If an introductory paragraph sits above a heading inside a `<section>`, move that `<p>` tag to sit directly below the heading.

---

### 4. Code Block Tagging & Clean Types
- **API Signatures (`typescript`)**: Use `language="typescript"` with standard `//` comments and natural domain types (`bytes`, `Context`, `Level`, `string`, `number`):
  ```typescript
  // Store a key-value pair with version context and consistency level
  put(key: bytes, value: bytes, context: Context): void;
  ```
- **Semantic Language Tagging**:
  - `yaml`: Key-value schemas, storage layouts, and system topologies.
  - `json`: Message payloads and API request/response envelopes.
  - `sql`: DDL, table definitions, and database schemas.
  - `redis` / `lua`: Cache operations, CLI commands, and atomic scripts.
  - `http` / `bash`: HTTP headers/exchanges and cURL/CLI commands.
  - `text`: Fixed-width ASCII diagrams, byte offset tables, and checklist matrices.
- **Preserve Annotations**: Retain all helpful inline comments (`//`, `--`, `#`) for constraints and operational defaults.

---

### 5. Strict Zero Technical Loss
Refactoring is strictly non-destructive. Never summarize, generalize, or drop:
- **Numerical Metrics & Math**: Capacity math, QPS, scale factors (`K`/`M`/`B`/`%`), timeouts, ports, byte sizes, and formulas must remain verbatim.
- **Algorithms & Flows**: Preserve all numbered walkthrough steps and sub-steps in full.
- **Edge Cases & Scenarios**: Retain all failure traces, recovery steps, partition scenarios, and trade-off breakdowns.

---

## Execution Checklist

1. **Audit & Imports**: Ensure `import Link from "@/components/link";` is present when internal links are used.
2. **Layout Alignment**: Move any lead paragraphs sitting above `<h3>`/`<h4>` titles to sit directly below them.
3. **Prose & Fluency Polish**: Eliminate AI em-dashes (`—`), semicolons (`;`), and arrow chains (`→`) to produce smooth, natural engineering prose.
4. **Code Block Tagging**: Format code blocks with semantic language tags (`typescript`, `yaml`, `json`, `sql`, `redis`, `lua`, `http`, `bash`, `text`).
5. **Linkification**: Replace `#numbers` with clickable `<Link>` elements pointing to canonical problem or concept routes.
6. **Integrity & Build Verification**: Verify zero metric/technical loss, run `npx tsc --noEmit` in `web/`, and regenerate assets if needed (`bun run generate:internal-links`).
